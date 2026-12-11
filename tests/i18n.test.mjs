// Localization (i18n): locale dictionaries stay in sync, the boot script picks the right language
// before anything is drawn, Health emits valid i18n descriptors, and both index.html and exported
// copies carry the embedded locales + Language toggle button.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { SKILL, shopApp, scanAndBuild, readJson, cleanup } from './helpers.mjs';

const LOCALES_DIR = path.join(SKILL, 'assets', 'locales');
const localeFiles = fs.readdirSync(LOCALES_DIR).filter((n) => n.endsWith('.json')).sort();
const dicts = Object.fromEntries(localeFiles.map((n) => [n.replace(/\.json$/, ''), readJson(path.join(LOCALES_DIR, n))]));

/** Flattens nested objects into dot-separated leaf entries (leaving arrays as single leaves). */
function flatten(obj, prefix = '') {
  const out = new Map();
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const [ck, cv] of flatten(v, key)) out.set(ck, cv);
    } else out.set(key, v);
  }
  return out;
}
const placeholders = (s) => new Set([...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]));

let root, html, graph;
before(() => {
  root = shopApp();
  const archPath = path.join(root, 'floorplan', 'architecture.json');
  scanAndBuild(root);
  const arch = readJson(archPath);
  arch.language = 'pt-BR';
  fs.writeFileSync(archPath, JSON.stringify(arch, null, 2));
  scanAndBuild(root);
  html = fs.readFileSync(path.join(root, 'floorplan', 'index.html'), 'utf8');
  graph = readJson(path.join(root, 'floorplan', 'graph.json'));
});
after(() => cleanup(root));

const localeBootScript = () => {
  const at = html.indexOf('/* Locale: runs before');
  return html.slice(html.lastIndexOf('<script>', at) + '<script>'.length, html.indexOf('</script>', at));
};

function boot({ saved, metaLang, navLangs = ['en-US'], storageThrows = false } = {}) {
  const attrs = {}, store = new Map(saved ? [['floorplan-locale', saved]] : []);
  const events = [];
  const win = {
    FLOORPLAN_LOCALES: dicts,
    FLOORPLAN: metaLang ? { meta: { language: metaLang } } : null,
    navigator: { languages: navLangs, language: navLangs[0] || '' },
    document: { documentElement: { setAttribute: (k, v) => { attrs[k] = v; } } },
    localStorage: {
      getItem: (k) => { if (storageThrows) throw new Error('blocked'); return store.get(k) ?? null; },
      setItem: (k, v) => { if (storageThrows) throw new Error('blocked'); store.set(k, v); },
    },
    addEventListener: () => {},
    dispatchEvent: (e) => { events.push(e.type); },
    Event: class { constructor(type) { this.type = type; } },
  };
  win.window = win;
  vm.runInNewContext(localeBootScript(), Object.assign(win, { Event: win.Event }));
  return { attrs, store, events, i18n: win.floorplanI18n };
}

test('all locale files have the exact same keys and placeholders as en.json', () => {
  assert.ok(dicts.en && dicts['pt-BR'], 'en and pt-BR locales exist');
  const base = flatten(dicts.en);
  for (const [code, dict] of Object.entries(dicts)) {
    if (code === 'en') continue;
    const flat = flatten(dict);
    const missing = [...base.keys()].filter((k) => !flat.has(k));
    const extra = [...flat.keys()].filter((k) => !base.has(k));
    assert.deepEqual(missing, [], `${code} is missing keys: ${missing.join(', ')}`);
    assert.deepEqual(extra, [], `${code} has extra keys: ${extra.join(', ')}`);
    for (const [k, enVal] of base) {
      const locVal = flat.get(k);
      if (typeof enVal === 'string') {
        assert.equal(typeof locVal, 'string', `${code}.${k} must be a string`);
        assert.deepEqual(placeholders(locVal), placeholders(enVal), `${code}.${k} placeholders mismatch`);
      } else if (Array.isArray(enVal)) {
        assert.ok(Array.isArray(locVal) && locVal.length > 0, `${code}.${k} must be a non-empty array`);
      }
    }
  }
});

test('the locale boot script resolves priority: saved > graph.meta.language > navigator > en', () => {
  assert.equal(boot({ navLangs: ['en-US'] }).i18n.get(), 'en');
  assert.equal(boot({ navLangs: ['pt-BR'] }).i18n.get(), 'pt-BR');
  assert.equal(boot({ navLangs: ['pt-PT'] }).i18n.get(), 'pt-BR');
  assert.equal(boot({ navLangs: ['fr-FR'] }).i18n.get(), 'en');
  assert.equal(boot({ metaLang: 'pt-BR', navLangs: ['en-US'] }).i18n.get(), 'pt-BR');
  assert.equal(boot({ saved: 'en', metaLang: 'pt-BR', navLangs: ['pt-BR'] }).i18n.get(), 'en');
});

