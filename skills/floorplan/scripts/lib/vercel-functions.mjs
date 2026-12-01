// Vercel Functions outside Next.js: every JavaScript or TypeScript file in a project's api/ folder is a function of
// its own, answering at its path: api/orders.js at /api/orders, api/orders/index.ts at /api/orders too, and
// api/orders/[id].ts at /api/orders/[id], where [id] is a parameter as in Next.js. Files and folders starting with _
// (api/_lib/) hold code the functions share, not functions.
//
// Only an api/ folder at the top of a project counts: beside its package.json or vercel.json, or at the top of the
// repo, and not a Next.js app's (no next.config beside it). A file there is a function when the project has a
// vercel.json, or when the file itself exports a handler: a default export taking (req, res), or GET, POST…
// exports (Vercel's web signature). A file the project's own code imports is a module, not a function, and a file
// another framework's endpoints already sit in (an Express app answering under api/) keeps those.
//
// A function answers every method unless its code compares req.method with a method's name
// (`if (req.method !== 'POST') return res.status(405)…`, a switch on it, or ['GET', 'HEAD'].includes(req.method)):
// then it answers those, one endpoint each. Named GET, POST… exports answer their own method.
import { blankBlockComments } from './common.mjs';

const CODE = /\.(?:js|mjs|cjs|ts|mts|cts)$/;
const METHODS = 'GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS';
const TEST = /(^|\/)(tests?|__tests__|__mocks__|spec|specs|e2e|fixtures?|mocks?)\/|\.(test|spec)\.[a-z]+$/i;
const NEXT_CONFIG = /^next\.config\.(?:js|mjs|cjs|ts|mts)$/;
const NAME = String.raw`[A-Za-z_$][\w$]{0,60}`;
const TYPE = String.raw`(?:\s*:\s*[\w$.<>\[\]|, ]{1,80}?)?`;
// (req, res), with TypeScript types if any: (req: VercelRequest, res: VercelResponse)
const PARAMS = String.raw`\(\s*(${NAME})${TYPE}\s*,\s*${NAME}${TYPE}\s*\)`;
const EXPORT = String.raw`^[ \t]*(?:export\s+default|module\.exports\s*=)\s*`;
const DIRECT = new RegExp(String.raw`${EXPORT}(?:async\s+)?(?:function\b\s*(${NAME})?\s*${PARAMS}|${PARAMS}\s*=>)`, 'm');
const BY_NAME = new RegExp(String.raw`${EXPORT}(${NAME})\s*;?[ \t]*$`, 'm');
const FETCH_OBJECT = /^[ \t]*export\s+default\s*\{[^}]{0,300}?\bfetch\b/m;
const NAMED = new RegExp(String.raw`^[ \t]*export\s+(?:async\s+)?(?:function\s+|const\s+)(${METHODS})\b`, 'gm');
const ANY_EXPORT = new RegExp(EXPORT, 'm');
const esc = (s) => s.replace(/\$/g, '\\$');
const lineAt = (src, i) => src.slice(0, i).split('\n').length;

/** The text with comments blanked, so a commented-out check or export doesn't count (offsets and lines kept). */
function code(src) {
  return blankBlockComments(src).replace(/^[ \t]*\/\/[^\n]*/gm, (c) => ' '.repeat(c.length));
}

/** The handler a function file exports: { line, name, req, methods } (methods only for named GET, POST… exports), or null. */
function vercelHandler(src) {
  const c = code(src);
  const named = [...c.matchAll(NAMED)];
  if (named.length) return { line: lineAt(c, named[0].index), name: null, req: 'request|req', methods: [...new Set(named.map((m) => m[1]))] };
  const d = DIRECT.exec(c);
  if (d) return { line: lineAt(c, d.index), name: d[1] || null, req: esc(d[2] || d[3]) };
  const b = BY_NAME.exec(c);
  if (b) {
    const n = esc(b[1]);
    const def = new RegExp(String.raw`(?:^|[^\w$.])(?:(?:async\s+)?function\s+${n}\s*${PARAMS}|(?:const|let|var)\s+${n}${TYPE}\s*=\s*(?:async\s+)?(?:function\b\s*(?:${NAME})?\s*)?${PARAMS})`, 'm').exec(c);
    if (def) return { line: lineAt(c, def.index + (/^[^\w$]/.test(def[0]) ? 1 : 0)), name: b[1], req: esc(def[1] || def[2]) };
  }
  const f = FETCH_OBJECT.exec(c);
  if (f) return { line: lineAt(c, f.index), name: null, req: 'request|req' };
  return null;
}

