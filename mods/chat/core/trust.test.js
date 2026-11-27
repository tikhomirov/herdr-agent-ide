import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import test from "node:test";
import { TRUST_PY, trustKeys } from "./trust.js";

const YES = [
  "Accessing workspace:",
  "",
  "/tmp/demo",
  "",
  "Quick safety check: Is this a project you created or one you trust?",
  "",
  "❯ 1. Yes, I trust this folder",
  "  2. No, exit",
].join("\n");

test("trustKeys accepts Yes and never No", () => {
  assert.deepEqual(trustKeys(YES), ["enter"]);
  const onNo = YES.replace("❯ 1. Yes", "  1. Yes").replace("  2. No", "❯ 2. No");
  assert.deepEqual(trustKeys(onNo), ["up", "enter"]);
  assert.equal(trustKeys("❯ 1. Dark mode\n  2. Light mode\nPick a theme"), null);
});

function runPy(home, folder) {
  return new Promise((resolve) => {
    const child = spawn("python3", ["-c", TRUST_PY, folder], { env: { ...process.env, HOME: home } });
    let err = "";
    child.stderr.on("data", (b) => { err += b; });
    child.on("close", (code) => resolve({ code, err }));
  });
}

test("trust script sets the flag and keeps the rest of the file", async () => {
  const home = await mkdtemp(path.join(tmpdir(), "herdr-trust-"));
  const folder = await mkdtemp(path.join(tmpdir(), "herdr-folder-"));
  try {
    const file = path.join(home, ".claude.json");
    await writeFile(file, JSON.stringify({ userID: "keep", projects: { "/already": { hasTrustDialogAccepted: true, lastCost: 1 } } }));
    const first = await runPy(home, folder);
    assert.equal(first.code, 0, first.err);
    const data = JSON.parse(await readFile(file, "utf8"));
    assert.equal(data.userID, "keep");
    assert.equal(data.projects["/already"].lastCost, 1);
    assert.equal(data.projects[folder].hasTrustDialogAccepted, true);
    const again = await runPy(home, folder);
    assert.equal(again.code, 0, again.err);
    await writeFile(file, "{ not json");
    const bad = await runPy(home, folder);
    assert.equal(bad.code, 1);
    assert.equal(await readFile(file, "utf8"), "{ not json");
  } finally {
    await rm(home, { recursive: true, force: true });
    await rm(folder, { recursive: true, force: true });
  }
});

test("a missing file is created without touching a parent that is not home", async () => {
  const home = await mkdtemp(path.join(tmpdir(), "herdr-trust-new-"));
  const folder = path.join(home, "proj");
  await mkdir(folder);
  try {
    const made = await runPy(home, folder);
    assert.equal(made.code, 0, made.err);
    const data = JSON.parse(await readFile(path.join(home, ".claude.json"), "utf8"));
    assert.equal(data.projects[folder].hasTrustDialogAccepted, true);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
