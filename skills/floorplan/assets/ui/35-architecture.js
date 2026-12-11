// Architecture: how a part of the code is built, in the details panel, with "Show technical detail" on.
// A part (a module, subsystem or folder) gets a small diagram of what's inside it and how those pieces use each
// other, its entry points (what code outside it imports, and its endpoints), its main classes and its biggest
// functions. A file gets an outline (classes with their methods, functions, each with its signature, line and
// size) and what it imports and what imports it, by name and line. A class card gets its bases and methods.
// Reads only graph.json: the outline details are each symbol's sixth entry (graph version 1.1; see symbolRow
// in scripts/build.mjs), so a map built before them shows what it can. Talks to the viewer only through
// window.Floorplan.
(() => {
  const SC = window.Floorplan;
  if (!SC || SC.graph.meta.blueprint) return; // a blueprint has no code to outline
  const { h, hk, fmt, plural } = SC;
  const G = SC.graph;
  const MAX_DIAGRAM = 24;

  const style = document.createElement('style');
  style.textContent = `
    .arch-head { padding-bottom: 0; }
    .arch-head h3 { color: var(--text-2); font-weight: 600; }
    .arch-note { color: var(--text-3); font-size: 12.5px; line-height: 1.5; margin: 0 0 8px; }
    .arch-diagram { margin: 4px -10px 0; min-height: 40px; max-height: 460px; overflow: auto; border-radius: 12px; background: rgba(var(--ink), .025); }
    .arch-diagram svg { display: block; margin: 6px; overflow: visible; }
    #modal .box:has(.arch-big) { width: min(1100px, 100%); max-height: 88vh; }
    .arch-diagram.arch-big { max-height: 70vh; margin: 8px 0 0; }
    .arch-diagram g.an { cursor: pointer; }
    .arch-diagram g.an rect { fill: color-mix(in srgb, var(--c) 12%, var(--bg, transparent)); stroke: var(--c); stroke-width: 1.2; }
    .arch-diagram g.an:hover rect { fill: color-mix(in srgb, var(--c) 24%, var(--bg, transparent)); }
    .arch-diagram g.an text { font-size: 11.5px; fill: var(--text); font-family: inherit; pointer-events: none; }
    .arch-diagram g.an text.sub { font-size: 10px; fill: var(--text-3); }
    .arch-diagram path.ae { fill: none; stroke: var(--text-4); stroke-opacity: .7; }
    .arch-diagram path.ae:hover { stroke: var(--text-2); stroke-opacity: 1; }
    .arch-diagram marker path { fill: var(--text-4); }
    .arch-sig { font-family: var(--mono); font-size: 12px; line-height: 1.45; white-space: normal; overflow-wrap: anywhere; }
    .arch-sig b { font-weight: 600; color: var(--text); }
    .arch-row { display: flex; gap: 10px; align-items: flex-start; padding: 7px 10px; border-radius: 12px; color: inherit; text-decoration: none; }
    .arch-row[hidden] { display: none; }
    a.arch-row:hover { background: rgba(var(--ink), .06); }
    .arch-row .rt { flex: 1; min-width: 0; }
    .arch-row .rd { color: var(--text-3); font-size: 12px; line-height: 1.45; margin-top: 2px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .arch-row .rc { font-size: 11.5px; color: var(--text-3); white-space: nowrap; font-variant-numeric: tabular-nums; padding-top: 1px; }
    .arch-in { margin-left: 18px; border-left: 1px solid rgba(var(--ink), .1); padding-left: 4px; }
    .arch-k { font-family: var(--mono); font-size: 10.5px; color: var(--n-symbol); border: 1px solid color-mix(in srgb, var(--n-symbol) 40%, transparent); border-radius: 6px; padding: 0 5px; margin-top: 2px; flex: none; }
    .arch-dec { font-family: var(--mono); font-size: 11px; color: var(--text-3); }
    .arch-names { font-family: var(--mono); font-size: 11.5px; color: var(--text-3); overflow-wrap: anywhere; }
    .arch-more { border: 0; background: none; color: var(--text-3); font-size: 12.5px; padding: 6px 10px; cursor: pointer; }
    .arch-more:hover { color: var(--text); }
  `;
  document.head.appendChild(style);

  // ---------- reading the graph ----------
  const extra = (s) => (s && typeof s[5] === 'object' && s[5]) || {};
  const sizeOf = (s) => { const e = extra(s).e; return e ? e - s[2] + 1 : 0; };
  const fileIdOf = (id) => (id.startsWith('m:') ? 'f:' + id.slice(2) : id);
  const filesIn = (item) => G.files.filter((f) => SC.chain('f:' + f.p).includes(item));
  const short = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
  const editor = (p, line) => (SC.editorUrl ? SC.editorUrl(p, line) : null);

  /** A row that opens the code in the editor when the map can, and otherwise goes to the file's card. */
  function codeRow(p, line, inner, attrs = '') {
    const url = editor(p, line);
    if (url) return `<a class="arch-row" href="${hk(url)}" title="${h(`${p}:${line}`)}" ${attrs}>${inner}</a>`;
    return `<a class="arch-row" data-go="${hk('f:' + p)}" title="${h(`${p}:${line}`)}" ${attrs}>${inner}</a>`;
  }
  const sec = (title, body, count) => (body ? `<div class="sec"><h3>${h(title)}${count != null ? ` <span class="c">${count}</span>` : ''}</h3>${body}</div>` : '');

  /** A signature with its name in bold: "add_lead(self, phone) -> int". */
  function sigHtml(s, owner) {
    const x = extra(s);
    // a class built from many bases lists the first few here; its own card lists them all
    const g = s[1] === 'class' && x.b?.length > 3 ? `class ${s[0]}(${x.b.slice(0, 3).join(', ')}, +${x.b.length - 3} more)`
      : (x.g || (s[1] === 'class' ? `class ${s[0]}` : `${s[0]}()`)).replace(s[1] === 'method' ? /\((?:self|cls)(?:, |(?=\)))/ : /^$/, '(');
    const at = g.indexOf(s[0]);
    const named = at >= 0 ? `${h(g.slice(0, at))}<b>${h(s[0])}</b>${h(g.slice(at + s[0].length))}` : h(g);
    return `<div class="arch-sig">${owner ? `${h(owner)}.` : ''}${named}</div>`;
  }
  const kindTag = (s) => {
    const x = extra(s), d = x.d || [];
    const k = s[1] === 'class' ? 'class' : d.some((v) => /^(property|\w+\.setter|cached_property|functools\.cached_property)$/.test(v)) ? 'prop'
      : d.includes('staticmethod') ? 'static' : d.includes('classmethod') ? 'cls' : s[1] === 'method' ? 'def' : s[1] === 'function' ? 'fn' : s[1];
    return `<span class="arch-k">${h((x.a ? 'async ' : '') + k)}</span>`;
  };
  const decoHtml = (s) => {
    const d = (extra(s).d || []).filter((v) => !/^(property|staticmethod|classmethod)$/.test(v));
    return d.length ? `<div class="arch-dec">${d.map((v) => '@' + h(short(v, 60))).join(' ')}</div>` : '';
  };

  /** One symbol of the outline (and, for a class, its members under it). Private ones get data-private. */
  function outlineRows(p, s, owner) {
    const x = extra(s);
    const size = sizeOf(s);
    const inner = `${kindTag(s)}<span class="rt">${decoHtml(s)}${sigHtml(s)}${s[4] ? `<div class="rd">${h(s[4])}</div>` : ''}${x.b?.length ? `<div class="arch-names">from ${x.b.map(h).join(', ')}</div>` : ''}</span><span class="rc" style="text-align:right">L${s[2]}${size > 1 ? `<br>${plural(size, 'line')}` : ''}</span>`;
    let out = codeRow(p, s[2], inner, x.p ? 'data-private hidden' : '');
    const members = x.m || [];
    if (members.length) out += `<div class="arch-in">${members.map((m) => outlineRows(p, m, s[0])).join('')}</div>`;
    return out;
  }
  const countPrivate = (list) => list.reduce((n, s) => n + (extra(s).p ? 1 : 0) + countPrivate(extra(s).m || []), 0);
  const privateToggle = (n) => (n ? `<button class="arch-more" data-arch-private>Show ${plural(n, 'private name')}</button>` : '');
  const bindPrivate = (el) => el.querySelectorAll('[data-arch-private]').forEach((b) => b.addEventListener('click', () => {
    const show = b.dataset.shown !== '1';
    b.closest('.sec').querySelectorAll('[data-private]').forEach((r) => { r.hidden = !show; });
    b.dataset.shown = show ? '1' : '';
    b.textContent = show ? 'Hide private names' : `Show ${plural(+b.dataset.n || 0, 'private name')}`;
  }));

  // ---------- a file ----------
  function fileSections(fid) {
    const f = SC.files.get(fid.slice(2));
    if (!f) return '';
    const syms = f.s || [];
    const detailed = syms.some((s) => s.length > 5);
    let html = '';
    if (syms.length) {
      const nPrivate = countPrivate(syms);
      const body = `${detailed ? '' : '<p class="arch-note">Signatures, sizes and methods are read for Python files; this file shows its top-level names.</p>'}<div class="list">${syms.map((s) => outlineRows(f.p, s)).join('')}</div>${privateToggle(nPrivate).replace('data-arch-private', `data-arch-private data-n="${nPrivate}"`)}`;
      html += sec('Outline', body, syms.length + syms.reduce((n, s) => n + (extra(s).m || []).length, 0));
    }
    const imports = (l) => l.k === 'import';
    const outL = G.links.filter((l) => l.a === fid && imports(l)).sort((a, b) => (a.line || 1e9) - (b.line || 1e9));
    const inL = G.links.filter((l) => l.b === fid && imports(l)).sort((a, b) => b.w - a.w);
    const linkRow = (other, l, lineIn) => {
      const i = SC.info(other);
      const names = (l.names || []).join(', ');
      return `<a class="arch-row" data-go="${hk(other)}" title="${h(i.path || '')}"><span class="rt"><div class="rn" style="font-weight:500">${h(i.name)}</div>${names ? `<div class="arch-names">${h(short(names, 160))}</div>` : ''}<div class="rd" style="font-family:var(--mono);font-size:11.5px">${h(i.path || '')}</div></span><span class="rc">${l.line ? `${lineIn ? 'their ' : ''}L${l.line}` : ''}</span></a>`;
    };
    html += sec('Imports out', outL.length ? `<div class="list">${outL.map((l) => linkRow(l.b, l, false)).join('')}</div>` : '', outL.length || null);
    html += sec('Imported by', inL.length ? `<div class="list">${inL.slice(0, 40).map((l) => linkRow(l.a, l, true)).join('')}</div>${inL.length > 40 ? `<div class="more">+${inL.length - 40} more</div>` : ''}` : '', inL.length || null);
    return html;
  }

  // ---------- a symbol card (a top-level class or function) ----------
  function symbolSections(id) {
    const i = SC.info(id);
    if (!i.s) return '';
    const x = extra(i.s);
    let html = sec('Signature', `<div class="list">${codeRow(i.f.p, i.s[2], `${kindTag(i.s)}<span class="rt">${decoHtml(i.s)}${sigHtml(i.s)}</span><span class="rc">${sizeOf(i.s) > 1 ? plural(sizeOf(i.s), 'line') : ''}</span>`)}</div>`);
    if (x.b?.length) html += sec('Built from', `<div class="list">${x.b.map((b) => baseRow(b, i.f)).join('')}</div>`, x.b.length);
    const members = x.m || [];
    if (members.length) {
      const nPrivate = countPrivate(members);
      html += sec('Methods', `<div class="list">${members.map((m) => outlineRows(i.f.p, m, i.s[0])).join('')}</div>${privateToggle(nPrivate).replace('data-arch-private', `data-arch-private data-n="${nPrivate}"`)}`, members.length);
    }
    return html;
  }

  /** Where a base class is defined: a class of that name in a file this one imports it from, or any file. */
  function classIndex() {
    if (classIndex.map) return classIndex.map;
    const map = new Map();
    for (const f of G.files) (f.s || []).forEach((s) => { if (s[1] === 'class') { const l = map.get(s[0]) || []; l.push({ f, s }); map.set(s[0], l); } });
    return (classIndex.map = map);
  }
  function findBase(name, from) {
    const bare = name.replace(/\[.*$/, '').split('.').pop();
    const all = classIndex().get(bare) || [];
    const imported = new Set(G.links.filter((l) => l.a === 'f:' + from.p && (l.names || []).includes(bare)).map((l) => l.b.slice(2)));
    return all.find((c) => imported.has(c.f.p)) || all.find((c) => c.f.p === from.p) || (all.length === 1 ? all[0] : null);
  }
  const ownMethods = (s) => (extra(s).m || []).filter((m) => m[1] === 'method');
  /** The methods a class gets from the bases the map has, and theirs (at most four levels up). */
  function inherited(s, f, depth = 0, seen = new Set([s])) {
    if (depth > 3) return [];
    const out = [];
    for (const b of extra(s).b || []) {
      const hit = findBase(b, f);
      if (!hit || seen.has(hit.s)) continue; // a base two mixins share counts once
      seen.add(hit.s);
      out.push(...ownMethods(hit.s), ...inherited(hit.s, hit.f, depth + 1, seen));
    }
    return out;
  }
  /** How many methods a class has, its own and inherited ones, each name once (an override is one method). */
  const methodCount = (s, f) => new Set([...ownMethods(s), ...inherited(s, f)].map((m) => m[0])).size;
  function baseRow(name, from) {
    const hit = findBase(name, from);
    if (!hit) return `<div class="arch-row"><span class="rt"><div class="arch-sig">${h(name)}</div></span><span class="rc">outside the map</span></div>`;
    const members = (extra(hit.s).m || []).filter((m) => m[1] === 'method');
    return codeRow(hit.f.p, hit.s[2], `<span class="arch-k">class</span><span class="rt"><div class="arch-sig"><b>${h(name)}</b></div>${hit.s[4] ? `<div class="rd">${h(hit.s[4])}</div>` : ''}<div class="arch-names">${h(hit.f.p)}</div>${members.some((m) => !extra(m).p) ? `<div class="arch-sig" style="font-size:11.5px;color:var(--text-2);margin-top:3px">${members.filter((m) => !extra(m).p).map((m) => h(m[0])).join(', ')}</div>` : ''}</span><span class="rc">${plural(members.length, 'method')}</span>`);
  }

  // ---------- a part: module, subsystem or folder ----------
  function partSections(item) {
    const inside = filesIn(item);
    if (!inside.length) return '';
    const insideSet = new Set(inside.map((f) => 'f:' + f.p));
    let html = '';

    // what's inside, and how those pieces use each other
    const kids = SC.children(item).filter((k) => !k.startsWith('s:') && !k.startsWith('r:'));
    if (kids.length >= 2) {
      const ownerOf = new Map();
      for (const f of inside) { const ch = SC.chain('f:' + f.p); const k = kids.find((x) => ch.includes(x)); if (k) ownerOf.set('f:' + f.p, k); }
      const size = new Map(kids.map((k) => [k, 0]));
      for (const f of inside) { const k = ownerOf.get('f:' + f.p); if (k) size.set(k, size.get(k) + (f.loc || 0)); }
      const shown = kids.slice().sort((a, b) => size.get(b) - size.get(a)).slice(0, MAX_DIAGRAM);
      const shownSet = new Set(shown);
      const pairs = new Map();
      for (const l of G.links) {
        if (!insideSet.has(l.a) || !insideSet.has(l.b)) continue;
        const a = ownerOf.get(l.a), b = ownerOf.get(l.b);
        if (!a || !b || a === b || !shownSet.has(a) || !shownSet.has(b)) continue;
        const key = a + '\u0000' + b;
        const cur = pairs.get(key) || { a, b, w: 0, kinds: new Set() };
        cur.w += l.w || 1; cur.kinds.add(l.k); pairs.set(key, cur);
      }
      diagramData = { item, nodes: shown.map((k) => ({ id: k, name: SC.info(k).name, loc: size.get(k) })), edges: [...pairs.values()] };
      html += sec('How it fits together', `<p class="arch-note">${plural(shown.length, 'piece')}${kids.length > shown.length ? ` (the ${shown.length} biggest of ${kids.length})` : ''}, with ${plural(pairs.size, 'link')} between them. An arrow points to what is used. Click a piece to see it, double-click to open it.</p><div class="arch-diagram" data-arch-diagram></div>`);
    } else diagramData = null;

    // entry points: what code outside the part imports from it, and its endpoints
    const used = new Map(); // "path#name" -> { f, s, i, from:Set }
    for (const l of G.links) {
      if (l.k !== 'import' || !insideSet.has(l.b) || insideSet.has(l.a)) continue;
      const f = SC.files.get(l.b.slice(2));
      for (const nm of l.names || []) {
        const i = (f.s || []).findIndex((s) => s[0] === nm || (nm === 'default' && s[3]));
        if (i < 0) continue;
        const key = f.p + '#' + i;
        const cur = used.get(key) || { f, s: f.s[i], i, from: new Set() };
        cur.from.add(l.a); used.set(key, cur);
      }
    }
    const entries = [...used.values()].sort((a, b) => b.from.size - a.from.size);
    const eps = SC.routes.map((r, i) => [r, i]).filter(([r]) => insideSet.has('f:' + r.f));
    const entryRows = [
      ...entries.slice(0, 15).map((e) => codeRow(e.f.p, e.s[2], `${kindTag(e.s)}<span class="rt">${sigHtml(e.s)}<div class="arch-names">${h(e.f.p)}</div></span><span class="rc">${plural(e.from.size, 'file')}</span>`)),
      ...eps.slice(0, 10).map(([r, i]) => `<a class="arch-row" data-go="r:${i}"><span class="arch-k">${h(r.m)}</span><span class="rt"><div class="arch-sig">${h(r.p)}</div><div class="rd">${h(r.name)}${r.h ? ` · ${h(r.h)}()` : ''}</div></span></a>`),
    ];
    html += sec('Entry points', entryRows.length ? `<p class="arch-note">What code outside uses: names imported from here, by how many files${eps.length ? ', and its endpoints' : ''}.</p><div class="list">${entryRows.join('')}</div>${entries.length > 15 || eps.length > 10 ? `<div class="more">+${Math.max(0, entries.length - 15) + Math.max(0, eps.length - 10)} more</div>` : ''}` : '', entries.length + eps.length || null);

    // main classes, by how much they hold
    const classes = [];
    for (const f of inside) for (const s of f.s || []) if (s[1] === 'class') {
      const own = ownMethods(s).length;
      classes.push({ f, s, own, methods: methodCount(s, f), size: sizeOf(s) });
    }
    classes.sort((a, b) => b.methods - a.methods || b.size - a.size);
    html += sec('Main classes', classes.length ? `<div class="list">${classes.slice(0, 10).map((c) => {
      const x = extra(c.s);
      return codeRow(c.f.p, c.s[2], `<span class="arch-k">class</span><span class="rt"><div class="arch-sig"><b>${h(c.s[0])}</b>${x.b?.length ? h(`(${x.b.length > 3 ? `${x.b.slice(0, 3).join(', ')}, +${x.b.length - 3} more` : x.b.join(', ')})`) : ''}</div>${c.s[4] ? `<div class="rd">${h(c.s[4])}</div>` : ''}<div class="arch-names">${h(c.f.p)}</div></span><span class="rc" style="text-align:right">${[c.methods ? `${plural(c.methods, 'method')}${c.methods > c.own ? ` (${c.own} own)` : ''}` : '', c.size > 1 ? `${fmt(c.size)} lines` : ''].filter(Boolean).join('<br>')}</span>`);
    }).join('')}</div>${classes.length > 10 ? `<div class="more">+${classes.length - 10} more</div>` : ''}` : '', classes.length || null);

    // biggest functions and methods (only where the scan read where they end)
    const fns = [];
    for (const f of inside) for (const s of f.s || []) {
      if (s[1] === 'function' && sizeOf(s)) fns.push({ f, s, owner: null });
      for (const m of extra(s).m || []) if (m[1] === 'method' && sizeOf(m)) fns.push({ f, s: m, owner: s[0] });
    }
    fns.sort((a, b) => sizeOf(b.s) - sizeOf(a.s));
    html += sec('Biggest functions', fns.length ? `<div class="list">${fns.slice(0, 8).map((x) => codeRow(x.f.p, x.s[2], `${kindTag(x.s)}<span class="rt"><div class="arch-sig">${x.owner ? `${h(x.owner)}.` : ''}<b>${h(x.s[0])}</b></div><div class="arch-names">${h(x.f.p)}:${x.s[2]}</div></span><span class="rc">${plural(sizeOf(x.s), 'line')}</span>`)).join('')}</div>` : '');
    return html;
  }

  // ---------- the diagram (laid out by the map's own layout engine) ----------
  let diagramData = null;
  const textWidth = (s, px) => Math.ceil(s.length * px * 0.58);
  function drawDiagram(el, data) {
    const box = el.querySelector('[data-arch-diagram]');
    if (!box || !data) return;
    const label = (n) => short(n.name, 26);
    const graph = {
      id: 'root',
      layoutOptions: { 'elk.algorithm': 'layered', 'elk.direction': 'RIGHT', 'elk.spacing.nodeNode': '14', 'elk.layered.spacing.nodeNodeBetweenLayers': '30', 'elk.edgeRouting': 'POLYLINE', 'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX' },
      children: data.nodes.map((n) => ({ id: n.id, width: Math.max(64, Math.min(190, Math.max(textWidth(label(n), 11.5), textWidth(fmt(n.loc) + ' lines', 10)) + 22)), height: 38 })),
      edges: data.edges.map((e, i) => ({ id: 'e' + i, sources: [e.a], targets: [e.b] })),
    };
    const fallback = () => {
      box.innerHTML = data.edges.length ? `<div class="list">${data.edges.sort((a, b) => b.w - a.w).slice(0, 30).map((e) => `<div class="arch-row"><span class="rt"><div class="arch-names">${h(SC.info(e.a).name)} → ${h(SC.info(e.b).name)}</div></span><span class="rc">${e.w}</span></div>`).join('')}</div>` : '';
    };
    if (typeof ELK !== 'function') return fallback();
    new ELK().layout(graph).then((g) => {
      if (!box.isConnected) return;
      const maxW = Math.max(1, ...data.edges.map((e) => e.w));
      const byId = new Map(data.nodes.map((n) => [n.id, n]));
      const edges = (g.edges || []).map((e, i) => {
        const sct = e.sections && e.sections[0];
        if (!sct) return '';
        const pts = [sct.startPoint, ...(sct.bendPoints || []), sct.endPoint];
        const d = pts.map((p, k) => `${k ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
        const w = 0.9 + 2.2 * Math.sqrt(data.edges[i].w / maxW);
        return `<path class="ae" d="${d}" stroke-width="${w.toFixed(2)}" marker-end="url(#arch-arrow)"><title>${h(`${SC.info(data.edges[i].a).name} uses ${SC.info(data.edges[i].b).name} (${data.edges[i].w})`)}</title></path>`;
      }).join('');
      const nodes = (g.children || []).map((c) => {
        const n = byId.get(c.id), i = SC.info(c.id);
        return `<g class="an" data-arch-go="${hk(c.id)}" style="--c:${h(SC.colorOf(i))}" transform="translate(${c.x},${c.y})"><title>${h(`${i.name}${i.path ? ` · ${i.path}` : ''} · ${fmt(n.loc)} lines`)}</title><rect width="${c.width}" height="${c.height}" rx="9"/><text x="11" y="16">${h(label(n))}</text><text class="sub" x="11" y="29">${h(fmt(n.loc))} lines</text></g>`;
      }).join('');
      const W = Math.ceil(g.width || 0) + 8, H = Math.ceil(g.height || 0) + 8;
      const svg = `<svg viewBox="-4 -4 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${h(`How ${SC.info(data.item).name} fits together`)}"><defs><marker id="arch-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z"/></marker></defs>${edges}${nodes}</svg>`;
      const wire = (root, after) => root.querySelectorAll('[data-arch-go]').forEach((n) => {
        n.addEventListener('click', () => { after?.(); SC.reveal(n.dataset.archGo); });
        n.addEventListener('dblclick', () => { after?.(); SC.open(n.dataset.archGo); });
      });
      // in the panel the diagram is shrunk to fit its width, so its whole shape shows at once; when that makes
      // it small to read, a larger view opens it at full size in a window of its own
      const room = Math.max(120, box.clientWidth - 12);
      const scale = Math.min(1, room / W);
      box.innerHTML = svg.replace(`width="${W}" height="${H}"`, `width="${Math.round(W * scale)}" height="${Math.round(H * scale)}"`);
      wire(box);
      if (scale < 0.85) {
        const more = document.createElement('button');
        more.className = 'arch-more';
        more.textContent = 'Larger view';
        more.addEventListener('click', () => {
          const m = SC.modal({ title: `How ${SC.info(data.item).name} fits together`, html: `<div class="arch-diagram arch-big">${svg}</div>` });
          wire(m.el, m.close);
        });
        box.after(more);
      }
    }).catch(fallback);
  }

  // ---------- the panel ----------
  SC.addPanelSection('item', (id) => {
    if (!SC.technical() || typeof id !== 'string') return '';
    const i = SC.info(id);
    let body = '';
    diagramData = null;
    if (i.type === 'file' || i.type === 'module') body = fileSections(fileIdOf(id));
    else if (i.type === 'symbol') body = symbolSections(id);
    else if ((i.type === 'node' && i.kind !== 'external') || i.type === 'dir') body = partSections(id);
    if (!body) return '';
    const data = diagramData;
    return {
      top: true,
      html: `<div class="sec arch-head"><h3>Architecture</h3></div>${body}`,
      bind: (el) => { bindPrivate(el); drawDiagram(el, data); },
    };
  });
})();
