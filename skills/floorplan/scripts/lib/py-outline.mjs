// Python outline: for each def and class, where it ends, its signature, base classes, decorators and whether
// it is private, with a class's own methods (and the classes nested in it) under it. Read from logical lines,
// with brackets, strings and backslash continuations joined, so a signature over several lines, or a
// docstring that happens to hold "def", doesn't confuse it. Regex and bracket counting only, like the rest
// of the scanner: no Python is run and nothing is installed.

const MAX_SIG = 240;
const MAX_DECORATOR = 80;

/**
 * Logical lines: { line, end, indent, text }, 1-based first and last physical line. Comments are dropped;
 * strings stay in the text (a signature's default values need them). Blank lines are left out.
 */
export function pyLogicalLines(src) {
  const out = [];
  let i = 0, line = 1;
  const n = src.length;
  while (i < n) {
    // start of a logical line: measure the indent
    let indent = 0;
    while (i < n && (src[i] === ' ' || src[i] === '\t' || src[i] === '\f')) { indent = src[i] === '\t' ? indent + 8 - (indent % 8) : src[i] === ' ' ? indent + 1 : 0; i++; }
    const start = line;
    let text = '', depth = 0, endLine = line;
    for (; i < n; i++) {
      const c = src[i];
      if (c === '\r') continue;
      if (c === '\n') {
        line++;
        if (depth > 0) { text += ' '; continue; }
        i++;
        break;
      }
      if (c === '\\' && (src[i + 1] === '\n' || (src[i + 1] === '\r' && src[i + 2] === '\n'))) { text += ' '; i += src[i + 1] === '\r' ? 2 : 1; line++; continue; }
      if (c === '#') { while (i + 1 < n && src[i + 1] !== '\n') i++; continue; }
      if (c === '"' || c === "'") {
        const triple = src.startsWith(c.repeat(3), i);
        const q = triple ? c.repeat(3) : c;
        let j = i + q.length, closed = false;
        for (; j < n; j++) {
          if (src[j] === '\\') { if (src[j + 1] === '\n') line++; j++; continue; }
          if (src[j] === '\n') { if (!triple) break; line++; continue; }
          if (src.startsWith(q, j)) { j += q.length; closed = true; break; }
        }
        // j is just past the closing quote, or at the end of an unclosed one-line string's line
        text += src.slice(i, Math.min(j, n));
        endLine = line;
        i = Math.min(j, n) - 1;
        if (!closed && !triple && src[j] === '\n') i = j - 1;
        continue;
      }
      if (c === '(' || c === '[' || c === '{') depth++;
      else if ((c === ')' || c === ']' || c === '}') && depth > 0) depth--;
      text += c;
      if (c !== ' ' && c !== '\t') endLine = line;
    }
    const t = text.trim();
    if (t) out.push({ line: start, end: endLine, indent, text: t });
  }
  return out;
}

/** Splits s at commas outside brackets and strings. */
export function splitTop(s) {
  const parts = [];
  let depth = 0, q = null, cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { cur += c; if (c === '\\') { cur += s[++i] ?? ''; continue; } if (c === q) q = null; continue; }
    if (c === '"' || c === "'") { q = c; cur += c; continue; }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    if (c === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

/** The index just after the bracket that closes the one at s[open], or -1. */
function closeAt(s, open) {
  let depth = 0, q = null;
  for (let i = open; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '\\') { i++; continue; } if (s.startsWith(q, i)) { i += q.length - 1; q = null; } continue; }
    if (c === '"' || c === "'") { q = s.startsWith(c.repeat(3), i) ? c.repeat(3) : c; i += q.length - 1; continue; }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c) && --depth === 0) return i + 1;
  }
  return -1;
}

const tidy = (s) => s.replace(/\s+/g, ' ').replace(/([([{]) /g, '$1').replace(/ ([)\]}])/g, '$1').replace(/,\s*([)\]}])/g, '$1').trim();
const cap = (s, max) => (s.length > max ? s.slice(0, max - 1) + '…' : s);
const isPrivate = (name) => name.startsWith('_') && !/^__\w+__$/.test(name);

/** The head of a def or class: { name, kind, sig, bases?, async? }, or null. */
function parseHead(text) {
  const m = /^(async\s+)?(def|class)\s+([A-Za-z_]\w*)\s*/.exec(text);
  if (!m) return null;
  const [, isAsync, word, name] = m;
  let p = m[0].length;
  let typeParams = '';
  if (text[p] === '[') { const e = closeAt(text, p); if (e < 0) return null; typeParams = text.slice(p, e); p = e; while (text[p] === ' ') p++; }
  let args = '';
  if (text[p] === '(') { const e = closeAt(text, p); if (e < 0) return null; args = text.slice(p + 1, e - 1); p = e; }
  const entry = { name, kind: word === 'def' ? 'function' : 'class' };
  if (word === 'def') {
    const ret = /^\s*->\s*([\s\S]*?)\s*:/.exec(text.slice(p))?.[1];
    entry.sig = cap(tidy(`${name}${typeParams}(${args})${ret ? ` -> ${ret}` : ''}`), MAX_SIG);
    if (isAsync) entry.async = true;
  } else {
    const parts = args ? splitTop(args) : [];
    const bases = parts.filter((a) => !/^\*{0,2}[A-Za-z_]\w*\s*=(?!=)/.test(a) && !a.startsWith('**')).map((a) => cap(tidy(a), MAX_DECORATOR));
    entry.sig = cap(tidy(`class ${name}${typeParams}${args ? `(${args})` : ''}`), MAX_SIG);
    if (bases.length) entry.bases = bases;
  }
  return entry;
}

/**
 * The outline of a Python file: top-level defs and classes in order, each
 * { name, kind: 'function' | 'class' | 'method', line, end, sig, bases?, decorators?, async?, private?, members? }.
 * A class's members are its methods and nested classes, with the same facts. Functions defined inside
 * functions are left out (they are part of the body, not the file's shape).
 */
export function pyOutline(src) {
  const top = [];
  const stack = []; // { indent, entry (null when not recorded) }
  let pending = null; // decorators waiting for the def or class they belong to: { indent, list }
  let lastEnd = 0;
  const closeTo = (indent) => {
    while (stack.length && stack[stack.length - 1].indent >= indent) { const b = stack.pop(); if (b.entry) b.entry.end = lastEnd; }
  };
  for (const L of pyLogicalLines(src)) {
    closeTo(L.indent);
    if (L.text.startsWith('@')) {
      if (!pending || pending.indent !== L.indent) pending = { indent: L.indent, list: [] };
      pending.list.push(cap(tidy(L.text.slice(1)), MAX_DECORATOR));
      lastEnd = L.end;
      continue;
    }
    const head = /^(?:async\s+)?(?:def|class)\s/.test(L.text) ? parseHead(L.text) : null;
    if (head) {
      const parent = stack[stack.length - 1];
      const recorded = !parent || (parent.entry && parent.entry.kind === 'class');
      if (recorded) {
        const entry = { ...head, line: L.line, end: L.end };
        if (parent && entry.kind === 'function') entry.kind = 'method';
        if (pending && pending.indent === L.indent && pending.list.length) entry.decorators = pending.list;
        if (isPrivate(entry.name)) entry.private = true;
        if (parent) (parent.entry.members ||= []).push(entry);
        else top.push(entry);
        stack.push({ indent: L.indent, entry });
      } else stack.push({ indent: L.indent, entry: null });
    }
    pending = null;
    lastEnd = L.end;
  }
  closeTo(-1);
  return top;
}
