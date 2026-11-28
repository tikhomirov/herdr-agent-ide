"""Project habits for a space's Assistant (how it should act for this person in this folder).

Kept outside the repo at ~/.local/share/herdr-ide/memory/<folder-slug>.md. Injected into the
Assistant's SessionStart note (assistant_settings.session_note) as a "Your habits" block. The
Assistant edits the file when the person asks it to remember how to behave; Space settings ›
Habits edits the same file by hand. One `- topic: rule` line per topic; a new instruction that
contradicts an old topic replaces that line.
"""

import os
import sys

from .base import WHERE
from .store import slug_of

HEAD = ("Your habits: (how you act for this project's person; edit the file below when they ask you "
        "to remember how to behave; one `- topic: rule` line per topic, optional indented `added:` ISO "
        "datetime and `from: hN` of their message that asked to remember; drop a line that contradicts "
        "the new one; empty means no habits yet)")
STARTER = ("# Habits\n\n"
           "One rule per topic. When a new instruction contradicts an old one, replace that topic's line.\n"
           "Optional under a line: `added: <ISO datetime>` and `from: hN` (their history message id).\n")


def memory_dir():
    return os.path.join(WHERE.roots["data"], "memory")


def path_for(folder):
    """Absolute path of the habits file for `folder`, or None."""
    if not folder:
        return None
    folder = os.path.realpath(os.path.expanduser(folder))
    return os.path.join(memory_dir(), slug_of(folder) + ".md")


def read(folder):
    """File text, or \"\" when missing / unreadable."""
    p = path_for(folder)
    if not p:
        return ""
    try:
        with open(p, encoding="utf-8") as f:
            return f.read()
    except OSError:
        return ""


def write(folder, text):
    """Write the habits file (creates memory/). Empty text removes the file when present."""
    p = path_for(folder)
    if not p:
        raise ValueError("no folder for habits")
    text = text if isinstance(text, str) else ""
    if not text.strip():
        try:
            os.remove(p)
        except FileNotFoundError:
            pass
        return p
    os.makedirs(os.path.dirname(p), mode=0o755, exist_ok=True)
    tmp = f"{p}.{os.getpid()}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.write(text if text.endswith("\n") else text + "\n")
    os.replace(tmp, p)
    return p


def lines_of(text):
    """Habit bullet lines from the file (`- topic: …`), stripped."""
    out = []
    for raw in (text or "").splitlines():
        s = raw.strip()
        if s.startswith("- ") and ":" in s[2:]:
            out.append(s)
    return out


def block(folder):
    """The SessionStart block for an Assistant in this folder (always names the path)."""
    p = path_for(folder)
    if not p:
        return ""
    bullets = lines_of(read(folder))
    body = "\n".join(bullets) if bullets else "- (none yet)"
    return f"{HEAD}\nPath: {p}\n{body}"


def folder_of(k, space=None, d=None):
    """Project folder for a terminal: the space's folder when set, else its cwd."""
    from .reactions import space_of
    from .settings import bare, read_settings
    space = space if space is not None else space_of(k, d)
    d = read_settings() if d is None else d
    if space:
        folder = ((d.get("spaces") or {}).get(bare(space)) or {}).get("folder")
        if folder:
            return os.path.realpath(os.path.expanduser(folder))
    cwd = (k or {}).get("cwd")
    return os.path.realpath(cwd) if cwd else None


def cmd_habits(args):
    """`herdr-task habits --folder <path>`: print the file; `--path` only the path;
    `--write` from stdin or `--from <file>` (Herdr's exec has no stdin)."""
    folder = os.path.realpath(os.path.expanduser(args.folder or os.getcwd()))
    p = path_for(folder)
    if getattr(args, "path", False):
        if getattr(args, "json", False):
            import json
            print(json.dumps({"path": p, "folder": folder}))
        else:
            print(p)
        return 0
    if getattr(args, "write", False) or getattr(args, "from_file", None):
        src = getattr(args, "from_file", None)
        if src:
            with open(src, encoding="utf-8") as f:
                text = f.read()
        else:
            text = sys.stdin.read()
        write(folder, text)
        if getattr(args, "json", False):
            import json
            print(json.dumps({"path": p, "folder": folder, "bytes": len(text)}))
        return 0
    text = read(folder)
    if getattr(args, "json", False):
        import json
        print(json.dumps({"path": p, "folder": folder, "text": text}))
    else:
        sys.stdout.write(text)
    return 0
