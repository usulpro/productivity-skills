---
name: iterate
description: Walk the user through a list or a long text one item at a time, with persistent state - each item is discussed until the user moves on; statuses (todo, current, done, skipped) and outcomes live in a state file readable by any Claude Code session on the machine; sub-items split out of the current one go right after it; several sessions can work on one iteration at once, each takes the first free item and records itself on it, so sessions see each other and can read or message one another. Use when the user types /iterate, says "let's go one by one", "iterate over this", "point by point", "проитерируем", "давай по одному", "по пунктам", "по одному пункту за раз", asks to go through a previous answer item by item, gives a ref of an iteration to continue, or asks for the ref of the current one.
---

# iterate

The user asks to iterate when an answer dumped many points at once and each
deserves its own discussion. Iterating means: take one item, discuss it until
the user moves on, record the outcome, take the next free one. The state
lives in a file, not in the model's memory, so a long discussion of one item,
a context compaction or another session does not lose the place.

Several sessions can work on one iteration at the same time. The user opens
a new session per item: each session takes the first free item, records
itself on it, and after closing it takes the first item that is still free —
not strictly the next one, since other sessions may have taken some.

- State: one Markdown file per iteration in `$ITERATE_HOME`, by default
  `${XDG_STATE_HOME:-~/.local/state}/claude-iterate/<ref>.md`. A machine-wide
  folder: every session and every Claude Code profile reads the same files.
  Not the scratchpad: it is per-session and gets cleared.
- Script: `python3 ${CLAUDE_SKILL_DIR}/scripts/iterate.py`. Run it without
  arguments for usage. Below, `iterate.py` means this command.
- This session: id `${CLAUDE_SESSION_ID}` (below: `<sid>`). Its name: if the
  `ListAgents` tool is available, call it once per session; its first line
  says "This session is `<name> [<short>]`". Pass that as `--name "<name>
  [<short>]"` to `claim` and `take`. No such tool — no `--name`.

Talk to the user in their language; the item titles and outcomes in the
state file are in the user's language too. Field names stay as in the
template.

## Calls

| Call | What it does |
| --- | --- |
| `/iterate` | New iteration over the list in Claude's last answer; this session takes item 1 |
| `/iterate <what>` | New iteration over what is named: "the risks above", a file, pasted text |
| `/iterate ref` | The ref for other sessions. No iteration in this session yet — create one from the last answer, take no item |
| `/iterate <ref>` | Join an iteration: take the first free item |
| `/iterate <ref> <item>`, "давай пункт 7" | Take that item (`take`) |
| `/iterate list` | All iterations with progress (`iterate.py list`) |
| `/iterate status` | Items, statuses and which session holds which (`iterate.py status <ref>`) |

An argument that matches a file in the state folder is a ref; anything else
starts a new iteration. "This session's iteration" is what
`iterate.py mine <sid>` prints.

## The state file

Created by `iterate.py new`. Fill it by hand once, right after creation —
title, "List taken from", "Context", items — before any session takes an
item. After that, change items **only through the script**: it locks the
file, so parallel sessions never take the same item or lose an edit. Hand
edits after that point are allowed only in the title and "Context".

Item format:

```markdown
### 3. <short title> — current
- **Source:** `<session-id>`, `<uuid>` (2026-11-17 13:05), Claude
- **Outcome:** 
- **Notes:** also raise the rollback case
- **Session:** `<session-id>` (notes-7e [abb8e3])

> The item's full wording, copied from the source: may span several lines,
> keep sub-points, code and numbers as they are.
```

- **Source** — the message where the item is said in full. Items of one list
  share it; items split out later point to the message where that happened.
- **Quote** — the item's wording, stored once when the item is created, so
  no session has to dig it out of a transcript later. `claim` and `take`
  print it after `text:`.
- **Notes** — things to raise when the item is discussed: what the user
  said about it before it came up. `iterate.py note <ref> <item> "<text>"`
  — e.g. while on item 3 the user says "in item 7 remind me about X".
- **Session** — the session that holds or held the item. Written by the
  script.
- One `current` item per session; several sessions — several `current`.

## New iteration

1. **Find the source.** By default, Claude's last answer with the list.
   `iterate.py msgs <sid> --last 8` prints message uuids; take the uuid of
   the message with the list. A file or pasted text: its path, or "pasted by
   the user" with the uuid of that message.
2. **Create the file:** `iterate.py new <slug> <sid> <cwd>`. Slug: 2-3
   English words on the subject, `setup-review`, `kickoff-risks`. The script
   prints the ref and adds `-2` on a clash.
