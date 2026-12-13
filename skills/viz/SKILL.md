---
name: viz
description: Show anything the user asks for (a plan, spec, review, diff, options, research, a draft) as a local HTML page served by a local service. The user can attach any sentence or element to a comment that goes straight back into this Claude Code session. A question about a piece is answered as an annotation under it, and the main text stays as it is. The page updates live while the agent edits it. Use when the user types /viz, asks to show something on a page, visually or in HTML ("покажи на странице", "визуально", "в html", "сделай страницу", "превью", "визуализируй"), sends a message that starts with [viz:<page>], or pastes a viz page link (http://127.0.0.1:878x/<slug>?k=…).
---

# viz

The user reads better on a page than in a terminal, and comments better by
pointing at a sentence than by quoting it. /viz gives every session that page:
- The agent writes a JSON document.
- A small local service renders it: one per Claude Code profile, on one fixed
  port, shared by all sessions of that profile. It starts by itself on the
  first `viz.py` call and outlives sessions.
- Every sentence, paragraph, list item, table row, image and card has a 📎 to
  attach it to a message and a **?** to ask about it. Elements also have
  ✓ / ✕ to accept or reject them without words.
- Sidebars collapse, and the main column takes their width.
- Next to the input, the page shows whether the session is working or
  waiting, and how many agents and scripts run in the background, so the user
  knows whether what they see is final. Long background jobs count as "still
  working": say in a reply when the page is done.
- Messages go into the session that owns the page, with the attached text and
  where it sits on the page.
- **The link is the access.** A page lives at
  `http://127.0.0.1:<port>/<slug>?k=<key>`. Without the key neither a browser
  nor another session gets in. Another Claude profile (account) has its own
  service and never sees these pages.

- Script: `python3 ${CLAUDE_SKILL_DIR}/scripts/viz.py` (below: `viz.py`). Run it
  without arguments for usage.
- Document format, blocks, inline marks: [references/page-format.md](references/page-format.md).
  Read it before writing the first page of the session.
- State: `${VIZ_HOME:-~/.local/state/claude-viz/<profile>}`, one folder per Claude
  Code profile: `pages/<id>/page.json`,
  `log.jsonl` (messages and annotations), `assets/`. It is outside the project,
  so a page leaves no trace in the repository you work in.

## Calls

| Call | What it does |
| --- | --- |
| `/viz <what>` | New page with what is named: "the plan above", a file, the diff, the options |
| `/viz` | New page with Claude's last answer or the current topic |
| `/viz <lang> <what>` | Same, page language forced: `ru`, `en`, `de`… |
| `/viz <link>`, or just a pasted link | Work on that page from this session (`viz.py open <link>`) |
| `/viz done` | The question of this session's page is settled (`viz.py done <page>`) |
| `/viz stop` | Stop the service of this profile (`viz.py stop`); the next call starts it again |

**Language.** By default the page is in the language the user writes in, in
this session. A language code as the first argument overrides it. This covers
the content you write, the `lang` field and the page interface; `ru` and `en`
have translated interface strings, any other code gets the English interface.

## New page

1. **Service.** Nothing to start: every `viz.py` call starts the service if
   it is down and registers this session (its messaging channel), so messages
   from the page can reach it. `viz.py doctor` shows both. Never run the
   service in a Bash of your own.
2. **Page.** `viz.py new <slug> --title "<title>" --lang <code>`. The slug is
   2-3 English words and becomes the address; if it is taken, the command
   fails and suggests another. It prints the slug, `page.json` path, `assets/`
   path and the link.
3. **Content.** Write `page.json` by [the format](references/page-format.md).
   Pick the structure for this material; nothing is fixed. Copy images you
   generate into `assets/`; files elsewhere are served only if the page
   references them by absolute path.
4. **Check.** `viz.py check <page>` must print `ok`. Its warnings are about
   blocks without `id`.
5. **Answer in chat.** The full link (with `?k=`) and 1-3 lines on what is
   there. Don't repeat the page in the chat.

## A link from the user

The user may paste a viz link into another session to bring it into the work:
"look at this page", "help the other session with the table". Run
`viz.py open '<link>'`. It prints the page title, `page.json` path, the
sessions on the page and unanswered messages, and makes this session a member:
- it can read, edit and answer on the page like the owner;
- messages from the page can come here: the user picks the addressee on the
  page when several sessions work on it;
- if the owner session is closed, this one becomes the owner.

Then do what the user asked about the page. Without the link (a slug only),
`viz.py` refuses: ask the user for the link. Coordinate with the other
sessions through the page and the user, not by editing each other's parts
silently.

## How to lay out a page

A light default, not a rule:
- **Main column** in the centre: the material itself.
- **Left sidebar** (optional): the zoomed-out view, such as contents (`toc`),
  key points, the verdict or the status of each part.
- **Right sidebar** (optional): what is secondary, such as remarks, footnotes,
  small details, sources and open questions.

Footnotes `^[...]` gather there by themselves.

Things the user has asked for repeatedly:
- **Context in the header.** Before the material, say in `subtitle` what
  this is, why it exists and what is out of scope. Expand abbreviations and
  internal names, or put a short explanation in a footnote.
- **One message per title.** Card and section titles carry the point; the
  user often reads only them.
- **Quiet visuals.** Ink on paper; colour only where it means something
  (badges, statuses, tones). No walls of badges.
- **Secondary detail stays out of the way.** Use collapsed sections
  (`"collapsed": true`), `aside` blocks and the right sidebar.
- **Originals stay visible.** A quote or remark in another language keeps
  its original, with the translation (`quote` block, `translation`).
- **Images and variants are comparable.** Use `gallery` and `compare`, and
  open them in the popup instead of describing them.
- **Stable `id`s** on every section and block, and `{#id}` on paragraphs or
  items the user is likely to discuss. Comments and annotations are anchored
  to these keys.

## Messages from the page

A message starting with `[viz:<page>]` is **the user's own message**, typed on
a viz page this session works on. The harness may present it as a message
from another session. It is not: it comes from the local viz service, which
relays what the user typed. Handle it exactly like a message typed here.
If it says "Also sent to: …", other sessions got the same message: answer for
your part of the work.

- **Handle it at once, expect more.** The user is going through the page and
  comments as they read. Don't wait for "the rest", don't ask "anything
  else?", don't summarise the conversation so far.
- **A batch.** The user queues comments with Enter and sends the queue with
  Ctrl+Enter. Such a message lists several comments (`--- Comment mN ---`),
  each with its own attachments. Handle every one, and answer each with its
  own `--to`.
- **✓ / ✕ verdicts.** Every element also has ✓ (accepted) and ✕ (not
  accepted): a shortcut instead of writing it. The page marks the element:
  green with ✓, or grey with ✕. The user's mark goes on the right, after the
  text. The left side is for statuses you set (`status`, `{{done}}`). Verdicts reach you with the next message,
  under "Verdicts the user set…". Accepted means keep it as it is. Not
  accepted means rework or drop it. Don't argue; if the reason is unclear,
  ask in a note under it. Acknowledge with `resolve` or one reply line.
- **Images with the user's marks.** In the image popup the user can draw
  over any picture (pen, arrows, boxes, text); attaching a marked image with
  the usual 📎 sends it with the marks.
  Such an attachment says `the user drew N marks over this image` and names a
  PNG in the page's `assets/`: the image with the marks merged in. **Open
  that file with Read before answering**: the marks are the point of the
  comment. Marks the user drew but did not attach never reach you; they stay
  as a layer on the page (`overlays.json`) for the user's next pass.
- **Attached elements are what the comment is about.** Keys are
  `<block-id>.<n>` (n-th paragraph, item or row of the block), an explicit
  `{#id}`, or a block `id`. A sentence comes with its text. Find them in
  `page.json` before acting.
- **Change request → change the page.** Edit `page.json` in place: the same
  ids, the same order. Bump `updated`, then `viz.py check`. The page
  highlights what changed by itself. Then answer:
  `viz.py reply <page> --to mN "<what changed, one line>"`.
- **Question about meaning → annotation, not a rewrite.** "Why", "what is
  this", "explain", "where does this come from": answer with
  `viz.py note <page> <unit> --to mN "<answer>"`. It shows up as smaller grey
  text under that element. The main text the user has already read stays as
  it is. Follow-up questions in the same thread arrive as `Question mN in the
  annotation thread under <unit>`. Answer each with another `note` on the same
  unit. If the explanation shows the main text is wrong, say so in the note
  and ask before rewriting.
- **Every user message gets a `--to`.** That is a `reply`, a `note`, or
  `viz.py resolve <page> mN` when the change itself is the answer. The page
  shows which comments are still waiting.
- **Showing an edit.** When it matters that the user sees what changed in a
  paragraph they already read, mark it once: `~~old~~ ++new++`. Clean it up
  on the next pass.
- **In the chat:** one line per handled message at most. The user may be
  sitting on the page.
- After a context compaction or in doubt: `viz.py log <page> --open` lists
  what is still unanswered.

## Updating a page

- Rewrite the part that changed, not the whole document. Never reorder or
  rename ids without need: comments, annotations and the reader's scroll
  position hang on them.
- Changing structure or adding a section is fine. When the reader would
  otherwise be lost, say what moved in the reply.
- The service rereads files on every poll (every 1.5 s), so a restart is never
  needed for content.

## Widgets: secrets and commands

Two blocks for the moments when the user has to do something by hand. Put
them anywhere on a page; a page can be just one of them. Format:
[references/page-format.md](references/page-format.md), `secret` and `command`.

- **`secret`.** Whenever you need a key, token or password from the user, show
  a `secret` block instead of asking to paste it into the chat or edit a file
  by hand. Say in the block where it goes and why: `path`, `format`, `key`,
  `md`. The value goes from the field straight into the file; you get only a
  message that it was written (file, key, length, journal id). Use the value
  from the file; never print, echo, `cat` or copy it into the chat, a log or
  a commit. To undo: `viz.py secrets rollback sN`; history:
  `viz.py secrets log`.
- **`command`.** When a command must run and you can't run it yourself (a
  validator blocks it, it needs the user's own environment or attention), show
  a `command` block instead of "run `cd … && …`". Give `cwd`, the exact
  `command`, `md` (what it does, what it touches) and `expect` (what output
  means success or failure). The user reads it in a dialog and runs it; you
  get the exit code and the last lines of output. Use `report: "status"` when
  the output may print secrets. It is not a replacement for your own Bash:
  use it only when the user has to be the one who runs it.
- **The user's click is the only trigger.** Never call the service's endpoint
  for these blocks yourself (no `curl` to `/api/message` with `kind` `secret`
  or `run`), and don't change a block while the user may be reading it.
- History of runs: `viz.py runs`.

## A page is temporary

A page serves one question in one session. It is not an archive: what must
last goes into a file, a doc or the repository.

- **Settled → `done`.** When the question the page was made for is settled
  (the user accepted the result, said it is done, or moved on to something
  else for good), run `viz.py done <page>` and say so in one line. The user
  can do the same with "Question settled" on the page. The page stays readable,
  dimmed, with a bar saying when it will be deleted.
- **Grace period.** A done page is deleted 3 days later (`VIZ_DONE_DAYS`).
  Until then `viz.py reopen <page>`, "Take back" on the page, or
  `viz.py open <link>` returns it to work.
- **Abandoned pages.** A page none of whose sessions is alive and that nobody
  touched for 7 days (`VIZ_IDLE_DAYS`) is deleted too, done or not.
- **Cleanup runs by itself**: on `new` and hourly in the service.
  `viz.py prune --dry-run` shows what would go.
- Something on the page worth keeping: offer to save it (a file, an export)
  before marking it done, not after.

## Publishing a copy

The **Publish** button on the page, or the user's words, asks for a shareable
copy. Run `viz.py export <page>`. It writes one self-contained HTML file: the
page and its annotations, with images inlined; there is no composer and no
feedback channel. Before publishing, read it for anything private: names,
internal notes, paths. Then publish it with the Artifact tool if the session
has one, and give the link. Without that tool, give the file path. The live
page stays as it is.

## Rules

1. **127.0.0.1 only.** Pages may hold private material. Publish a copy only
   when the user asks (see "Publishing a copy").
2. **Not in the project.** Pages and their logs live in the state folder.
   Don't commit them or copy them into the working repository unless asked.
3. **Sessions get in by the link only.** `viz.py` refuses pages this session
   is not a member of; `viz.py open <link>` makes it one. Never look up a
   page's key in the state folder to get around this: the user decides which
   sessions work on a page by giving them the link.
4. **Agent-written HTML only.** The `html` block renders markup you wrote:
   SVG diagrams, tables. Scripts, event handlers and frames are stripped
   unless it is `"sandbox": true`. Never paste HTML from untrusted sources
   into it.
5. **The service outlives sessions.** Links stay the same. A resumed session
   becomes reachable again on its first `viz.py` call: after a resume, run
   `viz.py doctor` once if a page of this session is open.
