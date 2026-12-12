#!/usr/bin/env python3
"""viz: local review pages for Claude Code sessions.

A page is a JSON document (page.json) written by the agent and rendered by a
small local service. Every sentence, paragraph and element on the page can be
attached to a message or asked about; messages go back into the Claude Code
sessions that work on the page, through each session's messaging socket.

One service per Claude Code profile (CLAUDE_CONFIG_DIR), on one fixed port. It
starts by itself on the first call and exits after hours without use. A page
lives at http://127.0.0.1:<port>/<slug>?k=<key>: the link is the access.

  viz.py doctor                              start the service if needed, register this session, show both
  viz.py new <slug> [--title T] [--lang L]   create a page owned by this session (slug must be free)
  viz.py open <link>                         join a page by its link: this session gets its messages too
  viz.py url <page>                          the page link (with its key)
  viz.py check <page>                        validate page.json
  viz.py reply <page> [--to mN ...] "text"   answer in the page conversation
  viz.py note <page> <anchor> [--to mN] "text"   answer as an annotation under an element
  viz.py resolve <page> mN [mN ...]          mark comments as handled without a text
  viz.py log <page> [--open] [--last N]      messages from the page (--open: not answered yet)
  viz.py done <page>                         the question is settled: the page is deleted after a grace period
  viz.py reopen <page>                       take a page back from "done"
  viz.py prune [--dry-run]                   delete expired pages now (the service does it hourly)
  viz.py export <page> [--out F]             self-contained HTML copy for sharing (no feedback channel)
  viz.py stop                                stop the service of this profile

Pages are temporary: one question. A page marked done is deleted $VIZ_DONE_DAYS
(default 3) days later; a page none of whose sessions is alive and that nobody
touched is deleted after $VIZ_IDLE_DAYS (default 7) days.

State lives in $VIZ_HOME, by default ${XDG_STATE_HOME:-~/.local/state}/claude-viz/<profile>:
pages/<slug>/{page.json,meta.json,log.jsonl,assets/}, sessions/<session-id>.json,
config.json (the port), service.json (the running service). Owner-only permissions.
"""
import argparse, datetime as dt, fcntl, hmac, json, mimetypes, os, re, secrets, shutil, signal, socket, subprocess, sys, \
    threading, time, urllib.parse, urllib.request
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

SCRIPT = Path(__file__).resolve()
SKILL = SCRIPT.parent.parent
PAGE_DIR = SKILL / "page"
SELF = f"python3 {SCRIPT}"


def default_home():
    """One state folder per Claude Code profile: pages and sessions of one account are invisible to another."""
    base = Path(os.environ.get("XDG_STATE_HOME") or Path.home() / ".local/state") / "claude-viz"
    conf = os.environ.get("CLAUDE_CONFIG_DIR")
    if conf and Path(conf).expanduser().resolve() != (Path.home() / ".claude").resolve():
        return base / ("profile-" + re.sub(r"[^a-z0-9]+", "-", str(Path(conf).expanduser().resolve()).lower()).strip("-")[-48:])
    return base / "default"


HOME = Path(os.environ.get("VIZ_HOME") or default_home())
PAGES, SESSIONS = HOME / "pages", HOME / "sessions"
CONFIG, SERVICE = HOME / "config.json", HOME / "service.json"
PORTS = range(8780, 8790)  # one port per profile, kept in config.json
RESERVED = {"api", "static", "file", "favicon-ico", "p"}
DONE_DAYS = float(os.environ.get("VIZ_DONE_DAYS") or 3)
IDLE_DAYS = float(os.environ.get("VIZ_IDLE_DAYS") or 7)
IDLE_EXIT_H = float(os.environ.get("VIZ_IDLE_EXIT_HOURS") or 3)
SLUG_RE = r"[a-z0-9][a-z0-9-]{0,63}"

BLOCK_TYPES = {"md", "text", "story", "section", "callout", "aside", "quote", "list", "kv", "table", "code",
               "image", "gallery", "compare", "progress", "timeline", "cards", "stats", "columns", "toc",
               "footnotes", "html", "audio", "video", "divider"}


# ---------- small helpers ----------
def now():
    return dt.datetime.now().astimezone().strftime("%Y-%m-%d %H:%M:%S")


def fmt_ts(ts):
    return dt.datetime.fromtimestamp(ts).astimezone().strftime("%Y-%m-%d %H:%M") if ts else None


def read_json(p, default=None):
    try:
        return json.loads(Path(p).read_text())
    except (FileNotFoundError, json.JSONDecodeError, NotADirectoryError):
        return default


