#!/usr/bin/env bash
# Restarts an agent in its own tab, optionally as another agent. The new one
# starts beside the old one (same tab labels), then the old one ends, so the
# tab keeps its name and place. Switching agent (or any restart without
# HERDR_RESTART_RESUME) starts a new conversation: no session handoff. Project
# dialogue lives in herdr-task history. A coordinator restarted without an
# argv runs the assistant template again (edited instructions apply).
# Its workers get herdr.coordinator=<tab> so they stay nested under the new one.
# Usage: restart.sh <old address> [argv as JSON array]
# Prints the new agent's address.
# For the chat mod (mods/chat), two optional environment variables:
#   HERDR_RESTART_CHAT=<chat pane>  the new agent starts parked behind that chat pane
#                                   (herdr.chat label) instead of getting a pane in the tab.
#   HERDR_RESTART_RESUME=1          argv resumes the same conversation (same agent).
set -u
old=$1 argv=${2:-}
# Another machine's agent (<machine>/<address>): this script runs there (its logs, templates and hc are
# that machine's), carried over hc like any cross-machine command; the new address comes back as
# <machine>/<address>, as this side names it.
if [[ "$old" == */* ]]; then
  on=${old%/*} here=${old##*/}
  envs=()
  [ -n "${HERDR_RESTART_CHAT:-}" ] && envs+=(--env "HERDR_RESTART_CHAT=$HERDR_RESTART_CHAT")
  [ -n "${HERDR_RESTART_RESUME:-}" ] && envs+=(--env "HERDR_RESTART_RESUME=1")
  # its own say on why it didn't (#980: a silent exit there read only as "It didn't restart"), kept apart from hc's
  errf=$(mktemp "${TMPDIR:-/tmp}/herdr-restart.XXXXXX")
  out=$(hc exec --on "$on" --stdin --timeout 300 ${envs[@]+"${envs[@]}"} -- bash -s "$here" "$argv" <"$0" 2>"$errf")
  code=$?
  why=$(grep -v '^[[:space:]]*$' "$errf" 2>/dev/null | tail -n 1)
  rm -f "$errf"
  new=$(tail -n 1 <<<"$out")
  if [ "$code" -ne 0 ] || [ -z "$new" ]; then
    state=$(hc machine ls --json 2>/dev/null | jq -r --arg m "${on%%/*}" '.machines[]? | select(.name == $m) | .state' 2>/dev/null)
    if [ -n "$state" ] && [ "$state" != connected ]; then echo "$on is offline. Try again once it's back." >&2
    elif [ -n "$why" ]; then echo "It didn't restart on $on: $why" >&2
    else echo "It didn't restart on $on." >&2; fi
    exit 1
  fi
  echo "$on/$new"
  exit 0
fi
info=$(hc get "$old" --json) || { echo "$old isn't running here any more." >&2; exit 1; }
get() { jq -r "$1 // empty" <<<"$info"; }
space=$(get '.labels["herdr.space"]') tab=$(get '.labels["herdr.tab"]') role=$(get '.labels["herdr.role"]')
# Assistants start from the assistant template (earlier ones from "coordinator").
case $(get .template) in assistant|coordinator) role=coordinator ;; esac
cwd=$(get .cwd)
# A parked agent (behind a chat) has no tab labels: the chat names where it goes instead.
# A coordinator in Chat mode says where it lives in its own labels (its workers name that tab).
[ -n "$tab" ] || tab=$(get '.labels["herdr.coordinator.tab"]')
# Somewhere to start the new one: a tab, a chat, or (#980) a space alone: the service's own Assistant on a machine
# without the window (service/spaces.ts) has a space but no tab or chat, and restarts in the background there too.
if [ -z "$space" ] && [ -z "${HERDR_RESTART_CHAT:-}" ] && [ -z "$(get '.labels["herdr.chat"]')" ]; then
  echo "$old has no space, tab or chat to restart into." >&2
  exit 1
fi

# Workers stay nested under this coordinator's tab after the address changes.
if [ "$role" = coordinator ] && [ -n "$tab" ]; then
  workers=$( { hc ls --json | jq -r --arg c "$old" '.terminals[] | select(.parent == $c) | .address'
    hc ls --json --label "herdr.coordinator=$tab" | jq -r --arg c "$old" '.terminals[] | select(.address != $c) | .address'; } | sort -u)
  for w in $workers; do
    [ -n "$w" ] && hc label "$w" "herdr.coordinator=$tab" >/dev/null 2>&1
  done
fi

if [ -n "$tab" ]; then
  labels=(--label "herdr.space=$space" --label "herdr.tab=$tab")
