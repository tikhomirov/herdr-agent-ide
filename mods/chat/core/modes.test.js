import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { MODE_ORDER, parseMode, modeBody, withMode, applyMark } from "./modes.js";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "../modes");

test("each extra mode has a name and an instruction", async () => {
  const defaults = {};
  for (const id of MODE_ORDER.filter((id) => id !== "orchestrator")) {
    const parsed = parseMode(await readFile(path.join(dir, `${id}.md`), "utf8"));
    assert.ok(parsed.name, id);
    assert.ok(parsed.description, id);
    assert.ok(parsed.body.length > 80, id);
    defaults[id] = parsed.body;
  }
  assert.equal(modeBody("ask", { defaults }), defaults.ask);
  assert.equal(MODE_ORDER[0], "orchestrator");
});

test("a space's text wins, and an empty one is kept", () => {
  const defaults = { ask: "shipped", plan: "plan" };
  const cfg = { everywhere: { modes: { ask: "everywhere" } }, spaces: { "s1": { modes: { ask: "space", plan: "" } } } };
  assert.equal(modeBody("ask", { defaults, cfg, scope: "s1" }), "space");
  assert.equal(modeBody("plan", { defaults, cfg, scope: "s1" }), "");
  assert.equal(modeBody("ask", { defaults, cfg, scope: "other" }), "everywhere");
  assert.equal(modeBody("debug", { defaults, cfg, scope: "s1" }), "");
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

test("withMode puts the instruction in front and leaves an empty one off", () => {
  assert.equal(withMode("hello", "plan", "  Do not edit.  "), `<hc mode="plan">\nDo not edit.\n</hc>\n\nhello`);
  assert.equal(withMode("hello", "ask", "  "), "hello");
  assert.equal(withMode("hello", "orchestrator", "The whole coordinator prompt."), "hello");
  assert.equal(withMode("hello", "nope", "Talk."), "hello");
});
