// Settings: Agent IDE's settings window (the sidebar foot's Agent IDE; lib/ui.js openSettings). How
// Assistants, workers and reviewers run, how tasks are reviewed, merged and queued, Autopilot,
// Notify, Secrets, Machines and the Window's switches; Herdr's own settings are the sidebar foot's
// other button, Settings. Props: { space?: that space's own settings, section? }.
// Two levels (docs/settings.md): Everywhere, the default, and a space's own. Each page a space can
// set its own of starts with the level switch ("Applies to: Everywhere ⌄", a picker of every space
// by machine); "Space settings…" in a space's sidebar menu opens the window on that space. In a
// space each row says "Inherited from Everywhere" or "Set for this space · Reset"; on Everywhere, a
// row some spaces set their own of says so in one dim line that lists them. Pages that are one for
// every space (Machines, Window, Web) say so. Machine-only settings are rows under Machines; values
// a machine set for everything before (the old machine scope) still apply and show there, with Reset.
// Writes ~/.config/herdr-ide/settings.json at once, no Save step (coordinator.js documents the shape;
// herdr-task reads it too). Other machines get their share pushed (pushRemotes) for their
// herdr-task. Agents use the chat's own model button (settings.js and agent.js from lib/).
// The window draws its own frame (frame: "none"), most of Herdr's height, at most 900.

import { tr, trf } from "./i18n.js";
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, TextareaState, Textarea, InputState, Input, EditorState, Editor } from "gpui-base";
import { props, theme, machines, home, exec, readTextFile, writeTextFile, closeOverlay, openOverlay, shared, appHome, settings } from "herdr";
import { spaces, inRender } from "./live.js";
import { keepKeys, dropKeys } from "./keyholder.js";
import { SHEPHERDR_FILE, SHEPHERDR_DEFAULTS, LOCAL_MACHINE, shepherdrFor, shepherdrLayers, machineOfSpace } from "./coordinator.js";
import * as models from "./settings.js";
import { manifest } from "./addons.js";
import { note } from "./usage.js";
import { over } from "./over.js";
import { secretsInit, secretsSection } from "./secrets-section.js";
import { baseInit, baseRow } from "./base-branch.js";
import { branchInit, branchRow } from "./branch-names.js";
import { feedbackInit, feedbackRow, feedbackRepoRow } from "./feedback-repo.js";
import { autopilotInit, autopilotSection, autopilotFlush } from "./autopilot-section.js";
import { spaceName } from "./core/spaces.js";
import { NOTIFY, NOTIFY_DEFAULT, notifyMachine, notifyMachineOwn, notifyOf, notifyOwn, notifyEverywhere,
  setNotifyEverywhere, setNotifyMachine, setNotify } from "./notify.js";
import { TEXT, RADIUS, H, button, link, toggleSwitch, segmented, menuRow } from "./ui.js";
import { SH } from "./core/paths.js";
import { dirs } from "./dirs.js";

// While Settings is open the Assistant chat behind it must not take the keyboard back (chat refocus, #752).
const HOLDER = "dialog:coord-settings";
// Every page's, row's and button's words, and the rows' choices: core/settings.js, shared with the web app.
// herdr-task's merge policy (MERGE): "ask" waits for the person's Accept (which merges), the others merge without it.
// NOTES: the command run in each new worktree before its agent (tasks.setup: herdr-task runs it in the agent's
// terminal), then what a task's agent is told to do first and last (tasks.start_notes / finish_notes): herdr-task
// puts those into its starting prompt; then the command Herdr runs once a task is done (tasks.accept_command,
// after_accept.py).
import { SECTIONS, ROLES, NOTES, MERGE, MUST_FIX, ROUNDS, ARCHIVE, ABOUT, BACKUP, REACTIONS, upgradeReactions, NOTIFY_ABOUT, TITLE, SPACE_TITLE,
  EVERYWHERE, CHANGED_HERE, RESET, EDIT_INSTRUCTIONS, USE_OTHER_CLI, LOADING_AGENTS, SAVED, sameAs as sameAsWords,
  spacesOwn, otherCliWords, backupProblem, notifyMachineAbout, machineLabel, TASK_ROWS, LEVEL, HABITS_ABOUT, HABITS as HABITS_W } from "./core/settings.js";
import { MODE_ORDER, MODE_DEFAULT, MODE_META, MODE_ABOUT, parseMode, modeBody, applyMark } from "./core/modes.js";

const I = (name) => `mods/coord-settings/${name}.svg`;
const TASK_CLI = () => `${appHome()}/mods/tasks/bin/herdr-task`;

// Habits file: `- topic: rule` plus optional indented `added:` / `from:` (header rewritten on save).
const parseHabits = (text) => {
  const out = [];
  let cur = null;
  for (const raw of String(text || "").split("\n")) {
    if (/^- /.test(raw)) {
      const m = /^- ([^:]+):\s*(.*)$/.exec(raw.trim());
      if (m) {
        cur = { topic: m[1].trim(), rule: m[2].trim() };
        out.push(cur);
      } else cur = null;
      continue;
    }
    if (!cur) continue;
    const meta = /^\s+(added|from):\s*(.*)$/.exec(raw);
    if (meta) cur[meta[1]] = meta[2].trim();
  }
  return out;
};
const serializeHabits = (items) => {
  if (!items.length) return "";
  return "# Habits\n\nOne rule per topic. When a new instruction contradicts an old one, replace that topic's line.\n"
    + "Optional under a line: added (ISO datetime) and from (hN history id, or settings).\n\n"
    + items.map((i) => {
      let s = `- ${i.topic}: ${i.rule}`;
      if (i.added) s += `\n  added: ${i.added}`;
      if (i.from) s += `\n  from: ${i.from}`;
      return s;
    }).join("\n") + "\n";
};
const habitDate = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  try { return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }); }
  catch { return String(iso).slice(0, 10); }
};
const habitFromId = (from) => (/^h\d+$/i.test(String(from || "").trim()) ? String(from).trim().toLowerCase() : null);
const topicOk = (t) => { const s = String(t || "").trim(); return Boolean(s) && !s.includes(":"); };
// A page's title, and a Tasks row's (by its key, section.field).
const page = (id) => SECTIONS.find((s) => s.id === id).title;
const rowTitle = (key) => TASK_ROWS.find(([s, f]) => `${s}.${f}` === key)[2];
// Pages that moved: older openers still name them.
const MOVED = { layout: "window", instructions: "agents", automations: "tasks" };
const TEMPLATES = () => dirs().templates;   // where herdr-core reads them ($XDG_CONFIG_HOME's when set: #1182)
const CLI_CHECK = () => dirs()["cli-check"];
const tilde = (p) => (p && p.startsWith(home() + "/") ? "~" + p.slice(home().length) : p ?? "");
const machineKeys = () => [LOCAL_MACHINE, ...machines().filter((m) => m.name && !m.temporary).map((m) => m.name)];
const spaceById = (id) => spaces().find((s) => s.id === id);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// A short choice's options, with a value set before that isn't one of them kept in its place.
const withValue = (opts, v, words) => (opts.some(([k]) => k === v) ? opts : [...opts, [v, words(v)]].sort((a, b) => a[0] - b[0]));
const daysWord = (d) => plural(d, "day", "days");
const roundsWord = (n) => plural(n, "round", "rounds");
// A pushed copy's mark: a machine whose file lacks it keeps its own settings, and is left alone.
// Its settings file wherever that machine keeps it (its Agent IDE folders, or ~/.herdr on an older one: core/paths.js SH).
const PUSH = `${SH}f="$SHEP_SETTINGS"; mkdir -p "$(dirname "$f")" || exit 1
if [ -f "$f" ] && ! grep -q '"pushed_from"' "$f"; then echo own; exit 0; fi
if [ -f "$f" ] && [ "$(cat "$f")" = "$1" ]; then exit 0; fi
umask 077; printf '%s\n' "$1" > "$f.tmp" && mv "$f.tmp" "$f"`;

