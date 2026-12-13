#!/usr/bin/env bash
# Install the skills of this repository into Claude Code profiles as symlinks.
#
#   ./install.sh                 link into the remembered profiles (first run: ~/.claude
#                                and $CLAUDE_CONFIG_DIR if set)
#   ./install.sh DIR...          link into these Claude config dirs and remember them
#   ./install.sh update          git pull --ff-only, then link again (new skills appear,
#                                removed ones go away)
#   ./install.sh status          remembered profiles and what is linked where
#   ./install.sh uninstall [DIR...]
#                                remove the links (all remembered profiles by default)
#
# A skill is any folder under skills/ with a SKILL.md (up to two levels deep); it is
# linked as <profile>/skills/<folder name>. A real folder already in the way is moved
# to ~/.local/share/productivity-skills/backup/<time>/ first, never deleted.
set -euo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
CONF="${XDG_CONFIG_HOME:-$HOME/.config}/productivity-skills"
TARGETS="$CONF/targets"
BACKUP="${XDG_DATA_HOME:-$HOME/.local/share}/productivity-skills/backup/$(date +%Y%m%d-%H%M%S)"

abs() { (mkdir -p "$1" && cd "$1" && pwd -P); }

remembered() { [ -f "$TARGETS" ] && grep -v '^\s*$' "$TARGETS" || true; }

remember() {
  mkdir -p "$CONF"
  { remembered; printf '%s\n' "$@"; } | awk '!seen[$0]++' > "$TARGETS.tmp"
  mv "$TARGETS.tmp" "$TARGETS"
}

skills() { find "$REPO/skills" -mindepth 2 -maxdepth 3 -name SKILL.md -exec dirname {} \; | sort; }

points_into_repo() { [ -L "$1" ] && case "$(readlink "$1")" in "$REPO"/*) return 0 ;; esac; return 1; }

link_into() {
  local dir="$1" sk name dest
  mkdir -p "$dir/skills"
  for sk in $(skills); do
    name="$(basename "$sk")"
    dest="$dir/skills/$name"
    if [ -L "$dest" ]; then
      [ "$(readlink "$dest")" = "$sk" ] && continue
      rm "$dest"
    elif [ -e "$dest" ]; then
      mkdir -p "$BACKUP/$(echo "$dir" | tr '/' '_')"
      mv "$dest" "$BACKUP/$(echo "$dir" | tr '/' '_')/$name"
      echo "  moved the old $dest to $BACKUP"
    fi
    ln -s "$sk" "$dest"
    echo "  $dest -> $sk"
  done
  # links into this repo whose skill is gone
  for dest in "$dir"/skills/*; do
    if points_into_repo "$dest" && [ ! -e "$dest" ]; then rm "$dest"; echo "  removed stale $dest"; fi
  done
}

unlink_from() {
  local dest
  for dest in "$1"/skills/*; do
    if points_into_repo "$dest"; then rm "$dest"; echo "  removed $dest"; fi
  done
}

cmd="${1:-}"
case "$cmd" in
  update)
    git -C "$REPO" pull --ff-only
    shift
    set -- ;;
  status)
    echo "repo: $REPO"
    remembered | while read -r d; do
      echo "$d"
      for dest in "$d"/skills/*; do points_into_repo "$dest" && echo "  $(basename "$dest") -> $(readlink "$dest")"; done
    done
    exit 0 ;;
  uninstall)
    shift
    if [ $# -gt 0 ]; then for d in "$@"; do echo "$d"; unlink_from "$d"; done
    else remembered | while read -r d; do echo "$d"; unlink_from "$d"; done; fi
    exit 0 ;;
esac

if [ $# -gt 0 ]; then
  dirs=(); for d in "$@"; do dirs+=("$(abs "$d")"); done
  remember "${dirs[@]}"
fi
if [ -z "$(remembered)" ]; then
  first=("$(abs "$HOME/.claude")")
  [ -n "${CLAUDE_CONFIG_DIR:-}" ] && first+=("$(abs "$CLAUDE_CONFIG_DIR")")
  remember "${first[@]}"
fi
remembered | while read -r d; do echo "$d"; link_into "$d"; done
