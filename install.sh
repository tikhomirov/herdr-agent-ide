#!/bin/sh
# Installs Agent IDE and the Coordinator into Herdr's app folder. One command, no Shepherdr install.
#   ./install.sh            copy mods (replacing earlier copies) and a layout that is not there yet
#   ./install.sh --force    also replace layout files and the role templates
#   ./install.sh --hib      also link `hib` into ~/.local/bin
#   ./install.sh --deps     also install the browser engine (npm i -g agent-browser)
#   ./install.sh --no-doctor  skip the check that runs at the end (./herdr-ide doctor runs it any time)
#   ./install.sh --no-editor  do not fetch the file-editor mod (the Files block keeps Herdr's own)
# Herdr's app folder is $HERDR_APP_HOME, else ~/.config/herdr-app.
# Task data lives under ~/.config/herdr-ide, ~/.local/share/herdr-ide and ~/.local/state/herdr-ide
# (HERDR_IDE_HOME puts all four under that root). Templates go to herdr-core, which Herdr already uses.
set -e
here=$(cd "$(dirname "$0")" && pwd)
home=${HERDR_APP_HOME:-$HOME/.config/herdr-app}
[ -d "$home" ] || { echo "No Herdr app folder at $home (is Herdr installed and started once?)" >&2; exit 1; }

force=; link=; deps=; verify=1
for a in "$@"; do case "$a" in --force) force=1 ;; --hib) link=1 ;; --deps) deps=1 ;; --no-doctor) verify= ;; --no-editor) no_editor=1 ;; esac; done

mods=$(python3 -c 'import json,sys;print(" ".join(json.load(open(sys.argv[1]))["mods"]))' "$here/lib/manifest.json")

mkdir -p "$home/mods" "$home/layouts" "$home/lib" "$home/bin"
# Stage outside mods/: a folder named `<mod>.new` inside mods/ is a live mod to Herdr, and it
# writes a 320px block into the layout (then the window shows "did not load").
stage=$home/.ide-stage
mkdir -p "$stage"
for m in $mods; do
  [ -d "$here/mods/$m" ] || { echo "missing mods/$m" >&2; exit 1; }
  rm -rf "$stage/$m"
  cp -R "$here/mods/$m" "$stage/$m"
  rm -rf "$home/mods/$m" "$home/mods/$m.new"
  mv "$stage/$m" "$home/mods/$m"
  echo "mod    $m"
done
rm -rf "$stage"
chmod +x "$home/mods/ide-browser/hib" "$home/mods/ide-browser/viewer.js" \
  "$home/mods/chat-acp/bridge.mjs" "$home/mods/chat-acp/pi-shim.sh" \
  "$home/mods/tasks/bin/herdr-task" "$home/mods/artifacts/bin/herdr-artifact"

cp "$here/bin/herdr-browser" "$here/bin/herdr-browser-view" "$here/bin/herdr-secret" "$home/bin/"
chmod +x "$home/bin/herdr-browser" "$home/bin/herdr-browser-view" "$home/bin/herdr-secret"
cp "$here/lib/addons.json" "$here/lib/addons.js" "$home/lib/"
echo "lib    addons"

# Role instructions. Herdr-core reads this folder; an existing file stays unless --force.
# HERDR_IDE_INSTALL_ROOT keeps a clean-home check from replacing this account's tools and templates.
if [ -n "$HERDR_IDE_INSTALL_ROOT" ]; then
  tpl=$HERDR_IDE_INSTALL_ROOT/templates
  bindir=$HERDR_IDE_INSTALL_ROOT/bin
  skills=$HERDR_IDE_INSTALL_ROOT/skills
else
  tpl=${XDG_CONFIG_HOME:-$HOME/.config}/herdr-core/templates
  bindir=$HOME/.local/bin
  skills=$HOME/.agents/skills
fi
mkdir -p "$tpl"
for f in assistant.md worker.md reviewer.md planner.md debugger.md ask.md; do
  if [ ! -e "$tpl/$f" ] || [ -n "$force" ]; then
    cp "$here/templates/$f" "$tpl/$f"; echo "template $f"
  else
    echo "template $f exists, left as it is (--force replaces it)"
  fi
done

mkdir -p "$bindir" "$skills"
ln -sf "$home/mods/tasks/bin/herdr-task" "$bindir/herdr-task"
ln -sf "$home/mods/artifacts/bin/herdr-artifact" "$bindir/herdr-artifact"
ln -sf "$home/bin/herdr-browser" "$bindir/herdr-browser"
ln -sf "$home/bin/herdr-secret" "$bindir/herdr-secret"
echo "linked herdr-task, herdr-artifact, herdr-browser, herdr-secret -> $bindir"
rm -rf "$skills/herdr-ide-browser"
cp -R "$here/skills/herdr-ide-browser" "$skills/herdr-ide-browser"
echo "skill  herdr-ide-browser"

