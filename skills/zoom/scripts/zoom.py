#!/usr/bin/env python3
"""State helper for the `zoom-in` / `zoom-out` skills.

A zoom is a ladder of renderings of one base text (usually one Claude answer):

    ... -2  -1   0   +1  +2 ...
    shorter  base  more detailed

Level 0 is the base. Negative levels are the zoom-out stack: each one shorter
and more abstract, down to one sentence (the "floor"). Positive levels are the
zoom-in stack: each one more detailed; a zoom-in may carry a focus (a topic or
quote from the text) and then the levels above it cover only that part. There
is one zoom-in stack: a zoom-in with a new focus drops the levels above the
point it starts from.

Every generated level is kept, so moving back to a level shows it again without
regenerating. State lives in $ZOOM_HOME or ${XDG_STATE_HOME:-~/.local/state}/claude-zoom/<ref>/,
one machine-wide folder, so any Claude Code session or profile can continue a zoom.

  zoom.py open <sid> <cwd> [--ref R] [--uuid U] [--text-file F]
        find the zoom for this session, or start one; print ref, position, levels
        --ref: attach this session to an existing zoom (a zoom started elsewhere)
        --uuid: use this assistant message as the base instead of the last answer
        --text-file: use this text as the base (pasted text)
  zoom.py step <ref> out|in [--focus TEXT] [--new]
        where the step lands; a cached level is moved to and printed, otherwise
        the inputs for generating it are printed (nothing moves until commit)
        --focus: zoom in on this part of the text (nests inside the current
        focused level; --new: start a new zoom-in stack from the base instead)
  zoom.py commit <ref> <pos> [--floor]
        store <dir>/pending.md as level <pos>, move there, print it
        --floor: this level is one sentence; zoom-out stops here
  zoom.py goto <ref> <pos>        move to an existing level and print it
  zoom.py drop <ref> <pos>        delete level <pos> and the levels beyond it in the same
                                  direction (to regenerate them); move to the level before
  zoom.py status <ref>            levels, sizes, focus, current position
  zoom.py ref <sid>               the zoom this session works on
  zoom.py list                    all zooms, newest first
"""
import fcntl, json, os, re, sys, time
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path

ZOOM_DIR = Path(os.environ.get("ZOOM_HOME") or
                Path(os.environ.get("XDG_STATE_HOME") or Path.home() / ".local/state") / "claude-zoom")
HISTORY_CHARS = 120_000           # tail of the source conversation given to the generator
ZOOM_CMD = re.compile(r"^/?zoom[- _]?(in|out)\b", re.I)


# ---------- transcripts ----------

def session_roots():
    roots = []
    cands = [os.environ.get("CLAUDE_CONFIG_DIR"), str(Path.home() / ".claude")]
    # Every Claude profile the skills are installed into (written by install.sh),
    # so a zoom ref from one profile can be continued in another.
    targets = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config") / "productivity-skills/targets"
    if targets.is_file():
        cands += [line.strip() for line in targets.read_text().splitlines() if line.strip()]
    cands += (os.environ.get("ZOOM_SESSION_ROOTS") or "").split(os.pathsep)
    for c in cands:
        if not c:
            continue
        p = Path(c) / "projects" if (Path(c) / "projects").is_dir() else Path(c)
        if p.is_dir() and p not in roots:
            roots.append(p)
    return roots


def find_session(sid):
    for root in session_roots():
        for f in root.glob(f"*/{sid}*.jsonl"):
            return f
    return None


def text_of(content):
    if isinstance(content, str):
        return content
    return "\n".join(b["text"] for b in content or [] if isinstance(b, dict) and b.get("type") == "text")


def messages(path):
    """Human-visible turns: the user's prompts and Claude's text replies."""
    for line in open(path, errors="replace"):
        try:
            d = json.loads(line)
        except Exception:
            continue
        if d.get("isSidechain") or d.get("isMeta"):
            continue
        t, c = d.get("type"), (d.get("message") or {}).get("content")
        if t == "user":
            if isinstance(c, list) and any(isinstance(b, dict) and b.get("type") == "tool_result" for b in c):
                continue
            tx = text_of(c).strip()
            if not tx or tx.startswith(("<local-command", "Another Claude session", "This session is being continued")) \
                    or "<task-notification>" in tx[:80]:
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