def write_json(p, data):
    p = Path(p)
    tmp = p.with_suffix(p.suffix + f".{os.getpid()}.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1))
    os.chmod(tmp, 0o600)
    tmp.replace(p)


def read_jsonl(p):
    out = []
    try:
        for line in Path(p).read_text().splitlines():
            if line.strip():
                try:
                    out.append(json.loads(line))
                except json.JSONDecodeError:
                    pass
    except FileNotFoundError:
        pass
    return out


def mtime_ns(p):
    try:
        return Path(p).stat().st_mtime_ns
    except FileNotFoundError:
        return 0


def clip(s, n=600):
    s = re.sub(r"\s+", " ", str(s or "")).strip()
    return s if len(s) <= n else s[: n - 1] + "…"


def esc(s):
    return str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")


def pid_alive(pid):
    try:
        os.kill(int(pid), 0)
        return True
    except (OSError, ValueError, TypeError):
        return False


@contextmanager
def flock(path):
    with open(path, "a") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(f, fcntl.LOCK_UN)


def locked(page_dir):
    return flock(page_dir / ".lock")


def ensure_home():
    """Owner-only state: other users of the machine see nothing. Tightens folders made by older versions once."""
    os.umask(0o077)
    for p in (HOME, PAGES, SESSIONS):
        p.mkdir(parents=True, exist_ok=True)
    cfg = read_json(CONFIG, {}) or {}
    if not cfg.get("private"):
        for root, dirs, files in os.walk(HOME):
            os.chmod(root, 0o700)
            for f in files:
                try:
                    os.chmod(os.path.join(root, f), 0o600)
                except OSError:
                    pass
        os.chmod(HOME.parent, 0o700)
        write_json(CONFIG, {**cfg, "private": True})


# ---------- sessions ----------
def session_id():
    return os.environ.get("CLAUDE_CODE_SESSION_ID") or ""


def conf_dir():
    return Path(os.environ.get("CLAUDE_CONFIG_DIR") or Path.home() / ".claude")


def session_name():
    pid = os.environ.get("CLAUDE_PID")
    return (read_json(conf_dir() / "sessions" / f"{pid}.json", {}) or {}).get("name") if pid else None


def register():
    """Tell the service how to reach this session: its messaging socket, token, pid and transcript.
    Every viz.py call from a session refreshes it, so a resumed session is reachable again."""
    sid = session_id()
    if not sid:
        return None
    rec = {"sid": sid, "name": session_name(), "pid": os.environ.get("CLAUDE_PID"), "config": str(conf_dir()),
           "socket": os.environ.get("CLAUDE_CODE_MESSAGING_SOCKET"), "token": os.environ.get("CLAUDE_CODE_MESSAGING_TOKEN"),
           "cwd": os.getcwd()}
    old = read_json(SESSIONS / f"{sid}.json", {}) or {}
    if any(old.get(k) != v for k, v in rec.items()) or time.time() - mtime_ns(SESSIONS / f"{sid}.json") / 1e9 > 3600:
        write_json(SESSIONS / f"{sid}.json", {**rec, "seen": now()})
    return rec


def session_rec(sid):
    return read_json(SESSIONS / f"{sid}.json", {}) or {} if sid else {}


def session_alive(sid):
    rec = session_rec(sid)
    return bool(rec.get("pid")) and pid_alive(rec["pid"])


def session_label(sid):
    rec = session_rec(sid)
    return rec.get("name") or (sid or "?")[:8]


def notify(sid, text):
    rec = session_rec(sid)
    if not rec.get("socket") or not rec.get("token"):
        return {"delivered": False, "reason": f"session {session_label(sid)} has no messaging channel"}
    if not session_alive(sid):
        return {"delivered": False, "reason": f"session {session_label(sid)} is closed"}
    try:
        s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        s.settimeout(3)
        s.connect(rec["socket"])
        s.sendall((json.dumps({"type": "auth", "token": rec["token"]}) + "\n").encode())
        s.sendall((json.dumps({"type": "user", "message": {"role": "user", "content": text}}) + "\n").encode())
        s.close()
        return {"delivered": True, "session": session_label(sid)}
    except OSError as exc:
        return {"delivered": False, "reason": f"session {session_label(sid)} not reachable ({exc})"}


_TR = {}


def session_activity(sid):
    """Is a session working or waiting, and what runs in its background.
    Status comes from Claude Code's own session file; background tasks from the transcript:
    a launch line opens a task, a <task-notification> with a final status closes it."""
    rec = session_rec(sid)
    if not rec:
        return {"status": "unknown", "background": {}}
    conf, pid = Path(rec.get("config") or conf_dir()), rec.get("pid")
    info = read_json(conf / "sessions" / f"{pid}.json", {}) if pid else {}
    out = {"status": (info or {}).get("status") or "unknown", "since": (info or {}).get("statusUpdatedAt")}
    if not pid_alive(pid):
        out["status"] = "gone"
    tr = _TR.setdefault(sid, {"path": None, "pos": 0, "tasks": {}})
    if not tr["path"]:
        found = list((conf / "projects").glob(f"*/{sid}.jsonl"))
        tr["path"] = found[0] if found else None
    p = tr["path"]
    if p and p.exists():
        try:
            with open(p, "rb") as f:
                f.seek(tr["pos"])
                chunk = f.read()
            chunk = chunk[: chunk.rfind(b"\n") + 1]  # a half-written last line is read on the next poll
            tr["pos"] += len(chunk)
            # structured records only: tool output that merely quotes these phrases must not open or close tasks
            for line in chunk.decode("utf-8", "replace").splitlines():
                try:
                    r = json.loads(line)
                except json.JSONDecodeError:
                    continue
                tur = r.get("toolUseResult")
                if isinstance(tur, dict):
                    if tur.get("backgroundTaskId"):
                        tr["tasks"][str(tur["backgroundTaskId"])] = "script"
                    if tur.get("status") == "async_launched" and tur.get("agentId"):
                        tr["tasks"][str(tur["agentId"])] = "agent"
                    if tur.get("task_id") and "stopped" in str(tur.get("message", "")).lower():  # TaskStop: no notification follows
                        tr["tasks"].pop(str(tur["task_id"]), None)
                if r.get("type") == "queue-operation" and "<task-notification>" in str(r.get("content")):
                    for m in re.finditer(r"<task-id>([A-Za-z0-9]+)</task-id>.*?<status>(\w+)", str(r["content"]), re.S):
                        if m.group(2) in ("completed", "failed", "killed", "stopped", "error", "cancelled"):
                            tr["tasks"].pop(m.group(1), None)
        except OSError:
            pass
    tasks = {}
    for kind in tr["tasks"].values():
        tasks[kind] = tasks.get(kind, 0) + 1
    out["background"] = tasks
    return out


# ---------- pages ----------
def page_dir(slug):
    if not re.fullmatch(SLUG_RE, slug or ""):
        sys.exit(f"bad page slug {slug!r}: lowercase letters, digits and dashes")
    return PAGES / slug


def members(meta):
    m = list(meta.get("members") or [])
    if meta.get("owner") and meta["owner"] not in m:
        m.insert(0, meta["owner"])
    return m


def page_key(d):
    """The secret part of the link. Pages made by older versions get one on first use."""
    meta = read_json(d / "meta.json", {}) or {}
    if meta.get("key"):
        return meta["key"]
    with locked(d):
        meta = read_json(d / "meta.json", {}) or {}
        if not meta.get("key"):
            meta["key"] = secrets.token_urlsafe(12)
            meta["members"] = members(meta)
            write_json(d / "meta.json", meta)
    return meta["key"]


def port():
    return (read_json(CONFIG, {}) or {}).get("port")


def page_url(slug, key):
    return f"http://127.0.0.1:{port()}/{slug}?k={key}"


def need_page(slug, member=True):
    """The page, if this session works on it. Another session gets in only through the link (viz.py open)."""
    d = page_dir(slug)
    if not d.is_dir():
        sys.exit(f"no page {slug!r}")
    sid = session_id()
    if member and sid and sid not in members(read_json(d / "meta.json", {}) or {}):
        sys.exit(f"this session has no access to page {slug!r}. If the user gave you its link: {SELF} open '<link>'")
    return d


def append_log(d, rec):
    """Append a record with the next id (m1, m2, ...) under the page lock; return the record."""
    with locked(d):
        log = read_jsonl(d / "log.jsonl")
        n = max([int(r["id"][1:]) for r in log if str(r.get("id", "")).startswith("m") and r["id"][1:].isdigit()] or [0]) + 1
        rec = {"id": f"m{n}", "at": now(), **rec}
        with open(d / "log.jsonl", "a") as f:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")
    return rec


def answered_ids(log):
    done = set()
    for r in log:
        if r.get("role") == "agent":
            to = r.get("to")
            done.update(to if isinstance(to, list) else [to] if to else [])
    return done


def by_me():
    sid = session_id()
    return {"by": session_label(sid), "by_sid": sid} if sid else {}


# ---------- what a session is told ----------
def describe(a):
    kind, key = a.get("kind") or "element", a.get("unit") or a.get("key") or "?"
    where = f" ({a['where']})" if a.get("where") else ""
    extra = f" — {a['src']}" if a.get("src") else ""
    return f"{kind} `{key}`{where}: «{clip(a.get('text'))}»{extra}"


OWN = "This is the user's own message, typed on a viz page this session works on: handle it as if typed here."


def page_ref(slug, title, url, targets):
    others = f" Also sent to: {', '.join(session_label(s) for s in targets[1:])}; answer for your part." if len(targets) > 1 else ""
    return f'the viz page "{title}" — {url}', others


def compose(slug, title, url, rec, log, targets):
    head = f'[viz:{slug}] '
    page, others = page_ref(slug, title, url, targets)
    if rec["kind"] == "ask":
        anchor = rec.get("anchor")
        lines = [f"{head}Question {rec['id']} in the annotation thread under `{anchor}` on {page}.", OWN + others]
        if rec.get("where"):
            lines.append(f"Location: {rec['where']}")
        lines.append(f"Element: «{clip(rec.get('quote'), 900)}»")
        thread = [r for r in log if r.get("anchor") == anchor and r["id"] != rec["id"]]
        if thread:
            lines.append("Thread so far:")
            for r in thread[-10:]:
                who = "user" if r.get("role") == "user" else (r.get("by") or "agent")
                lines.append(f"- {who} ({r['id']}): {clip(r.get('text'), 400)}")
        lines += ["", "Question:", rec.get("text") or "(empty)", "",
                  "Answer inside this thread and keep the main text as it is, unless the user asks to change it:",
                  f'`{SELF} note {slug} {anchor} --to {rec["id"]} "…"`. The user may keep asking here or comment elsewhere.']
        return "\n".join(lines)
    lines = [f"{head}Comment {rec['id']} from the user on {page}.", OWN + others,
             "The user is going through the page and may send more comments on other parts right after this one.",
             "Handle this one now (update the page if it asks for a change); don't treat it as the last word."]
    atts = rec.get("attachments") or []
    if atts:
        lines += ["", "Attached — the comment is about these:"]
        lines += [f"{i}) {describe(a)}" for i, a in enumerate(atts, 1)]
    lines += ["", "Comment:", rec.get("text") or "(no text, only attachments)", "",
              f'Answer: edit page.json and/or `{SELF} reply {slug} --to {rec["id"]} "…"`. A question about meaning '
              f'(why, what is, explain) — answer as an annotation, main text unchanged: `{SELF} note {slug} <unit> --to {rec["id"]} "…"`.']
    return "\n".join(lines)


def compose_batch(slug, title, url, recs, targets):
    ids = [r["id"] for r in recs]
    page, others = page_ref(slug, title, url, targets)
    lines = [f'[viz:{slug}] {len(recs)} comments ({", ".join(ids)}) from the user on {page}.', OWN + others,
             "The user collected these while reading and sent them together. Handle every one; answer each with its own --to.",
             "More comments may follow."]
    for r in recs:
        lines += ["", f"--- Comment {r['id']} ---"]
        atts = r.get("attachments") or []
        if atts:
            lines.append("About:")
            lines += [f"{i}) {describe(a)}" for i, a in enumerate(atts, 1)]
        lines.append(r.get("text") or "(no text, only attachments)")
    lines += ["", f'Answer: edit page.json and/or `{SELF} reply {slug} --to <id> "…"` per comment. A question about meaning — '
              f'an annotation, main text unchanged: `{SELF} note {slug} <unit> --to <id> "…"`.']
    return "\n".join(lines)


def pending_verdicts(d):
    """Verdict records not yet told to a session, and the final verdict per element among them."""
    sent = set((read_json(d / "delivery.json", {}) or {}).get("_verdicts_sent", []))
    recs = [r for r in read_jsonl(d / "log.jsonl") if r.get("kind") == "verdict" and r["id"] not in sent]
    final = {}
    for r in recs:
        final[r["anchor"]] = r
    return recs, final


def take_verdicts(d, slug):
    """Lines for the next message to a session; marks the verdicts as sent."""
    with locked(d):
        recs, final = pending_verdicts(d)
        if not recs:
            return []
        st = read_json(d / "delivery.json", {}) or {}
        st["_verdicts_sent"] = sorted(set(st.get("_verdicts_sent", [])) | {r["id"] for r in recs})
        write_json(d / "delivery.json", st)
    word = {"accept": "ACCEPTED ✓", "reject": "NOT ACCEPTED ✕", "clear": "verdict withdrawn"}
    lines = ["", "Verdicts the user set with ✓ / ✕ since the last message (a shortcut instead of words):"]
    for anchor, r in final.items():
        where = f" ({r['where']})" if r.get("where") else ""
        lines.append(f"- {word[r['verdict']]} `{anchor}`{where}: «{clip(r.get('text'), 300)}»")
    lines.append("Accepted: keep as it is. Not accepted: rework or drop it; if it is unclear why, ask in a note under it. "
                 f"Acknowledge with `{SELF} resolve {slug} {' '.join(r['id'] for r in final.values())}` or a short reply.")
    return lines


def targets_for(meta, to):
    """Who gets a message: the chosen member, everyone alive, or by default the owner (if closed, the latest live member)."""
    mem = members(meta)
    alive = [s for s in mem if session_alive(s)]
    if to == "all":
        return alive or mem[:1]
    if to in mem:
        return [to]
    owner = meta.get("owner") or (mem[0] if mem else None)
    if owner and session_alive(owner):
        return [owner]
    return alive[-1:] or ([owner] if owner else [])


def deliver(d, targets, text, ids):
    res = [notify(s, text) for s in targets] or [{"delivered": False, "reason": "no session on this page"}]
    ok = [r["session"] for r in res if r.get("delivered")]
    out = {"delivered": bool(ok), "session": ", ".join(ok), "reason": "; ".join(r["reason"] for r in res if not r.get("delivered"))}
    with locked(d):
        # keep delivery status next to the records without rewriting the log
        st = read_json(d / "delivery.json", {}) or {}
        for i in ids:
            st[i] = {"delivered": out["delivered"], "reason": out["reason"] or None, "to_sessions": ok}
        write_json(d / "delivery.json", st)
    return out


# ---------- lifecycle: pages are temporary ----------
def last_activity(d):
    return max(mtime_ns(d / "page.json"), mtime_ns(d / "log.jsonl"), mtime_ns(d / "meta.json"), mtime_ns(d)) / 1e9


def expires_at(d, meta=None):
    """Epoch seconds when the page gets deleted, or None while it is in use.
    Done: DONE_DAYS after it was marked. Not done: IDLE_DAYS after the last change, once none of its sessions is alive."""
    meta = meta if meta is not None else (read_json(d / "meta.json", {}) or {})
    if meta.get("done_ts"):
        return meta["done_ts"] + DONE_DAYS * 86400
    if any(session_alive(s) for s in members(meta)):
        return None
    return last_activity(d) + IDLE_DAYS * 86400


def set_done(d, done, by):
    with locked(d):
        meta = read_json(d / "meta.json", {}) or {}
        if done:
            meta.update(done=now(), done_ts=time.time(), done_by=by)
        else:
            for k in ("done", "done_ts", "done_by"):
                meta.pop(k, None)
            meta["reopened"] = now()
        write_json(d / "meta.json", meta)
    return meta


def prune(dry=False):
    """Delete expired pages and records of long-gone sessions. Returns what was (or would be) deleted."""
    gone = []
    t = time.time()
    root = PAGES.resolve()
    for d in sorted(PAGES.glob("*/")) if PAGES.is_dir() else []:
        exp = expires_at(d)
        if exp is None or exp > t or d.is_symlink() or d.resolve().parent != root:
            continue
        gone.append(d.name)
        if not dry:
            shutil.rmtree(d, ignore_errors=True)
    for f in SESSIONS.glob("*.json") if SESSIONS.is_dir() else []:
        if t - mtime_ns(f) / 1e9 > IDLE_DAYS * 86400 and not session_alive(f.stem):
            gone.append(f"session:{f.stem[:8]}")
            if not dry:
                f.unlink(missing_ok=True)
    legacy = HOME / "servers"  # per-session servers of older versions
    for f in legacy.glob("*.json") if legacy.is_dir() else []:
        if not pid_alive((read_json(f, {}) or {}).get("pid")):
            gone.append(f"old-server:{f.stem[:8]}")
            if not dry:
                f.unlink(missing_ok=True)
    return gone


# ---------- state for the page ----------
def page_error(d):
    try:
        json.loads((d / "page.json").read_text())
        return None
    except FileNotFoundError:
        return "page.json is not written yet"
    except json.JSONDecodeError as e:
        return f"page.json is not valid JSON: {e}"


def version_of(d):
    return max(mtime_ns(d / "page.json"), mtime_ns(d / "log.jsonl"), mtime_ns(d / "meta.json"), mtime_ns(d / "delivery.json"))


def state(slug):
    d = PAGES / slug
    meta = read_json(d / "meta.json", {}) or {}
    log = read_jsonl(d / "log.jsonl")
    delivery = read_json(d / "delivery.json", {}) or {}
    for r in log:
        if r["id"] in delivery:
            r.update(delivery[r["id"]])
    mem = members(meta)
    sessions = [{"sid": s, "name": session_label(s), "owner": s == meta.get("owner"), "alive": session_alive(s),
                 "can_notify": bool(session_rec(s).get("socket"))} for s in mem]
    dflt = targets_for(meta, None)
    pub = {k: v for k, v in meta.items() if k not in ("key", "members", "owner")}
    return {
        "id": slug,
        "exists": d.is_dir(),
        "page": read_json(d / "page.json"),
        "page_error": page_error(d),
        "verdicts_pending": len(pending_verdicts(d)[1]),
        "meta": {**pub, "expires": fmt_ts(expires_at(d, meta)), "done_days": DONE_DAYS},
        "sessions": sessions,
        "target_default": dflt[0] if dflt else None,
        "log": log[-400:],
        "answered": sorted(answered_ids(log)),
        "version": version_of(d),
    }


# ---------- the service ----------
CODE = str(mtime_ns(SCRIPT))
LAST_HIT = [time.time()]


def authorized(slug, key):
    if not re.fullmatch(SLUG_RE, slug or "") or not key:
        return None
    d = PAGES / slug
    meta = read_json(d / "meta.json", {}) or {}
    return d if meta.get("key") and hmac.compare_digest(str(meta["key"]), str(key)) else None


class Handler(BaseHTTPRequestHandler):
    server_version = "viz/2"

    def log_message(self, fmt, *args):
        pass

    def send(self, code, body, ctype="application/json; charset=utf-8"):
        data = body if isinstance(body, bytes) else (body if isinstance(body, str) else json.dumps(body, ensure_ascii=False)).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")  # the key in the URL must not leak to linked sites
        self.end_headers()
        self.wfile.write(data)

    def host_ok(self):
        # DNS rebinding guard: only our own host names
        p = self.server.server_port
        return self.headers.get("Host", "") in (f"127.0.0.1:{p}", f"localhost:{p}")

    def do_GET(self):
        if not self.host_ok():
            return self.send(403, {"error": "bad host"})
        u = urllib.parse.urlparse(self.path)
        q = urllib.parse.parse_qs(u.query)
        arg = lambda k: (q.get(k) or [""])[0]
        if u.path == "/api/health":
            return self.send(200, {"viz": True, "home": str(HOME), "code": CODE, "pid": os.getpid()})
        if u.path == "/":
            return self.send(200, "<!doctype html><meta charset=utf-8><title>viz</title>"
                                  "<p style='font:15px system-ui;margin:40px'>viz: pages open by their full link.</p>", "text/html; charset=utf-8")
        if u.path.startswith("/static/"):
            f = (PAGE_DIR / u.path[len("/static/"):]).resolve()
            if PAGE_DIR.resolve() in f.parents and f.is_file():
                return self.send(200, f.read_bytes(), mimetypes.guess_type(str(f))[0] or "application/octet-stream")
            return self.send(404, {})
        if u.path == "/favicon.ico":
            return self.send(204, b"", "image/x-icon")
        m = re.fullmatch(r"/(" + SLUG_RE + r")/?", u.path)
        if m and m.group(1) not in RESERVED:
            if not authorized(m.group(1), arg("k")):
                return self.send(403, "<!doctype html><meta charset=utf-8><title>viz</title><p style='font:15px system-ui;margin:40px'>"
                                      "No such page, or the link is incomplete: open it by the full link with <code>?k=…</code>.</p>",
                                 "text/html; charset=utf-8")
            LAST_HIT[0] = time.time()
            return self.send(200, (PAGE_DIR / "index.html").read_bytes(), "text/html; charset=utf-8")
        d = authorized(arg("page"), arg("k"))
        if not d:
            return self.send(403, {"error": "no access"})
        LAST_HIT[0] = time.time()
        if u.path == "/api/version":
            meta = read_json(d / "meta.json", {}) or {}
            to = arg("to")
            who = to if to in members(meta) else (targets_for(meta, None) or [None])[0]
            return self.send(200, {"version": version_of(d), "activity": session_activity(who) if who else None})
        if u.path == "/api/state":
            return self.send(200, state(d.name))
        if u.path == "/file":
            return self.file(d, arg("path"))
        return self.send(404, {})

    def file(self, d, raw):
        # only files the page itself references, or anything in its assets/ folder
        if not raw:
            return self.send(404, {})
        p = (d / raw).resolve() if not raw.startswith("/") else Path(raw).resolve()
        ok = (d / "assets").resolve() in p.parents
        if not ok:
            refs = ""
            for name in ("page.json", "log.jsonl"):
                try:
                    refs += (d / name).read_text()
                except FileNotFoundError:
                    pass
            ok = bool(re.search(r"(?<![\w/.-])" + re.escape(raw) + r"(?![\w/.-])", refs))
        if ok and p.is_file():
            return self.send(200, p.read_bytes(), mimetypes.guess_type(str(p))[0] or "application/octet-stream")
        return self.send(404, {})

    def do_POST(self):
        if not self.host_ok():
            return self.send(403, {"error": "bad host"})
        origin = self.headers.get("Origin")
        p = self.server.server_port
        # CSRF guard: a JSON body with a custom header forces a CORS preflight, which this service never approves
        if self.headers.get("X-Viz") != "1" or "application/json" not in (self.headers.get("Content-Type") or "") \
                or (origin and origin not in (f"http://127.0.0.1:{p}", f"http://localhost:{p}")):
            return self.send(403, {"error": "forbidden"})
        if urllib.parse.urlparse(self.path).path != "/api/message":
            return self.send(404, {})
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
        except json.JSONDecodeError:
            return self.send(400, {"error": "bad json"})
        d = authorized(body.get("page") or "", body.get("k") or "")
        if not d:
            return self.send(403, {"error": "no access"})
        LAST_HIT[0] = time.time()
        slug = d.name
        meta = read_json(d / "meta.json", {}) or {}
        norm = lambda atts: [{k: (clip(v, 2000) if isinstance(v, str) else v) for k, v in a.items()} for a in (atts or [])[:40]]
        title = (read_json(d / "page.json", {}) or {}).get("title") or slug
        url = f"http://127.0.0.1:{p}/{slug}?k={meta.get('key')}"
        kind = body.get("kind")
        if kind in ("done", "reopen"):
            # the user closes the question from the page (or takes it back): saved, no session is interrupted
            set_done(d, kind == "done", "user")
            return self.send(200, {"saved": True})
        if kind == "verdict":
            # ✓ / ✕ on an element: saved now, told to the session with the next message (or "send verdicts")
            v = body.get("verdict")
            if v not in ("accept", "reject", "clear") or not body.get("anchor"):
                return self.send(400, {"error": "verdict?"})
            rec = append_log(d, {"role": "user", "kind": "verdict", "verdict": v, "anchor": str(body["anchor"])[:200],
                                 "text": clip(body.get("text"), 600), "where": clip(body.get("where"), 200)})
            return self.send(200, {"saved": True, "id": rec["id"]})
        targets = targets_for(meta, body.get("to"))
        if kind == "verdicts":
            digest = take_verdicts(d, slug)
            if not digest:
                return self.send(400, {"error": "no new verdicts"})
            ref, others = page_ref(slug, title, url, targets)
            return self.send(200, deliver(d, targets, "\n".join([f"[viz:{slug}] Verdicts from the user on {ref}.", OWN + others] + digest), []))
        if kind == "batch":
            items = [i for i in (body.get("items") or [])[:50] if isinstance(i, dict) and ((i.get("text") or "").strip() or i.get("attachments"))]
            if not items:
                return self.send(400, {"error": "empty"})
            recs = [append_log(d, {"role": "user", "kind": "comment", "text": (i.get("text") or "").strip(),
                                   "attachments": norm(i.get("attachments")), "batch": True}) for i in items]
            text = compose_batch(slug, title, url, recs, targets) + "\n".join([""] + take_verdicts(d, slug))
            return self.send(200, {**deliver(d, targets, text, [r["id"] for r in recs]), "ids": [r["id"] for r in recs]})
        kind = "ask" if kind == "ask" else "comment"
        text = (body.get("text") or "").strip()
        atts = body.get("attachments") or []
        if not text and not atts:
            return self.send(400, {"error": "empty"})
        if kind == "ask" and not body.get("anchor"):
            return self.send(400, {"error": "ask needs an anchor"})
        rec = {"role": "user", "kind": kind, "text": text}
        if kind == "ask":
            rec.update(anchor=str(body["anchor"])[:200], quote=clip(body.get("quote"), 2000), where=clip(body.get("where"), 200),
                       scope=body.get("scope") if body.get("scope") in ("unit", "sentence", "selection") else "unit")
        else:
            rec["attachments"] = norm(atts)
        rec = append_log(d, rec)
        text = compose(slug, title, url, rec, read_jsonl(d / "log.jsonl"), targets) + "\n".join([""] + take_verdicts(d, slug))
        return self.send(200, {**deliver(d, targets, text, [rec["id"]]), "id": rec["id"]})


def bindable(p):
    with socket.socket() as s:
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            s.bind(("127.0.0.1", p))
            return True
        except OSError:
            return False


def choose_port(avoid=()):
    """The profile's port: the one in config.json, or the first one no other profile has claimed."""
    taken = {(read_json(c, {}) or {}).get("port") for c in HOME.parent.glob("*/config.json") if c.parent != HOME}
    for p in PORTS:
        if p not in taken and p not in avoid and bindable(p):
            return p
    sys.exit(f"no free port in {PORTS.start}-{PORTS.stop - 1}")


def service_up():
    rec = read_json(SERVICE, {}) or {}
    if not rec.get("port") or not pid_alive(rec.get("pid")):
        return None
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{rec['port']}/api/health", timeout=2) as r:
            h = json.loads(r.read())
        return {**rec, "code": h.get("code")} if h.get("home") == str(HOME) else None
    except (OSError, ValueError):
        return None


def ensure_service():
    """Start the profile's service if it is not running, or restart it when the code changed. Returns its port."""
    rec = service_up()
    if rec and rec["code"] == CODE:
        return rec["port"]
    with flock(HOME / ".service.lock"):
        rec = service_up()
        if rec and rec["code"] == CODE:
            return rec["port"]
        if rec:
            os.kill(int(rec["pid"]), signal.SIGTERM)
            for _ in range(30):
                if not pid_alive(rec["pid"]):
                    break
                time.sleep(0.1)
        # the service belongs to no session: it must not carry any session's identity or channel
        env = {k: v for k, v in os.environ.items()
               if not k.startswith("CLAUDE_CODE_MESSAGING") and k not in ("CLAUDE_CODE_SESSION_ID", "CLAUDE_PID")}
        env["VIZ_HOME"] = str(HOME)
        with open(HOME / "service.log", "ab") as log:
            subprocess.Popen([sys.executable, str(SCRIPT), "service"], env=env, cwd=str(HOME), stdin=subprocess.DEVNULL,
                             stdout=log, stderr=log, start_new_session=True)
        for _ in range(50):
            rec = service_up()
            if rec and rec["code"] == CODE:
                return rec["port"]
            time.sleep(0.1)
    sys.exit(f"viz service did not start; see {HOME / 'service.log'}")


def run_service():
    ensure_home()
    cfg = read_json(CONFIG, {}) or {}
    p = cfg.get("port")
    if not p or not bindable(p):
        if p:
            print(f"{now()} port {p} is busy, taking another one: open links change", flush=True)
        p = choose_port(avoid=(p,) if p else ())
        write_json(CONFIG, {**cfg, "port": p})
    httpd = ThreadingHTTPServer(("127.0.0.1", p), Handler)
    write_json(SERVICE, {"pid": os.getpid(), "port": p, "code": CODE, "started": now()})
    print(f"{now()} viz service: http://127.0.0.1:{p}/  home={HOME}", flush=True)

    def housekeeping():
        last_prune = 0
        while True:
            time.sleep(60)
            try:
                if time.time() - last_prune > 3600:
                    last_prune = time.time()
                    gone = prune()
                    if gone:
                        print(f"{now()} pruned {', '.join(gone)}", flush=True)
                idle = time.time() - LAST_HIT[0] > IDLE_EXIT_H * 3600
                if idle and not any(session_alive(f.stem) for f in SESSIONS.glob("*.json")):
                    print(f"{now()} idle, no live sessions: exiting", flush=True)
                    httpd.shutdown()
                    return
            except Exception as e:  # housekeeping must never take the service down
                print(f"{now()} housekeeping failed: {e}", flush=True)
    threading.Thread(target=housekeeping, daemon=True).start()
    signal.signal(signal.SIGTERM, lambda *_: threading.Thread(target=httpd.shutdown, daemon=True).start())
    try:
        prune()
    except Exception as e:
        print(f"{now()} prune failed: {e}", flush=True)
    try:
        httpd.serve_forever()
    finally:
        if (read_json(SERVICE, {}) or {}).get("pid") == os.getpid():
            SERVICE.unlink(missing_ok=True)


# ---------- commands ----------
def my_pages():
    sid = session_id()
    out = []
    for d in sorted(PAGES.glob("*/")):
        meta = read_json(d / "meta.json", {}) or {}
        if sid and sid in members(meta):
            out.append(d)
    return out


def cmd_doctor(_):
    p = ensure_service()
    rec = session_rec(session_id())
    out = {"service": f"http://127.0.0.1:{p}/", "home": str(HOME), "session": session_label(session_id()) if session_id() else None,
           "can_notify": bool(rec.get("socket") and rec.get("token")),
           "pages": [page_url(d.name, page_key(d)) for d in my_pages()]}
    print(json.dumps(out, ensure_ascii=False, indent=1))
    sys.exit(0 if out["can_notify"] else 1)


def cmd_new(a):
    ensure_service()
    prune()
    slug = re.sub(r"[^a-z0-9-]+", "-", a.slug.lower()).strip("-")[:48] or "page"
    if slug in RESERVED:
        sys.exit(f"slug {slug!r} is reserved; pick another")
    d = PAGES / slug
    try:
        d.mkdir()
    except FileExistsError:
        n = 2
        while (PAGES / f"{slug}-{n}").exists():
            n += 1
        sys.exit(f"slug {slug!r} is taken (a page of this or another session). Pick another, e.g. {slug}-{n}")
    (d / "assets").mkdir()
    sid = session_id()
    key = secrets.token_urlsafe(12)
    write_json(d / "meta.json", {"owner": sid, "members": [sid] if sid else [], "key": key, "cwd": os.getcwd(), "created": now()})
    write_json(d / "page.json", {"title": a.title or slug.replace("-", " ").capitalize(), "lang": a.lang or "en",
                                 "subtitle": "", "updated": now()[:16], "left": [], "main": [], "right": []})
    print(f"page={slug}\npath={d / 'page.json'}\nassets={d / 'assets'}\nurl={page_url(slug, key)}")


def parse_link(link):
    u = urllib.parse.urlparse(link if "://" in link else "http://x/" + link.lstrip("/"))
    parts = [x for x in u.path.split("/") if x]
    slug = parts[-1] if parts else ""
    return slug, (urllib.parse.parse_qs(u.query).get("k") or [""])[0]


def cmd_open(a):
    """Join a page by its link: the link is the access. The session becomes a member and gets messages from the page;
    if the owner session is closed, it takes over as owner."""
    ensure_service()
    slug, key = parse_link(a.link)
    d = page_dir(slug)
    if not d.is_dir():
        sys.exit(f"no page {slug!r} in this profile (deleted, or made under another Claude account)")
    sid = session_id()
    meta = read_json(d / "meta.json", {}) or {}
    if not (sid and sid in members(meta)) and not authorized(slug, key):
        sys.exit("the link has no valid key (?k=…): ask the user for the full link")
    notes = []
    with locked(d):
        meta = read_json(d / "meta.json", {}) or {}
        mem = members(meta)
        if sid and sid not in mem:
            mem.append(sid)
            notes.append("joined: messages from the page can now come here")
        if sid and meta.get("owner") != sid and (a.own or not session_alive(meta.get("owner"))):
            notes.append(f"owner now: this session (was {session_label(meta.get('owner'))}"
                         + (", closed)" if not session_alive(meta.get("owner")) else ")"))
            meta["owner"] = sid
        if meta.get("done"):
            for k in ("done", "done_ts", "done_by"):
                meta.pop(k, None)
            notes.append("was marked done: reopened")
        meta["members"] = mem
        write_json(d / "meta.json", meta)
    page = read_json(d / "page.json", {}) or {}
    print(f"page={slug}\ntitle={page.get('title')}\npath={d / 'page.json'}\nassets={d / 'assets'}\nurl={page_url(slug, page_key(d))}")
    print("sessions: " + ", ".join(f"{session_label(s)}{' (owner)' if s == meta.get('owner') else ''}"
                                   f"{'' if session_alive(s) else ' [closed]'}{' [this]' if s == sid else ''}" for s in members(meta)))
    for n in notes:
        print("note: " + n)
    log = read_jsonl(d / "log.jsonl")
    done = answered_ids(log)
    open_ = [r for r in log if r.get("role") == "user" and r.get("kind") != "verdict" and r["id"] not in done]
    print(f"messages: {len(log)}, unanswered: {len(open_)}" + (f" ({SELF} log {slug} --open)" if open_ else ""))


def walk_blocks(blocks, where):
    for i, b in enumerate(blocks or []):
        yield b, f"{where}[{i}]"
        if isinstance(b, dict):
            yield from walk_blocks(b.get("blocks"), f"{where}[{i}].blocks")
            for c, col in enumerate(b.get("columns") or [] if b.get("type") == "columns" else []):
                yield from walk_blocks(col, f"{where}[{i}].columns[{c}]")


def cmd_check(a):
    d = need_page(a.page)
    try:
        page = json.loads((d / "page.json").read_text())
    except json.JSONDecodeError as e:
        sys.exit(f"page.json is not valid JSON: {e}")
    problems, warns, ids = [], [], {}
    text = json.dumps(page, ensure_ascii=False)
    for area in ("left", "main", "right"):
        if area in page and not isinstance(page[area], list):
            problems.append(f"{area}: must be a list of blocks")
            continue
        for b, where in walk_blocks(page.get(area), area):
            if not isinstance(b, dict):
                problems.append(f"{where}: block must be an object")
                continue
            t = b.get("type")
            if t not in BLOCK_TYPES:
                problems.append(f"{where}: unknown type {t!r}")
            if b.get("id"):
                if b["id"] in ids:
                    problems.append(f"{where}: duplicate id {b['id']!r} (also {ids[b['id']]})")
                ids[b["id"]] = where
                if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_-]*", b["id"]):
                    problems.append(f"{where}: id {b['id']!r} — use letters, digits, - and _")
            elif t not in ("divider", "toc", "footnotes", "columns"):
                warns.append(f"{where}: {t} has no id — attachments fall back to its position")
            if isinstance(b.get("src"), str) and b["src"].startswith("/") and not Path(b["src"]).exists():
                problems.append(f"{where}: file not found {b['src']}")
            for img in (b.get("images") or []):
                if isinstance(img, dict) and str(img.get("src", "")).startswith("/") and not Path(img["src"]).exists():
                    problems.append(f"{where}: file not found {img['src']}")
    for m in re.finditer(r"\{#([A-Za-z0-9][A-Za-z0-9_-]*)\}", text):
        if m.group(1) in ids:
            problems.append(f"unit id {{#{m.group(1)}}} clashes with a block id")
        ids.setdefault(m.group(1), "unit")
    for m in re.finditer(r"!\[[^\]]*\]\((/[^)\s]+)\)", text):
        if not Path(m.group(1)).exists():
            problems.append(f"image not found {m.group(1)}")

    def all_ids(x):  # item, row, card, image ids are anchors too
        if isinstance(x, dict):
            if isinstance(x.get("id"), str):
                yield x["id"]
            for v in x.values():
                yield from all_ids(v)
        elif isinstance(x, list):
            for v in x:
                yield from all_ids(v)
    for i in all_ids(page):
        ids.setdefault(i, "item")
    for r in read_jsonl(d / "log.jsonl"):
        anc = r.get("anchor")
        if anc and r.get("role") == "agent" and anc.split(".")[0] not in ids and "/" not in anc:
            warns.append(f"note {r['id']} anchored to {anc!r}, which is not a block or unit id now")
    for w in warns[:20]:
        print("warn:", w)
    print("ok" if not problems else "\n".join(problems))
    sys.exit(1 if problems else 0)


