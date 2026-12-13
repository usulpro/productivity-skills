# productivity-skills

Agent skills that make long sessions with a coding agent easier to read,
discuss and steer. Install only the ones you need.

## viz

The agent shows its plan, spec, review or options as a local web page instead
of a wall of terminal text. You comment by pointing at a sentence, an image or
a table row, accept or reject pieces with one click, and draw on screenshots;
everything goes straight back into the session. Questions are answered as
notes under the piece they are about, so the text you have read stays put.

> Install the viz skill from usulpro/productivity-skills

## iterate

Long lists and multi-point answers get handled one item at a time: the agent
keeps the list, the current item and what was decided for each in a state
file, so nothing is skipped and a session can be resumed or shared with
another session later.

> Install the iterate skill from usulpro/productivity-skills

## zoom-in, zoom-out

Change the level of detail of the last answer like zooming a map. `zoom-out`
cuts it down to the main point, one step at a time; `zoom-in` unfolds what it
only implied, or one chosen part of it. Every level is kept, so going back is
instant.

> Install the zoom-in and zoom-out skills from usulpro/productivity-skills

## Install from the command line

The skills need Python 3. Commands use the [`skills`](https://github.com/vercel-labs/skills) CLI.

Claude Code:

```sh
npx skills add usulpro/productivity-skills --skill viz -g -a claude-code
```

Codex (not tested yet: the skills are built and used with Claude Code, and
parts of them rely on its sessions and transcripts):

```sh
npx skills add usulpro/productivity-skills --skill iterate -g -a codex
```

Name several skills with repeated `--skill`, or drop `--skill` to choose from a
list. Without `-g` a skill is installed into the current project only.

Update:

```sh
npx skills update -g
```
