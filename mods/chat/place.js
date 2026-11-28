// Place pickers for the empty Coordinator composer's "space · branch · machine" line:
// three searchable popovers (Cursor-style) opened as this mod with props { view: "place", kind }.
// Space → space.select; branch → git checkout then chat.placereq; machine → that machine's
// active/first space, or New space there.
// Props: { kind: "space"|"branch"|"machine", current, folder?, machine?, spaces?, branches?,
//   machines?, width, height, overlay, pane }

import { tr } from "./i18n.js";
import { div, svg } from "gpui-kit";
import { h_flex, v_flex, InputState, Input } from "gpui-base";
import { theme, props, run, exec, setShared, closeOverlay, openOverlay, machines as herdrMachines } from "herdr";
import { menuRow, TEXT, toast, plainError } from "./ui.js";

export const ROW = 32, SEARCH = 36, HEAD = 28, PAD = 5, W = 300;
const LIST = 8 * ROW;

const PLACEHOLDERS = {
  space: "Search spaces…",
  branch: "Search branches…",
  machine: "Search machines…",
};

const TITLES = {
  space: "Spaces",
  branch: "Branches",
  machine: "Run on",
};

function match(q, ...parts) {
  const words = String(q ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = parts.map((p) => String(p ?? "").toLowerCase()).join(" ");
  return words.every((w) => hay.includes(w));
}

// Under the chip (its bounds), growing downward; clipped to the window edge.
export function openPlace(kind, at, payload = {}) {
  const n = kind === "branch" ? (payload.branches?.length ?? 1)
    : kind === "machine" ? (payload.machines?.length ?? 1)
    : (payload.spaces?.length ?? 1);
  const shown = Math.max(1, Math.min(n, 8));
  const height = PAD * 2 + HEAD + SEARCH + shown * ROW + 4;
  const width = W;
  const pos = at
    ? { x: Math.max(8, at.x), y: Math.max(8, (at.y ?? 0) + (at.height ?? 0) + 6) }
    : "pointer";
  openOverlay({
    mod: "chat", kind: "popup", frame: "none", width, height, at: pos,
    props: { view: "place", kind, width, height, ...payload },
  });
}

// Plain class (not View): Chat constructs it and calls init(cx). Extending View would run
// View's constructor init without cx and throw on focus_handle.
export class PlacePicker {
  init(cx) {
    this.p = props() ?? {};
    this.cursor = 0;
    this.busy = false;
    this.handle = cx.focus_handle();
    this.input = InputState.new({ placeholder: tr(PLACEHOLDERS[this.p.kind] ?? "Search…") });
    this.input.on("change", (_e, cx) => { this.cursor = 0; cx.notify(); });
    this.input.on("submit", (_e, cx) => { this.choose(this.rows()[this.cursor], cx); });
    const focus = () => this.input.focus();
    focus();
    cx.timer.after(0, focus);
  }

  close() {
    this.input?.release();
  }

  rows() {
    const q = this.input?.value() ?? "";
    const p = this.p;
    if (p.kind === "space") {
      return (p.spaces ?? [])
        .filter((s) => match(q, s.name, s.hint, s.id))
        .map((s) => ({ id: s.id, label: s.name || s.id, hint: s.hint || null, check: s.id === p.current,
          icon: "mods/workspace-chrome/folder.svg" }));
    }
    if (p.kind === "branch") {
      return (p.branches ?? [])
        .filter((b) => match(q, b))
        .map((b) => ({ id: b, label: b, hint: null, check: b === p.current,
          icon: "mods/workspace-chrome/git-branch.svg" }));
    }
    return (p.machines ?? [])
      .filter((m) => match(q, m.name, m.key))
      .map((m) => ({ id: m.key, label: m.name, hint: m.online === false ? "Offline" : null,
        check: (m.key ?? null) === (p.current ?? null),
        icon: `mods/workspace-chrome/${m.key ? "server" : "monitor"}.svg`,
        disabled: m.online === false && m.key != null }));
  }

  choose(row, cx) {
    if (!row || row.disabled || this.busy) return;
    const p = this.p;
    if (p.kind === "space") {
      if (row.id !== p.current) run("space.select", { id: row.id });
      closeOverlay(p.overlay);
      return;
    }
    if (p.kind === "machine") {
      closeOverlay(p.overlay);
      pickMachine(row.id === "" ? null : row.id, p.spaces ?? []);
      return;
    }
    // Branch: check out, then tell the chat to refresh its label.
    if (row.id === p.current) { closeOverlay(p.overlay); return; }
    const folder = p.folder;
    if (!folder) { closeOverlay(p.overlay); return; }
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("git", ["-C", folder, "checkout", row.id, "--"], p.machine ? { on: p.machine } : {});
        if (r.code !== 0) throw new Error((r.stderr || r.stdout || "checkout failed").trim());
        setShared("chat.placereq", { pane: p.pane, at: Date.now(), branch: row.id });
        closeOverlay(p.overlay);
      } catch (e) {
        this.busy = false;
        toast({ title: tr("Couldn't switch branch"), body: plainError(e), level: "error" });
        cx.notify();
      }
    });
  }

  render() {
    const t = theme();
    const p = this.p;
    const rows = this.rows();
    this.cursor = Math.max(0, Math.min(this.cursor, Math.max(0, rows.length - 1)));
    const W0 = p.width ?? W, H0 = p.height ?? 280;
    const listH = Math.min(LIST, Math.max(ROW, rows.length * ROW));
    const empty = p.kind === "space" ? "No spaces yet."
      : p.kind === "branch" ? "No branches."
      : "No machines.";
    const box = v_flex().id("place-menu").w_full().flex_none().p(PAD).rounded(8).bg(t.popover)
      .border_1().border_color(t.border).shadow_md().text_size(TEXT.body).text_color(t.foreground)
      .child(h_flex().h(HEAD).flex_none().px(9).items_center().text_size(TEXT.label).text_color(t.dim)
        .child(tr(TITLES[p.kind] ?? "Pick")))
      .child(h_flex().h(SEARCH).flex_none().px(4).pb(4).items_center()
        .child(h_flex().w_full().h(30).px(10).gap(8).rounded(7).bg(t.raised).items_center()
          .child(svg("mods/workspace-chrome/search.svg").size(13).flex_none().text_color(t.dim))
          .child(Input.new(this.input).flex_1().h_full().text_size(12.8).text_color(t.foreground))))
      .child(rows.length === 0
        ? div().h(ROW).px(9).flex().items_center().text_color(t.dim).child(tr(empty))
        : v_flex().id("place-list").max_h(listH).overflow_y_scroll().gap(1)
          .children(rows.map((r, i) => menuRow(`place-${r.id ?? "here"}`, r.label, {
            icon: r.icon, hint: r.hint, check: r.check, disabled: r.disabled,
            onClick: (_e, cx) => this.choose(r, cx),
          }).when(i === this.cursor && !r.disabled, (el) => el.bg(t.selected)))));
    return v_flex().id("place-area").w(W0).h(H0).justify_start()
      .track_focus(this.handle)
      .on_key_down((e, cx) => {
        if (e.key === "escape") { cx.stop_propagation(); closeOverlay(p.overlay); return; }
        if (!rows.length) return;
        if (e.key === "down") { this.cursor = (this.cursor + 1) % rows.length; cx.stop_propagation(); cx.notify(); }
        else if (e.key === "up") { this.cursor = (this.cursor + rows.length - 1) % rows.length; cx.stop_propagation(); cx.notify(); }
        else if (e.key === "enter") { cx.stop_propagation(); this.choose(rows[this.cursor], cx); }
      })
      .child(tr(box));
  }
}