def local(ts, fmt="%Y-%m-%d %H:%M"):
    try:
        return datetime.fromisoformat(ts.replace("Z", "+00:00")).astimezone().strftime(fmt)
    except Exception:
        return ts[:16]


def zoom_prompt_uuids():
    out = set()
    for p in ZOOM_DIR.glob("*/state.json"):
        try:
            out.update(json.loads(p.read_text()).get("zoom_prompts", []))
        except Exception:
            pass
    return out


def turns(ms):
    """Group messages into turns: (user message, [claude messages])."""
    out = []
    for m in ms:
        if m["role"] == "USER":
            out.append([m, []])
        elif out:
            out[-1][1].append(m)
    return out


def is_zoom_turn(user_msg, known):
    return user_msg["uuid"] in known or bool(ZOOM_CMD.match(user_msg["text"]))


def find_base(ms, known):
    """The last answer of the last non-zoom turn (the current prompt excluded)."""
    ts = turns(ms)[:-1]   # the last turn is the current prompt (the zoom request itself)
    for u, answers in reversed(ts):
        if is_zoom_turn(u, known):
            continue
        if answers:
            return answers[-1]
        return None
    return None


def write_history(path, ms, upto_uuid=None):
    """The source conversation up to the base, zoom turns left out, last HISTORY_CHARS."""
    known = zoom_prompt_uuids()
    chunks = []
    for u, answers in turns(ms):
        if is_zoom_turn(u, known):
            continue
        stop = False
        for m in [u] + answers:
            chunks.append(f"----- {m['role']} {local(m['ts'])}\n{m['text']}\n")
            if m["uuid"] == upto_uuid:
                stop = True
                break
        if stop:
            break
    text = "\n".join(chunks)
    if len(text) > HISTORY_CHARS:
        text = "[... earlier conversation cut ...]\n" + text[-HISTORY_CHARS:]
    path.write_text(text)


def current_prompt_uuid(sid):
    f = find_session(sid)
    if not f:
        return None
    last = None
    for m in messages(f):
        if m["role"] == "USER":
            last = m
    return last["uuid"] if last else None


# ---------- state ----------

def zdir(ref):
    d = ZOOM_DIR / ref
    if not (d / "state.json").exists():
        sys.exit(f"no zoom '{ref}' in {ZOOM_DIR}")
    return d


@contextmanager
def locked(ref):
    d = zdir(ref)
    with open(d / ".lock", "w") as lk:
        fcntl.flock(lk, fcntl.LOCK_EX)
        st = json.loads((d / "state.json").read_text())
        before = json.dumps(st, sort_keys=True)
        yield d, st
        if json.dumps(st, sort_keys=True) != before:
            st["updated"] = now()
            tmp = d / "state.tmp"
            tmp.write_text(json.dumps(st, ensure_ascii=False, indent=2))
            os.replace(tmp, d / "state.json")


def now():
    return datetime.now().astimezone().strftime("%Y-%m-%d %H:%M:%S")


def lvl_path(d, pos):
    return d / "levels" / f"{int(pos):+d}.md"


def words(text):
    return len(re.findall(r"\w+", text))


def paragraphs(text):
    return len([p for p in re.split(r"\n\s*\n", text.strip()) if p.strip()])


def one_sentence(text):
    t = re.sub(r"`[^`]*`", "x", text.strip())          # dots inside code don't end sentences
    if "\n" in t:
        return False
    return len(re.findall(r"[.!?…](?:\s|$)", t)) <= 1


def label(pos):
    pos = int(pos)
    return "0 (base)" if pos == 0 else f"{pos:+d}"