test('set() persists, updates <html lang>, dispatches events, and works when storage is blocked', () => {
  const b = boot({ navLangs: ['en-US'] });
  assert.equal(b.attrs.lang, 'en');
  b.i18n.set('pt');
  assert.equal(b.i18n.get(), 'pt-BR');
  assert.equal(b.attrs.lang, 'pt-BR');
  assert.equal(b.store.get('floorplan-locale'), 'pt-BR');
  assert.ok(b.events.includes('floorplan-locale-change'));

  const blocked = boot({ storageThrows: true, navLangs: ['en-US'] });
  blocked.i18n.set('pt-BR');
  assert.equal(blocked.i18n.get(), 'pt-BR');
  assert.equal(blocked.attrs.lang, 'pt-BR');
});

test('t() interpolates variables and handles singular/plural objects', () => {
  const pt = boot({ saved: 'pt-BR' }).i18n;
  assert.equal(pt.t('viewer.countFiles', { count: 1 }), '1 arquivo');
  assert.equal(pt.t('viewer.countFiles', { count: 3 }), '3 arquivos');
  assert.equal(pt.t('viewer.mapTitle', { name: 'Shop' }), 'Mapa de Shop');
  assert.equal(pt.t('nonexistent.key'), 'nonexistent.key');
});

test('an open board updates its UI labels without losing cards or moving away', () => {
  const source = html.slice(html.indexOf('function showBoard('), html.indexOf('function playFlow('));
  const state = {}, askState = {}, visits = [];
  const context = { state, askState, Q: { exists: () => true }, t: (key) => key, toast: () => {}, go: (id) => visits.push(id) };
  vm.runInNewContext(source, context);
  let locale = 'en';
  const localize = () => locale === 'en'
    ? { kind: 'Recent work', question: 'You asked: refund', items: [{ id: 'n:orders', note: 'New' }] }
    : { kind: 'Trabalho recente', question: 'Você pediu: refund', items: [{ id: 'n:orders', note: 'Novo' }] };
  context.showBoard({ ...localize(), title: 'Orders', items: [{ id: 'n:orders', note: 'New' }], localize });
  locale = 'pt-BR';
  context.localizeBoard();
  assert.equal(state.answer.kind, 'Trabalho recente');
  assert.equal(state.answer.question, 'Você pediu: refund');
  assert.equal(state.answer.items[0].note, 'Novo');
  assert.equal(state.answer.items[0].id, 'n:orders');
  assert.deepEqual(visits, ['q:answer']);
});

test('built map records meta.language, embeds locales + 04-locale.js, and Health emits valid i18n keys', () => {
  assert.equal(graph.meta.language, 'pt-BR');
  assert.match(html, /\/\* ui\/04-locale\.js \*\//);
  assert.ok(html.includes('Português (Brasil)'));
  const enFlat = flatten(dicts.en);
  const checkKey = (k) => {
    if (typeof k !== 'string') return;
    assert.ok(enFlat.has(k) || enFlat.has(`${k}.one`), `unknown i18n key: ${k}`);
  };
  assert.ok(graph.health.issues.length > 0);
  const secret = graph.health.issues.find((issue) => issue.kind === 'secret');
  assert.equal(secret?.i18n?.params?.kindText?.$lookup, 'health.issue.secret.kinds');
  assert.ok(dicts['pt-BR'].health.issue.secret.kinds[secret.i18n.params.kindText.value]);
  for (const issue of graph.health.issues) {
    assert.ok(issue.i18n, `issue ${issue.id} has i18n`);
    checkKey(issue.i18n.title);
    checkKey(issue.i18n.detail);
  }
  for (const c of graph.health.checked) {
    assert.ok(c.i18n, `checked ${c.check} has i18n`);
    checkKey(c.i18n.label);
    checkKey(c.i18n.text);
  }
});

test('exported map keeps embedded locales and the Language toggle button for offline switching', () => {
  execFileSync(process.execPath, [path.join(root, 'floorplan', 'serve.mjs'), '--export'], { cwd: root, stdio: 'pipe' });
  const exported = fs.readFileSync(path.join(root, 'floorplan', 'shop-map.html'), 'utf8');
  assert.match(exported, /\/\* ui\/04-locale\.js \*\//);
  assert.ok(exported.includes('Português (Brasil)'));
});

test('the combined French and Portuguese viewer scripts parse in built and exported maps', () => {
  assert.match(html, /const LANGS = \{ en: 'English', fr: 'Français', 'pt-BR': 'Português \(Brasil\)' \}/);
  for (const [name, page] of [
    ['built', html],
    ['exported', fs.readFileSync(path.join(root, 'floorplan', 'shop-map.html'), 'utf8')],
  ]) {
    for (const [, script] of page.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)) {
      if (script.trim()) assert.doesNotThrow(() => new vm.Script(script), `${name} inline script must parse`);
    }
  }
});
