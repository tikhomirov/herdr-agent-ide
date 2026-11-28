// Claude Code's MCP servers, listed and switched from the chat's + menu. The list is names
// only: a server's command can hold a token, and it never leaves the settings file.
// A switch writes the project's disabledMcpServers (or disabledMcpjsonServers for a
// .mcp.json server) in ~/.claude.json. Turning one on also takes it out of the user-wide
// disabledMcpServers, which would keep it off. A running assistant uses the change the
// next time it starts. No herdr import: the caller runs the script.

export const MCP_PY = String.raw`
import json, os, subprocess, sys, tempfile

def load(path):
    if not os.path.isfile(path):
        return {}, False
    try:
        with open(path) as f:
            data = json.load(f)
    except (OSError, ValueError):
        return None, True
    if not isinstance(data, dict):
        return None, True
    return data, True

def save(path, data, existed):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    mode = (os.stat(path).st_mode & 0o777) if existed else 0o600
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(path), prefix=".mcp.")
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

def names(data):
    got = data.get("mcpServers") if isinstance(data, dict) else None
    if not isinstance(got, dict):
        return []
    return [k for k in got if isinstance(k, str) and k and "\n" not in k and len(k) <= 120]

def roots(folder):
    if not folder.startswith("/"):
        return []
    folder = os.path.abspath(folder)
    out = [folder]
    real = os.path.realpath(folder)
    if real not in out:
        out.append(real)
    try:
        r = subprocess.run(["git", "-C", folder, "rev-parse", "--show-toplevel"],
                           capture_output=True, text=True, timeout=5)
    except (OSError, subprocess.SubprocessError):
        return out
    root = r.stdout.strip() if r.returncode == 0 else ""
    if root and root not in out:
        out.append(root)
    return out

def as_list(v):
    return [x for x in v if isinstance(x, str)] if isinstance(v, list) else []

def fail(msg):
    print(json.dumps({"ok": False, "error": msg}))
    raise SystemExit(1)

action = sys.argv[1] if len(sys.argv) > 1 else ""
folder = sys.argv[2] if len(sys.argv) > 2 else ""
target = sys.argv[3] if len(sys.argv) > 3 else ""
home = os.path.expanduser("~")
settings_path = os.path.join(home, ".claude", "settings.json")
claude_path = os.path.join(home, ".claude.json")
settings, settings_existed = load(settings_path)
claude, claude_existed = load(claude_path)
if settings is None or claude is None:
    fail("Couldn't read MCP settings.")
project = {}
if folder.startswith("/"):
    pj = os.path.join(folder, ".mcp.json")
    if os.path.isfile(pj):
        project, bad = load(pj)
        if project is None:
            project = {}

user_names = []
for n in names(settings) + names(claude):
    if n not in user_names:
        user_names.append(n)
project_names = [n for n in names(project) if n not in user_names]
keys = roots(folder)
projects = claude.get("projects") if isinstance(claude.get("projects"), dict) else {}

def entries():
    return [projects[k] for k in keys if isinstance(projects.get(k), dict)]

def disabled(kind):
    got = set(as_list(settings.get("disabledMcpServers"))) if kind == "disabledMcpServers" else set()
    for ent in entries():
        got.update(as_list(ent.get(kind)))
    return got

def rows():
    off_user = disabled("disabledMcpServers")
    off_json = disabled("disabledMcpjsonServers")
    return [{"name": n, "on": n not in off_user, "kind": "user"} for n in user_names] + [
        {"name": n, "on": n not in off_json, "kind": "project"} for n in project_names]

def drop(seq, name):
    return [x for x in as_list(seq) if x != name]

def ensure(seq, name):
    cur = as_list(seq)
    return cur if name in cur else cur + [name]

if action == "list":
    print(json.dumps({"ok": True, "servers": rows()}))
    raise SystemExit(0)
if action != "toggle" or not target:
    fail("Couldn't read MCP settings.")
known = {r["name"]: r for r in rows()}
if target not in known:
    fail("Couldn't read MCP settings.")
row = known[target]
turning_on = not row["on"]
kind = "disabledMcpjsonServers" if row["kind"] == "project" else "disabledMcpServers"
if kind == "disabledMcpServers":
    cur = as_list(settings.get("disabledMcpServers"))
    nxt = drop(cur, target) if turning_on else cur
    if nxt != cur:
        if nxt:
            settings["disabledMcpServers"] = nxt
        else:
            settings.pop("disabledMcpServers", None)
        save(settings_path, settings, settings_existed)
key = next((k for k in keys if isinstance(projects.get(k), dict)), None)
if not turning_on:
    key = key or (keys[0] if keys else None)
if key:
    ent = projects.get(key) if isinstance(projects.get(key), dict) else {}
    cur = as_list(ent.get(kind))
    nxt = drop(cur, target) if turning_on else ensure(cur, target)
    if nxt != cur:
        if nxt:
            ent[kind] = nxt
        else:
            ent.pop(kind, None)
        projects[key] = ent
        claude["projects"] = projects
        save(claude_path, claude, claude_existed)
elif not turning_on and kind == "disabledMcpServers":
    settings["disabledMcpServers"] = ensure(settings.get("disabledMcpServers"), target)
    save(settings_path, settings, settings_existed)
print(json.dumps({"ok": True, "servers": rows()}))
`;
