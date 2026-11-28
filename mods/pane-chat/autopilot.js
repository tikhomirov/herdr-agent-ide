// Autopilot in an Assistant's header (DECISIONS.md, "Agent IDE gaps being closed": a plain on/off
// switch on the left, right after the agent name and folder). herdr-task keeps it (`herdr-task
// autopilot ...`, its scheduler wakes the Assistant) in ~/.local/share/herdr-ide/tasks/.autopilot.json; this reads
// that file and asks herdr-task to change it. Another machine's space ("vm/sp1") the same, from
// that machine's file: herdr-task here hands its switch to herdr-task there, whose scheduler wakes
// it (its Assistant runs there).
//
// The switch: "Autopilot", and when on its next wake dim after it. No menu: the heartbeat, the
// schedule and the events, Everywhere's or this space's own, live in Agent IDE settings › Autopilot
// (core/autopilot.js pilotFor: this space's switch, its own or Everywhere's rest, from
// ~/.config/herdr-ide/settings.json). It always turns on when clicked; while its heartbeat is still empty a
// "Write a heartbeat" link after it opens that page, on this space. The switch, its words and Run
// now are one group (apGroup) on a quiet pill as tall as Chat | Terminal, as the web app's header.
// Next-wake words and a last-wake hint are clickable: a popup shows last wake, progress and any wait note.

import { tr, trf, lang } from "./i18n.js";
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { link, TEXT, H, RADIUS, openSettings, toast, plainError } from "./ui.js";
import { theme, home, appHome, exec, readTextFile, notify, shared, setShared, openOverlay, closeOverlay, props } from "herdr";
import { terminals } from "./live.js";
import { pilotFor, headerDetail, flipped, lastWakeLine, wakeOutcomeShort, wakeReasonWords, statusRows } from "./core/autopilot.js";
import { SH } from "./core/paths.js";
import { dirs } from "./dirs.js";

const FILE = () => `${dirs().tasks}/.autopilot.json`;
const SETTINGS = () => dirs().settings;
const CLI = () => `${appHome()}/mods/tasks/bin/herdr-task`;
// A narrow header shows the switch and Run now's ▶ only.
export const COMPACT_BELOW = 480;

// The space whose Assistant runs in this terminal (or waits in this lazy slot), else null; another
// machine's as "vm/sp1".
export function apSpace(address, lazy) {
  if (lazy) return lazy.space ? String(lazy.space) : null;
  if (!address) return null;
  const l = terminals().find((x) => x.address === address)?.labels ?? {};
  if (l["herdr.role"] !== "coordinator") return null;
  // As herdr-task finds an Assistant's own space (my_space): its label is its id on its own machine.
  const sp = l["herdr.space"] ?? l["herdr.coordinator.space"];
  const m = address.includes("/") ? address.slice(0, address.indexOf("/")) : null;
  return !sp ? null : m ? `${m}/${sp.split("/").pop()}` : sp.includes("/") ? null : sp;
}

// Another machine's space: (its machine, its id there); null for this computer's.
const remoteOf = (space) => (space.includes("/") ? { machine: space.slice(0, space.indexOf("/")), id: space.slice(space.indexOf("/") + 1) } : null);
// Its machine's file, read there each third poll (about every 12 s): herdr-core asks it over the link.
const READ = SH + 'cat "$SHEP_TASKS/.autopilot.json" 2>/dev/null || true';
async function fileOf(view, space) {
  const r = remoteOf(space);
  if (!r) return JSON.parse((await readTextFile(FILE())) ?? "{}");
  if (view.apFile && view.apFile.space === space && (view.apTick = (view.apTick ?? 0) + 1) % 3) return view.apFile.file;
  const out = (await exec("sh", ["-c", READ], { on: r.machine })).stdout;
  const d = JSON.parse(out || "{}");
  // Named as this computer names it, so this space's own settings here (by "vm/sp1") apply.
  const file = { ...d, spaces: { [space]: d?.spaces?.[r.id] ?? {} } };
  view.apFile = { space, file };
  return file;
}

// What the header shows, its words too: "Next in 7 min" and the last-wake hint count down between reads.
const sig = (a) => JSON.stringify([a?.on, a?.next_run, Boolean(a?.pending), Boolean(a?.inflight), a?.every, a?.events,
  a?.last_wake, a?.progress, a?.pending?.note, headerDetail(a), lastWakeLine(a)]);

