---
name: zoom-out
description: Show Claude's last answer (or a given text) one step more zoomed out, like zooming out on a map - shorter, only the main contour that matters to the developer, rethought rather than compressed; repeated calls go down to one sentence. Levels are stored, so zooming back in shows the earlier level without regenerating; a zoom can be continued in another session by its ref. Use when the user types /zoom-out, says "zoom out", "зум аут", "отдали", "короче, только главное", "ещё короче", or asks for the ref of the current zoom.
---

# zoom-out

A zoom is a ladder of renderings of one base text, usually Claude's last
answer: level 0 is the base, `-1`, `-2`... are zoomed out (shorter, more
abstract, down to one sentence), `+1`, `+2`... are zoomed in (more detail,
optionally focused on one part — the `zoom-in` skill). Every level is stored,
so a step to a level that exists just shows it again.

- Script: `python3 ${CLAUDE_SKILL_DIR}/scripts/zoom.py` (below: `zoom.py`).
  Run without arguments for usage.
- State: `${XDG_STATE_HOME:-~/.local/state}/claude-zoom/<ref>/` — machine-wide,
  any session of any Claude Code profile can continue a zoom.
- This session: `${CLAUDE_SESSION_ID}` (below: `<sid>`); `<cwd>` — the
  session's working directory.

## Calls

| Call | What happens |
| --- | --- |
| `/zoom-out` | One step out from the current level of this session's zoom; no zoom yet — start one on Claude's last answer |
| `/zoom-out 2` | Two steps out; show only the last one |
| `/zoom-out <ref>` | Attach this session to a zoom started elsewhere (refs look like `zoom-1202-1630`), then one step out |
| `/zoom-out <pasted text>` | Start a new zoom with that text as the base |
| `/zoom-out ref` | Print the ref for another session (`zoom.py ref <sid>`), nothing else |
| `/zoom-out redo` | Regenerate the current level: `zoom.py drop <ref> <current position>` (drops it and the levels beyond it in that direction, moves one level back), then step out again with the same focus |
| `/zoom-out status`, `list` | `zoom.py status <ref>`, `zoom.py list` |

## Steps

1. **Open.** `zoom.py open <sid> <cwd>`, adding `--ref <ref>` when the
   argument is a ref, or `--text-file <file>` for pasted text (write it to
   the scratchpad first). It finds this session's zoom for the current base
   or starts a new one, and prints `ref=`, `position=`, `levels=`.
2. **Step.** `zoom.py step <ref> out`.
   - `cached=yes` — the level exists; the script moved to it. Go to 4.
   - `floor=yes` without a level — already one sentence. Say so in one
     line, with the footer of the current level. Stop.
   - `cached=no` — generate it (3).
3. **Generate.** Call the Agent tool: `subagent_type: general-purpose`,
   `model: sonnet`, `effort: medium`, description "Zoom level", prompt:

   ```
   Read ${CLAUDE_SKILL_DIR}/prompts/generator.md and follow it exactly.
   Parameters:
   <every line the step command printed, from target= to output=>
   ```

   Wait for its result (it ends with `words=… floor=…`), then
   `zoom.py commit <ref> <target> [--floor]` — `--floor` when it said
   `floor=yes`. The commit prints the new level.
   For `/zoom-out N`, repeat 2-3 N times and show only the last level.
4. **Answer.** The text after `text:` exactly as printed — no preface, no
   comment, no summary of your own — then a blank line and the `footer=`
   value as the last line, in italics: `*zoom -2 · ref zoom-1202-1630*`.

## Rules

- Don't rewrite, trim or add to a level yourself: the stored text is the
  answer. If it is bad, say so in one line after the footer, and the user
  decides (tuning the generator prompt is how it gets better).
- Generation inputs are the base, the previous level and the conversation
  history — the script prepares all three. Don't pass your own summary.
- The state folder is local state: don't commit it or copy it into a
  project.