else
  # #980: no tab (an Assistant the service started without the window): kept in the background under its space,
  # as the service starts it, so its space's chat finds the new one
  labels=(--keep --label "herdr.space=$space")
  v=$(get '.labels["herdr.coordinator.space"]'); [ -n "$v" ] && labels+=(--label "herdr.coordinator.space=$v")
fi
[ "$role" = coordinator ] && labels+=(--label herdr.role=coordinator)
# An agent in Chat mode (parked behind a chat pane) restarts parked behind the same chat.
chat=${HERDR_RESTART_CHAT:-$(get '.labels["herdr.chat"]')}
# The label holds the pane as its own machine names it, never a window's "<machine>/<pane>" (#761).
chat=${chat##*/}
if [ -n "$chat" ]; then
  origin=$(get '.labels["herdr.chat.origin"]'); origin=${origin:-$old}
  labels=(--keep --label "herdr.chat=$chat" --label "herdr.chat.origin=$origin")
  # What a coordinator chat finds its agent by (mods/chat), and where the coordinator lives.
  for k in herdr.chat.slot herdr.coordinator.space herdr.coordinator.tab; do
    v=$(get ".labels[\"$k\"]"); [ -n "$v" ] && labels+=(--label "$k=$v")
  done
  [ "$role" = coordinator ] && labels+=(--label herdr.role=coordinator)
fi
# The new agent never inherits a parent Claude Code session's markers the holder may carry (SHEP-86):
# the same line as core/clean-env.js CLEAN_ENV (test_repo keeps them equal).
clean='for v in $(env | sed -nE '"'"'s/^(CLAUDECODE|CLAUDE_PID|CLAUDE_CODE_[A-Za-z0-9_]+)=.*/\1/p'"'"' | grep -vE '"'"'^CLAUDE_CODE_(USE|SKIP|DISABLE|ENABLE|MAX|OAUTH|CLIENT|API)_'"'"'); do unset "$v"; done;'
# The role templates' folder herdr-core reads (#1182; core/paths.js TEMPLATES_SH).
case "${XDG_CONFIG_HOME:-}" in /*) tdir="${XDG_CONFIG_HOME%/}/herdr-core/templates" ;; *) tdir="$HOME/.config/herdr-core/templates" ;; esac
tpl=$tdir/assistant.md
# argv's words into cmd. A read loop, not mapfile: macOS's /bin/bash is 3.2, which has no mapfile (#736).
argv_cmd() { local a; cmd=(); while IFS= read -r a; do cmd+=("$a"); done < <(jq -r '.[]' <<<"$argv"); }
prep_cmd() {
  argv_cmd
  [ ${#cmd[@]} -gt 0 ] || exit 1
  key=$(basename "${cmd[0]}")
  [ "$key" = codex ] && [[ " ${cmd[*]} " != *" --no-daemon "* ]] && cmd+=(--no-daemon)
}
run_argv() {
  prep_cmd
  hc run --bg --json --no-parent --cwd "$cwd" "${labels[@]}" --label "herdr.agent=$key" -- sh -c "$clean"' exec "$@"' herdr-clean "${cmd[@]}" | jq -r '.address // empty'
}
if [ -n "${HERDR_RESTART_RESUME:-}" ] && [ -n "$argv" ]; then
  new=$(run_argv)
elif [ -z "$argv" ] && [ "$role" = coordinator ]; then
  # Fresh coordinator on the assistant template (no first message).
  new=$(hc run --bg --json --no-parent --cwd "$cwd" "${labels[@]}" assistant | jq -r '.address // empty')
elif [ "$role" = coordinator ] && [ -n "$argv" ]; then
  # Fresh coordinator on the chosen CLI: assistant instructions, no handoff, no first message.
  prep_cmd
  line=$(printf '%q ' "${cmd[@]}")
  body=$(awk 'f>=2 {print} /^---[[:space:]]*$/ {f++}' "$tpl")
  one=herdr-restart-$$
  file=$tdir/$one.md
  { printf -- '---\nname: %s\ndescription: A one-off Herdr restart, removed after use.\ncommand: %s\n---\n' "$one" "$clean exec $line"
    printf '%s\n' "$body"; } >"$file"
  out=$(hc run --bg --json --no-parent --cwd "$cwd" "${labels[@]}" --label "herdr.agent=$key" "$one")
  rm -f "$file"
  new=$(jq -r '.address // empty' <<<"$out")
else
  new=$(run_argv)
fi
[ -n "$new" ] || exit 1
hc kill "$old" >/dev/null 2>&1
hc rm "$old" >/dev/null 2>&1
echo "$new"
exit 0
