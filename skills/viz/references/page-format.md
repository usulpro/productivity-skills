# page.json

One JSON document per page, written by the agent. The page renders it and
re-renders on every change. Structure is free: pick blocks for the material.

```json
{
 "title": "Payment API review",
 "short": "API review",
 "kicker": "Review · branch feat/payments",
 "subtitle": "What this is, why, what is out of scope. Markdown.",
 "lang": "en",
 "badges": ["{{doing:draft 2}}", "{{warn:3 open questions}}"],
 "meta": "source: `docs/api.md`",
 "updated": "2026-12-12 22:40",
 "width": "normal",
 "left":  [ <blocks> ],
 "main":  [ <blocks> ],
 "right": [ <blocks> ]
}
```

- `lang` sets the interface language (`ru` and `en` are translated). Write the
  content in the same language.
- `width` is one of `narrow`, `normal` or `wide`. By default the width follows
  the sidebars.
- `left` or `right` empty means no column. Footnotes create a right column by
  themselves.
- `short` is the browser tab title.
- `color` (any CSS colour, e.g. `"#2d5a8a"`) and `icon` (1-2 characters) set
  the tab icon: a square in that colour with the letter. By default the colour
  comes from the page id and the letter from `short` or `title`. Give pages
  that are open side by side different colours.

## Keys: what comments and annotations attach to

Every attachable thing on the page is a **unit** with a key:

| Unit | Key |
| --- | --- |
| A block with `id` (section head, callout, quote, image, code, compare…) | its `id` |
| A paragraph, heading, list item, quote paragraph or table row inside markdown | `<block-id>.<n>`: n counts units in that markdown in order, from 1 |
| The same with an explicit id: `Some paragraph. {#cache-risk}` at the end of the line | `cache-risk` |
| An item, row, card, stat or event of `list`/`kv`/`table`/`cards`/`stats`/`timeline` | its `id`, or `<block-id>.<n>` |
| A sentence | the paragraph's key; the message carries the sentence text |
| A footnote | `fn.<n>` |

Blocks without `id` get positional keys (`main.3`), which break when blocks
move. Give every block that matters an `id`. Give `{#id}` to paragraphs you
expect to be discussed or annotated. `viz.py note` takes any of these keys as
the anchor.

## Markdown (`md` fields of text blocks)

The main text surface. Every unit is attachable and every sentence of a
paragraph is attachable on its own.

- headings `#`/`##` (one level below the page title), `###`, `####`
- paragraphs; `- ` and `1. ` lists, nested by indent; `- [ ]` and `- [x]` tasks
- `> ` quotes, fenced code (`diff` is coloured), tables `| a | b |`, `---`
- `![caption](path)` on its own line becomes a figure with the popup
- `{#id}` at the end of a line gives that unit an explicit key

Inline marks (everywhere text is rendered):

| Mark | Renders |
| --- | --- |
| `**bold**`, `*italic*`, `` `code` ``, `[text](url)` | as usual; local paths open through the server |
| `==text==` | highlight |
| `~~old~~ ++new++` | a visible edit: struck out, added |
| `^[text]` | footnote: a number in the text, the note in the right sidebar |
| `{{done}}` | a status glyph: `todo open doing done partial waiting blocked dropped question new changed moved` |
| `{{done:shipped}}` | a status badge with a label |
| `{{ok:ready}}` | a tone badge: `ok warn risk info idea muted focus` |
| `{{warn:doubtful\|why it is doubtful}}` | any badge with a hover tooltip |
| `[see](#u=cache-risk)` | a link that scrolls to a unit and flashes it |

## Blocks

| `type` | Fields | For |
| --- | --- | --- |
| `md` (`text`, `story`) | `md` | The main text |
| `section` | `title`, `kicker`, `badges[]`, `note`, `tone`, `md`, `blocks[]`, `collapsed`, `collapsible` | A titled part. `"collapsed": true` folds it by default, for secondary detail. In a sidebar, the title becomes a small caps label |
| `callout` | `title`, `md`, `tone` | The point to notice: verdict, warning, decision |
| `aside` | `title`, `md` | Secondary text, small and grey, inline |
| `quote` | `text`, `who`, `where`, `when`, `link`, `translation`, `small: "original"` | A quote from a source, verbatim, with a translation. `small: "original"` makes the original small and the translation the main text |
| `list` | `title`, `items: [{id, md, status, badges[], meta, tone, showStatus, items[]}]` | Statements or items with status glyphs; nested |
| `kv` | `rows: [{id, k, v, tone}]`, `kWidth` | Facts as key and value |
| `table` | `columns[]`, `rows: [[cells]] or [{id, cells[], status, tone}]`, `caption` | Tables. Every row is attachable |
| `code` | `code`, `lang`, `caption`, `wrap: false` | Code, logs, diffs (`lang: "diff"`). Wraps by default |
| `image` | `src`, `caption`, `width`, `group` | One image with the popup |
| `gallery` | `images: [{id, src, caption}]`, `cols`, `height` | A grid of thumbnails; the popup pages through them |
| `compare` | `items: [{src or md, label}]` (or `left`, `right`), `mode`, `title`, `caption` | Images side by side, overlaid with opacity, flipped (Space) or as a pixel difference; text variants side by side |
| `cards` | `cards: [{id, title, md, badges[], status, tone, image, meta}]`, `cols` | Options, variants, entities. The title carries the point |
| `stats` | `stats: [{id, label, value, delta, tone, note}]` | A row of numbers |
| `progress` | `label`, `value`, `max`, `caption`, `tone`, `md`, or `bars[]` | Progress bars |
| `timeline` | `events: [{id, when, title, md, status, tone}]` | A chronology, plan steps |
| `columns` | `columns: [[blocks], [blocks]]` | Side-by-side blocks |
| `toc` | `title`, `depth` | Contents from main headings and section titles, with the current one marked. For the left sidebar |
| `footnotes` | `title` | Where footnotes go; by default, the end of the right sidebar |
| `html` | `html`, `caption`, `sandbox`, `height` | Agent-written SVG or HTML: diagrams, mockups. Sanitized; `"sandbox": true` runs scripts in an isolated frame |
| `audio`, `video` | `src`, `title`, `caption`, `md`, `poster` | Players |
| `divider` | none | A rule |
| `secret` | `id`, `path`, `format`, `key`, `template`, `export`, `create`, `title`, `md` | A field where the user pastes a key or token; the service writes it into the file. See below |
| `command` | `id`, `cwd`, `command`, `md`, `expect`, `timeout`, `report`, `title` | A command the user reads in a dialog and runs. See below |