export default class ShepherdrSettings extends View {
  init(_props, cx) {
    const p = props() ?? {};
    // null: Everywhere; else the space whose own settings these are.
    this.scope = p.space && spaceById(p.space) ? p.space : null;
    const want = MOVED[p.section] ?? p.section;
    this.section = this.shows(want) ? want : "agents";
    // Usage insights (lib/usage.js): Settings opened, and each page shown.
    note("view", { view: "settings", section: this.section, ...(this.scope ? { space: this.scope } : {}) });
    this.listOpen = null; // the row whose "N spaces set their own" list is open
    // The level switch's picker: open or not, and its Find box (shown once there are many spaces).
    this.levelOpen = false;
    this.levelFind = InputState.new({ placeholder: LEVEL.find });
    this.levelFind.on("change", (_e, cx) => cx.notify());
    this.kept = {}; // machine -> true: it keeps its own settings file, so pushes skip it
    this.cfg = {};
    this.raw = null;
    this.data = null; // the agents on offer (settings.js loadChoices)
    this.roles = {}; // role -> { sel, data, saved }: the model buttons' state for this scope
    this.folders = {}; // space id -> its task folder (repo root)
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.closed = false;
    keepKeys(HOLDER);
    cx.timer.every(2000, () => { if (!this.closed) keepKeys(HOLDER); });
    // Secrets: its boxes and list (secrets-section.js); a space's settings add for that space.
    this.sec = secretsInit(cx);
    this.secFor();
    // Tasks > Base branch, a space's (base-branch.js).
    this.bb = baseInit(this);
    // Tasks > Branch names, Everywhere's or a space's (branch-names.js).
    this.bn = branchInit(this);
    this.fr = feedbackInit(this);
    // Autopilot: one setting for every space, kept by herdr-task (autopilot-section.js).
    this.ap = autopilotInit(this, cx);
    // The add-ons Window's switches offer (lib/addons.json, layout.js).
    this.addons = null;
    cx.spawn(async (cx) => { this.addons = await manifest(); cx.notify(); });
    // The notes' text boxes (and Before the agent starts' command): saved a moment after typing stops, on leaving the box, and on
    // close; "Saved" shows dim for a moment after.
    this.notes = {};
    for (const n of NOTES) {
      // No built-in placeholder: it draws in the text's color. noteRow() draws the example, dim.
      const note = (this.notes[n.id] = { box: TextareaState.new({ placeholder: "" }), saved: "", gen: 0, savedAt: 0 });
      note.box.set_auto_grow(3, 10);
      note.box.on("change", (_e, cx) => {
        const gen = ++note.gen;
        cx.notify(); // the example shows only while the box is empty
        cx.timer.after(500, (cx) => { if (gen === note.gen) this.saveNotes(cx); });
      });
      note.box.on("focus", (_e, cx) => { this.noteFocus = n.id; cx.notify(); });
      note.box.on("blur", (_e, cx) => { this.noteFocus = null; this.saveNotes(cx); });
    }
    // One Markdown editor per agent mode. The text is what applies here; typing writes it for this scope.
    this.modeTab = MODE_DEFAULT;
    this.modeDefaults = {};
    this.modeBoxes = {};
    const look = theme();
    const mdBox = () => EditorState.new({
      language: "markdown", value: "", soft_wrap: true, line_numbers: false, folding: false,
      font_family: settings()?.font_family, font_size: 12.5,
      syntax: { keyword: look.ansi5, string: look.ansi2, comment: look.dim, function: look.ansi4, type: look.ansi3, number: look.ansi1, constant: look.ansi6 },
    });
    for (const id of MODE_ORDER) {
      const mode = (this.modeBoxes[id] = {
        box: mdBox(),
        saved: "", gen: 0, savedAt: 0,
      });
      mode.box.on("change", (_e, cx) => {
        const gen = ++mode.gen;
        cx.timer.after(500, (cx) => { if (gen === mode.gen) this.saveModes(cx); });
      });
      mode.box.on("blur", (_e, cx) => this.saveModes(cx));
    }
    // Space's Assistant habits (herdr-task habits): list of {topic, rule, added?, from?}, one file per project folder.
    this.habits = {
      path: "", folder: "", items: [], savedAt: 0, edit: null, confirm: null, err: "",
      // Read-only popup for a habit's from: hN message ({ id, role, at, text } | "loading" | "missing").
      popup: null, fromCache: {},
      topic: InputState.new({ placeholder: HABITS_W.topicPlaceholder }),
      rule: InputState.new({ placeholder: HABITS_W.rulePlaceholder }),
    };
    // No cx.notify on each key: a re-render remounts the Inputs and focus falls through to the chat under the dialog.
    this.habits.topic.on("change", () => { this.habits.err = ""; });
    this.habits.rule.on("change", () => { this.habits.err = ""; });
    this.habits.rule.on("submit", (_e, cx) => this.commitHabit(cx));
    cx.spawn(async (cx) => {
      await this.load();
      await this.loadModeDefaults();
      try { this.data = await models.loadChoices(null); } catch { this.data = null; }
      this.resetRoles();
      this.resetNotes();
      this.resetModes();
      if (this.scope) await this.folderOf(this.scope);
      await this.loadHabits();
      cx.notify();
      await this.pushRemotes();
      cx.notify();
    });
  }

  // Whether a page shows in this scope. space: "local" = only a local space (never Everywhere, never remote).
  shows(id, scope = this.scope) {
    const s = SECTIONS.find((x) => x.id === id);
    if (!s) return false;
    if (s.space === "local") {
      return Boolean(scope) && !spaceById(scope)?.machine && !String(scope).includes("/");
    }
    if (!scope) return true;
    return Boolean(s.space);
  }

  async load() {
    this.raw = await readTextFile(SHEPHERDR_FILE()).catch(() => null);
    try { this.cfg = this.raw ? JSON.parse(this.raw) : {}; } catch { this.cfg = {}; }
    // SHEP-42's assistant.reactions read as agents.reactions: the next change writes it there
    upgradeReactions(this.cfg);
    // Each machine's CLIs, installed and signed in: herdr-task's scheduler checks every 15 minutes.
    try { this.clis = JSON.parse((await readTextFile(CLI_CHECK())) ?? "{}")?.machines ?? {}; } catch { this.clis = {}; }
  }

  // Changes the file as an agent would: read, change, write only if nobody changed it meanwhile.
  change(edit, cx) {
    cx.spawn(async (cx) => { await this.apply(edit); cx.notify(); });
  }

  // Other machines' herdr-task read their own ~/.config/herdr-ide/settings.json: each gets Everywhere, its
  // machine's and its spaces' (by their ids there), marked so it knows which machine it is.
  // A file there without the mark is that machine's own (its own Herdr window): left alone.
  // Unreachable machines are skipped; the next change or opening catches them up.
  // One push at a time: changes made meanwhile go out in one more push after it.
  pushRemotes() {
    if (this.pushing) { this.pushAgain = true; return this.pushing; }
    this.pushing = Promise.all(machineKeys().filter((m) => m !== LOCAL_MACHINE).map(async (m) => {
      const spacesThere = Object.fromEntries(Object.entries(this.cfg.spaces ?? {})
        .filter(([id]) => machineOfSpace(id) === m).map(([id, v]) => [id.split("/").pop(), v]));
      const body = JSON.stringify({ version: 1, pushed_from: "herdr-app", here: m, everywhere: this.cfg.everywhere ?? {},
        machines: this.cfg.machines?.[m] ? { [m]: this.cfg.machines[m] } : {}, spaces: spacesThere }, null, 2);
      const r = await exec("sh", ["-c", PUSH, "sh", body], { on: m }).catch(() => null);
      if (r?.code === 0) this.kept[m] = r.stdout.trim() === "own";
    })).finally(() => {
      this.pushing = null;
      if (this.pushAgain) { this.pushAgain = false; this.pushRemotes(); }
    });
    return this.pushing;
  }

  async apply(edit) {
    for (let i = 0; i < 3; i++) {
      await this.load();
      const next = JSON.parse(JSON.stringify(this.cfg));
      next.version = 1;
      edit(next);
      try {
        await writeTextFile(SHEPHERDR_FILE(), JSON.stringify(next, null, 2) + "\n", this.raw);
        this.cfg = next;
        this.pushRemotes();
        return true;
      } catch {}
    }
    return false;
  }

  // The object a scope writes to: everywhere, or the space's entry (with its folder, name and
  // machine).
  target(next, scope = this.scope) {
    if (!scope) return (next.everywhere ??= {});
    const s = spaceById(scope);
    next.spaces ??= {};
    const own = (next.spaces[scope] ??= {});
    own.folder = this.folders[scope] ?? s?.folder ?? own.folder;
    own.name = s?.name ?? own.name;
    if (s?.machine) own.machine = s.machine;
    return own;
  }

  // The object a scope holds now, if any (for Reset).
  layerOf(cfg, scope = this.scope) {
    return scope ? cfg.spaces?.[scope] : cfg.everywhere;
  }

  drop(own, key, field) {
    if (!own) return;
    if (!field) delete own[key];
    else if (own[key] && typeof own[key] === "object") { delete own[key][field]; if (!Object.keys(own[key]).length) delete own[key]; }
  }

