// Agent modes on the chat's + menu. Orchestrator is the default, and it is not a second prompt:
// it is the assistant template the coordinator is given when the chat starts (templates/assistant.md).
// Planning, debugging and dialogue are extra instructions for one message, from mods/chat/modes/<id>.md.
// A space can replace any of them; that text is settings.json modes.<id>. Everywhere's orchestrator
// edit is written into the assistant template, so the next start loads the same words.
// Source of this file: mods/chat/core/modes.js. Copy it to mods/coord-settings/core/modes.js.
// No herdr import.

export const MODE_DEFAULT = "orchestrator";

export const MODE_ORDER = ["orchestrator", "plan", "debug", "ask"];

export const MODE_META = {
  orchestrator: { name: "Orchestrator", description: "The default. Runs the work with several agents.", star: true },
  plan: { name: "Planning", description: "Writes a plan and does not start the work." },
  debug: { name: "Debugging", description: "Finds the cause and keeps the fix narrow." },
  ask: { name: "Dialogue", description: "Answers questions and changes nothing." },
};

export const MODE_ABOUT = "The assistant starts as the orchestrator: that prompt is the one it is given at the start. Planning, debugging and dialogue apply to the next message.";

// { name, description, body } from a mode file. A file without a header is all body.
export function parseMode(text) {
  const src = String(text ?? "");
  const head = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(src);
  const meta = {};
  if (head) {
    for (const line of head[1].split("\n")) {
      const m = /^([A-Za-z0-9_]+):\s*(.*)$/.exec(line);
      if (m) meta[m[1]] = m[2].trim();
    }
  }
  return {
    name: meta.name || "",
    description: meta.description || "",
    body: (head ? src.slice(head[0].length) : src).trim(),
  };
}

// A string kept for this space, else Everywhere's. Undefined when neither has set one.
export function modeSet(id, cfg, scope) {
  const own = (obj) => {
    const v = obj?.modes?.[id];
    return typeof v === "string" ? v : undefined;
  };
  if (scope) {
    const space = own(cfg?.spaces?.[scope]);
    if (space !== undefined) return space;
  }
  return own(cfg?.everywhere);
}

// The instruction that applies. A kept string wins, then the shipped body. An empty string is a
// real choice (no extra instruction).
export function modeBody(id, { defaults = {}, cfg = null, scope = null } = {}) {
  const set = modeSet(id, cfg, scope);
  if (set !== undefined) return set;
  return defaults?.[id] ?? "";
}

// The marks on the Modes page's bar. Inline marks wrap the selection; the others mark each
// selected line. Pressing the same one again takes the mark off.
const INLINE = { bold: ["**", "**"], italic: ["*", "*"], under: ["<u>", "</u>"], strike: ["~~", "~~"], code: ["`", "`"] };
const PREFIX = { heading: "## ", list: "- ", quote: "> " };

// { from, to, next, selStart, selEnd }: replace text[from, to] with next, then select
// [selStart, selEnd] in the result. Offsets are UTF-16, the same as the editor's selection.
export function applyMark(text, start, end, kind) {
  const src = String(text ?? "");
  const clamp = (n) => {
    const x = Number(n);
    return Number.isFinite(x) ? Math.max(0, Math.min(src.length, x)) : src.length;
  };
  let a = clamp(start), b = clamp(end);
  if (b < a) [a, b] = [b, a];
  const pair = INLINE[kind];
  if (pair) return wrapInline(src, a, b, pair[0], pair[1]);
  if (PREFIX[kind]) return wrapLines(src, a, b, PREFIX[kind]);
  return { from: a, to: b, next: src.slice(a, b), selStart: a, selEnd: b };
}

function wrapInline(src, a, b, open, close) {
  const sel = src.slice(a, b);
  if (src.slice(a - open.length, a) === open && src.slice(b, b + close.length) === close) {
    const from = a - open.length;
    return { from, to: b + close.length, next: sel, selStart: from, selEnd: from + sel.length };
  }
  if (sel.startsWith(open) && sel.endsWith(close) && sel.length >= open.length + close.length) {
    const inner = sel.slice(open.length, sel.length - close.length);
    return { from: a, to: b, next: inner, selStart: a, selEnd: a + inner.length };
  }
  return { from: a, to: b, next: open + sel + close, selStart: a + open.length, selEnd: a + open.length + sel.length };
}

function wrapLines(src, a, b, prefix) {
  const from = src.lastIndexOf("\n", Math.max(0, a - 1)) + 1;
  let to = src.indexOf("\n", b > a && src[b - 1] === "\n" ? b - 1 : b);
  if (to < 0) to = src.length;
  const lines = src.slice(from, to).split("\n");
  const on = lines.some((line) => line.trim()) && lines.every((line) => !line.trim() || line.startsWith(prefix));
  const next = lines.map((line) => (!line.trim() ? line : on ? line.slice(prefix.length) : prefix + line)).join("\n");
  return { from, to, next, selStart: from, selEnd: from + next.length };
}

// The words the agent sees: the mode's instruction, then the person's text.
export function withMode(text, id, body) {
  const words = String(text ?? "");
  // The orchestrator prompt is already the agent's instructions. A message in that mode is just the words.
  if (!id || id === MODE_DEFAULT) return words;
  const prompt = String(body ?? "").trim();
  if (!prompt) return words;
  const key = MODE_ORDER.includes(id) ? id : MODE_DEFAULT;
  if (key === MODE_DEFAULT) return words;
  return `<hc mode="${key}">\n${prompt}\n</hc>\n\n${words}`;
}
