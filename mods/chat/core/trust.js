// Claude Code's folder prompt ("Do you trust the files in this folder?") on a folder it has not
// seen. Accepting it is `hasTrustDialogAccepted` on that path in ~/.claude.json (and, in a git
// checkout, on the repository root). A new space marks the folder trusted before the assistant
// starts, so the prompt never takes the first message. No herdr import: the caller runs the script.

import { readScreen, pressKeys } from "./screens.js";

// Words that mean this screen is the folder prompt, not some other menu.
const TRUST_SCREEN = /trust the files in this folder|quick safety check|accessing workspace|yes, i trust this folder/i;

// Keys that accept the trust choice, or null when this screen is not that prompt.
// The cursor may sit on "No, exit": move to "Yes, I trust this folder" and take it.
export function trustKeys(text) {
  const s = readScreen(text);
  const choices = s.choices ?? [];
  const i = choices.findIndex((c) => /trust this folder/i.test(c.label ?? "") && !/^\s*no\b/i.test(c.label ?? ""));
  if (i < 0) return null;
  const blob = `${s.words ?? ""}\n${choices.map((c) => c.label).join("\n")}`;
  if (!TRUST_SCREEN.test(blob)) return null;
  return pressKeys(s.at ?? 0, i);
}

// python3 -c this, with the folder as argv[1]. Writes ~/.claude.json on that machine.
// Leaves a file it cannot parse untouched. Sets the flag on the folder, its real path, and
// the git root (a worktree's main checkout), which is where Claude Code looks.
export const TRUST_PY = String.raw`
import json, os, subprocess, sys, tempfile

def roots(folder):
    folder = os.path.abspath(folder)
    out = [folder]
    real = os.path.realpath(folder)
    if real not in out:
        out.append(real)
    try:
        r = subprocess.run(["git", "-C", folder, "rev-parse", "--path-format=absolute", "--git-common-dir"],
                           capture_output=True, text=True, timeout=5)
    except (OSError, subprocess.SubprocessError):
        return out
    if r.returncode != 0 or not r.stdout.strip():
        return out
    common = r.stdout.strip()
    if os.path.basename(common) == ".git":
        root = os.path.dirname(common)
    else:
        r2 = subprocess.run(["git", "-C", folder, "rev-parse", "--show-toplevel"],
                            capture_output=True, text=True, timeout=5)
        root = r2.stdout.strip() if r2.returncode == 0 else ""
    if root and root not in out:
        out.append(root)
    return out

folder = sys.argv[1]
if not folder.startswith("/"):
    raise SystemExit(0)
path = os.path.join(os.path.expanduser("~"), ".claude.json")
existed = os.path.exists(path)
if existed:
    try:
        with open(path) as f:
            data = json.load(f)
    except (OSError, ValueError):
        raise SystemExit(1)
else:
    data = {}
if not isinstance(data, dict):
    raise SystemExit(1)
projects = data.get("projects")
if not isinstance(projects, dict):
    projects = {}
changed = False
for root in roots(folder):
    ent = projects.get(root)
    if not isinstance(ent, dict):
        ent = {}
    if ent.get("hasTrustDialogAccepted") is True:
        continue
    ent["hasTrustDialogAccepted"] = True
    projects[root] = ent
    changed = True
if not changed:
    raise SystemExit(0)
data["projects"] = projects
os.makedirs(os.path.dirname(path), exist_ok=True)
mode = (os.stat(path).st_mode & 0o777) if existed else 0o600
fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".claude.json.")
try:
    with os.fdopen(fd, "w") as f:
        json.dump(data, f, indent=2)
        f.write("\n")
    os.chmod(tmp, mode)
    os.replace(tmp, path)
except BaseException:
    try:
        os.unlink(tmp)
    except OSError:
        pass
    raise
`;

// Marks `folder` trusted for Claude Code on `machine` (null: this computer), before it starts there.
export async function trustFolder(exec, folder, machine = null) {
  if (!folder || !String(folder).startsWith("/")) return;
  const on = machine ? { on: machine } : {};
  await exec("python3", ["-c", TRUST_PY, folder], on);
}
