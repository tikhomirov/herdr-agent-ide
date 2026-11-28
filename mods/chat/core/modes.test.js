import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { MODE_ORDER, MODE_DEFAULT, MODE_META, parseMode, modeBody, withMode, applyMark, normalizeMode } from "./modes.js";

const templates = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../../templates");

test("each agent has meta and a template with an instruction", async () => {
  const defaults = {};
  for (const id of MODE_ORDER) {
    const meta = MODE_META[id];
    assert.ok(meta?.name, id);
    assert.ok(meta?.description, id);
    assert.ok(meta?.file, id);
    assert.ok(meta?.color, id);
    const parsed = parseMode(await readFile(path.join(templates, meta.file), "utf8"));
    assert.ok(parsed.body.length > 40, id);
    defaults[id] = parsed.body;
  }
  assert.equal(modeBody("ask", { defaults }), defaults.ask);
  assert.equal(MODE_ORDER[0], "coordinator");
  assert.equal(MODE_DEFAULT, "coordinator");
});

test("legacy mode ids map to the unified list", () => {
  assert.equal(normalizeMode("orchestrator"), "coordinator");
  assert.equal(normalizeMode("plan"), "planner");
  assert.equal(normalizeMode("debug"), "debugger");
  assert.equal(normalizeMode("ask"), "ask");
  assert.equal(normalizeMode("nope"), "coordinator");
});

test("modeBody uses template defaults only", () => {
  const defaults = { ask: "shipped", planner: "plan" };
  assert.equal(modeBody("ask", { defaults, cfg: { everywhere: { modes: { ask: "everywhere" } } }, scope: "s1" }), "shipped");
  assert.equal(modeBody("plan", { defaults }), "plan");
  assert.equal(modeBody("debug", { defaults }), "");
});

test("the mark bar wraps a selection and takes the same mark off", () => {
  const bold = applyMark("say hello", 4, 9, "bold");
  assert.equal(bold.next, "**hello**");
  assert.deepEqual([bold.selStart, bold.selEnd], [6, 11]);
  const off = applyMark("say **hello**", bold.from + 2, bold.from + 7, "bold");
  assert.equal(off.next, "hello");
  const again = applyMark("say **hello**", 4, 13, "bold");
  assert.equal(again.next, "hello");
  const cursor = applyMark("say ", 4, 4, "under");
  assert.equal(cursor.next, "<u></u>");
  assert.equal(cursor.selStart, cursor.selEnd);
  const lines = applyMark("one\ntwo", 0, 7, "list");
  assert.equal(lines.next, "- one\n- two");
  const heading = applyMark("Title", 0, 5, "heading");
  assert.equal(applyMark("## Title", 0, 7, "heading").next, "Title");
  assert.equal(heading.next, "## Title");
});

test("withMode puts the instruction in front and leaves coordinator alone", () => {
  assert.equal(withMode("hello", "planner", "  Do not edit.  "), `<hc mode="planner">\nDo not edit.\n</hc>\n\nhello`);
  assert.equal(withMode("hello", "ask", "  "), "hello");
  assert.equal(withMode("hello", "coordinator", "The whole coordinator prompt."), "hello");
  assert.equal(withMode("hello", "orchestrator", "The whole coordinator prompt."), "hello");
  assert.equal(withMode("hello", "plan", "Do not edit."), `<hc mode="planner">\nDo not edit.\n</hc>\n\nhello`);
  assert.equal(withMode("hello", "nope", "Talk."), "hello");
});