def summary(d, st):
    lv = st["levels"]
    out = [f"ref={st['ref']}", f"dir={d}", f"position={st['position']:+d}",
           f"levels={' '.join(label(p) + ('*' if int(p) == st['position'] else '') for p in sorted(lv, key=int))}"]
    lo = min(int(p) for p in lv)
    if lv[str(lo)].get("floor"):
        out.append(f"floor={lo:+d} (one sentence, zoom-out stops there)")
    return "\n".join(out)


def print_level(d, st, pos):
    meta = st["levels"][str(pos)]
    print(f"position={int(pos):+d}")
    print(f"words={meta['words']}")
    if meta.get("focus"):
        print(f"focus={meta['focus']}")
    if meta.get("floor"):
        print("floor=yes")
    print(f"footer=zoom {label(pos)}" + (f" · focus: {short(meta['focus'])}" if meta.get("focus") else "")
          + f" · ref {st['ref']}")
    print("text:")
    print(lvl_path(d, pos).read_text().rstrip())


def short(s, n=60):
    s = " ".join(s.split())
    return s if len(s) <= n else s[:n - 1] + "…"


# ---------- commands ----------

def new_ref():
    base = "zoom-" + datetime.now().strftime("%m%d-%H%M")
    ref, n = base, 2
    while (ZOOM_DIR / ref).exists():
        ref, n = f"{base}-{n}", n + 1
    return ref


def create(sid, cwd, base_text, base_desc, base_uuid, transcript, ms):
    ZOOM_DIR.mkdir(parents=True, exist_ok=True)
    ref = new_ref()
    d = ZOOM_DIR / ref
    (d / "levels").mkdir(parents=True)
    (d / "base.md").write_text(base_text.rstrip() + "\n")
    lvl_path(d, 0).write_text(base_text.rstrip() + "\n")
    if ms is not None:
        write_history(d / "history.md", ms, base_uuid)
    else:
        (d / "history.md").write_text("(no source conversation: the base is pasted text)\n")
    st = {
        "ref": ref, "created": now(), "updated": now(),
        "source_session": sid, "cwd": cwd, "transcript": str(transcript or ""),
        "base": base_desc, "base_uuid": base_uuid,
        "sessions": {sid: now()}, "position": 0,
        "levels": {"0": {"words": words(base_text), "paragraphs": paragraphs(base_text), "created": now()}},
        "zoom_prompts": [],
    }
    (d / "state.json").write_text(json.dumps(st, ensure_ascii=False, indent=2))
    return ref


def attached(sid):
    """Zooms this session was attached to, newest attachment first."""
    rows = []
    for p in ZOOM_DIR.glob("*/state.json"):
        try:
            st = json.loads(p.read_text())
        except Exception:
            continue
        if sid in st.get("sessions", {}):
            rows.append((st["sessions"][sid], st))
    return [st for _, st in sorted(rows, key=lambda r: r[0], reverse=True)]


def cmd_open(sid, cwd, ref=None, uuid=None, text_file=None):
    tr = find_session(sid)
    if text_file:
        text = Path(text_file).read_text()
        ref = create(sid, cwd, text, "pasted by the user", None, tr, None)
    elif ref:
        zdir(ref)
    else:
        if not tr:
            sys.exit(f"transcript of session {sid} not found")
        ms = list(messages(tr))
        known = zoom_prompt_uuids()
        if uuid:
            base = next((m for m in ms if m["uuid"] == uuid), None)
            if not base:
                sys.exit(f"message {uuid} not found in {tr}")
        else:
            base = find_base(ms, known)
        mine = attached(sid)
        same = next((st for st in mine if base and st.get("base_uuid") == base["uuid"]), None)
        if same:
            ref = same["ref"]
        elif mine and not uuid and (not base or mine[0]["sessions"][sid] > local(base["ts"], "%Y-%m-%d %H:%M:%S")):
            # attached to a zoom after the last answer here: keep working on it
            ref = mine[0]["ref"]
        elif base:
            desc = f"Claude's answer {base['uuid']} ({local(base['ts'])}) in session {sid}"
            ref = create(sid, cwd, base["text"], desc, base["uuid"], tr, ms)
        else:
            sys.exit("no answer to zoom found in this session; give a ref or paste the text")
    cur = current_prompt_uuid(sid)
    with locked(ref) as (d, st):
        st["sessions"][sid] = now()
        if cur and cur not in st["zoom_prompts"]:
            st["zoom_prompts"].append(cur)
        print(summary(d, st))
        print(f"base={st['base']}")


