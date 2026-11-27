// Sidebar top row: logo, language, search, back/forward through recent agent chats, sidebar toggle.
import { View, div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { lang, tr } from "./i18n.js";
import { theme, run, window, shared, setShared, layout, focused, panes, spaces, nextCommand } from "herdr";

function find(node, id) {
  if (node?.id === id) return node;
  for (const c of node?.children ?? []) { const f = find(c, id); if (f) return f; }
  return null;
}
const narrow = () => (find(layout(), "sidebar")?.size?.px ?? Infinity) < 160;
function toggleSidebar() {
  const width = find(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

const MAX_NAV = 100;

function snap(f) {
  if (!f?.space || !f.tab) return null;
  const pane = f.pane ? panes().find((p) => p.pane === f.pane) : null;
  const agent = Boolean(f.agent) || Boolean(pane?.program?.agent) || pane?.mod === "chat" || pane?.mod === "chat-acp";
  if (!agent) return null;
  return { space: f.space, tab: f.tab, pane: f.pane, terminal: f.terminal };
}

function same(a, b) {
  return a && b && a.space === b.space && a.tab === b.tab && a.pane === b.pane && a.terminal === b.terminal;
}

function visit(entry) {
  if (!entry) return false;
  const s = spaces().find((x) => x.id === entry.space);
  if (!s) return false;
  if (!s.active) run("space.select", { id: entry.space });
  if (!s.tabs.some((t) => t.id === entry.tab && t.active)) run("tab.select", { id: entry.tab });
  if (entry.pane && panes().some((p) => p.pane === entry.pane)) {
    run("pane.focus", { pane: entry.pane });
    return true;
  }
  if (entry.terminal) {
    run("pane.focus", { terminal: entry.terminal });
    return true;
  }
  return false;
}

export default class Topbar extends View {
  init(_props, cx) {
    this.stack = [];
    this.index = -1;
    this.muteUntil = 0;
    this.last = null;
    cx.timer.every(400, (cx) => {
      if (Date.now() < this.muteUntil) return;
      const e = snap(focused());
      if (!e || same(e, this.last)) return;
      this.last = e;
      if (this.index >= 0 && same(e, this.stack[this.index])) return;
      this.stack = this.stack.slice(0, this.index + 1);
      this.stack.push(e);
      if (this.stack.length > MAX_NAV) this.stack.shift();
      this.index = this.stack.length - 1;
      cx.notify();
    });
    // Alt+← / Alt+→ (layout:agent-ide in keys.json).
    cx.spawn(async (cx) => {
      let cmd = null;
      for (;;) {
        cmd ??= nextCommand();
        const c = await Promise.race([cmd, cx.sleep(5000)]);
        if (c === undefined) continue;
        cmd = null;
        if (c === "back") this.jump(-1, cx);
        else if (c === "forward") this.jump(1, cx);
      }
    });
  }

  jump(delta, cx) {
    const next = this.index + delta;
    if (next < 0 || next >= this.stack.length) return;
    this.index = next;
    this.muteUntil = Date.now() + 600;
    this.last = this.stack[this.index];
    visit(this.stack[this.index]);
    cx.notify();
  }

  button(id, icon, action, { tip, live = true } = {}) {
    const t = theme();
    return div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6)
      .text_color(live ? t.muted : t.dim)
      .when(tip, (el) => el.tooltip(tr(tip)))
      .when(live, (el) => el.hover((s) => s.bg(t.hover).text_color(t.foreground)).cursor_pointer().on_click(action))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(svg(icon).size(15));
  }

  render() {
    const t = theme(), collapsed = narrow();
    const canBack = this.index > 0;
    const canFwd = this.index >= 0 && this.index < this.stack.length - 1;
    return h_flex().size_full().bg(t.chrome).pl(collapsed ? 6 : 14).pr(10).gap(4).items_center()
      .when(window()?.platform === "macos" && !window()?.fullscreen && !collapsed, (el) => el.pl(76))
      .when(!collapsed, (el) => el.child(h_flex().gap(8).items_center().child(image("frame/welcome/herdr.png").size(20).rounded(5)).child(div().font_semibold().text_size(13.5).text_color(t.foreground).child("Herdr"))))
      .when(!collapsed, (el) => el.child(div().id("lang").h(26).px(7).flex_none().flex().items_center().rounded(6).text_size(11.5).font_medium().text_color(t.muted)
        .hover((s) => s.bg(t.hover).text_color(t.foreground)).cursor_pointer().tooltip("Язык / Language")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(() => setShared("ui.lang", lang() === "ru" ? "en" : "ru")).child(lang() === "ru" ? "RU" : "EN")))
      .when(!collapsed, (el) => el.child(this.button("search", "mods/workspace-chrome/search.svg", () => run("mod.open", { name: "picker" }))))
      .when(!collapsed, (el) => el.child(div().flex_1()))
      .when(!collapsed, (el) => el.child(h_flex().gap(2).flex_none().items_center()
        .child(this.button("nav-back", "mods/workspace-chrome/chevron-left.svg", (_e, cx) => this.jump(-1, cx), { tip: canBack ? "Back · Alt+←" : "No page to go back to", live: canBack }))
        .child(this.button("nav-forward", "mods/workspace-chrome/chevron-right.svg", (_e, cx) => this.jump(1, cx), { tip: canFwd ? "Forward · Alt+→" : "No page to go forward to", live: canFwd }))))
      .when(!(collapsed && window()?.platform === "macos"), (el) => el.child(this.button("sidebar-toggle", "mods/workspace-chrome/sidebar.svg", toggleSidebar)));
  }
}