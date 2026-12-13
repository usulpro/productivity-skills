#!/usr/bin/env python3
"""State helper for the `iterate` skill.

Iterations live in $ITERATE_HOME or ${XDG_STATE_HOME:-~/.local/state}/claude-iterate/<ref>.md
(Markdown). One machine-wide folder, so every Claude Code session and profile can read it.
Several sessions can work on one iteration at once, one item each. Every change to items
goes through this script under a file lock, so two sessions never take the same item and
never overwrite each other's edits.

  iterate.py new <slug> <sid> <cwd>            create the state file, print ref and path
  iterate.py path <ref>                        print the state file path
  iterate.py list                              iterations with status and progress
  iterate.py mine <sid>                        active iterations this session is part of, and its item
  iterate.py status <ref>                      items, statuses, which session holds which item
  iterate.py claim <ref> <sid> [--name N]      register the session; keep its current item, or
                                               take the first free (todo) item in file order
  iterate.py take <ref> <sid> <item> [--name N] [--force]
                                               take a given item (--force: from another session)
  iterate.py close <ref> <sid> <item> done|skipped [--outcome TEXT]
                                               close an item; the iteration is done when no
                                               item is todo or current
  iterate.py outcome <ref> <item> TEXT         set the outcome of an item without closing it
  iterate.py note <ref> <item> TEXT            add a note to an item: something to raise when it is discussed
  iterate.py release <ref> <sid>               give the session's current item back (todo)
  iterate.py split <ref> <item> <title> --source TEXT [--text TEXT]
                                               new todo item N.k right after N and its sub-items;
                                               --text: the item's full wording, stored as a quote
  iterate.py add <ref> <title> --source TEXT [--text TEXT]
                                               new todo item at the end
  iterate.py msgs <sid> [--last N]             recent messages of a session: uuid, time, role, snippet
  iterate.py peek <sid> [--last N]             last messages of a session in full (another session
                                               working on the same iteration)
  iterate.py context <ref> [--around UUID] [--before N] [--after N] [--tail N]
                                               source conversation around a message, plus what
                                               the source session said after the iteration started
"""
import fcntl, json, re, sys, os, time
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path

ITER_DIR = Path(os.environ.get("ITERATE_HOME") or
                Path(os.environ.get("XDG_STATE_HOME") or Path.home() / ".local/state") / "claude-iterate")
HEAD = re.compile(r"^### (\d+(?:\.\d+)*)\. (.+?) — (todo|current|done|skipped)\s*$")


# ---------- transcripts ----------

def session_roots():
    """Transcript folders of this Claude Code profile only: its CLAUDE_CONFIG_DIR, or
    ~/.claude when none is set. Other profiles only through ITERATE_SESSION_ROOTS."""
    roots = []
    for c in (os.environ.get("CLAUDE_CONFIG_DIR") or str(Path.home() / ".claude"),):
        if c and (Path(c) / "projects").is_dir() and Path(c) / "projects" not in roots:
            roots.append(Path(c) / "projects")
    for extra in (os.environ.get("ITERATE_SESSION_ROOTS") or "").split(os.pathsep):
        if extra and Path(extra).is_dir():
            roots.append(Path(extra))
    return roots


def find_session(sid):
    for root in session_roots():
        for f in root.glob(f"*/{sid}*.jsonl"):
            return f
    return None


def text_of(content):
    if isinstance(content, str):
        return content
    out = []
    for b in content or []:
        if isinstance(b, dict) and b.get("type") == "text":
            out.append(b["text"])
    return "\n".join(out)


def messages(path):
    """Human-visible turns only: the user's prompts and Claude's text replies."""
    for line in open(path, errors="replace"):
        try:
            d = json.loads(line)
        except Exception:
            continue
        if d.get("isSidechain") or d.get("isMeta"):
            continue
        t = d.get("type")
        m = d.get("message") or {}
        c = m.get("content")
        if t == "user":
            if isinstance(c, list) and any(isinstance(b, dict) and b.get("type") == "tool_result" for b in c):
                continue
            tx = text_of(c).strip()
            if not tx or tx.startswith(("<local-command", "Another Claude session", "This session is being continued")) or "<task-notification>" in tx[:80]:
                continue
            if tx.startswith("<command-"):
                name = re.search(r"<command-name>(.*?)</command-name>", tx, re.S)
                args = re.search(r"<command-args>(.*?)</command-args>", tx, re.S)
                if not name:
                    continue
                tx = f"{name.group(1).strip()} {args.group(1).strip() if args else ''}".strip()
            yield {"uuid": d.get("uuid"), "ts": d.get("timestamp", ""), "role": "USER", "text": tx}
        elif t == "assistant":
            tx = text_of(c).strip()
            if tx:
                yield {"uuid": d.get("uuid"), "ts": d.get("timestamp", ""), "role": "CLAUDE", "text": tx}