def cmd_url(a):
    d = need_page(a.page)
    ensure_service()
    print(page_url(a.page, page_key(d)))


def cmd_reply(a):
    d = need_page(a.page)
    print(append_log(d, {"role": "agent", "kind": "reply", "text": " ".join(a.text).strip(), **by_me(), **({"to": a.to} if a.to else {})})["id"])


def cmd_note(a):
    d = need_page(a.page)
    print(append_log(d, {"role": "agent", "kind": "note", "anchor": a.anchor, "text": " ".join(a.text).strip(), **by_me(),
                         **({"to": a.to} if a.to else {})})["id"])


def cmd_resolve(a):
    d = need_page(a.page)
    print(append_log(d, {"role": "agent", "kind": "resolve", "to": a.ids, **by_me()})["id"])


def cmd_log(a):
    d = need_page(a.page)
    log = read_jsonl(d / "log.jsonl")
    done = answered_ids(log)
    if a.open:
        log = [r for r in log if r.get("role") == "user" and r.get("kind") != "verdict" and r["id"] not in done]
    for r in log[-a.last:]:
        who = r.get("role") if r.get("role") == "user" else f"agent:{r.get('by') or '?'}"
        tail = f" → {r['to']}" if r.get("to") else ""
        anc = f" @{r['anchor']}" if r.get("anchor") else ""
        flag = "" if r.get("role") != "user" else (" ✓" if r["id"] in done else " (open)")
        kind = f"verdict:{r.get('verdict')}" if r.get("kind") == "verdict" else r.get("kind")
        print(f"{r['id']} {r.get('at', '')[11:16]} {who}/{kind}{anc}{tail}{flag}: {clip(r.get('text'), 300)}")
        for x in r.get("attachments") or []:
            print(f"    📎 {describe(x)}")