// Reads this header's space from the file; redraws only when what the switch shows changed.
export function apPoll(view, cx) {
  const space = view.apFor;
  if (!space || view.apBusy) return;
  cx.spawn(async (cx) => {
    let a = null;
    // What applies here: the space's own, else Everywhere's (core/autopilot.js, herdr-task's rule).
    let cfg = null;
    try { cfg = JSON.parse((await readTextFile(SETTINGS())) ?? "{}"); } catch {}
    try { a = pilotFor(await fileOf(view, space), space, cfg); } catch { a = view.ap ?? { on: false }; }
    if (view.apFor !== space || view.apBusy) return;
    // On with its heartbeat maybe empty: looked at now and then (about every 30 s) until written.
    if (a.on && view.apBlank !== false && (view.apBeat = (view.apBeat ?? 0) + 1) % 8 === 1) checkBlank(view, space, cx);
    if (!a.on) view.apBlank = null;
    if (view.ap && sig(a) === sig(view.ap)) return;
    view.ap = a;
    cx.notify();
  });
}

// Whether this space's heartbeat is still empty (view.apBlank); redraws when that changes.
function checkBlank(view, space, cx) {
  cx.spawn(async (cx) => {
    let blank = null;
    try { blank = Boolean((await ap(["show"], space)).blank); } catch {}
    if (view.apFor !== space || blank === null || blank === view.apBlank) return;
    view.apBlank = blank;
    cx.notify();
  });
}

// Called from render: a new space (or a nudge after a flip) reads the file again.
export function apWatch(view, space, cx) {
  const bump = shared("autopilot.at") ?? 0;
  if (space === view.apFor && bump === view.apBump) return;
  if (space !== view.apFor || bump !== view.apBump) view.apFile = null;
  if (space !== view.apFor) { view.ap = null; view.apBlank = null; view.apBeat = 0; }
  view.apFor = space;
  view.apBump = bump;
  if (space) cx.timer.after(0, (cx) => apPoll(view, cx));
}

function whenLabel(ms) {
  if (!ms) return "";
  const d = new Date(ms);
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (d.toDateString() === new Date().toDateString()) return trf("Today {0}", hm);
  const loc = lang() === "ru" ? "ru-RU" : "en";
  return `${d.toLocaleDateString(loc, { weekday: "short", month: "short", day: "numeric" })} ${hm}`;
}

// Header time: today = clock only ("14:32"), else short weekday + clock — keeps the Autopilot pill narrow.
function whenShort(ms) {
  if (!ms) return "";
  const d = new Date(ms);
  const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (d.toDateString() === new Date().toDateString()) return hm;
  const loc = lang() === "ru" ? "ru-RU" : "en";
  return `${d.toLocaleDateString(loc, { weekday: "short" })} ${hm}`;
}

// What follows "Autopilot" while on: short header words (dedicated keys; Tasks keeps "Queued" etc.).
function detailLabel(a, now = Date.now()) {
  if (!a?.on) return "";
  if (a.inflight) return tr("AP waking");
  if (a.pending) return tr("AP queued");
  if (a.next_run) {
    const d = new Date(a.next_run), left = a.next_run - now;
    if (left < 60000) return trf("in {0}m", 1);
    if (left < 3600000) return trf("in {0}m", Math.ceil(left / 60000));
    const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    if (left < 86400000) return hm;
    return d.toLocaleDateString(lang() === "ru" ? "ru-RU" : "en", { weekday: "short" });
  }
  return tr(a.events?.length ? "AP events" : "AP idle");
}

// Last-wake hint: "14:32 · ok" — hidden while Queued/Waking so the pill does not double up.
function lastLabel(a) {
  if (a?.inflight || a?.pending) return "";
  const w = a?.last_wake;
  if (!w?.at) return "";
  const short = wakeOutcomeShort(w.outcome);
  return short ? `${whenShort(w.at)} · ${tr(short)}` : whenShort(w.at);
}

// The switch as Agent IDE settings draws its toggles, header-sized; the knob slides.
function knob(t, on, pane) {
  return div().relative().w(28).h(16).flex_none().rounded(8).bg(on ? t.accent : t.hover)
    .child(div().id(`ap-knob-${pane}`).absolute().top(2).left(on ? 14 : 2).size(12).rounded(6)
      .bg(on ? t.accent_foreground : t.muted).transition("left", 120));
}