def local(ts):
    try:
        return datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone().strftime("%Y-%m-%d %H:%M")
    except Exception:
        return ts[:16]


def ago(sid):
    f = find_session(sid)
    if not f:
        return "transcript not found"
    s = int(time.time() - f.stat().st_mtime)
    return f"active {s // 60} min ago" if s < 3600 else f"active {s // 3600} h ago"


def show(m, limit=4000):
    tx = m["text"] if len(m["text"]) <= limit else m["text"][:limit] + "\n[... truncated ...]"
    print(f"\n----- {m['role']} {local(m['ts'])} {m['uuid']}\n{tx}")


# ---------- state file ----------

def state_path(ref):
    p = ITER_DIR / f"{ref}.md"
    if not p.exists():
        sys.exit(f"no iteration '{ref}' in {ITER_DIR}")
    return p


def field(text, name):
    m = re.search(rf"^- \*\*{name}:\*\* (.*)$", text, re.M)
    return m.group(1).strip() if m else ""


@contextmanager
def locked(ref):
    """Exclusive lock for a read-modify-write of one state file."""
    p = state_path(ref)
    with open(p.with_suffix(".lock"), "w") as lk:
        fcntl.flock(lk, fcntl.LOCK_EX)
        st = State(p)
        yield st
        if st.dirty:
            tmp = p.with_suffix(".tmp")
            tmp.write_text(st.render())
            os.replace(tmp, p)


class Item:
    def __init__(self, num, title, status, body):
        self.num, self.title, self.status, self.body = num, title, status, body  # body: lines after the heading

    def get(self, name):
        for ln in self.body:
            m = re.match(rf"^- \*\*{name}:\*\* ?(.*)$", ln)
            if m:
                return m.group(1).strip()
        return ""

    def set(self, name, value):
        line = f"- **{name}:** {value}"
        for i, ln in enumerate(self.body):
            if re.match(rf"^- \*\*{name}:\*\*", ln):
                self.body[i] = line
                return
        # keep fields together: insert after the last field line
        last = max((i for i, ln in enumerate(self.body) if ln.startswith("- **")), default=-1)
        self.body.insert(last + 1, line)

    def unset(self, name):
        self.body = [ln for ln in self.body if not re.match(rf"^- \*\*{name}:\*\*", ln)]

    def text(self):
        """The item's full wording: the '> ' quote block in its body."""
        return "\n".join(ln[2:] if ln.startswith("> ") else ln[1:] for ln in self.body if ln.startswith(">")).strip()

    def holder(self):
        m = re.search(r"`([0-9a-f-]{8,})`", self.get("Session"))
        return m.group(1) if m else None

    def render(self):
        return [f"### {self.num}. {self.title} — {self.status}"] + self.body

    def line(self):
        who = f" · {self.get('Session')}" if self.get("Session") else ""
        return f"{self.num}. {self.title} — {self.status}{who}"