def cmd_step(ref, direction, focus=None, new=False):
    with locked(ref) as (d, st):
        lv, p = st["levels"], st["position"]
        if direction == "out":
            target = p - 1
            if str(target) in lv:
                st["position"] = target
                print("cached=yes")
                print_level(d, st, target)
                return
            if lv[str(p)].get("floor"):
                print("floor=yes\nmessage=already at one sentence; nothing shorter")
                return
            generate_info(d, st, target, "out", None)
            return
        # zoom in
        if not focus:
            target = p + 1
            if str(target) in lv:
                st["position"] = target
                print("cached=yes")
                print_level(d, st, target)
                return
            generate_info(d, st, target, "in", None)
            return
        start = 0 if (new or p < 0) else p
        generate_info(d, st, start + 1, "in", focus, start)


def focus_chain(st, upto):
    return [st["levels"][str(i)]["focus"] for i in range(1, upto + 1)
            if str(i) in st["levels"] and st["levels"][str(i)].get("focus")]


def generate_info(d, st, target, direction, focus, start=None):
    p = st["position"]
    prev = start if start is not None else p
    prev_meta = st["levels"][str(prev)]
    base_meta = st["levels"]["0"]
    pw = prev_meta["words"]
    if direction == "out":
        pars = prev_meta.get("paragraphs", 1)
        if pars > 3 or pw > 220:
            tgt = f"~{round(pw / 1.5)} words (previous level {pw} / 1.5)"
            phase = "shrink"
        else:
            tgt = "fewer words than the previous level, ratio not fixed; one sentence is the floor"
            phase = "abstract"
    else:
        tgt = f"~{round(pw * 1.5)} words (previous level {pw} x 1.5)" if not focus else \
            "about 1.5x the space the focused part takes in the previous level, or more if the base has the detail"
        phase = "focus" if focus else "detail"
    chain = focus_chain(st, prev) + ([focus] if focus else [])
    st.setdefault("pending", {})
    st["pending"] = {"target": target, "direction": direction, "focus": focus, "from": prev,
                     "truncate_above": prev if focus else None}
    print("cached=no")
    print(f"target={target:+d}")
    print(f"direction={direction}")
    print(f"phase={phase}")
    print(f"base={d / 'base.md'} ({base_meta['words']} words)")
    print(f"previous={lvl_path(d, prev)} (level {label(prev)}, {pw} words)")
    print(f"history={d / 'history.md'}")
    print(f"transcript={st.get('transcript') or 'none'}")
    print(f"cwd={st.get('cwd')}")
    print(f"target_size={tgt}")
    if chain:
        print("focus_chain=" + " → ".join(f"«{short(c, 120)}»" for c in chain))
    print(f"output={d / 'pending.md'}")
    print(f"commit=zoom.py commit {st['ref']} {target:+d}")


def cmd_commit(ref, pos, floor=False):
    pos = int(pos)
    with locked(ref) as (d, st):
        pend = d / "pending.md"
        if not pend.exists() or not pend.read_text().strip():
            sys.exit(f"{pend} is missing or empty")
        info = st.get("pending") or {}
        if info.get("target") != pos:
            sys.exit(f"pending generation is for {info.get('target')}, not {pos}")
        if info.get("truncate_above") is not None:
            cut = info["truncate_above"]
            for k in [k for k in st["levels"] if int(k) > cut]:
                del st["levels"][k]
                lvl_path(d, int(k)).unlink(missing_ok=True)
        text = pend.read_text().rstrip() + "\n"
        lvl_path(d, pos).write_text(text)
        pend.unlink()
        focus = info.get("focus")
        if not focus and pos > 0 and str(pos - 1) in st["levels"]:
            focus = st["levels"][str(pos - 1)].get("focus")
        meta = {"words": words(text), "paragraphs": paragraphs(text), "created": now()}
        if focus:
            meta["focus"] = focus
        if floor or (pos < 0 and one_sentence(text)):
            meta["floor"] = True
        st["levels"][str(pos)] = meta
        st["position"] = pos
        st["pending"] = None
        print_level(d, st, pos)


