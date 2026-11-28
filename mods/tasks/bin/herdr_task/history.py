"""Per-project coordinator dialogue history (user + assistant text only).

SQLite + FTS5 at ~/.local/share/herdr-ide/history/<folder-slug>.sqlite. Stable ids are
exposed as h<id>. Writers (coordinator chat) dedupe on `source`. Agents search with a hard
LIMIT and get snippets only — never dump the whole DB.
"""

import json
import os
import re
import sqlite3
import sys
import time

from .base import Fail, WHERE
from .store import slug_of

DEFAULT_LIMIT = 20
MAX_LIMIT = 50


def history_dir():
    return os.path.join(WHERE.roots["data"], "history")


def path_for(folder):
    """Absolute path of the history DB for `folder`, or None."""
    if not folder:
        return None
    folder = os.path.realpath(os.path.expanduser(folder))
    return os.path.join(history_dir(), slug_of(folder) + ".sqlite")


def parse_hid(value):
    """`h12` or `12` → int id; raises Fail on bad input."""
    s = str(value or "").strip()
    m = re.fullmatch(r"h?(\d+)", s, re.I)
    if not m:
        raise Fail(f"bad history id: {value!r} (want hN)")
    return int(m.group(1))


def hid(row_id):
    return f"h{int(row_id)}"


def _connect(folder, write=False):
    p = path_for(folder)
    if not p:
        raise Fail("no folder for history")
    if write:
        os.makedirs(os.path.dirname(p), mode=0o755, exist_ok=True)
    elif not os.path.exists(p):
        return None, p
    conn = sqlite3.connect(p, timeout=30)
    conn.row_factory = sqlite3.Row
    if write:
        _ensure(conn)
    return conn, p


def _ensure(conn):
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS messages (
          id INTEGER PRIMARY KEY,
          at INTEGER NOT NULL,
          role TEXT NOT NULL,
          text TEXT NOT NULL,
          source TEXT NOT NULL UNIQUE
        );
        CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
          text, content='messages', content_rowid='id'
        );
        CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
          INSERT INTO messages_fts(rowid, text) VALUES (new.id, new.text);
        END;
        CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
          INSERT INTO messages_fts(messages_fts, rowid, text) VALUES ('delete', old.id, old.text);
        END;
        CREATE TRIGGER IF NOT EXISTS messages_au AFTER UPDATE OF text ON messages BEGIN
          INSERT INTO messages_fts(messages_fts, rowid, text) VALUES ('delete', old.id, old.text);
          INSERT INTO messages_fts(rowid, text) VALUES (new.id, new.text);
        END;
        """
    )
    conn.commit()


def _fts_query(q):
    """Safe FTS5 MATCH expression: each token quoted, AND-joined."""
    parts = []
    for w in re.findall(r"\S+", str(q or "")):
        parts.append('"' + w.replace('"', '""') + '"')
    return " AND ".join(parts) if parts else None


def append(folder, role, text, source, at=None):
    """Insert one message. Returns {id, at, role, source, inserted}. Duplicate source is a no-op."""
    role = str(role or "").strip()
    if role not in ("user", "assistant"):
        raise Fail("role must be user or assistant")
    text = text if isinstance(text, str) else ""
    source = str(source or "").strip()
    if not source:
        raise Fail("source is required")
    if at is None:
        at = int(time.time() * 1000)
    else:
        at = int(at)
    conn, p = _connect(folder, write=True)
    try:
        try:
            cur = conn.execute(
                "INSERT INTO messages (at, role, text, source) VALUES (?, ?, ?, ?)",
                (at, role, text, source),
            )
            conn.commit()
            return {"id": hid(cur.lastrowid), "at": at, "role": role, "source": source,
                    "path": p, "inserted": True}
        except sqlite3.IntegrityError:
            row = conn.execute("SELECT id, at, role FROM messages WHERE source = ?", (source,)).fetchone()
            return {"id": hid(row["id"]), "at": row["at"], "role": row["role"], "source": source,
                    "path": p, "inserted": False}
    finally:
        conn.close()


def get(folder, msg_id):
    """One message as a dict, or None when missing."""
    nid = parse_hid(msg_id)
    conn, p = _connect(folder, write=False)
    if conn is None:
        return None
    try:
        # Opened an empty/new file path that doesn't exist yet — already handled.
        _ensure(conn)
        row = conn.execute(
            "SELECT id, at, role, text, source FROM messages WHERE id = ?", (nid,)
        ).fetchone()
        if not row:
            return None
        return {"id": hid(row["id"]), "at": row["at"], "role": row["role"],
                "text": row["text"], "source": row["source"], "path": p}
    finally:
        conn.close()


def search(folder, query, limit=DEFAULT_LIMIT):
    """FTS search → list of {id, at, role, snippet}. Hard LIMIT (max 50)."""
    limit = max(1, min(int(limit or DEFAULT_LIMIT), MAX_LIMIT))
    match = _fts_query(query)
    if not match:
        return []
    conn, p = _connect(folder, write=False)
    if conn is None:
        return []
    try:
        _ensure(conn)
        rows = conn.execute(
            """
            SELECT m.id, m.at, m.role,
                   snippet(messages_fts, 0, '', '', '…', 32) AS snippet
            FROM messages_fts
            JOIN messages m ON m.id = messages_fts.rowid
            WHERE messages_fts MATCH ?
            ORDER BY rank
            LIMIT ?
            """,
            (match, limit),
        ).fetchall()
        return [{"id": hid(r["id"]), "at": r["at"], "role": r["role"],
                 "snippet": r["snippet"], "path": p} for r in rows]
    finally:
        conn.close()


def cmd_history(args):
    """`herdr-task history append|get|search …`."""
    folder = os.path.realpath(os.path.expanduser(args.folder or os.getcwd()))
    op = getattr(args, "history", None)
    as_json = getattr(args, "json", False)

    if op == "append":
        text = getattr(args, "text", None)
        src_file = getattr(args, "from_file", None)
        if src_file:
            with open(src_file, encoding="utf-8") as f:
                text = f.read()
        if text is None:
            raise Fail("append needs --text or --from FILE")
        out = append(folder, args.role, text, args.source, getattr(args, "at", None))
        if as_json:
            print(json.dumps(out, ensure_ascii=False))
        else:
            print(out["id"] + (" (new)" if out["inserted"] else " (exists)"))
        return 0

    if op == "get":
        msg = get(folder, args.id)
        if not msg:
            raise Fail(f"no message {args.id}")
        if as_json:
            print(json.dumps(msg, ensure_ascii=False))
        else:
            print(f"{msg['id']}  {msg['role']}  {msg['at']}\n{msg['text']}")
        return 0

    if op == "search":
        rows = search(folder, args.query, getattr(args, "limit", DEFAULT_LIMIT))
        if as_json:
            print(json.dumps({"folder": folder, "query": args.query, "rows": rows},
                             ensure_ascii=False))
        else:
            for r in rows:
                print(f"{r['id']}\t{r['role']}\t{r['snippet']}")
        return 0

    raise Fail("history needs append, get or search")