// The group: on a pill as tall as Chat | Terminal (ui.js segmented: H.sm, raised). While on, what it waits for and Run now
// (apRunNow) come first, on the switch's LEFT, then the switch and "Autopilot" (SHEP-81): the pill grows
// leftwards and the switch never moves, on or off. Compact: Run now's ▶ and the switch only.
// Next-wake words and the last-wake hint are clickable: a small popup shows last wake, progress and any wait note.
export function apGroup(view, t, space, pane, compact) {
  const run = apRunNow(view, t, space, pane, compact);
  const a = view.ap;
  const words = !compact && a?.on ? detailLabel(a) : "";
  const last = !compact && a?.on ? lastLabel(a) : "";
  return h_flex().id(`ap-group-${pane}`).flex_none().h(H.sm).p(2).gap(5).items_center()
    .pr(compact ? 6 : 8).pl(words || last ? 8 : run ? 2 : 6)
    .rounded(RADIUS.control).bg(t.raised).text_size(TEXT.label)
    .when(Boolean(words || last), (el) => el.child(apStatusWords(t, pane, words, last, Boolean(a?.inflight), () => apOpenStatus(view))))
    .when(Boolean(run), (el) => el.child(tr(run)))
    .child(apChip(view, t, space, pane, compact));
}

function apStatusWords(t, pane, words, last, waking, onOpen) {
  // words/last are already translated (detailLabel / lastLabel).
  return h_flex().id(`ap-status-${pane}`).flex_none().gap(5).items_center().cursor_pointer()
    .hover((s) => s.opacity(0.85))
    .on_click((_e, cx) => { cx.stop_propagation(); onOpen(); })
    .when(Boolean(words), (el) => el.child(div().flex_none().whitespace_nowrap().text_color(t.dim)
      .when(waking, (el) => el.loop("opacity", { from: 0.35, to: 1, period: 1200 }))
      .child(tr(words))))
    .when(Boolean(last), (el) => el.child(div().flex_none().max_w(120).truncate().text_color(t.dim).child(tr(last))));
}

function apOpenStatus(view) {
  const a = view.ap;
  if (!a) return;
  const n = statusRows(a).length;
  const height = 16 + 22 + n * 40 + 28;
  openOverlay({
    mod: "pane-chat",
    kind: "popup",
    at: "pointer",
    width: 320,
    height: Math.min(260, Math.max(110, height)),
    props: { view: "autopilot", ap: a },
  });
}

// Overlay when pane-chat is opened as the Autopilot status popup (props.view === "autopilot").
export function apStatusPopup() {
  const p = props();
  const a = p?.ap;
  const t = theme();
  const rows = statusRows(a).map((row) => ({ label: tr(row.label), text: rowBody(row) }));
  return v_flex().id("ap-status-popup").size_full().min_h(0).p(10).gap(8).bg(t.popover)
    .child(div().flex_none().text_size(TEXT.label).font_medium().text_color(t.foreground).child(tr("Autopilot status")))
    .children(rows.map((row, i) => v_flex().id(`ap-row-${i}`).flex_none().gap(2)
      .child(div().text_size(TEXT.id).text_color(t.dim).child(tr(row.label)))
      .child(div().text_size(TEXT.label).line_height("16px").text_color(t.foreground)
        .child(row.text.length > 180 ? `${row.text.slice(0, 179).trimEnd()}…` : row.text))))
    .child(h_flex().flex_none().justify_end()
      .child(div().id("ap-status-close").px(8).h(H.sm).flex().items_center().rounded(RADIUS.control)
        .text_size(TEXT.label).text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click(() => closeOverlay(p?.overlay))
        .child(tr("Close"))));
}

// herdr-task wake reason → RU/EN at the call site (core wakeReasonWords stays English for sig).
const EVENT_LINE = {
  added: "{0} was added", ready: "{0} is ready", failed: "{0} failed",
  "needs-you": "{0} needs you", merged: "{0} was merged", stalled: "{0} stalled",
};
function trWakeReason(reason) {
  const r = String(reason ?? "").trim();
  if (r === "schedule") return tr("on schedule");
  if (r === "run now") return tr("Run now");
  if (r === "switched on") return tr("switched on");
  const ev = /^event:([\w-]+)\s+(.+)$/.exec(r);
  if (ev) {
    const k = EVENT_LINE[ev[1]];
    return k ? trf(k, ev[2]) : `${ev[2]} ${ev[1]}`;
  }
  return (r && tr(r)) || tr("on schedule");
}