### `secret`: a value into a file, past the session

```json
{"type": "secret", "id": "openai-key", "title": "OpenAI API key",
 "md": "Needed for the eval script. Paste the key from the team vault.",
 "path": "/home/me/project/.env.local", "format": "env", "key": "OPENAI_API_KEY"}
```

| `format` | Writes | Needs |
| --- | --- | --- |
| `env` (default) | `KEY=value` in a dotenv or shell file. An existing assignment is replaced in place, keeping `export`, its quote style and a trailing `# comment`; otherwise a line is appended (`"export": true` adds `export `). Quotes are chosen so the value reads back exactly | `key`: a variable name |
| `json` | The value at a dotted path (`auth.token`), creating objects on the way; indentation is kept. Files with comments (JSONC) are refused | `key`: dotted path |
| `line` | A line from `template`, e.g. `export OPENAI_API_KEY="{value}"`: lines that start like the template (up to `{value}`) are replaced, else the line is appended. Inside `"…"` the value is escaped for the shell | `template` with `{value}` once; `{key}` is filled from `key` |
| `file` | The whole file is the value (key files, PEM). The only format that takes several lines | — |

- `path` is absolute. A missing file is created with mode 600 unless `"create": false`; a symlink stays, its target is written.
- Every write: a lock, a backup of the file, an atomic replace keeping the file mode, a re-read that checks the value is there and nothing else changed (else the file is put back). It goes to the profile's journal (`viz.py secrets log`) with the backup path; `viz.py secrets rollback sN` undoes it. Backups are kept 30 days (`VIZ_BACKUP_DAYS`).
- The session gets: file, key, added or replaced, length, journal id. Never the value.

### `command`: the user runs it

```json
{"type": "command", "id": "migrate", "title": "Run the migration",
 "cwd": "/home/me/project", "command": "pnpm db:migrate",
 "md": "Applies the two pending migrations to the **local** database.",
 "expect": "`2 migrations applied`. On a conflict it stops and changes nothing.",
 "timeout": 300, "report": "tail"}
```

- The card shows the folder and the command; **Run…** opens a dialog with the folder, the command, `md` (what it does) and `expect` (what may come out). It runs only after **Run** there.
- `/bin/bash -c` in `cwd`, no stdin, no terminal; stopped after `timeout` seconds (default 600) or by **Stop**. Output streams into the card.
- The session gets the exit code and, with `report: "tail"` (default), the last 40 lines of output. `report: "status"`: only the exit code, for output that may hold secrets.
- If the block changes after the page showed it, a run (or a secret write) is refused until the page reloads: what runs is what the user read.

`tone` everywhere: `ok`, `warn`, `risk`, `info`, `idea`, `muted`, `focus`.

Every image with the popup (`image`, `gallery`, markdown images, card images)
can be marked up by the user in the popup: pen, arrow, box, text, six colours,
undo, clear. The marks are a separate layer per image, kept in the page folder
(`overlays.json`) and shown over the image on the page too. Attaching a marked image with the usual 📎 sends them: the image and the layer merged into `assets/marks-N.png`.
Images from other sites (`https://…`) can be marked but not merged; copy them
into `assets/` when marks matter.

Image and media paths:
- `assets/<file>` for files in the page folder;
- an absolute path, served only because the page references it;
- `https://…`;
- `data:image/…`.

## Example

```json
{
 "title": "Cache layer: options",
 "subtitle": "Which cache to add before the launch. Out of scope: CDN.",
 "lang": "en",
 "left": [{"type": "toc"}, {"type": "callout", "id": "verdict", "tone": "ok", "title": "Proposal", "md": "Option B: Redis with a 60 s TTL."}],
 "main": [
  {"type": "section", "id": "why", "title": "Why now", "md": "P95 is 1.8 s on the catalogue.^[Grafana, 7-day window.] Most of it is the same three queries. {#why-p95}"},
  {"type": "cards", "id": "options", "cards": [
   {"id": "opt-a", "title": "A: in-process LRU", "md": "Cheap, but every pod warms its own cache.", "badges": ["{{warn:cold starts}}"]},
   {"id": "opt-b", "title": "B: Redis, 60 s TTL", "md": "One shared cache; one more service to run.", "badges": ["{{ok:proposed}}"]}
  ]},
  {"type": "section", "id": "risks", "title": "Risks", "collapsed": true, "blocks": [
   {"type": "list", "id": "risk-list", "items": [{"id": "r-stale", "md": "Stale prices for up to 60 s", "status": "question"}]}
  ]}
 ],
 "right": [{"type": "aside", "id": "src", "title": "Sources", "md": "- `docs/perf.md`\n- PR #412"}]
}
```