def cmd_done(a):
    d = need_page(a.page)
    meta = set_done(d, True, session_label(session_id()) if session_id() else "agent")
    print(f"done; deleted after {fmt_ts(expires_at(d, meta))} unless reopened ({SELF} reopen {a.page})")


def cmd_reopen(a):
    d = need_page(a.page)
    meta = set_done(d, False, "agent")
    exp = expires_at(d, meta)
    print("reopened" + (f"; deleted after {fmt_ts(exp)} if untouched" if exp else ""))


def cmd_prune(a):
    gone = prune(a.dry_run)
    print(("would delete: " if a.dry_run else "deleted: ") + (", ".join(gone) or "nothing"))


def cmd_export(a):
    """A self-contained HTML copy: page, annotations, images inlined. For sharing (e.g. as an Artifact); no feedback channel."""
    import base64
    d = need_page(a.page)
    page = json.loads((d / "page.json").read_text())
    budget = [12 * 1024 * 1024]

    def embed(path):
        p = (d / path) if not path.startswith("/") else Path(path)
        mime = mimetypes.guess_type(str(p))[0] or ""
        if not mime.startswith("image/") or not p.is_file() or p.stat().st_size > budget[0]:
            return None
        budget[0] -= p.stat().st_size
        return f"data:{mime};base64," + base64.b64encode(p.read_bytes()).decode()

    def fix(x):
        if isinstance(x, dict):
            return {k: fix(v) for k, v in x.items()}
        if isinstance(x, list):
            return [fix(v) for v in x]
        if isinstance(x, str):
            if re.fullmatch(r"(/|assets/)[^\s]+", x):
                return embed(x) or x
            return re.sub(r"(!\[[^\]]*\]\()((?:/|assets/)[^)\s]+)(\))", lambda m: m.group(1) + (embed(m.group(2)) or m.group(2)) + m.group(3), x)
        return x
    page = fix(page)
    full = read_jsonl(d / "log.jsonl")
    log = [r for r in full if r.get("anchor") and r.get("kind") in ("ask", "note")]
    noted = {t for r in log if r.get("kind") == "note" for t in ([r["to"]] if isinstance(r.get("to"), str) else r.get("to") or [])}
    log += [r for r in full if r["id"] in noted and not r.get("anchor")]
    keep = lambda r: {k: v for k, v in r.items() if k not in ("delivered", "reason", "by", "by_sid", "to_sessions")}
    data = {"id": a.page, "page": page, "log": [keep(r) for r in log], "answered": sorted(answered_ids(full)), "meta": {}, "sessions": []}
    html = (PAGE_DIR / "index.html").read_text()
    html = html.replace('<link rel="stylesheet" href="/static/style.css">', "<style>\n" + (PAGE_DIR / "style.css").read_text() + "\n</style>")
    js = json.dumps(data, ensure_ascii=False).replace("</", "<\\/")
    html = html.replace('<script src="/static/app.js"></script>',
                        f"<script>window.VIZ_STATIC = {js};</script>\n<script>\n" + (PAGE_DIR / "app.js").read_text().replace("</script", "<\\/script") + "\n</script>")
    out = Path(a.out) if a.out else d / "export.html"
    out.write_text(html)
    print(f"{out}  ({out.stat().st_size // 1024} KB)")