3. **Fill the file:**
   - the title and "List taken from": uuid, time, whose message, what it is;
   - "Context": what the conversation was about, why we iterate, what was
     settled before. Write for a session that opens the iteration from
     scratch;
   - items: one per item of the source, in the same order, as a short
     title plus the quote with the item's full wording from the source —
     copy it, don't summarize. Wording spread over the source (an item
     named in a list, explained in a paragraph below) — gather it into the
     quote. Don't merge, split or add your own items. A nested list in the
     source is one item unless the user says otherwise. All items are
     `todo`; items the conversation already closed before the iteration
     started are `done` with their outcome;
   - Notes: whatever the user already said about a specific item ("about
     the third one — I also want to discuss X").
4. **Answer.**
   - `/iterate`, `/iterate <what>`: one line "Iteration `<ref>`, N items",
     the numbered titles in one column, then `iterate.py claim` and the
     claimed item right away.
   - `/iterate ref`: take no item — the user will discuss the items in other
     sessions. Answer with exactly the block from "Ref" below.

## Ref

`/iterate ref` answers with two lines and nothing else:

```
Ref: design-handoff-week · 4/28 · <full path of the state file>
In another session: /iterate design-handoff-week
```

## Joining: `/iterate <ref>`

1. Read the state file in full (`iterate.py path <ref>`).
2. Restore the conversation: `iterate.py context <ref>` prints the source
   messages around the list and what the source session said after the
   iteration started. For an item with its own source, add
   `--around <uuid>`. Read it before answering: the session must understand
   the conversation, not only the item titles.
3. `iterate.py claim <ref> <sid> --name "…"`. It registers the session in
   "Sessions" and takes the first free item; if this session already holds
   one, it returns that one. Its `other=` lines are items held by other
   sessions.
4. Answer: one line "`<ref>`: closed 4/28, taking item 7 — …"; if other
   sessions hold items, one more line "In parallel: 5 — notes-07, 6 —
   notes-7e". Then the item by the rules below.

`item=none`: no free items. Say which sessions hold the open ones, with how
long ago each was active (`iterate.py status`). A holder inactive for hours
may be abandoned; take its item only when the user says so
(`take --force`).

## One item at a time

- **An answer is about the current item only.** Other items are not touched
  even when related: a link is one line, "back to this in item 5". No recap
  of the list, no "and as for the next ones…".
- **Open every item self-contained.** Same session or a fresh one, first
  item or the tenth — write as if the user has not read anything before:
  no "as said above", "this point", "the second risk", no hints at earlier
  answers; name things in full. Start with one paragraph, no more:
  - the item itself — close to its stored wording (`text:` from `claim` /
    `take`), otherwise a short but complete statement of what it is about.
    No stored wording (an old state file) — take it from the source message
    (`iterate.py context`, `--around <uuid>`);
  - then, if needed, why the item exists or in what context we discuss it,
    so it is clear why it is worth discussing. Related things go here too,
    and the item's Notes: what the user wanted to raise in this item.
- **Then keep it brief.** After that paragraph — the substance and a
  question if one is needed. No wall of text: the user will ask. If the
  project has rules on how to talk to the user, they apply.
- **Work happens inside an item.** The user asks to fix, find, redo — do it
  within the item; the iteration goes on.
- **The user closes an item.** "Next", "ok", "fine, leave it", "keep it" —
  `done`. "Skip", "later", "doesn't matter" — `skipped`. Don't close an item
  yourself. Unsure whether it is closed — stay on it.
- **Closing:** `iterate.py close <ref> <sid> <item> done|skipped --outcome
  "<1-3 lines>"`: what was decided or done, where the result is; for
  `skipped` — the reason, if the user gave one. An outcome that appears
  before closing — `iterate.py outcome <ref> <item> "<text>"`.
- **Next item:** right after `close`, `iterate.py claim` again — it gives
  the first free item, which may be before or after the one just closed.
  Then answer with that item.
- **Script first, answer second.** The file is the truth about where we
  are.
- **Footer of every answer**, one line: `Item 7 · closed 4/28 · iterate
  <ref>`.

## Splitting out an item

"Make this a separate item", "let's discuss this separately later" —
`iterate.py split <ref> <current item> "<title>" --source "\`<sid>\`,
\`<uuid>\` (<time>), user" --text "<full wording>"`, where uuid is the
user's message where it was said (`iterate.py msgs`) and the wording states
the new item on its own, as the user put it plus what the discussion so far
makes of it. New items go right after the current one and its
earlier sub-items: `N.1`, `N.2`, from `N.1` — `N.1.1`. Other numbers never
change: they may already be referenced. The current item stays current.
"Add to the end" — `iterate.py add`, same `--source` and `--text`. A new item is free: the next session
that claims may take it before this one does.

## Other sessions

Every session that worked on the iteration is in "Sessions"; each item says
which session holds or held it.

- **Read another session:** `iterate.py peek <session-id> --last 8` prints
  its last messages in full. Use it when the current item depends on an item
  another session is discussing, or when the user asks what is happening
  there.
- **Message another session:** the `SendMessage` tool, `to` = the name from
  the item's Session field (with ` [<short>]` if names clash). Only when it
  matters there: a decision here changes their item, or the user asks. One
  short message: the ref, the item numbers, what changed. Not for progress
  reports.
- **Leaving an item open:** the user wants to stop here without closing —
  `iterate.py release <ref> <sid>` makes the item free again.

## The end

`close` prints `status=done` when nothing is `todo` or `current` — the
session that closed the last item gives a short wrap-up from `iterate.py
status`: one line per item on what was decided, what was skipped. The file
stays: it records what was decided and when.

## Don'ts

- Don't keep the list and statuses only in your head: after a compaction
  they are gone.
- Don't edit items by hand after the first fill, and don't rewrite the whole
  file: another session may be writing to it.
- Don't take an item another session holds without the user's word.
- Don't reword items after the fact. An item turned out to be about
  something else — say so and split out a new one.
- Don't commit or move the state files anywhere: they are local state, not
  project notes.