class State:
    def __init__(self, path):
        self.path, self.dirty = path, False
        lines = path.read_text().split("\n")
        self.head, self.items = [], []
        cur = None
        for ln in lines:
            m = HEAD.match(ln)
            if m:
                cur = Item(m.group(1), m.group(2), m.group(3), [])
                self.items.append(cur)
            elif cur is None:
                self.head.append(ln)
            else:
                cur.body.append(ln)

    def render(self):
        out = list(self.head)
        for it in self.items:
            out += it.render()
        return "\n".join(out)

    def find(self, num):
        num = str(num).rstrip(".")
        for it in self.items:
            if it.num == num:
                return it
        sys.exit(f"no item {num}")

    def held_by(self, sid):
        return next((it for it in self.items if it.status == "current" and it.holder() == sid), None)

    def set_head(self, name, value):
        for i, ln in enumerate(self.head):
            if ln.startswith(f"- **{name}:**"):
                self.head[i] = f"- **{name}:** {value}"
                self.dirty = True
                return

    def register(self, sid, name):
        """Add the session to the Sessions line, or refresh its name."""
        for i, ln in enumerate(self.head):
            if not ln.startswith("- **Sessions:**"):
                continue
            entries = re.findall(r"`[0-9a-f-]{8,}`(?: \([^)]*\))?", ln)
            for j, e in enumerate(entries):
                if e.startswith(f"`{sid}`"):
                    if name and name not in e:
                        src = "source" in e
                        entries[j] = f"`{sid}` ({name}{', source' if src else ''})"
                        break
                    return
            else:
                entries.append(f"`{sid}`" + (f" ({name})" if name else ""))
            self.head[i] = "- **Sessions:** " + ", ".join(entries)
            self.dirty = True
            return

    def session_label(self, sid):
        m = re.search(rf"`{sid}` \(([^)]*)\)", field("\n".join(self.head), "Sessions"))
        name = m.group(1).replace("source", "").strip(" ,") if m else ""
        return f"`{sid}`" + (f" ({name})" if name else "")

    def progress(self):
        closed = sum(it.status in ("done", "skipped") for it in self.items)
        return f"{closed}/{len(self.items)}"

    def others(self, sid):
        return [it for it in self.items if it.status == "current" and it.holder() != sid]

    def finish_if_done(self):
        if self.items and all(it.status in ("done", "skipped") for it in self.items):
            self.set_head("Status", "done")


def print_item(st, it, sid=None):
    print(f"item={it.num}\ntitle={it.title}\nstatus={it.status}\nsource={it.get('Source')}")
    if it.get("Outcome"):
        print(f"outcome={it.get('Outcome')}")
    if it.get("Notes"):
        print(f"notes={it.get('Notes')}")
    print(f"progress={st.progress()} closed")
    for o in st.others(sid):
        h = o.holder()
        print(f"other={o.num}. {o.title} · {o.get('Session') or 'no session recorded'}" + (f" · {ago(h)}" if h else ""))
    print("text:\n" + (it.text() or "(no wording stored; read the source message: iterate.py context)"))


# ---------- commands ----------

def cmd_new(slug, sid, cwd):
    slug = re.sub(r"[^a-z0-9-]+", "-", slug.lower()).strip("-") or "list"
    ITER_DIR.mkdir(parents=True, exist_ok=True)
    ref, n = slug, 2
    while (ITER_DIR / f"{ref}.md").exists():
        ref, n = f"{slug}-{n}", n + 1
    src = find_session(sid)
    now = datetime.now().astimezone().strftime("%Y-%m-%d %H:%M")
    body = f"""# Iteration: <title>

- **Ref:** `{ref}`
- **Status:** active
- **Created:** {now}
- **Source session:** `{sid}` in `{cwd}`
- **Transcript:** `{src or 'not found'}`
- **List taken from:** <message uuid, time, whose message and what it is>
- **Sessions:** `{sid}` (source)

## Context

<What the conversation was about, why we iterate, what was settled before.
3-8 lines: enough for a session that opens this iteration from scratch.>

## Items

<!-- Statuses: todo, current, done, skipped. One current item per session;
     "Session" is the session that holds or held the item.
     Items split out of N are N.1, N.2... right after N.
     Each item: fields, a blank line, then its full wording as a "> " quote.
     After the items are filled in, change them only through iterate.py. -->
"""
    p = ITER_DIR / f"{ref}.md"
    p.write_text(body)
    print(f"ref={ref}\npath={p}\ntranscript={src or 'NOT FOUND'}")


def cmd_list():
    rows = []
    for p in sorted(ITER_DIR.glob("*.md"), key=lambda x: x.stat().st_mtime, reverse=True):
        st = State(p)
        t = "\n".join(st.head)
        title = (re.search(r"^# Iteration: (.+)$", t, re.M) or [None, "?"])[1]
        busy = sum(it.status == "current" for it in st.items)
        rows.append(f"{p.stem:32} {field(t, 'Status'):8} {st.progress():7} {busy} in work  {title}")
    print("\n".join(rows) or "no iterations")


def cmd_mine(sid):
    rows = []
    for p in sorted(ITER_DIR.glob("*.md"), key=lambda x: x.stat().st_mtime, reverse=True):
        st = State(p)
        t = "\n".join(st.head)
        if field(t, "Status") != "active" or f"`{sid}`" not in field(t, "Sessions"):
            continue
        it = st.held_by(sid)
        rows.append(f"{p.stem}  {st.progress()} closed  item={it.num + '. ' + it.title if it else 'none'}")
    print("\n".join(rows) or "none")


