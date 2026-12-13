# productivity-skills

Claude Code skills for working with an agent in the terminal: reading its
output, discussing it and going through it item by item.

| Skill | What it does |
| --- | --- |
| [`iterate`](skills/iterate/SKILL.md) | Walk through a list or a long text one item at a time, with state any session on the machine can read and continue |
| [`viz`](skills/viz/SKILL.md) | Show a plan, spec, diff or options as a local page; comments on any sentence or element go straight back into the session |
| [`zoom-in`](skills/zoom/zoom-in/SKILL.md), [`zoom-out`](skills/zoom/zoom-out/SKILL.md) | Show the last answer one step more detailed or more general, with stored levels |

The skills need Python 3 and nothing else. State lives outside the repository,
under `~/.local/state/` (`claude-viz`, `claude-zoom`, …).

## Install

```sh
git clone git@github.com:usulpro/productivity-skills.git
cd productivity-skills
./install.sh                       # links into ~/.claude (and $CLAUDE_CONFIG_DIR if set)
./install.sh /path/to/other/claude-config   # another Claude profile, remembered
```

Each skill is linked as `<profile>/skills/<name>` pointing into this clone, so a
change in the clone reaches every new session at once. A real folder already
in the way is moved to `~/.local/share/productivity-skills/backup/` first.

## Update

```sh
./install.sh update      # git pull --ff-only, then link new skills, drop removed ones
./install.sh status      # profiles and links
./install.sh uninstall   # remove the links
```

The remembered profiles are in `~/.config/productivity-skills/targets`.

## Layout

```
skills/<name>/SKILL.md          one skill
skills/zoom/{zoom-in,zoom-out}  two skills sharing scripts/ and prompts/
install.sh
```

A new skill is a folder under `skills/` with a `SKILL.md`; `./install.sh` picks
it up. Scripts are referenced from `SKILL.md` as `${CLAUDE_SKILL_DIR}/scripts/…`,
never by an absolute path.
