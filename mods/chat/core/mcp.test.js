import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import test from "node:test";
import { MCP_PY } from "./mcp.js";

function run(home, args) {
  return new Promise((resolve) => {
    const child = spawn("python3", ["-c", MCP_PY, ...args], { env: { ...process.env, HOME: home } });
    let out = "", err = "";
    child.stdout.on("data", (b) => { out += b; });
    child.stderr.on("data", (b) => { err += b; });
    child.on("close", (code) => resolve({ code, out, err }));
  });
}

test("list names servers and a toggle keeps their commands out of the output", async () => {
  const home = await mkdtemp(path.join(tmpdir(), "herdr-mcp-"));
  const folder = await mkdtemp(path.join(tmpdir(), "herdr-mcp-folder-"));
  try {
    await mkdir(path.join(home, ".claude"));
    const secret = "sk-do-not-print-this";
    await writeFile(path.join(home, ".claude", "settings.json"), JSON.stringify({
      mcpServers: { context7: { command: secret }, browse: { command: "npx", args: ["srv"] } },
      disabledMcpServers: ["context7"],
      keep: true,
    }));
    await writeFile(path.join(home, ".claude.json"), JSON.stringify({ userID: "keep", projects: {} }));
    await writeFile(path.join(folder, ".mcp.json"), JSON.stringify({ mcpServers: { local: { command: secret } } }));
    const listed = await run(home, ["list", folder]);
    assert.equal(listed.code, 0, listed.err);
    assert.equal(listed.out.includes(secret), false);
    const data = JSON.parse(listed.out);
    assert.deepEqual(data.servers.map((s) => [s.name, s.on]), [["context7", false], ["browse", true], ["local", true]]);
    const off = await run(home, ["toggle", folder, "browse"]);
    assert.equal(off.code, 0, off.err);
    assert.equal(off.out.includes(secret), false);
    assert.equal(JSON.parse(off.out).servers.find((s) => s.name === "browse").on, false);
    const saved = JSON.parse(await readFile(path.join(home, ".claude.json"), "utf8"));
    assert.equal(saved.userID, "keep");
    assert.deepEqual(saved.projects[folder].disabledMcpServers, ["browse"]);
    assert.equal(JSON.parse(await readFile(path.join(home, ".claude", "settings.json"), "utf8")).keep, true);
    const on = await run(home, ["toggle", folder, "context7"]);
    assert.equal(JSON.parse(on.out).servers.find((s) => s.name === "context7").on, true);
    assert.equal(JSON.parse(await readFile(path.join(home, ".claude", "settings.json"), "utf8")).disabledMcpServers, undefined);
    await writeFile(path.join(home, ".claude.json"), "{ not json");
    const bad = await run(home, ["list", folder]);
    assert.equal(bad.code, 1);
    assert.equal(await readFile(path.join(home, ".claude.json"), "utf8"), "{ not json");
  } finally {
    await rm(home, { recursive: true, force: true });
    await rm(folder, { recursive: true, force: true });
  }
});