/** The text of the { … } block that starts at `from` (just after its "{"), at most `cap` characters. */
function block(c, from, cap = 20000) {
  let depth = 1;
  const end = Math.min(c.length, from + cap);
  for (let i = from; i < end; i++) {
    if (c[i] === '{') depth++;
    else if (c[i] === '}' && --depth === 0) return c.slice(from, i);
  }
  return c.slice(from, end);
}

/** The methods a handler compares its request's method with: `req.method !== 'POST'`, `case 'GET':`, `[…].includes(req.method)`. */
export function checkedMethods(src, req = 'req|request') {
  const c = code(src);
  const m = String.raw`(?<![\w$.])(?:${req})\.method(?:\.toUpperCase\(\))?`;
  const found = new Set();
  const cmp = new RegExp(String.raw`${m}\s*[!=]==?\s*(['"\x60])(${METHODS})\1|(['"\x60])(${METHODS})\3\s*[!=]==?\s*${m}`, 'gi');
  for (const x of c.matchAll(cmp)) found.add((x[2] || x[4]).toUpperCase());
  const quoted = new RegExp(String.raw`(['"\x60])(${METHODS})\1`, 'gi');
  for (const x of c.matchAll(new RegExp(String.raw`\[([^\]\n]{0,200})\]\s*\.includes\(\s*${m}\s*\)`, 'g'))) for (const y of x[1].matchAll(quoted)) found.add(y[2].toUpperCase());
  for (const x of c.matchAll(new RegExp(String.raw`switch\s*\(\s*${m}\s*\)\s*\{`, 'g'))) {
    for (const y of block(c, x.index + x[0].length).matchAll(new RegExp(String.raw`\bcase\s*(['"\x60])(${METHODS})\1\s*:`, 'gi'))) found.add(y[2].toUpperCase());
  }
  // a function that only answers a preflight (OPTIONS) or HEAD on its own still answers everything else
  return [...found].some((x) => x !== 'OPTIONS' && x !== 'HEAD') ? [...found] : [];
}

/** The address a file in an api/ folder answers at, or null for a file or folder starting with _ or a dot. */
function addressOf(rest) {
  const segs = rest.replace(CODE, '').split('/');
  if (segs.some((s) => s.startsWith('_') || s.startsWith('.'))) return null;
  if (segs[segs.length - 1] === 'index') segs.pop();
  return '/api' + (segs.length ? '/' + segs.join('/') : '');
}

/**
 * Puts each Vercel Function's endpoints on the map.
 * @param files   scan files ({ path, repo?, tooLarge? })
 * @param routes  the scan's routes ({ file, method, path, line }), added to
 * @param read    (path) => file text, '' when it can't be read
 * @param imports the scan's import edges ({ from, to }): a file the project's own code imports isn't a function
 * @returns { functions: [{ path, file, routes }] }
 */
export function vercelFunctionRoutes(files, routes, read, { imports = [] } = {}) {
  const paths = new Set(files.map((f) => f.path));
  const nextApp = new Set(files.filter((f) => NEXT_CONFIG.test(f.path.split('/').pop())).map((f) => f.path.split('/').slice(0, -1).join('/')));
  const imported = new Set(imports.filter((e) => !TEST.test(e.from)).map((e) => e.to));
  const withRoutes = new Set(routes.map((r) => r.file));
  const under = (dir, name) => paths.has(dir ? `${dir}/${name}` : name);
  const functions = [];
  for (const f of files) {
    if (f.tooLarge || !CODE.test(f.path) || /\.d\.[cm]?ts$/.test(f.path) || withRoutes.has(f.path) || imported.has(f.path)) continue;
    const segs = f.path.split('/');
    const repoRoot = f.repo && f.repo !== '.' ? f.repo : '';
    // the first api/ folder that sits at the top of a project
    let dir = null, rest = null;
    for (let i = 0; i < segs.length - 1 && dir === null; i++) {
      if (segs[i] !== 'api') continue;
      const d = segs.slice(0, i).join('/');
      if (d === '' || d === repoRoot || under(d, 'package.json') || under(d, 'vercel.json')) { dir = d; rest = segs.slice(i + 1).join('/'); }
    }
    if (dir === null || nextApp.has(dir)) continue;
    const address = addressOf(rest);
    if (!address) continue;
    const src = read(f.path) || '';
    const handler = vercelHandler(src);
    if (!handler && !under(dir, 'vercel.json')) continue;
    const methods = handler?.methods || checkedMethods(src, handler?.req);
    const exported = handler ? null : ANY_EXPORT.exec(code(src));
    const line = handler?.line || (exported ? lineAt(src, exported.index) : 1);
    for (const method of methods.length ? methods : ['ANY']) routes.push({ file: f.path, method, path: address, line, handler: handler?.name || null, framework: 'vercel' });
    functions.push({ path: address, file: f.path, routes: methods.length || 1 });
  }
  return { functions };
}
