# productivity-skills

Claude Code skills for working with an agent in the terminal: reading its
output, discussing it and going through it item by item. Each skill installs
on its own.

| Skill | What it does |
| --- | --- |
| [`iterate`](skills/iterate/SKILL.md) | Walk through a list or a long text one item at a time, with state any session on the machine can read and continue |
| [`viz`](skills/viz/SKILL.md) | Show a plan, spec, diff or options as a local page; comments on any sentence or element go straight back into the session |
| [`zoom-in`](skills/zoom/zoom-in/SKILL.md), [`zoom-out`](skills/zoom/zoom-out/SKILL.md) | Show the last answer one step more detailed or more general, with stored levels |

The skills need Python 3 and nothing else. State lives outside the skill
folders, under `~/.local/state/` (`claude-viz`, `claude-iterate`, `claude-zoom`).
They are written for Claude Code: `viz` talks to the Claude Code session, and
`zoom` reads Claude Code transcripts.

## Install

With the [`skills`](https://github.com/vercel-labs/skills) CLI, one skill at a time:

```sh
npx skills add usulpro/productivity-skills --skill viz -g -a claude-code
npx skills add usulpro/productivity-skills --skill iterate -g -a claude-code
npx skills add usulpro/productivity-skills --skill zoom-in --skill zoom-out -g -a claude-code
```

`-g` installs for the user (`~/.claude/skills/`) instead of the current
project. Without `-g` the skill goes into the project and is recorded in its
`skills-lock.json`; `npx skills install` restores it on another machine.

A second Claude Code profile is the same command with its config dir:

```sh
CLAUDE_CONFIG_DIR=/path/to/profile npx skills add usulpro/productivity-skills --skill viz -g -a claude-code
```

## Update

```sh
npx skills check -g          # what has changed upstream
npx skills update -g viz     # one skill
npx skills update -g         # all
```

## Layout

```
skills/<name>/SKILL.md          one skill
skills/zoom/{zoom-in,zoom-out}  two skills; scripts/ and prompts/ are shared through symlinks
```

A new skill is a folder under `skills/` with a `SKILL.md`. Scripts are
referenced from `SKILL.md` as `${CLAUDE_SKILL_DIR}/scripts/…`, never by an
absolute path.

## Settings

| Variable | Skill | Default |
| --- | --- | --- |
| `VIZ_HOME` | viz | `~/.local/state/claude-viz/<profile>` |
| `ITERATE_HOME` | iterate | `~/.local/state/claude-iterate` |
| `ZOOM_HOME` | zoom | `~/.local/state/claude-zoom` |
| `ZOOM_SESSION_ROOTS` | zoom | Extra Claude config dirs (`:`-separated) whose transcripts a zoom ref may come from |