  // As Agent IDE's: setting what this scope would inherit anyway unsets it, so it follows again.
  // Autopilot's Everywhere is always written: what it inherits is this machine's from before, and
  // another machine's may differ.
  set(key, field, value, cx) {
    const follows = !(key === "autopilot" && !this.scope) && JSON.stringify(value) === JSON.stringify(this.inherited(key, field).value);
    this.change((next) => {
      if (follows) return this.drop(this.layerOf(next), key, field);
      const tg = this.target(next);
      if (field) tg[key] = { ...(tg[key] ?? {}), [field]: value };
      else tg[key] = value;
    }, cx);
  }

  // Reset: this scope's own value goes, and what it inherits applies again.
  reset(key, field, cx) {
    cx.spawn(async (cx) => {
      await this.apply((next) => this.drop(this.layerOf(next), key, field));
      if (!field) this.resetRoles();
      cx.notify();
    });
  }

  valueIn(obj, key, field) {
    const o = obj?.[key];
    if (!field) return o ?? undefined;
    return o && typeof o === "object" && o[field] != null ? o[field] : undefined;
  }

  // Where a scope's value comes from, most specific first, ending with the default:
  // [{ level, key, value }] (value undefined: that layer sets none). A space reads its own, then
  // its machine's (only values set before machine scope went), then Everywhere's.
  chain(key, field, scope = this.scope) {
    const out = shepherdrLayers(this.cfg, scope).map((l) => ({ level: l.level, key: l.key, value: this.valueIn(l.obj, key, field) }));
    // Autopilot's default: what Everywhere had before Settings kept it (autopilot-section.js)
    const dflt = key === "autopilot" ? this.ap?.base?.[field] ?? null : field ? SHEPHERDR_DEFAULTS[key]?.[field] ?? null : null;
    out.push({ level: "default", key: null, value: dflt });
    return out;
  }

  // What a setting would be without this scope's own value.
  inherited(key, field) {
    return this.chain(key, field).slice(1).find((x) => x.value !== undefined);
  }

  // "Same as everywhere", or the machine a value set before still comes from.
  sameAs(level, key) {
    return sameAsWords(level, key);
  }

  scopeName(scope = this.scope) {
    if (!scope) return tr(EVERYWHERE);
    // As the sidebar calls it (core/spaces.js): never "~".
    const s = spaceById(scope);
    return s ? spaceName(s, { home: home(), named: Boolean(s.named) }) : this.cfg.spaces?.[scope]?.name ?? "This space";
  }

  // The spaces that set their own value for a setting: [{ id, name }].
  ownSpaces(key, field) {
    return Object.entries(this.cfg.spaces ?? {}).filter(([, v]) => this.valueIn(v, key, field) !== undefined)
      .map(([id, v]) => ({ id, name: spaceById(id) ? this.scopeName(id) : v?.name ?? id }));
  }

  // A row's scope facts (scopeLine() draws them): in a space, whether it's changed there; on
  // Everywhere, which spaces use their own.
  scoped(key, field, reset = null) {
    const id = `${key}-${field ?? "all"}`;
    if (!this.scope) return { id, others: this.ownSpaces(key, field) };
    const inh = this.inherited(key, field);
    return { id, mine: this.valueIn(this.layerOf(this.cfg), key, field) !== undefined, from: this.sameAs(inh.level, inh.key),
      reset: reset ?? ((cx) => this.reset(key, field, cx)) };
  }

  // Into a space's own settings (null: Everywhere's). A page the space doesn't have goes to Agents.
  pickScope(id, cx) {
    const saving = Promise.all([this.flushNotes(), this.flushModes(), this.flushHabits(), autopilotFlush(this)]);
    this.scope = id;
    this.listOpen = null;
    this.levelOpen = false;
    if (!this.shows(this.section)) this.section = "agents";
    this.secFor();
    this.handle.focus();
    cx.spawn(async (cx) => {
      await saving;
      if (id) await this.folderOf(id);
      await this.load();
      this.resetRoles();
      this.resetNotes();
      this.resetModes();
      await this.loadHabits();
      cx.notify();
    });
  }

  // Habits file for this space's project folder (herdr-task habits).
  async loadHabits() {
    const h = this.habits;
    h.edit = null; h.confirm = null; h.err = "";
    h.topic.set_value(""); h.rule.set_value("");
    if (!this.scope || !this.shows("habits")) {
      h.folder = ""; h.path = ""; h.items = [];
      return;
    }
    await this.folderOf(this.scope);
    const folder = this.folders[this.scope] ?? spaceById(this.scope)?.folder ?? "";
    h.folder = folder;
    if (!folder) { h.path = ""; h.items = []; return; }
    const r = await exec(TASK_CLI(), ["habits", "--folder", folder, "--json"]).catch(() => null);
    // exec does not throw on non-zero: keep the previous list rather than wiping it.
    if (r?.code !== 0) return;
    let out = {};
    try { out = JSON.parse(String(r?.stdout ?? "").trim() || "{}"); } catch { out = {}; }
    h.path = out.path || "";
    h.items = parseHabits(typeof out.text === "string" ? out.text : "");
    h.fromCache = {};
    h.popup = null;
  }

  // Pending add/edit is discarded on close or scope change (saves already went through writeHabits).
  flushHabits() {
    this.habits.edit = null;
    this.habits.confirm = null;
    this.habits.err = "";
    this.habits.popup = null;
    return Promise.resolve(false);
  }