function rowBody(row) {
  if (row.label === "Last wake") {
    if (!row.wake) return tr("None yet");
    const short = wakeOutcomeShort(row.wake.outcome);
    const why = trWakeReason(row.wake.reason);
    return short ? `${whenLabel(row.wake.at)} · ${why} · ${tr(short)}` : `${whenLabel(row.wake.at)} · ${why}`;
  }
  if (row.label === "Progress") {
    if (!row.progressText) return tr("None yet");
    return `${whenLabel(row.progressAt)} · ${row.progressText}`;
  }
  if (row.label === "Waiting") {
    // pending.note from herdr-task is English; known fixed string is translated.
    return row.text === "Wake in progress" ? tr("Wake in progress") : row.text;
  }
  if (row.label === "Next wake" && row.nextAt) return whenLabel(row.nextAt);
  return row.text;
}

function apChip(view, t, space, pane, compact) {
  const on = Boolean(view.ap?.on);
  return h_flex().id(`ap-${pane}`).flex_none().gap(7).items_center().cursor_pointer()
    .on_click((_e, cx) => { cx.stop_propagation(); apToggle(view, space, cx); })
    .child(knob(t, on, pane))
    .when(!compact, (el) => el.child(div().flex_none().font_medium().text_color(on ? t.foreground : t.muted).child(tr("Autopilot"))));
}

// herdr-task autopilot <args> --space <space>: its JSON, or throws with its words.
async function ap(args, space) {
  const r = await exec(CLI(), ["autopilot", ...args, "--space", space, "--json"]).catch((e) => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
  let out = null;
  try { out = JSON.parse(r.stdout); } catch {}
  if (r.code !== 0 || !out || out.error) throw new Error(out?.error ?? (r.stderr || "herdr-task failed").replace(/^herdr-task: /, "").trim());
  return out;
}

// Settings › Autopilot on this space: its own, and what it inherits from Everywhere.
const openAutopilot = (space) => openSettings({ space, section: "autopilot" });

// Run now (herdr-task autopilot run-now): the group's start while it's on; queued until the Assistant is idle, which
// the switch's words then say ("Queued", "Waking"). Dim and still while one is already queued or running. Like a
// segment: hovered, it lifts as a picked one does. Compact: its ▶ alone.
function apRunNow(view, t, space, pane, compact) {
  const a = view.ap;
  if (!a?.on || view.apBusy) return null;
  const busy = Boolean(view.apRunning || a.pending || a.inflight);
  const words = view.apRunning && !a.pending && !a.inflight ? tr("AP queuing") : tr("AP run");
  return h_flex().id(`ap-run-${pane}`).flex_none().h_full().px(compact ? 5 : 6).gap(3).items_center()
    .rounded(RADIUS.control - 2).whitespace_nowrap().text_color(busy ? t.dim : t.muted)
    .when(busy, (el) => el.opacity(0.6))
    .when(!busy, (el) => el.cursor_pointer().hover((s) => s.bg(t.background).text_color(t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); apRun(view, space, cx); }))
    .child(svg("mods/pane-chat/play.svg").size(11).flex_none())
    .when(!compact, (el) => el.child(tr(words)));
}

function apRun(view, space, cx) {
  if (view.apRunning) return;
  view.apRunning = true;
  cx.notify();
  cx.spawn(async (cx) => {
    try { view.ap = await ap(["run-now"], space); }
    catch (e) { toast({ title: tr("Autopilot didn't wake"), body: plainError(e), level: "error" }); }
    view.apRunning = false;
    setShared("autopilot.at", Date.now());
    cx.notify();
  });
}

// "Write a heartbeat": before the group while it's on and its heartbeat is still empty.
export function apHeartbeatLink(view, space, pane) {
  return view.ap?.on && view.apBlank === true ? link(`ap-beat-${pane}`, "Write a heartbeat", () => openAutopilot(space)) : null;
}

// Flips it. On with an empty heartbeat still turns on; the header then offers "Write a heartbeat".
function apToggle(view, space, cx) {
  const was = view.ap;
  if (!was || view.apBusy) return;
  const on = !was.on;
  view.apBusy = true;
  // It flips at once ("Waking" when on: it wakes at once); herdr-task's answer then says the rest.
  view.ap = flipped(was, on);
  cx.notify();
  cx.spawn(async (cx) => {
    try {
      view.ap = await ap([on ? "on" : "off"], space);
      if (on) checkBlank(view, space, cx);
    } catch (e) {
      view.ap = was;
      toast({ title: trf("Autopilot didn't turn {0}", on ? "on" : "off"), body: plainError(e), level: "error" });
    }
    view.apBusy = false;
    setShared("autopilot.at", Date.now());
    cx.notify();
  });
}
