---
name: zoom-in
description: Show Claude's last answer (or a given text) one step more zoomed in, like zooming in on a map - more concrete detail, unfolded references, files and facts the answer only implied; with an argument (a heading, topic or pasted quote) it focuses on that part only and drops the rest. Levels are stored, so zooming back out shows the earlier level without regenerating; a zoom can be continued in another session by its ref. Use when the user types /zoom-in, says "zoom in", "зум ин", "приблизь", "подробнее про ...", "разверни ...", or asks for the ref of the current zoom.
---

# zoom-in

A zoom is a ladder of renderings of one base text, usually Claude's last
answer: level 0 is the base, `+1`, `+2`... are zoomed in (more detail,
optionally focused on one part), `-1`, `-2`... are zoomed out (shorter, down
to one sentence — the `zoom-out` skill). Every level is stored, so a step to
a level that exists just shows it again. There is one zoom-in stack: a new
focus drops the zoomed-in levels above the point it starts from.

- Script: `python3 ${CLAUDE_SKILL_DIR}/scripts/zoom.py` (below: `zoom.py`).
  Run without arguments for usage.
- State: `${XDG_STATE_HOME:-~/.local/state}/claude-zoom/<ref>/` — machine-wide,
  any session of any Claude Code profile can continue a zoom.
- This session: `${CLAUDE_SESSION_ID}` (below: `<sid>`); `<cwd>` — the
  session's working directory.

## Calls

| Call | What happens |
| --- | --- |
| `/zoom-in` | One step in from the current level, inside the current focus if there is one; no zoom yet — start one on Claude's last answer |
| `/zoom-in <focus>` | Zoom in on that part only: a heading, a topic in the user's words, or a pasted piece of the text |
| `/zoom-in 2` | Two steps in; show only the last one |
| `/zoom-in <ref> [focus]` | Attach this session to a zoom started elsewhere (refs look like `zoom-1202-1630`), then step in |
| `/zoom-in ref` | Print the ref for another session (`zoom.py ref <sid>`), nothing else |
| `/zoom-in redo` | Regenerate the current level: `zoom.py drop <ref> <current position>` (drops it and the levels beyond it in that direction, moves one level back), then step in again with the same focus |
| `/zoom-in status`, `list` | `zoom.py status <ref>`, `zoom.py list` |

## Steps

1. **Open.** `zoom.py open <sid> <cwd>`, adding `--ref <ref>` when the first
   argument is a ref. It finds this session's zoom for the current base or
   starts a new one, and prints `ref=`, `position=`, `levels=`.
2. **Step.**
   - No focus: `zoom.py step <ref> in`.
   - With a focus: `zoom.py step <ref> in --focus "<focus>"`. If the current
     level is zoomed in and the focus is a part of what it shows, that's
     all — the new level nests inside it. If the focus is about something
     the current level doesn't cover (another part of the base), add
     `--new`: the zoom-in stack restarts from the base.
   - `cached=yes` — the level exists; the script moved to it. Go to 4.
   - `cached=no` — generate it (3).
3. **Generate.** Call the Agent tool: `subagent_type: general-purpose`,
   `model: sonnet`, `effort: medium`, description "Zoom level", prompt:

   ```
   Read ${CLAUDE_SKILL_DIR}/prompts/generator.md and follow it exactly.
   Parameters:
   <every line the step command printed, from target= to output=>
   ```

   Wait for its result (it ends with `words=… floor=…`), then
   `zoom.py commit <ref> <target>`. The commit prints the new level.
   For `/zoom-in N`, repeat 2-3 N times and show only the last level.
4. **Answer.** The text after `text:` exactly as printed — no preface, no
   comment, no summary of your own — then a blank line and the `footer=`
   value as the last line, in italics: `*zoom +1 · focus: … · ref zoom-1202-1630*`.

## Rules

- Don't rewrite, trim or add to a level yourself: the stored text is the
  answer. If it is bad, say so in one line after the footer, and the user
  decides (tuning the generator prompt is how it gets better).
- Generation inputs are the base, the previous level and the conversation
  history — the script prepares all three; the generator digs into the
  transcript and project files itself. Don't pass your own summary.
- The state folder is local state: don't commit it or copy it into a
  project.
