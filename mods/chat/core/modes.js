// Agent modes on the chat's + menu = the Agents list in Settings.
// Each agent has a prompt in ~/.config/herdr-core/templates (shipped from templates/).
// Coordinator is the default: its prompt is what the assistant starts with, so a message in that
// mode is just the person's words. Other modes wrap the next message with that agent's prompt;
// they never switch the dialog's model.
// Source of this file: mods/chat/core/modes.js. Copy it to mods/coord-settings/core/modes.js.
// No herdr import.

export const MODE_DEFAULT = "coordinator";

export const MODE_ORDER = ["coordinator", "worker", "reviewer", "planner", "debugger", "ask"];

// Older chat messages / settings may still name the previous ids.
export const MODE_LEGACY = { orchestrator: "coordinator", plan: "planner", debug: "debugger" };

export const MODE_META = {
  coordinator: {
    name: "Coordinator",
    description: "The default. Runs the work with several agents.",
    star: true,
    file: "assistant.md",
    color: "#A855F7",
    icon: "mods/chat/git-fork.svg",
  },
  worker: {
    name: "Worker",
    description: "Does one task.",
    file: "worker.md",
    color: "#3B82F6",
    icon: "mods/chat/rocket.svg",
  },
  reviewer: {
    name: "Reviewer",
    description: "Checks each task's work before it is ready.",
    file: "reviewer.md",
    color: "#14B8A6",
    icon: "mods/chat/eye.svg",
  },
  planner: {
    name: "Planner",
    description: "Writes a plan and does not start the work.",
    file: "planner.md",
    color: "#F59E0B",
    icon: "mods/chat/file.svg",
  },
  debugger: {
    name: "Debugger",
    description: "Finds the cause and keeps the fix narrow.",
    file: "debugger.md",
    color: "#EF4444",
    icon: "mods/chat/search.svg",
  },
  ask: {
    name: "Ask",
    description: "Answers questions and changes nothing.",
    file: "ask.md",
    color: "#22C55E",
    icon: "mods/chat/message.svg",
  },
};

export const MODE_ABOUT =
  "Each agent has a prompt in templates. In chat, picking one applies that prompt as a mode on the current dialog without changing the model. Coordinator is the default start prompt.";

export function normalizeMode(id) {
  const key = MODE_LEGACY[id] ?? id;
  return MODE_ORDER.includes(key) ? key : MODE_DEFAULT;
}

// { name, description, body } from a mode/template file. A file without a header is all body.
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

// Kept for callers that still pass cfg/scope; templates are the source of truth (no settings.modes).
export function modeSet(_id, _cfg, _scope) {
  return undefined;
}

export function modeBody(id, { defaults = {} } = {}) {
  const key = normalizeMode(id);
  return defaults?.[key] ?? "";
}

// The marks on a Markdown prompt editor. Inline marks wrap the selection; the others mark each
// selected line. Pressing the same one again takes the mark off.
const INLINE = { bold: ["**", "**"], italic: ["*", "*"], under: ["<u>", "</u>"], strike: ["~~", "~~"], code: ["`", "`"] };
const PREFIX = { heading: "## ", list: "- ", quote: "> " };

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
  const key = normalizeMode(id);
  if (key === MODE_DEFAULT) return words;
  const prompt = String(body ?? "").trim();
  if (!prompt) return words;
  return `<hc mode="${key}">\n${prompt}\n</hc>\n\n${words}`;
}