// Jump to a space on `machine` (null: this computer), or open New space there.
function pickMachine(machine, spaceRows) {
  const on = spaceRows.filter((s) => (s.machine ?? null) === (machine ?? null));
  const hit = on.find((s) => s.active) ?? on[0] ?? null;
  if (hit) {
    if (!hit.active) run("space.select", { id: hit.id });
    return;
  }
  setShared("newspace.on", { machine: machine ?? null, at: Date.now() });
  run("tabs-ide-tasks.newspace-on");
}

// Build the space list the picker shows from Herdr's spaces() + sidebar machine names.
export function spaceRows(list, looks = {}) {
  return (list ?? []).map((s) => {
    const m = s.machine ?? null;
    const look = looks[m ?? ""]?.name || (m ?? null);
    return {
      id: s.id,
      name: s.name || (s.folder ? String(s.folder).split("/").filter(Boolean).pop() : s.id),
      hint: look && look !== "This computer" ? look : (m || null),
      machine: m,
      active: Boolean(s.active),
      folder: s.folder ?? null,
    };
  });
}

// This computer + every named Herdr machine, with online from layout readiness.
export function machineRows(looks = {}) {
  const linked = herdrMachines().filter((m) => m.name);
  const here = { key: null, name: looks[""]?.name || "This computer", online: true };
  return [here, ...linked.map((m) => ({
    key: m.name,
    name: looks[m.name]?.name || m.name,
    online: m.layout === "ready",
  }))];
}
