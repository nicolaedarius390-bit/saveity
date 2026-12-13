// Mustache, cât folosesc template-urile din data/templates: {{camp}}, {{a.b}}, secțiuni {{#x}}…{{/x}}, inversate {{^x}}…{{/x}}.
// Fără dependență: un câmp lipsă nu dispare în tăcere, ci trece prin `missing` (în cereri devine linia de completat de mână).

type Node =
  | { t: "text"; s: string }
  | { t: "var"; name: string }
  | { t: "section"; name: string; inverted: boolean; children: Node[] };

const TAG = /\{\{\s*([#^/!]?)\s*([^}]*?)\s*\}\}/g;

export function parse(tpl: string): Node[] {
  const root: Node[] = [];
  const stack: { name: string; children: Node[] }[] = [{ name: "", children: root }];
  let last = 0;
  for (const m of tpl.matchAll(TAG)) {
    const top = stack[stack.length - 1];
    if (m.index! > last) top.children.push({ t: "text", s: tpl.slice(last, m.index) });
    last = m.index! + m[0].length;
    const [, sigil, name] = m;
    if (sigil === "!") continue;
    if (sigil === "#" || sigil === "^") {
      const node: Node = { t: "section", name, inverted: sigil === "^", children: [] };
      top.children.push(node);
      stack.push({ name, children: node.children });
    } else if (sigil === "/") {
      if (stack.length === 1 || top.name !== name) throw new Error(`template: {{/${name}}} fără {{#${name}}}`);
      stack.pop();
    } else top.children.push({ t: "var", name });
  }
  if (stack.length > 1) throw new Error(`template: {{#${stack[stack.length - 1].name}}} neînchis`);
  if (last < tpl.length) root.push({ t: "text", s: tpl.slice(last) });
  return root;
}

/** Valoarea unui nume („a.b.c”) căutată de la contextul cel mai interior spre exterior, ca în Mustache. */
function lookup(stack: unknown[], name: string): unknown {
  if (name === ".") return stack[stack.length - 1];
  const [head, ...rest] = name.split(".");
  for (let i = stack.length - 1; i >= 0; i--) {
    const ctx = stack[i];
    if (ctx && typeof ctx === "object" && head in ctx) {
      let v: unknown = (ctx as Record<string, unknown>)[head];
      for (const k of rest) v = v && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined;
      return v;
    }
  }
  return undefined;
}

export const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const empty = (v: unknown) => v == null || v === false || v === "" || (Array.isArray(v) && v.length === 0);

/** `missing(name)` dă HTML-ul pentru un câmp gol (implicit nimic). Valorile se scapă ca HTML. */
export function render(tpl: string, view: object, missing: (name: string) => string = () => ""): string {
  const walk = (nodes: Node[], stack: unknown[]): string =>
    nodes
      .map((n) => {
        if (n.t === "text") return n.s;
        const v = lookup(stack, n.name);
        if (n.t === "var") return v == null || v === "" ? missing(n.name) : escapeHtml(String(v));
        if (n.inverted) return empty(v) ? walk(n.children, stack) : "";
        if (empty(v)) return "";
        if (Array.isArray(v)) return v.map((item) => walk(n.children, [...stack, item])).join("");
        return walk(n.children, typeof v === "object" ? [...stack, v] : stack);
      })
      .join("");
  return walk(parse(tpl), [view]);
}