def cmd_status(ref):
    st = State(state_path(ref))
    t = "\n".join(st.head)
    print(f"ref={ref}  status={field(t, 'Status')}  progress={st.progress()} closed")
    print(f"sessions: {field(t, 'Sessions')}")
    for it in st.items:
        h = it.holder() if it.status == "current" else None
        print(it.line() + (f" · {ago(h)}" if h else ""))


def cmd_claim(ref, sid, name):
    with locked(ref) as st:
        st.register(sid, name)
        it = st.held_by(sid)
        if not it:
            it = next((x for x in st.items if x.status == "todo"), None)
            if it:
                it.status = "current"
                it.set("Session", st.session_label(sid))
                st.dirty = True
        if it:
            print_item(st, it, sid)
        else:
            print(f"item=none\nprogress={st.progress()} closed")
            for o in st.others(sid):
                print(f"other={o.num}. {o.title} · {o.get('Session') or 'no session recorded'}")


def cmd_take(ref, sid, num, name, force):
    with locked(ref) as st:
        st.register(sid, name)
        it = st.find(num)
        h = it.holder()
        if it.status == "current" and h and h != sid and not force:
            sys.exit(f"item {it.num} is held by {it.get('Session') or 'another session'} ({ago(h) if h else '?'}); use --force to take it over")
        mine = st.held_by(sid)
        if mine and mine is not it:
            mine.status = "todo"
            mine.unset("Session")
        it.status = "current"
        it.set("Session", st.session_label(sid))
        st.dirty = True
        print_item(st, it, sid)


def cmd_close(ref, sid, num, status, outcome):
    if status not in ("done", "skipped"):
        sys.exit("status must be done or skipped")
    with locked(ref) as st:
        it = st.find(num)
        h = it.holder()
        if it.status == "current" and h and h != sid:
            sys.exit(f"item {it.num} is held by {it.get('Session')}, not by this session")
        it.status = status
        if not it.get("Session"):
            it.set("Session", st.session_label(sid))
        if outcome is not None:
            it.set("Outcome", " ".join(outcome.split()))
        st.dirty = True
        st.finish_if_done()
        print(f"closed={it.num} {status}\nprogress={st.progress()} closed\nstatus={field(chr(10).join(st.head), 'Status')}")


def cmd_outcome(ref, num, text):
    with locked(ref) as st:
        st.find(num).set("Outcome", " ".join(text.split()))
        st.dirty = True
        print(f"outcome set on {num}")


def cmd_note(ref, num, text):
    with locked(ref) as st:
        it = st.find(num)
        text = " ".join(text.split())
        it.set("Notes", f"{it.get('Notes')}; {text}" if it.get("Notes") else text)
        st.dirty = True
        print(f"note added to {num}")


def cmd_release(ref, sid):
    with locked(ref) as st:
        it = st.held_by(sid)
        if not it:
            sys.exit("this session holds no item")
        it.status = "todo"
        it.unset("Session")
        st.dirty = True
        print(f"released={it.num}")


def insert_item(st, after_idx, num, title, source, text=None):
    body = [f"- **Source:** {source}", "- **Outcome:** ", ""]
    if text and text.strip():
        body += [f"> {ln}".rstrip() for ln in text.strip().split("\n")] + [""]
    it = Item(num, title, "todo", body)
    if after_idx >= 0 and st.items[after_idx].body and st.items[after_idx].body[-1].strip():
        st.items[after_idx].body.append("")
    st.items.insert(after_idx + 1, it)
    st.dirty = True
    if field("\n".join(st.head), "Status") == "done":
        st.set_head("Status", "active")
    print(f"added={num}. {title}\nprogress={st.progress()} closed")


def cmd_split(ref, num, title, source, text=None):
    with locked(ref) as st:
        parent = st.find(num)
        depth = len(parent.num.split("."))
        kids = [it for it in st.items if it.num.startswith(parent.num + ".")]
        direct = [int(it.num.split(".")[depth]) for it in kids]
        new = f"{parent.num}.{max(direct, default=0) + 1}"
        last = max(i for i, it in enumerate(st.items) if it.num == parent.num or it.num.startswith(parent.num + "."))
        insert_item(st, last, new, title, source, text)