# Keys we own, added only where the file has none yet.
python3 - "$home/keys.json" "$here/lib/keys.json" <<'PY'
import json, sys
dest, src = sys.argv[1], sys.argv[2]
try:
    have = json.load(open(dest))
except (OSError, ValueError):
    have = {}
want = json.load(open(src))
for ctx, keys in want.items():
    slot = have.setdefault(ctx, {})
    for key, value in keys.items():
        slot.setdefault(key, value)
json.dump(have, open(dest, "w"), indent=2)
open(dest, "a").write("\n")
PY
echo "keys   merged"

fresh=
copy_layout() {
  name=$1
  if [ ! -e "$home/layouts/$name.json" ] || [ -n "$force" ]; then
    cp "$here/layouts/$name.json" "$home/layouts/$name.json"
    fresh="$fresh $name"
    echo "layout $name"
  else
    echo "layout $name.json exists, left as it is (--force replaces it)"
  fi
}
copy_layout agent-ide

# External mod: the file editor, from our fork (upstream werlang/herdr-file-editor has no licence; see THIRD_PARTY.md).
if [ ! -d "$home/mods/file-editor" ] && [ -z "$no_editor" ]; then
  if command -v git >/dev/null 2>&1 && git clone -q --depth 1 https://github.com/tikhomirov/herdr-file-editor "$home/mods/file-editor" 2>/dev/null; then
    rm -rf "$home/mods/file-editor/.git"; fresh_editor=1; echo "mod    file-editor (tikhomirov/herdr-file-editor)"
  else
    echo "note: could not fetch tikhomirov/herdr-file-editor; the Files block keeps Herdr's own files mod" >&2
  fi
fi

python3 - "$home/layouts" "$home/mods" $fresh <<'PY'
import json, os, sys
layouts, mods, *fresh = sys.argv[1:]
coord = os.path.join(layouts, "agent-ide.json")
def load(p):
    try:
        return json.load(open(p))
    except (OSError, ValueError):
        return None
def save(p, t):
    json.dump(t, open(p, "w"), indent=2)
    open(p, "a").write("\n")
# Herdr treats mods/<name>.new as a mod and may pin a 320px block into the layout. Drop those.
def strip_new(n):
    if not isinstance(n, dict):
        return n
    kids = n.get("children")
    if isinstance(kids, list):
        n["children"] = [strip_new(k) for k in kids if not (
            isinstance(k, dict) and str((k.get("content") or {}).get("mod") or "").endswith(".new"))]
    if "file" in n and isinstance(n["file"], dict):
        n["file"] = strip_new(n["file"])
    return n
stripped = False
for dirpath, _, files in os.walk(layouts):
    for fn in files:
        if not fn.endswith(".json"): continue
        p = os.path.join(dirpath, fn)
        t = load(p)
        if not t: continue
        before = json.dumps(t, sort_keys=True)
        t = strip_new(t)
        if json.dumps(t, sort_keys=True) != before:
            save(p, t); stripped = True
if stripped:
    print("layout: removed leftover <mod>.new blocks")
# A machine that already has werlang/herdr-file-editor keeps it in the Files block.
if os.path.isdir(os.path.join(mods, "file-editor")):
    def use_editor(path, copied):
        if not copied: return
        t = load(path)
        if not t: return
        def files(n):
            c = n.get("content")
            if n.get("id") == "files" and isinstance(c, dict) and c.get("mod") == "files":
                c["mod"] = "file-editor"
            for k in n.get("children", []): files(k)
        files(t)
        save(path, t)
        print("layout: Files block uses file-editor")
    use_editor(coord, "agent-ide" in fresh)
PY

# Russian / English UI: copy the dictionary into the mods and wrap their labels (tools/localize.py; --undo reverts).
HERDR_APP_HOME=$home python3 "$here/tools/localize.py" >/dev/null && echo "i18n   ru/en (RU/EN button in the sidebar's top row)"

if [ -n "$link" ]; then
  ln -sf "$home/mods/ide-browser/hib" "$bindir/hib"; echo "linked $bindir/hib"
fi

command -v node >/dev/null 2>&1 || echo "warning: node is needed (the browser viewer is a Node script)" >&2
command -v agent-browser >/dev/null 2>&1 || echo "note: install the browser engine with: npm i -g agent-browser && agent-browser install" >&2
if [ -n "$deps" ]; then
  if command -v npm >/dev/null 2>&1; then npm i -g agent-browser && agent-browser install || echo "warning: the browser engine did not install" >&2
  else echo "warning: --deps needs npm" >&2; fi
fi

if [ -n "$verify" ]; then
  HERDR_APP_HOME=$home HERDR_IDE_INSTALL_ROOT=${HERDR_IDE_INSTALL_ROOT:-} python3 "$here/tools/doctor.py" --after-install || true
fi
echo "Next: herdr-app do layout.switch '{\"name\":\"agent-ide\"}'"