  // Load a history message for a habit's from: hN (cached; opens the read-only popup).
  openHabitFrom(id, cx) {
    const h = this.habits;
    if (!id || !h.folder) return;
    const cached = h.fromCache[id];
    if (cached && cached !== "loading") {
      h.popup = cached === "missing" ? { id, missing: true } : { ...cached };
      cx.notify();
      return;
    }
    h.popup = { id, loading: true };
    h.fromCache[id] = "loading";
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await exec(TASK_CLI(), ["history", "get", id, "--folder", h.folder, "--json"]).catch(() => null);
      let msg = null;
      try { msg = JSON.parse(r?.stdout || "null"); } catch {}
      if (r?.code === 0 && msg?.id && msg.text != null) {
        h.fromCache[id] = { id: msg.id, role: msg.role, at: msg.at, text: msg.text };
        if (h.popup?.id === id) h.popup = { ...h.fromCache[id] };
      } else {
        h.fromCache[id] = "missing";
        if (h.popup?.id === id) h.popup = { id, missing: true };
      }
      cx.notify();
    });
  }

  // Writes `items` to the habits file (empty removes it). Returns whether it wrote.
  writeHabits(items) {
    const h = this.habits;
    if (!h.folder) return Promise.resolve(false);
    const text = serializeHabits(items);
    const tmp = `${dirs().roots.state}/habits-edit-${Date.now()}.tmp`;
    return writeTextFile(tmp, text)
      .then(() => exec(TASK_CLI(), ["habits", "--folder", h.folder, "--from", tmp]))
      .then(async (r) => {
        await exec("rm", ["-f", tmp]).catch(() => {});
        // exec does not throw on non-zero: treat a failed write as a failed save.
        if (r?.code !== 0) throw new Error((r?.stderr || r?.stdout || "habits write failed").trim());
        h.items = items;
        return true;
      })
      .catch(async () => { await exec("rm", ["-f", tmp]).catch(() => {}); return false; });
  }

  startHabitEdit(at, cx) {
    const h = this.habits;
    h.confirm = null; h.err = "";
    if (at === "new") {
      h.edit = "new";
      h.topic.set_value(""); h.rule.set_value("");
    } else {
      const item = h.items[at];
      if (!item) return;
      h.edit = at;
      h.topic.set_value(item.topic); h.rule.set_value(item.rule);
    }
    // Keep the dialog's focus handle, then focus the topic box after the form is drawn (same as prompt-chat).
    this.handle.focus();
    cx.notify();
    cx.timer.after(50, () => this.habits.topic.focus());
  }

  cancelHabitEdit(cx) {
    this.habits.edit = null; this.habits.err = "";
    this.habits.topic.set_value(""); this.habits.rule.set_value("");
    cx.notify();
  }

  commitHabit(cx) {
    const h = this.habits;
    if (h.edit == null) return;
    const topic = h.topic.value().trim();
    const rule = h.rule.value().trim();
    if (!topicOk(topic)) { h.err = HABITS_W.badTopic; cx.notify(); return; }
    if (!rule) { h.err = HABITS_W.badRule; cx.notify(); return; }
    const i = typeof h.edit === "number" ? h.edit : -1;
    // Drop the row being edited and any other with the same topic (newest wins).
    const next = h.items.filter((x, n) => n !== i && x.topic !== topic);
    const prev = i >= 0 ? h.items[i] : null;
    // Settings manual add: added=now, from: settings. Edits keep prior provenance.
    const row = i >= 0
      ? { topic, rule, ...(prev?.added ? { added: prev.added } : {}), ...(prev?.from ? { from: prev.from } : {}) }
      : { topic, rule, added: new Date().toISOString(), from: "settings" };
    if (i >= 0) next.splice(Math.min(i, next.length), 0, row);
    else next.push(row);
    cx.spawn(async (cx) => {
      const ok = await this.writeHabits(next);
      if (ok) {
        h.edit = null; h.err = "";
        h.topic.set_value(""); h.rule.set_value("");
        h.savedAt = Date.now();
      } else h.err = "Couldn't save.";
      cx.notify();
      if (ok) cx.timer.after(2100, (cx) => cx.notify());
    });
  }

  removeHabit(at, cx) {
    const h = this.habits;
    if (at < 0 || at >= h.items.length) return;
    const next = h.items.filter((_, n) => n !== at);
    h.confirm = null;
    if (h.edit === at) this.cancelHabitEdit(cx);
    else if (typeof h.edit === "number" && h.edit > at) h.edit -= 1;
    cx.spawn(async (cx) => {
      const ok = await this.writeHabits(next);
      if (ok) h.savedAt = Date.now();
      cx.notify();
      if (ok) cx.timer.after(2100, (cx) => cx.notify());
    });
  }

  // Secrets' Add is for the space whose settings these are, else Everywhere.
  secFor() {
    this.sec.scope = this.scope ? { scope: "space", machine: null, space: this.scope } : { scope: "everywhere", machine: null, space: null };
  }

  // A space's task folder (its repo root), on its own machine.
  async folderOf(id) {
    const s = spaceById(id);
    if (!s || this.folders[id]) return;
    const r = await exec("git", ["-C", s.folder || home(), "rev-parse", "--show-toplevel"], { on: s.machine ?? null }).catch(() => null);
    this.folders[id] = r?.code === 0 ? r.stdout.trim() : s.folder;
  }

  // The CLI a worker runs here, and the other one (an unset Reviewer and Backup use it).
  otherCli() {
    const worker = shepherdrFor(this.cfg, this.scope).worker?.agent ?? "claude";
    return worker === "codex" ? "claude" : "codex";
  }

  // The model buttons start from what applies in this scope. An unset role shows what runs: the
  // CLI's own defaults, and for the Reviewer the other CLI's (its button says "Other CLI").
  resetRoles() {
    const eff = shepherdrFor(this.cfg, this.scope);
    for (const r of ROLES) {
      let sel = eff[r.id] ?? null;
      const unset = !sel;
      if (!sel && r.id === "reviewer" && this.data?.menus?.[this.otherCli()]) {
        const o = this.otherCli();
        sel = { agent: o, model: this.data.menus[o].models[0]?.id ?? null, effort: null, fast: false, perm: this.data.permDefault?.[o] ?? null };
      }
      sel ??= this.data?.defaults ?? null;
      this.roles[r.id] = { ...(this.roles[r.id] ?? {}), sel: sel ? { ...sel } : null, data: this.data, saved: JSON.stringify(sel), unset };
    }
  }

  // A model button's choice changed (it changes coord.sel itself): write it to this scope.
  saveRoles(cx) {
    for (const r of ROLES) {
      const c = this.roles[r.id];
      if (!c?.sel) continue;
      const now = JSON.stringify(c.sel);
      if (now === c.saved) continue;
      c.saved = now;
      c.unset = false;
      this.set(r.id, null, { ...c.sel }, cx);
    }
  }

  // The notes' boxes show what applies in this scope.
  resetNotes() {
    const k = shepherdrFor(this.cfg, this.scope).tasks;
    for (const n of NOTES) {
      const note = this.notes[n.id];
      note.saved = k[n.field] ?? "";
      note.box.set_value(note.saved);
    }
  }

  // Writes the notes changed since they were saved to `scope` (taken when called). Resolves with
  // the notes it wrote, when the last write is in the file.
  flushNotes(scope = this.scope) {
    const changed = NOTES.filter((n) => this.notes[n.id].box.value() !== this.notes[n.id].saved);
    if (!changed.length) return (this.writing ?? Promise.resolve()).then(() => []);
    const values = Object.fromEntries(changed.map((n) => [n.field, (this.notes[n.id].saved = this.notes[n.id].box.value())]));
    this.writing = this.apply((next) => { const tg = this.target(next, scope); tg.tasks = { ...(tg.tasks ?? {}), ...values }; });
    return this.writing.then((ok) => (ok ? changed.map((n) => n.id) : []));
  }

  // Saves the notes, then "Saved" beside each one written, for two seconds.
  saveNotes(cx) {
    cx.spawn(async (cx) => {
      const ids = await this.flushNotes();
      const at = Date.now();
      for (const id of ids) this.notes[id].savedAt = at;
      cx.notify();
      if (ids.length) cx.timer.after(2100, (cx) => cx.notify());
    });
  }

  resetNote(id, cx) {
    cx.spawn(async (cx) => {
      await this.apply((next) => this.drop(this.layerOf(next), "tasks", NOTES.find((n) => n.id === id).field));
      this.resetNotes();
      cx.notify();
    });
  }

  // Extra modes ship in mods/chat/modes. The orchestrator is the assistant template the coordinator
  // is given when a chat starts, not a second file.
  async loadModeDefaults() {
    const dir = `${appHome()}/mods/chat/modes`;
    const defaults = {};
    for (const id of MODE_ORDER) {
      const file = id === MODE_DEFAULT ? `${dirs().templates}/assistant.md` : `${dir}/${id}.md`;
      defaults[id] = parseMode(await readTextFile(file).catch(() => "")).body;
    }
    this.modeDefaults = defaults;
  }

  // Everywhere's orchestrator edit is the template itself, so the next start loads these words.
  async writeAssistant(body) {
    const path = `${dirs().templates}/assistant.md`;
    const src = await readTextFile(path).catch(() => "");
    const head = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(src ?? "");
    const file = `${head ? src.slice(0, head[0].length) : "---\nname: assistant\ndescription: Coordinates the work in one Herdr space.\ncommand: claude\n---\n"}${body.trim()}\n`;
    await writeTextFile(path, file, src ? src : null);
    this.modeDefaults[MODE_DEFAULT] = body.trim();
  }

  // What this scope would get without its own text: Everywhere's, or the shipped prompt.
  inheritedMode(id, scope = this.scope) {
    if (!scope) return this.modeDefaults[id] ?? "";
    const cfg = JSON.parse(JSON.stringify(this.cfg ?? {}));
    if (cfg.spaces?.[scope]?.modes) delete cfg.spaces[scope].modes[id];
    return modeBody(id, { defaults: this.modeDefaults, cfg, scope });
  }

  resetModes() {
    for (const id of MODE_ORDER) {
      const mode = this.modeBoxes[id];
      mode.gen = 0;
      mode.saved = modeBody(id, { defaults: this.modeDefaults, cfg: this.cfg, scope: this.scope });
      mode.box.set_value(mode.saved);
    }
  }

  flushModes(scope = this.scope) {
    const changed = MODE_ORDER.filter((id) => this.modeBoxes[id].box.value() !== this.modeBoxes[id].saved);
    if (!changed.length) return (this.writing ?? Promise.resolve()).then(() => []);
    const values = Object.fromEntries(changed.map((id) => {
      const mode = this.modeBoxes[id];
      mode.saved = mode.box.value();
      return [id, mode.saved];
    }));
    const orchestrator = !scope && changed.includes(MODE_DEFAULT) && values[MODE_DEFAULT].trim()
      && values[MODE_DEFAULT].trim() !== (this.modeDefaults[MODE_DEFAULT] ?? "").trim();
    this.writing = (orchestrator ? this.writeAssistant(values[MODE_DEFAULT]) : Promise.resolve()).then(() => this.apply((next) => {
      const tg = this.target(next, scope);
      const modes = { ...(tg.modes ?? {}) };
      for (const id of changed) {
        // The template is the Everywhere copy. A settings copy would be a second prompt.
        if (id === MODE_DEFAULT && !scope) { delete modes[id]; continue; }
        if (!values[id].trim() && id === MODE_DEFAULT) { delete modes[id]; continue; }
        if (values[id] === this.inheritedMode(id, scope)) delete modes[id];
        else modes[id] = values[id];
      }
      if (Object.keys(modes).length) tg.modes = modes;
      else delete tg.modes;
    }));
    return this.writing.then((ok) => (ok ? changed : []));
  }

  saveModes(cx) {
    cx.spawn(async (cx) => {
      const ids = await this.flushModes();
      const at = Date.now();
      for (const id of ids) this.modeBoxes[id].savedAt = at;
      cx.notify();
      if (ids.length) cx.timer.after(2100, (cx) => cx.notify());
    });
  }

  // A bar button: wrap the selection (or the current lines) and keep the keyboard in the editor.
  markMode(id, kind) {
    const box = this.modeBoxes[id]?.box;
    if (!box) return;
    const range = box.selected_range() ?? { start: box.value().length, end: box.value().length };
    const hit = applyMark(box.value(), range.start, range.end, kind);
    box.set_selected_range({ start: hit.from, end: hit.to });
    box.replace(hit.next);
    box.set_selected_range({ start: hit.selStart, end: hit.selEnd });
    box.focus();
  }

  // Bold, italic, underline and the other marks, over the Markdown editor.
  modeBar(t, id) {
    const marks = [
      ["bold", "B", "Bold", (el) => el.font_weight(700)],
      ["italic", "I", "Italic", (el) => el.italic()],
      ["under", "U", "Underline", (el) => el.underline()],
      ["strike", "S", "Strikethrough", (el) => el.line_through()],
      ["code", "</>", "Code", null],
      ["heading", "H", "Heading", null],
      ["list", "•", "List", null],
      ["quote", ">", "Quote", null],
    ];
    return h_flex().h(32).px(6).gap(2).flex_none().items_center().border_b(1).border_color(t.border)
      .children(marks.map(([key, label, tip, style]) => {
        const el = div().id(`mode-mark-${key}`).h(24).min_w(24).px(6).flex().items_center().justify_center().rounded(4)
          .text_size(12).font_medium().text_color(t.foreground).cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .tooltip(tr(tip))
          .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.markMode(id, key); cx.notify(); });
        return (style ? style(el) : el).child(tr(label));
      }));
  }

  resetMode(id, cx) {
    cx.spawn(async (cx) => {
      await this.apply((next) => this.drop(this.layerOf(next), "modes", id));
      this.resetModes();
      cx.notify();
    });
  }

  // Escape, a click beside the window, and Herdr's own close: a note typed a moment ago is
  // still saved.
  close() {
    this.closed = true;
    dropKeys(HOLDER);
    const saving = Promise.all([this.flushNotes(), this.flushModes(), this.flushHabits(), autopilotFlush(this)]);
    this.sec?.value.set_value("");
    closeOverlay(props().overlay);
    return saving;
  }

  // A text file in an editor over this window (mods/coordinator's instructions view); this
  // window and the layout stay as they are.
  edit(f) {
    openOverlay({ mod: "coordinator", kind: "dialog", width: 760, height: 0.8, props: { view: "instructions", file: f.file, role: f.id, title: f.title } });
  }

  // Pieces --------------------------------------------------------------------

  title(t, text) {
    return div().pb(6).text_size(TEXT.title).font_semibold().text_color(t.foreground).child(tr(text));
  }

  // A small dim heading over a group of rows, in sentence case.
  heading(t, text) {
    return div().pt(22).pb(2).text_size(TEXT.label).font_medium().text_color(t.dim).child(tr(text));
  }

  // One setting: its name and one line on the left, the control on the right, the scope line
  // (scoped(), or `under` as given) under the words, and `below` (a text box) under all of it.
  row(t, title, about, control, sc = null, below = null, under = null) {
    const line = under ?? (sc ? this.scopeLine(t, sc) : null);
    return v_flex().w_full().gap(10).py(12).border_b(1).border_color(t.border)
      .child(h_flex().w_full().gap(16).items_center()
        .child(v_flex().flex_1().min_w(0).gap(3)
          .child(div().text_size(TEXT.body).font_medium().text_color(t.foreground).child(tr(title)))
          .when(Boolean(about), (el) => el.child(typeof about === "string"
            ? div().text_size(TEXT.label).line_height("17px").text_color(t.dim).child(tr(about)) : about))
          .when(Boolean(line), (el) => el.child(tr(line))))
        .when(Boolean(control), (el) => el.child(div().flex_none().child(tr(control)))))
      .when(Boolean(below), (el) => el.child(tr(below)));
  }

  // In a space: "Set for this space · Reset" or "Inherited from Everywhere". On Everywhere: "2
  // spaces set their own", which opens the list of them (each opens its settings).
  scopeLine(t, sc) {
    const line = h_flex().gap(6).items_center().text_size(TEXT.label);
    if (this.scope) {
      return sc.mine
        ? line.child(div().text_color(t.muted).child(tr(CHANGED_HERE))).child(div().text_color(t.dim).child("·"))
          .child(div().child(link(`reset-${sc.id}`, RESET, (_e, cx) => sc.reset(cx))))
        : line.child(div().text_color(t.dim).child(tr(sc.from)));
    }
    if (!sc.others?.length) return null;
    const open = this.listOpen === sc.id;
    const n = sc.others.length;
    return v_flex().gap(4)
      .child(line.child(link(`own-${sc.id}`, spacesOwn(n),
        () => { this.listOpen = open ? null : sc.id; })))
      .when(open, (el) => el.child(h_flex().flex_wrap().gap(12).children(sc.others.map((o) => spaceById(o.id)
        ? link(`own-${sc.id}-${o.id}`, o.name, (_e, cx) => this.pickScope(o.id, cx))
        : div().text_size(TEXT.label).text_color(t.dim).child(tr(o.name))))));
  }

  stepper(t, id, value, onMinus, onPlus) {
    const b = (k, label, f) => div().id(`${id}-${k}`).w(H.sm).h_full().flex().items_center().justify_center().cursor_pointer()
      .text_size(TEXT.body).text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click(f).child(tr(label));
    return h_flex().h(H.sm).items_center().rounded(RADIUS.control).border_1().border_color(t.input).bg(t.background).overflow_hidden()
      .child(b("minus", "−", onMinus))
      .child(div().min_w(48).px(6).text_size(TEXT.label).text_color(t.foreground).flex().justify_center().whitespace_nowrap().child(String(value)))
      .child(b("plus", "+", onPlus));
  }

  // Sections -------------------------------------------------------------

  // Notify (notify.js), as Agent IDE's: what reaches you from a space's Assistant. A space's own
  // is set in its settings or its sidebar menu.
  notify(t) {
    const sc = this.scope;
    const st = shared("notify") ?? {};
    const value = sc ? notifyOf(sc) : notifyEverywhere();
    const pick = (v) => (sc ? setNotify(sc, v) : setNotifyEverywhere(v));
    const mk = sc ? machineOfSpace(sc) : null;
    const facts = sc
      ? { id: "notify", mine: notifyOwn(sc), from: this.sameAs(notifyMachineOwn(mk) ? "machine" : "everywhere", mk),
          reset: (cx) => { setNotify(sc, null); cx.notify(); } }
      : { id: "notify", others: Object.entries(st.spaces ?? {}).filter(([, v]) => NOTIFY.includes(v))
          .map(([id]) => ({ id, name: spaceById(id)?.name ?? id })) };
    // Machines that set their own before machine scope went: still applied, shown with Reset.
    const ownMachines = sc ? [] : Object.entries(st.machines ?? {}).filter(([, v]) => NOTIFY.includes(v));
    return v_flex()
      .child(this.title(t, page("notify")))
      .child(this.row(t, page("notify"), NOTIFY_ABOUT,
        segmented("notify", NOTIFY.map((v) => [v, v]), value, (v) => pick(v)), facts))
      .children(ownMachines.map(([key, v]) => this.row(t, machineLabel(key), notifyMachineAbout(v),
        button(`notify-reset-${key}`, RESET, { kind: "plain", onClick: () => setNotifyMachine(key, null) }))));
  }

  agents(t, cx) {
    this.saveRoles(cx);
    return v_flex()
      .child(this.title(t, page("agents")))
      .children(ROLES.map((r) => this.roleRow(t, r, cx)))
      .child(this.backupRow(t))
      .child(this.reactionsRow(t))
      .child(feedbackRow(this, t))
      .children([feedbackRepoRow(this, t)].filter(Boolean));
  }

  // A role: its model button and, on Everywhere, "Edit instructions" (the same for every space).
  // An unset Reviewer's button says what runs: "Other CLI (Codex)".
  roleRow(t, r, cx) {
    const c = this.roles[r.id];
    const label = r.id === "reviewer" && c?.unset ? otherCliWords(this.otherCli()).replace(/^Other CLI \((.*)\)$/, (_, n) => trf("Other CLI ({0})", n)) : undefined;
    const control = h_flex().gap(8).items_center()
      .child(c?.sel ? models.modelButton(t, c, { label }, cx) : div().text_size(TEXT.label).text_color(t.dim).child(tr(LOADING_AGENTS)))
      .when(!this.scope && r.id === "reviewer" && c && !c.unset,
        (el) => el.child(button("reviewer-other", USE_OTHER_CLI, { kind: "plain", onClick: (_e, cx) => this.reset("reviewer", null, cx) })))
      .when(!this.scope, (el) => el.child(button(`edit-${r.id}`, EDIT_INSTRUCTIONS,
        { onClick: () => this.edit({ id: r.id, title: r.told, file: `${TEMPLATES()}/${r.file}` }) })));
    return this.row(t, r.title, r.about, control, this.scoped(r.id, null));
  }

  // Reactions, for every agent (herdr-task's reactions.py): Assistants, task workers,
  // automation runs and agent tabs react to some of your messages with an emoji; off, none does.
  reactionsRow(t) {
    const on = shepherdrFor(this.cfg, this.scope).agents.reactions !== false;
    return this.row(t, REACTIONS.title, REACTIONS.about,
      toggleSwitch("reactions", on, (next, _e, cx) => this.set("agents", "reactions", next, cx)), this.scoped("agents", "reactions"));
  }

  // Backup (herdr-task's takeover.py): the other CLI takes over a task, once, when its agent
  // can't go on. One switch: on is unset (the other CLI), off is "off". A value set before to a
  // named CLI still applies, and shows as on. A machine where the other CLI can't is one dim line.
  backupRow(t) {
    const chain = this.chain("backup", "agent");
    const value = chain.find((x) => x.value !== undefined)?.value ?? null;
    const on = value !== "off";
    const other = value && value !== "off" ? value : this.otherCli();
    // The machines this scope reaches (the check names this computer ""): all of them for Everywhere.
    const m = this.scope ? machineOfSpace(this.scope) : null;
    const problem = on ? backupProblem(this.clis, m, other, trf, tr) : "";
    const about = BACKUP.about;
    // Turning it on follows what it would get anyway when that is on, else names the other CLI.
    const flip = (_next, _e, cx) => {
      if (on) return this.set("backup", "agent", "off", cx);
      const inh = this.inherited("backup", "agent").value;
      this.set("backup", "agent", inh !== "off" ? inh : this.otherCli(), cx);
    };
    return this.row(t, BACKUP.title, problem ? v_flex().gap(2)
      .child(div().text_size(TEXT.label).line_height("17px").text_color(t.dim).child(tr(about)))
      .child(div().text_size(TEXT.label).line_height("17px").text_color(t.dim).child(tr(problem))) : about,
      toggleSwitch("backup", on, flip), this.scoped("backup", "agent"));
  }

  tasks(t) {
    const k = shepherdrFor(this.cfg, this.scope).tasks;
    const step = (field, d, lo, hi) => (_e, cx) => this.set("tasks", field, Math.max(lo, Math.min(hi, (k[field] ?? 0) + d)), cx);
    const rounds = Math.max(0, parseInt(k.review_rounds, 10) || 0);
    // Archive Done after, in days ("off" and 0: never).
    const days = Math.max(0, parseInt(k.archive_after, 10) || 0);
    const autoOn = shepherdrFor(this.cfg, this.scope).automations.enabled !== false;
    const base = baseRow(this, t);
    const branch = branchRow(this, t);
    return v_flex()
      .child(this.title(t, page("tasks")))
      .child(this.row(t, rowTitle("tasks.merge"), ABOUT["tasks.merge"],
        segmented("merge", MERGE, k.merge, (v, _e, cx) => this.set("tasks", "merge", v, cx)), this.scoped("tasks", "merge")))
      .child(this.row(t, rowTitle("tasks.review_rounds"), ABOUT["tasks.review_rounds"],
        segmented("rounds", withValue(ROUNDS, rounds, roundsWord), rounds, (v, _e, cx) => this.set("tasks", "review_rounds", v, cx)),
        this.scoped("tasks", "review_rounds")))
      .when(rounds > 0, (el) => el.child(this.row(t, rowTitle("tasks.must_fix"), ABOUT["tasks.must_fix"],
        segmented("mustfix", MUST_FIX, k.must_fix, (v, _e, cx) => this.set("tasks", "must_fix", v, cx)), this.scoped("tasks", "must_fix"))))
      // As Agent IDE's task agents: one artifact of real proof the Accept card links to. Only a
      // line in each brief's Settings block (herdr-task's Proof line); a task may turn it off.
      .child(this.row(t, rowTitle("tasks.proof"), ABOUT["tasks.proof"],
        toggleSwitch("proof", k.proof !== false, (next, _e, cx) => this.set("tasks", "proof", next, cx)), this.scoped("tasks", "proof")))
      .child(this.row(t, rowTitle("tasks.max_running"), ABOUT["tasks.max_running"],
        this.stepper(t, "running", k.max_running, step("max_running", -1, 1, 10), step("max_running", 1, 1, 10)),
        this.scoped("tasks", "max_running")))
      // Done tasks archive themselves after this many days (herdr-task's tick): out of every list
      // and count, still kept. 0 is Off.
      .child(this.row(t, rowTitle("tasks.archive_after"), ABOUT["tasks.archive_after"],
        segmented("archive", withValue(ARCHIVE, days, daysWord), days, (v, _e, cx) => this.set("tasks", "archive_after", v, cx)),
        this.scoped("tasks", "archive_after")))
      // Per repo (a space's scope is its repo): off, its tasks work in the folder itself, as in a
      // folder without git, and the Assistant queues tasks that touch the same files.
      .child(this.row(t, rowTitle("tasks.worktrees"), ABOUT["tasks.worktrees"],
        toggleSwitch("worktrees", k.worktrees !== false, (next, _e, cx) => this.set("tasks", "worktrees", next, cx)),
        this.scoped("tasks", "worktrees")))
      .when(Boolean(base), (el) => el.child(tr(base)))
      .when(Boolean(branch), (el) => el.child(tr(branch)))
      .child(this.row(t, rowTitle("automations.enabled"), ABOUT["automations.enabled"],
        toggleSwitch("auto", autoOn, (next, _e, cx) => this.set("automations", "enabled", next, cx)),
        this.scoped("automations", "enabled")))
      .children(NOTES.map((n) => this.noteRow(t, n)));
  }

  // One card per mode. The orchestrator is first and marked as the default the chat starts in.
  modeTabs(t, id) {
    return div().flex().flex_wrap().gap(8).children(MODE_ORDER.map((k) => {
      const meta = MODE_META[k];
      const on = k === id;
      return v_flex().id(`mode-tab-${k}`).min_w(200).flex_1().px(14).py(12).gap(6).rounded(10).cursor_pointer()
        .border_1().border_color(on ? t.accent : t.border).bg(on ? t.selected : t.raised)
        .hover((s) => on ? s : s.border_color(t.input).bg(t.hover))
        .on_click((_e, cx) => { cx.stop_propagation(); this.modeTab = k; cx.notify(); })
        .child(h_flex().gap(8).items_center()
          .when(Boolean(meta.star), (el) => el.child(div().text_size(14).text_color(t.accent).child("★")))
          .child(div().flex_1().min_w(0).text_size(14).font_medium().text_color(t.foreground).child(tr(meta.name)))
          .when(Boolean(meta.star), (el) => el.child(div().flex_none().text_size(11).text_color(t.accent).child(tr("Default")))))
        .child(div().text_size(12).line_height("16px").text_color(t.muted).child(tr(meta.description)));
    }));
  }

  // This space's Assistant habits (outside the repo): a managed list with edit/remove.
  habitsPage(t) {
    const h = this.habits;
    const saved = Date.now() - h.savedAt < 2000;
    const path = h.path ? tilde(h.path) : "";
    const field = (id, box, flex) => div().id(id).h(H.lg).when(flex, (el) => el.flex_1().min_w(0)).when(!flex, (el) => el.w(140))
      .px(9).flex().items_center().rounded(RADIUS.control).border_1().border_color(t.input).bg(t.background)
      .child(Input.new(box).w_full().text_size(TEXT.body).text_color(t.foreground));
    const iconBtn = (id, icon, tip, fn, danger = false) => div().id(id).size(H.sm).flex_none().flex().items_center().justify_center()
      .rounded(RADIUS.control).cursor_pointer().text_color(danger ? t.blocked : t.muted)
      .hover((st) => st.bg(t.hover).text_color(danger ? t.blocked : t.foreground))
      .on_click((_e, cx) => { cx.stop_propagation(); fn(cx); })
      .child(svg(I(icon)).size(14));
    const small = (id, label, fn, kind = "secondary") => h_flex().id(id).h(H.sm).px(8).flex_none().items_center().rounded(RADIUS.control)
      .cursor_pointer().text_size(TEXT.label).font_medium()
      .when(kind === "primary", (el) => el.bg(t.solid).text_color(t.solid_foreground).hover((st) => st.opacity(0.88)))
      .when(kind === "secondary", (el) => el.border_1().border_color(t.border).bg(t.raised).text_color(t.foreground).hover((st) => st.bg(t.hover)))
      .when(kind === "ghost", (el) => el.text_color(t.muted).hover((st) => st.bg(t.hover).text_color(t.foreground)))
      .when(kind === "danger", (el) => el.bg(t.blocked).text_color(t.background).hover((st) => st.opacity(0.88)))
      .on_click((_e, cx) => { cx.stop_propagation(); fn(cx); }).child(tr(label));
    const form = (key) => v_flex().id(`habit-form-${key}`).w_full().gap(8).py(10).border_b(1).border_color(t.border)
      .child(h_flex().gap(8).items_center()
        .child(v_flex().gap(3).child(div().text_size(TEXT.label).text_color(t.dim).child(tr(HABITS_W.topic))).child(field("habit-topic", h.topic, false)))
        .child(v_flex().flex_1().min_w(0).gap(3).child(div().text_size(TEXT.label).text_color(t.dim).child(tr(HABITS_W.rule))).child(field("habit-rule", h.rule, true))))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).text_size(TEXT.label).text_color(h.err ? t.blocked : t.dim).child(tr(h.err || "")))
        .child(small(`habit-save-${key}`, HABITS_W.save, (cx) => this.commitHabit(cx), "primary"))
        .child(small(`habit-cancel-${key}`, HABITS_W.cancel, (cx) => this.cancelHabitEdit(cx), "ghost")));
    const rows = h.items.map((item, at) => {
      if (h.edit === at) return form(at);
      const fromId = habitFromId(item.from);
      const when = habitDate(item.added);
      return h_flex().id(`habit-row-${at}`).w_full().gap(10).py(10).items_center().border_b(1).border_color(t.border)
        .child(svg(I("bookmark")).size(14).flex_none().text_color(t.dim))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(h_flex().w_full().gap(8).items_center()
            .child(div().flex_1().min_w(0).text_size(TEXT.body).font_medium().font_family("JetBrains Mono").text_color(t.foreground).child(tr(item.topic)))
            .when(Boolean(when), (el) => el.child(div().flex_none().text_size(TEXT.id).text_color(t.dim).child(tr(when))))
            .when(Boolean(fromId), (el) => el.child(div().id(`habit-from-${at}`).flex_none().px(6).h(20).flex().items_center()
              .rounded(RADIUS.control).cursor_pointer().text_size(TEXT.id).font_family("JetBrains Mono").text_color(t.accent)
              .hover((st) => st.bg(t.hover))
              .on_click((_e, cx) => { cx.stop_propagation(); this.openHabitFrom(fromId, cx); })
              .child(tr(fromId)))))
          .child(div().text_size(TEXT.label).line_height("17px").text_color(t.muted).child(tr(item.rule))))
        .when(h.confirm === at, (el) => el
          .child(small(`habit-rm-yes-${at}`, HABITS_W.remove, (cx) => this.removeHabit(at, cx), "danger"))
          .child(small(`habit-rm-no-${at}`, HABITS_W.cancel, (cx) => { h.confirm = null; cx.notify(); }, "ghost")))
        .when(h.confirm !== at, (el) => el
          .child(iconBtn(`habit-edit-${at}`, "square-pen", HABITS_W.edit, (cx) => this.startHabitEdit(at, cx)))
          .child(iconBtn(`habit-rm-${at}`, "trash", HABITS_W.remove, (cx) => { h.confirm = at; h.edit = null; cx.notify(); }, true)));
    });
    const pop = h.popup;
    const popup = !pop ? null : v_flex().id("habit-from-popup").w_full().gap(8).p(12).rounded(RADIUS.control)
      .border_1().border_color(t.border).bg(t.raised)
      .child(h_flex().w_full().items_center().gap(8)
        .child(div().flex_1().min_w(0).text_size(TEXT.label).font_medium().text_color(t.foreground).child(tr(HABITS_W.fromMsg)))
        .when(Boolean(pop.id), (el) => el.child(div().font_family("JetBrains Mono").text_size(TEXT.id).text_color(t.dim).child(tr(pop.id))))
        .child(small("habit-from-close", HABITS_W.closeMsg, (cx) => { h.popup = null; cx.notify(); }, "ghost")))
      .when(Boolean(pop.loading), (el) => el.child(div().text_size(TEXT.body).text_color(t.dim).child(tr(HABITS_W.loadingMsg))))
      .when(Boolean(pop.missing), (el) => el.child(div().text_size(TEXT.body).text_color(t.dim).child(tr(HABITS_W.noMsg))))
      .when(Boolean(pop.text != null && !pop.loading && !pop.missing), (el) => el
        .child(h_flex().gap(8).items_center()
          .child(div().text_size(TEXT.id).text_color(t.dim).child(tr(pop.role || "")))
          .child(div().text_size(TEXT.id).text_color(t.dim).child(tr(habitDate(pop.at ? new Date(pop.at).toISOString() : "")))))
        .child(div().text_size(TEXT.body).line_height("20px").text_color(t.foreground).child(tr(pop.text))));
    return v_flex().gap(14)
      .child(h_flex().w_full().items_center().gap(10)
        .child(div().flex_1().child(this.title(t, page("habits"))))
        .when(saved, (el) => el.child(div().text_size(TEXT.label).text_color(t.dim).child(tr(SAVED))))
        .when(h.edit !== "new", (el) => el.child(small("habit-add", HABITS_W.add, (cx) => this.startHabitEdit("new", cx), "secondary"))))
      .child(div().text_size(TEXT.label).line_height("17px").text_color(t.dim).child(tr(HABITS_ABOUT)))
      .when(Boolean(path), (el) => el.child(div().font_family("JetBrains Mono").text_size(TEXT.id).text_color(t.dim).child(tr(path))))
      .when(Boolean(popup), (el) => el.child(tr(popup)))
      .when(h.edit === "new", (el) => el.child(form("new")))
      .when(!h.items.length && h.edit !== "new", (el) => el.child(div().py(12).text_size(TEXT.body).text_color(t.dim).child(tr(HABITS_W.none))))
      .children(rows);
  }

  // Orchestrator, planning, debugging, dialogue. The editor shows the prompt body, not its title.
  // A space keeps its own; Reset returns the inherited one. Everywhere's orchestrator is the template.
  modes(t) {
    const id = MODE_ORDER.includes(this.modeTab) ? this.modeTab : MODE_DEFAULT;
    const meta = MODE_META[id];
    const mode = this.modeBoxes[id];
    const saved = Date.now() - mode.savedAt < 2000;
    const box = v_flex().w_full().h(332).rounded(RADIUS.control).border_1().border_color(t.input).bg(t.background).overflow_hidden()
      .child(this.modeBar(t, id))
      .child(div().flex_1().min_h(0).child(Editor.new(mode.box).size_full()));
    return v_flex().gap(14)
      .child(this.title(t, page("modes")))
      .child(div().text_size(TEXT.label).line_height("17px").text_color(t.dim).child(tr(MODE_ABOUT)))
      .child(this.modeTabs(t, id))
      .child(this.row(t, meta.name, meta.description,
        saved ? div().text_size(TEXT.label).text_color(t.dim).child(tr(SAVED)) : null,
        id === MODE_DEFAULT && !this.scope ? null : this.scoped("modes", id, (cx) => this.resetMode(id, cx)), box));
  }

  // A note: its title and what it's for, then the text box under them, as wide as the page.
  noteRow(t, n) {
    const note = this.notes[n.id];
    const sc = this.scoped("tasks", n.field, (cx) => this.resetNote(n.id, cx));
    const saved = Date.now() - note.savedAt < 2000;
    // A command (Before the agent starts) in monospace, as the heartbeat's box.
    const mono = (el) => (n.mono ? el.font_family("JetBrains Mono") : el);
    const box = div().relative().w_full()
      .child(mono(Textarea.new(note.box).w_full().px(10).py(8).rounded(RADIUS.control).border(1)
        .border_color(this.noteFocus === n.id ? t.accent : t.input).bg(t.background)
        .text_size(TEXT.body).line_height("19px").text_color(t.foreground)))
      .when(!note.box.value(), (el) => el.child(mono(div().absolute().top(9).left(11).right(11)
        .text_size(TEXT.body).line_height("19px").text_color(t.dim)).child(tr(n.example))));
    return this.row(t, n.title, n.about, saved ? div().text_size(TEXT.label).text_color(t.dim).child(tr(SAVED)) : null, sc, box);
  }

  // The level switch, at the top of a page a space can set its own of: "Applies to" and a picker
  // (Everywhere, then every space by machine), and under it what that level means (a space's
  // machine and folder). A page that is one for every space says so instead.
  levelBar(t) {
    if (!SECTIONS.find((s) => s.id === this.section)?.space) {
      return div().pb(14).text_size(TEXT.label).line_height("17px").text_color(t.dim).child(tr(LEVEL.global));
    }
    const sp = this.scope ? spaceById(this.scope) : null;
    const where = machineLabel(machineOfSpace(this.scope ?? ""));
    const folder = sp ? tilde(this.folders[this.scope] ?? sp.folder) : "";
    const picker = h_flex().id("level-pick").h(H.lg).max_w(280).pl(10).pr(8).gap(8).items_center().rounded(RADIUS.control)
      .border_1().border_color(this.levelOpen ? t.accent : t.input).bg(t.background).cursor_pointer().hover((st) => st.bg(t.hover))
      .on_click((_e, cx) => {
        cx.stop_propagation();
        this.levelOpen = !this.levelOpen;
        if (this.levelOpen) { this.levelFind.set_value(""); if (this.levelSpaces().length > 8) this.levelFind.focus(); }
        cx.notify();
      })
      .child(svg(I(this.scope ? "hash" : "globe")).size(14).flex_none().text_color(this.scope ? t.accent : t.dim))
      .child(div().flex_1().min_w(0).truncate().text_size(TEXT.body).font_medium().text_color(t.foreground).child(this.scopeName()))
      .child(svg("mods/workspace-chrome/chevron-down.svg").size(12).flex_none().text_color(t.dim));
    return v_flex().relative().w_full().mb(18).px(12).py(10).gap(6).rounded(RADIUS.card).bg(t.raised)
      .child(h_flex().gap(10).items_center()
        .child(div().flex_none().text_size(TEXT.label).text_color(t.muted).child(tr(LEVEL.label)))
        .child(tr(picker)))
      .child(div().text_size(TEXT.label).line_height("17px").text_color(t.dim)
        .child(this.scope ? trf("Only this space, on {0}. What it doesn't set is inherited from Everywhere.", where) : tr(LEVEL.everywhere)))
      .when(Boolean(folder), (el) => el.child(div().truncate().font_family("JetBrains Mono").text_size(TEXT.id).text_color(t.dim).child(tr(folder))));
  }

  // Every space the picker offers, by machine (this computer's first): [{ id, name, machine }].
  levelSpaces() {
    return spaces().map((s) => ({ id: s.id, name: this.scopeName(s.id), machine: machineOfSpace(s.id) }))
      .sort((a, b) => (a.machine === LOCAL_MACHINE ? -1 : b.machine === LOCAL_MACHINE ? 1 : a.machine.localeCompare(b.machine)));
  }

  // The level switch's menu: Everywhere, then the spaces under their machine's name (a Find box
  // over them once there are many); each says how many settings it sets its own of.
  levelMenu(t) {
    const all = this.levelSpaces();
    const q = this.levelFind.value().trim().toLowerCase();
    const shown = q ? all.filter((s) => s.name.toLowerCase().includes(q)) : all;
    const own = (id) => {
      const l = this.cfg.spaces?.[id] ?? {};
      return ["coordinator", "worker", "reviewer"].filter((k) => l[k] != null).length
        + ["tasks", "automations", "backup", "autopilot", "agents"].reduce((n, k) => n + Object.keys(l[k] ?? {}).length, 0);
    };
    const pick = (id) => (_e, cx) => this.pickScope(id, cx);
    const machinesHere = [...new Set(shown.map((s) => s.machine))];
    return v_flex().id("level-menu").absolute().top(46).left(12).w(300).max_h(340).overflow_y_scroll().p(5).gap(1)
      .rounded(RADIUS.card).bg(t.popover).border_1().border_color(t.border).shadow_md()
      .on_click((_e, cx) => cx.stop_propagation())
      .when(all.length > 8, (el) => el.child(div().mb(4).h(H.lg).px(9).flex().items_center().rounded(RADIUS.control)
        .border_1().border_color(t.input).bg(t.background)
        .child(Input.new(this.levelFind).w_full().text_size(TEXT.body).text_color(t.foreground))))
      .child(menuRow("level-all", tr(EVERYWHERE), { icon: I("globe"), check: !this.scope, onClick: pick(null) }))
      .children(machinesHere.flatMap((m) => [
        div().px(8).pt(8).pb(3).text_size(TEXT.id).font_medium().text_color(t.dim).child(machineLabel(m)),
        ...shown.filter((s) => s.machine === m).map((s) => {
          const n = own(s.id);
          return menuRow(`level-${s.id}`, s.name, { icon: I("hash"), hint: n ? `${n} own` : null, check: this.scope === s.id, onClick: pick(s.id) });
        }),
      ]))
      .when(!shown.length, (el) => el.child(div().px(8).py(8).text_size(TEXT.label).text_color(t.dim).child(tr(LEVEL.none))));
  }

  // One copy of Herdr's live lists for the whole render (live.js): past ~50 ms Herdr stops it.
  render(cx) {
    return inRender(() => this.draw(cx));
  }

  draw(cx) {
    const t = theme();
    const navRow = (id, title, icon, on, onClick) => h_flex().id(`sh-s-${id}`).h(30).gap(10).px(10).flex_none()
      .items_center().rounded(RADIUS.card).bg(on ? t.raised : "#00000000")
      .when(!on, (el) => el.cursor_pointer().hover((st) => st.bg(t.hover)))
      .on_click(onClick)
      .child(svg(icon).size(15).text_color(on ? t.accent : t.dim))
      .child(div().flex_1().text_size(TEXT.body).text_color(on ? t.foreground : t.muted).child(tr(title)));
    const nav = v_flex().flex_none().w(190).h_full().p(10).gap(2).border_r(1).border_color(t.border)
      .child(div().px(10).pt(6).pb(12).text_size(TEXT.title).font_semibold().text_color(t.foreground)
        .child(tr(this.scope ? SPACE_TITLE : TITLE)))
      .children(SECTIONS.filter((s) => this.shows(s.id)).map((s) => navRow(s.id, s.title, I(s.icon), s.id === this.section, (_e, cx) => {
        this.section = s.id;
        note("view", { view: "settings", section: s.id });
        this.listOpen = null;
        this.levelOpen = false;
        this.handle.focus();
        cx.notify();
      })));
    const body = this.section === "agents" ? this.agents(t, cx)
      : this.section === "modes" ? this.modes(t)
      : this.section === "habits" ? this.habitsPage(t)
      : this.section === "tasks" ? this.tasks(t)
      : this.section === "secrets" ? secretsSection(this, t)
      : this.section === "notify" ? this.notify(t)
      : autopilotSection(this, t, cx);
    const card = h_flex().id("coord-settings").track_focus(this.handle).w_full().h_full().max_h(900).min_h(0).items_start()
      .rounded(12).border_1().border_color(t.border).bg(t.popover).shadow_lg().overflow_hidden()
      // A click inside stays inside: only one beside the window closes it.
      .on_click((_e, cx) => { cx.stop_propagation(); if (this.levelOpen) { this.levelOpen = false; cx.notify(); } })
      .on_key_down((e, cx) => {
        if (e.key !== "escape") return;
        if (this.levelOpen) { this.levelOpen = false; cx.stop_propagation(); cx.notify(); }
        else if (this.sec?.open) { this.sec.open = false; cx.stop_propagation(); cx.notify(); }
        else if (this.habits?.popup) { this.habits.popup = null; cx.stop_propagation(); cx.notify(); }
        else if (this.habits?.confirm != null) { this.habits.confirm = null; cx.stop_propagation(); cx.notify(); }
        else if (this.habits?.edit != null) { this.cancelHabitEdit(cx); cx.stop_propagation(); }
        else this.close();
      })
      .child(tr(nav))
      .child(div().relative().flex_1().min_w(0).h_full()
        .child(div().id("sh-body").size_full().overflow_y_scroll()
          .child(div().px(28).py(22)
            .child(over(this.levelBar(t), [body], this.levelOpen && SECTIONS.find((sc) => sc.id === this.section)?.space ? this.levelMenu(t) : null))))
        .child(Scrollbar.vertical("sh-body").absolute().inset_0()));
    return div().id("sh-root").size_full().flex().items_center().justify_center().on_click(() => this.close()).child(tr(card));
  }
}