def cmd_add(ref, title, source, text=None):
    with locked(ref) as st:
        top = max((int(it.num.split(".")[0]) for it in st.items), default=0)
        insert_item(st, len(st.items) - 1, str(top + 1), title, source, text)


def cmd_msgs(sid, last=8):
    src = find_session(sid)
    if not src:
        sys.exit(f"session {sid} not found")
    for m in list(messages(src))[-last:]:
        snip = " ".join(m["text"].split())[:160]
        print(f"{m['uuid']}  {local(m['ts'])}  {m['role']:6}  {snip}")


def cmd_peek(sid, last=8):
    src = find_session(sid)
    if not src:
        sys.exit(f"session {sid} not found")
    print(f"# Session {sid}: {src} ({ago(sid)})")
    for m in list(messages(src))[-last:]:
        show(m, 3000)


def cmd_context(ref, around=None, before=6, after=4, tail=6):
    t = state_path(ref).read_text()
    tr = re.search(r"`(/[^`]+\.jsonl)`", field(t, "Transcript") or "")
    if not tr or not Path(tr.group(1)).exists():
        sid = re.search(r"`([0-9a-f-]{8,})`", field(t, "Source session"))
        src = find_session(sid.group(1)) if sid else None
    else:
        src = Path(tr.group(1))
    if not src:
        sys.exit("source transcript not found")
    ms = list(messages(src))
    if not around:
        m = re.search(r"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})", field(t, "List taken from"))
        around = m.group(1) if m else None
    idx = next((i for i, m in enumerate(ms) if m["uuid"] == around), None)
    created = field(t, "Created")

    print(f"# Source conversation: {src}")
    if idx is None:
        print(f"(message {around} not found; showing the last {before + after} messages before the iteration)")
        pool = [m for m in ms if local(m["ts"]) <= created] or ms
        for m in pool[-(before + after):]:
            show(m)
    else:
        for m in ms[max(0, idx - before): idx + after + 1]:
            show(m, 12000 if m["uuid"] == around else 4000)
    later = [m for m in ms if local(m["ts"]) > created]
    if later:
        print(f"\n# Source session after the iteration started ({len(later)} messages, last {tail}):")
        for m in later[-tail:]:
            show(m, 2000)


def main(a):
    if not a:
        sys.exit(__doc__)

    def opt(name, default):
        if name in a:
            i = a.index(name); v = a[i + 1]; del a[i:i + 2]
            return v
        return default

    def flag(name):
        if name in a:
            a.remove(name); return True
        return False

    cmd = a[0]
    name = opt("--name", None)
    source = opt("--source", None)
    outcome = opt("--outcome", None)
    text = opt("--text", None)
    last = int(opt("--last", 8))
    around = opt("--around", None)
    before, after, tail = int(opt("--before", 6)), int(opt("--after", 4)), int(opt("--tail", 6))
    force = flag("--force")
    if cmd == "new" and len(a) == 4:
        cmd_new(a[1], a[2], a[3])
    elif cmd == "path" and len(a) == 2:
        print(state_path(a[1]))
    elif cmd == "list":
        cmd_list()
    elif cmd == "mine" and len(a) == 2:
        cmd_mine(a[1])
    elif cmd == "status" and len(a) == 2:
        cmd_status(a[1])
    elif cmd == "claim" and len(a) == 3:
        cmd_claim(a[1], a[2], name)
    elif cmd == "take" and len(a) == 4:
        cmd_take(a[1], a[2], a[3], name, force)
    elif cmd == "close" and len(a) == 5:
        cmd_close(a[1], a[2], a[3], a[4], outcome)
    elif cmd == "outcome" and len(a) == 4:
        cmd_outcome(a[1], a[2], a[3])
    elif cmd == "note" and len(a) == 4:
        cmd_note(a[1], a[2], a[3])
    elif cmd == "release" and len(a) == 3:
        cmd_release(a[1], a[2])
    elif cmd == "split" and len(a) == 4 and source:
        cmd_split(a[1], a[2], a[3], source, text)
    elif cmd == "add" and len(a) == 3 and source:
        cmd_add(a[1], a[2], source, text)
    elif cmd == "msgs" and len(a) == 2:
        cmd_msgs(a[1], last)
    elif cmd == "peek" and len(a) == 2:
        cmd_peek(a[1], last)
    elif cmd == "context" and len(a) == 2:
        cmd_context(a[1], around, before, after, tail)
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