def cmd_stop(_):
    rec = service_up()
    if not rec:
        print("not running")
        return
    os.kill(int(rec["pid"]), signal.SIGTERM)
    print(f"stopped the viz service of this profile (pid {rec['pid']}); the next viz.py call starts it again")


def main():
    if len(sys.argv) == 1:
        return print(__doc__)
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("service")
    sub.add_parser("serve")  # older name: now the same as doctor
    sub.add_parser("doctor")
    s = sub.add_parser("new"); s.add_argument("slug"); s.add_argument("--title"); s.add_argument("--lang")
    s = sub.add_parser("open"); s.add_argument("link"); s.add_argument("--own", action="store_true", help="also become the owner")
    s = sub.add_parser("check"); s.add_argument("page")
    s = sub.add_parser("url"); s.add_argument("page")
    s = sub.add_parser("reply"); s.add_argument("page"); s.add_argument("--to", action="append", help="message id, repeatable"); s.add_argument("text", nargs="+")
    s = sub.add_parser("note"); s.add_argument("page"); s.add_argument("anchor"); s.add_argument("--to", action="append", help="message id, repeatable"); s.add_argument("text", nargs="+")
    s = sub.add_parser("resolve"); s.add_argument("page"); s.add_argument("ids", nargs="+")
    s = sub.add_parser("log"); s.add_argument("page"); s.add_argument("--open", action="store_true"); s.add_argument("--last", type=int, default=40)
    s = sub.add_parser("done"); s.add_argument("page")
    s = sub.add_parser("reopen"); s.add_argument("page")
    s = sub.add_parser("prune"); s.add_argument("--dry-run", action="store_true")
    s = sub.add_parser("export"); s.add_argument("page"); s.add_argument("--out")
    sub.add_parser("stop")
    a = p.parse_args()
    if a.cmd == "service":
        return run_service()
    ensure_home()
    register()
    {"doctor": cmd_doctor, "serve": cmd_doctor, "new": cmd_new, "open": cmd_open, "check": cmd_check, "url": cmd_url,
     "reply": cmd_reply, "note": cmd_note, "resolve": cmd_resolve, "log": cmd_log, "export": cmd_export, "done": cmd_done,
     "reopen": cmd_reopen, "prune": cmd_prune, "stop": cmd_stop}[a.cmd](a)


if __name__ == "__main__":
    main()