def cmd_goto(ref, pos):
    with locked(ref) as (d, st):
        if str(int(pos)) not in st["levels"]:
            sys.exit(f"no level {pos}; existing: {' '.join(sorted(st['levels'], key=int))}")
        st["position"] = int(pos)
        print_level(d, st, int(pos))


def cmd_drop(ref, pos):
    pos = int(pos)
    if pos == 0:
        sys.exit("level 0 is the base; it can't be dropped")
    with locked(ref) as (d, st):
        gone = [k for k in st["levels"] if (int(k) >= pos if pos > 0 else int(k) <= pos)]
        for k in gone:
            del st["levels"][k]
            lvl_path(d, int(k)).unlink(missing_ok=True)
        if (pos > 0 and st["position"] >= pos) or (pos < 0 and st["position"] <= pos):
            st["position"] = pos - 1 if pos > 0 else pos + 1
        st["pending"] = None
        print(f"dropped={' '.join(sorted(gone, key=int)) or 'none'}\nposition={st['position']:+d}")


def cmd_status(ref):
    d = zdir(ref)
    st = json.loads((d / "state.json").read_text())
    print(summary(d, st))
    print(f"base={st['base']}")
    for k in sorted(st["levels"], key=int):
        m = st["levels"][k]
        mark = " <- current" if int(k) == st["position"] else ""
        extra = (f" · focus «{short(m['focus'])}»" if m.get("focus") else "") + (" · floor" if m.get("floor") else "")
        print(f"  {label(k):9} {m['words']:5} words{extra}{mark}")


def cmd_ref(sid):
    mine = attached(sid)
    if not mine:
        sys.exit("this session has no zoom")
    st = mine[0]
    print(f"Ref: {st['ref']} · zoom {label(st['position'])} · {ZOOM_DIR / st['ref']}")
    print(f"In another session: /zoom-out {st['ref']}  (or /zoom-in {st['ref']})")


def cmd_list():
    rows = []
    for p in sorted(ZOOM_DIR.glob("*/state.json"), key=lambda x: x.stat().st_mtime, reverse=True):
        st = json.loads(p.read_text())
        lv = " ".join(sorted(st["levels"], key=int))
        rows.append(f"{st['ref']:20} at {label(st['position']):9} levels [{lv}]  {st['updated']}  {short(st['base'], 70)}")
    print("\n".join(rows) or "no zooms")


def main(a):
    if not a:
        sys.exit(__doc__)

    def opt(name):
        if name in a:
            i = a.index(name); v = a[i + 1]; del a[i:i + 2]
            return v
        return None

    def flag(name):
        if name in a:
            a.remove(name); return True
        return False

    ref, uuid, text_file, focus = opt("--ref"), opt("--uuid"), opt("--text-file"), opt("--focus")
    new, floor = flag("--new"), flag("--floor")
    cmd = a[0]
    if cmd == "open" and len(a) == 3:
        cmd_open(a[1], a[2], ref, uuid, text_file)
    elif cmd == "step" and len(a) == 3 and a[2] in ("in", "out"):
        cmd_step(a[1], a[2], focus, new)
    elif cmd == "commit" and len(a) == 3:
        cmd_commit(a[1], a[2], floor)
    elif cmd == "goto" and len(a) == 3:
        cmd_goto(a[1], a[2])
    elif cmd == "drop" and len(a) == 3:
        cmd_drop(a[1], a[2])
    elif cmd == "status" and len(a) == 2:
        cmd_status(a[1])
    elif cmd == "ref" and len(a) == 2:
        cmd_ref(a[1])
    elif cmd == "list":
        cmd_list()
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
