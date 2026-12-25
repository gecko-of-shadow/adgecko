// A small CSS cascade for the extension's own pages: which value wins for an
// element, by specificity and order. For tests of the look that a check of the
// source text would miss, such as two rules that fight over one button.
//
// Knows: type, id, class and attribute selectors, :root, :not(...), the states a
// test names (hover, disabled, checked, focus-visible, ...), descendants,
// children (>) and siblings (+, ~), @media by a list of the conditions that hold.
// A selector with anything else never matches; unknown() lists those.
export function element(tag, { id = "", cls = "", attrs = {}, states = [], parent = null, before = [] } = {}) {
  return { tag, id, classes: cls.split(/\s+/).filter(Boolean), attrs, states, parent, before };
}

function splitTop(text, separator) {
  const out = [];
  let depth = 0, from = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "(" || text[i] === "[") depth++;
    else if (text[i] === ")" || text[i] === "]") depth--;
    else if (!depth && text[i] === separator) { out.push(text.slice(from, i)); from = i + 1; }
  }
  out.push(text.slice(from));
  return out.map((s) => s.trim()).filter(Boolean);
}

// CSS text -> [{ media: [conditions], selector, decls }] in source order.
function rulesOf(css) {
  const out = [];
  const read = (text, media) => {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf("{", i);
      if (open < 0) return;
      let depth = 1, end = open + 1;
      while (depth && end < text.length) { if (text[end] === "{") depth++; else if (text[end] === "}") depth--; end++; }
      const head = text.slice(i, open).trim(), body = text.slice(open + 1, end - 1);
      if (head.startsWith("@media")) read(body, media.concat(head.slice(6).trim()));
      else if (!head.startsWith("@")) {
        const decls = splitTop(body, ";").map((d) => { const c = d.indexOf(":"); return [d.slice(0, c).trim(), d.slice(c + 1).trim()]; });
        for (const selector of splitTop(head, ",")) out.push({ media, selector, decls });
      }
      i = end;
    }
  };
  read(css.replace(/\/\*[\s\S]*?\*\//g, ""), []);
  return out;
}

const PART = /^(?:([a-z][\w-]*|\*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:([~^$*|]?=)"?([^"\]]*)"?)?\]|:not\(([^()]*(?:\([^()]*\)[^()]*)*)\)|:([\w-]+))/;
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

// One compound selector ("button.a:hover") -> [{ fits(el), weight }], or null.
const parsed = new Map();
function parts(text) {
  if (parsed.has(text)) return parsed.get(text);
  let list = [];
  let rest = text;
  while (rest && list) {
    const m = PART.exec(rest);
    if (!m) { list = null; break; }
    const [, tag, id, cls, attr, op, value, not, state] = m;
    if (tag) list.push({ fits: (el) => tag === "*" || tag === el.tag, weight: [0, 0, tag === "*" ? 0 : 1] });
    else if (id) list.push({ fits: (el) => id === el.id, weight: [1, 0, 0] });
    else if (cls) list.push({ fits: (el) => el.classes.includes(cls), weight: [0, 1, 0] });
    else if (attr) list.push({ fits: (el) => attr in el.attrs && (!op || (op === "=" && el.attrs[attr] === value)), weight: [0, 1, 0] });
    else if (not !== undefined) {
      const inner = splitTop(not, ",").map(parts);
      if (inner.some((i) => !i)) { list = null; break; }
      const heaviest = inner.map(weigh).sort(compare).pop();
      list.push({ fits: (el) => !inner.some((i) => i.every((q) => q.fits(el))), weight: heaviest });
    } else list.push({ fits: (el) => (state === "root" ? !el.parent : el.states.includes(state)), weight: [0, 1, 0] });
    rest = rest.slice(m[0].length);
  }
  parsed.set(text, list);
  return list;
}
function weigh(list) { return list.reduce((sum, q) => sum.map((n, i) => n + q.weight[i]), [0, 0, 0]); }
// The specificity of a compound selector that fits the element, else null.
function compound(text, el, unknown) {
  const list = parts(text);
  if (!list) { unknown.add(text); return null; }
  return list.every((q) => q.fits(el)) ? weigh(list) : null;
}

function matches(selector, el, unknown) {
  const chain = selector.replace(/\s*([>+~])\s*(?![^[(]*[\])])/g, " $1 ").trim().split(/\s+(?![^[(]*[\])])/);
  const walk = (i, at) => {
    const spec = at && compound(chain[i], at, unknown);
    if (!spec) return null;
    if (i === 0) return spec;
    const joined = /^[>+~]$/.test(chain[i - 1]);
    const next = i - (joined ? 2 : 1);
    const how = joined ? chain[i - 1] : " ";
    const places = how === ">" ? [at.parent] : how === "+" ? at.before.slice(-1) : how === "~" ? at.before : ancestors(at);
    for (const p of places) { const s = p && walk(next, p); if (s) return s.map((n, k) => n + spec[k]); }
    return null;
  };
  return walk(chain.length - 1, el);
}
function ancestors(el) { const out = []; for (let p = el.parent; p; p = p.parent) out.push(p); return out; }

export function sheet(...css) {
  const rules = css.flatMap(rulesOf);
  const unknown = new Set();
  // The winning declarations of one element, without inheritance.
  function own(el, media = []) {
    const won = {};
    for (const [order, r] of rules.entries()) {
      if (!r.media.every((m) => media.includes(m))) continue;
      const spec = matches(r.selector, el, unknown);
      if (!spec) continue;
      for (const [name, raw] of r.decls) {
        const important = /!important$/.test(raw);
        const rank = [important ? 1 : 0, ...spec, order];
        const old = won[name];
        if (!old || rank.reduce((d, n, i) => d || n - old.rank[i], 0) >= 0) won[name] = { value: raw.replace(/\s*!important$/, ""), rank };
      }
    }
    return Object.fromEntries(Object.entries(won).map(([k, v]) => [k, v.value]));
  }
  // One property with inheritance (colour, custom properties) and var() filled in.
  function value(el, name, media = []) {
    const inherited = name.startsWith("--") || name === "color";
    for (let at = el; at; at = inherited ? at.parent : null) {
      const v = own(at, media)[name];
      if (v !== undefined && v !== "inherit") return v.replace(/var\((--[\w-]+)(?:,\s*([^()]*))?\)/g, (_, k, alt) => value(el, k, media) ?? alt ?? "");
    }
    return undefined;
  }
  return { own, value, unknown: () => [...unknown] };
}
