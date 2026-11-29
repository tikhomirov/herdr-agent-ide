// How full the model's context window is, drawn like Cursor's composer meter:
// a compact "% + bar" by the model button, and an expandable card that says what
// occupies the window (system, tools, rules, skills, MCP, subagents, conversation).
// Claude Code: token estimates from session attachments (`log context`). Conversation
// is the remainder of the last reported `used` total.

import { tr, trf } from "./i18n.js";
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { amber, red, green } from "./ui.js";

export const BUCKETS = [
  { key: "system", name: "System prompt", color: "#9ca3af" },
  { key: "tools", name: "Tool definitions", color: "#c084fc" },
  { key: "rules", name: "Rules", color: "#4ade80" },
  { key: "skills", name: "Skills", color: "#fb923c" },
  { key: "mcp", name: "MCP & dynamic tools", color: "#f472b6" },
  { key: "subagents", name: "Subagent definitions", color: "#60a5fa" },
  { key: "conversation", name: "Conversation", color: "#fb7185" },
];

const FLOOR = {
  claude: { system: 1100, tools: 3500, subagents: 800 },
  codex: { system: 1600, tools: 2800 },
  pi: { system: 800, tools: 2200 },
};

/** "~135.8K" / "256K" / "1.1M", as Cursor prints token counts. */
export function tokensShort(n) {
  const x = Math.max(0, Number(n) || 0);
  if (x < 950) return String(Math.round(x));
  if (x < 950_000) {
    const k = x / 1000;
    const round = k >= 100 && Math.abs(k - Math.round(k)) < 0.05;
    return `${round ? String(Math.round(k)) : k.toFixed(1).replace(/\.0$/, "")}K`;
  }
  return `${(x / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
}

export function fillOf(used, window) {
  if (!(used > 0) || !(window > 0)) return null;
  const pct = Math.min(100, Math.max(0, Math.round((used / window) * 100)));
  return { used, window, pct };
}

export function fillColor(pct, t) {
  if (pct >= 85) return red();
  if (pct >= 50) return amber();
  return green() || t.accent;
}

export function parseCtx(stdout) {
  const ctx = {};
  for (const line of String(stdout ?? "").split("\n")) {
    const m = /^(system|tools|rules|skills|mcp|subagents) (\d+)\s*$/.exec(line);
    if (m) ctx[m[1]] = (ctx[m[1]] ?? 0) + Number(m[2]);
  }
  return ctx;
}

export function breakdown(fill, meta, kind, mcpRows) {
  if (!fill) return [];
  const floor = FLOOR[kind] ?? FLOOR.pi;
  const ctx = { ...floor, ...(meta?.ctx ?? {}) };
  const mcpOn = (mcpRows ?? []).filter((s) => s.on).length;
  if (mcpOn) ctx.mcp = Math.max(ctx.mcp ?? 0, mcpOn * 350);
  for (const k of Object.keys(floor)) ctx[k] = Math.max(ctx[k] ?? 0, floor[k]);
  const staticKeys = BUCKETS.map((b) => b.key).filter((k) => k !== "conversation");
  let parts = staticKeys.map((key) => ({ key, n: Math.max(0, Math.round(ctx[key] || 0)) }));
  const staticSum = parts.reduce((s, p) => s + p.n, 0);
  if (staticSum > fill.used) {
    const scale = fill.used / staticSum;
    parts = parts.map((p) => ({ ...p, n: Math.round(p.n * scale) }));
  }
  const usedStatic = parts.reduce((s, p) => s + p.n, 0);
  parts.push({ key: "conversation", n: Math.max(0, fill.used - usedStatic) });
  return parts.filter((p) => p.n > 0).map((p) => ({ ...BUCKETS.find((b) => b.key === p.key), n: p.n }));
}

function bar(t, fill, segs, h = 6) {
  const rest = Math.max(0, fill.window - fill.used);
  return h_flex().w_full().h(h).rounded(h / 2).overflow_hidden().bg(t.input)
    .children(segs.map((p) => div().h_full().flex_grow(Math.max(p.n, 1)).min_w(3).bg(p.color)))
    .when(rest > 0, (el) => el.child(div().h_full().flex_grow(rest).min_w(0)));
}

export function contextChip(t, fill, segs, open, onToggle) {
  if (!fill) return null;
  const label = trf("{0}% Full", fill.pct);
  return h_flex().id("chat-context").h(28).pl(8).pr(8).gap(7).flex_none().items_center().rounded(6)
    .text_size(12).font_medium().text_color(open ? t.foreground : t.muted)
    .cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
    .tooltip(`${label} · ${trf("~{0} / {1} Tokens", tokensShort(fill.used), tokensShort(fill.window))}`)
    .accessibility_label(label)
    .on_click((_e, cx) => { cx.stop_propagation(); onToggle(); cx.notify(); })
    .child(h_flex().w(44).h(4).flex_none().rounded(2).overflow_hidden().bg(t.input)
      .children((segs.length ? segs : [{ n: fill.used, color: fillColor(fill.pct, t) }]).map((p) =>
        div().h_full().flex_grow(Math.max(p.n, 1)).min_w(p.key === "conversation" ? 0 : 2).bg(p.color)))
      .when(fill.window > fill.used, (el) => el.child(div().h_full().flex_grow(fill.window - fill.used))))
    .child(div().flex_none().whitespace_nowrap().child(`${fill.pct}%`));
}

export function contextPanel(t, fill, segs, onClose) {
  if (!fill) return div();
  return v_flex().id("chat-context-panel").w_full().mb(8).p(12).gap(8).rounded(10)
    .border_1().border_color(t.border).bg(t.popover ?? t.raised)
    .child(h_flex().w_full().items_center()
      .child(div().flex_1().text_size(13).font_medium().text_color(t.foreground).child(tr("Context Usage")))
      .child(h_flex().id("chat-context-close").size(22).flex_none().justify_center().items_center().rounded(6)
        .text_size(16).text_color(t.muted).cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); onClose(); cx.notify(); })
        .child("−")))
    .child(h_flex().w_full().items_center()
      .child(div().flex_1().text_size(12).text_color(t.muted).child(trf("{0}% Full", fill.pct)))
      .child(div().text_size(12).text_color(t.muted)
        .child(trf("~{0} / {1} Tokens", tokensShort(fill.used), tokensShort(fill.window)))))
    .child(bar(t, fill, segs, 6))
    .child(v_flex().w_full().gap(2).children(segs.map((p) => h_flex().id(`ctx-${p.key}`).w_full().h(22).items_center().gap(8)
      .child(div().size(8).flex_none().rounded(2).bg(p.color))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(tr(p.name)))
      .child(div().text_size(12).text_color(t.dim).child(tokensShort(p.n))))));
}
