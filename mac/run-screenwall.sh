#!/bin/bash
# What the Screenwall app does: "show" opens the start screen, starting Screenwall first unless one is running,
# "is-running" succeeds while the Screenwall the app started still runs, and "stop" stops it. make-app.sh fills in
# where Node and Screenwall are on this Mac.
set -eu

NODE='@NODE@'
SCREENWALL_COMMAND='@SCREENWALL_COMMAND@'
LOG_FILE="$HOME/Library/Logs/Screenwall.log"
PID_FILE="$HOME/Library/Caches/Screenwall/server.pid"
TENTHS_OF_A_SECOND_TO_WAIT=100

main() {
  case "${1:-}" in
    show) showStartScreen ;;
    is-running) isOwnScreenwallRunning ;;
    stop) stopOwnScreenwall ;;
    *) echo "Usage: run-screenwall.sh show|is-running|stop" >&2; exit 2 ;;
  esac
}

# The screenwall command opens the start screen itself: in a Screenwall already running, say one started from a
# terminal, or in one it starts. Only a Screenwall it starts here is the app's to stop.
showStartScreen() {
  checkThatNodeAndScreenwallAreStillThere
  mkdir -p "$(dirname "$LOG_FILE")" "$(dirname "$PID_FILE")"
  LOG_SIZE_BEFORE=$(stat -f %z "$LOG_FILE" 2>/dev/null || echo 0)
  nohup "$NODE" "$SCREENWALL_COMMAND" </dev/null >>"$LOG_FILE" 2>&1 &
  waitUntilCommandStartsScreenwallOrEnds $!
}

# After this repo or Node moves, the app says so plainly instead of showing Node's error.
checkThatNodeAndScreenwallAreStillThere() {
  local remakeTheApp='Run "npm run mac-app" in Screenwall’s folder to make the app again.'
  if [ ! -x "$NODE" ]; then
    echo "Node isn’t at $NODE anymore. $remakeTheApp" >&2
    exit 1
  fi
  if [ ! -f "$SCREENWALL_COMMAND" ]; then
    echo "Screenwall isn’t at $SCREENWALL_COMMAND anymore. $remakeTheApp" >&2
    exit 1
  fi
}

# A command that ends without an error found a running Screenwall; one that ends with an error passes it on to the app.
waitUntilCommandStartsScreenwallOrEnds() {
  local commandPid=$1
  for _ in $(seq "$TENTHS_OF_A_SECOND_TO_WAIT"); do
    if printCommandOutput | grep -q 'Screenwall is running'; then break; fi
    if hasEnded "$commandPid"; then
      wait "$commandPid" && return
      printErrorForApp >&2
      exit 1
    fi
    sleep 0.1
  done
  echo "$commandPid" >"$PID_FILE"
}

hasEnded() {
  ! kill -0 "$1" 2>/dev/null
}

printCommandOutput() {
  tail -c "+$((LOG_SIZE_BEFORE + 1))" "$LOG_FILE"
}

# The command's own messages are a plain line or two. A crash prints a stack trace, so only its error line goes on.
printErrorForApp() {
  local errorLine
  errorLine=$(printCommandOutput | grep -m 1 -E '^[A-Za-z]*Error' || true)
  if [ -z "$errorLine" ]; then
    printCommandOutput | tail -n 8
  else
    echo "$errorLine"
    echo "The rest is in $LOG_FILE."
  fi
}

stopOwnScreenwall() {
  if isOwnScreenwallRunning; then kill "$(cat "$PID_FILE")"; fi
  rm -f "$PID_FILE"
}

# True while the process in the PID file is still the Screenwall the app started, not a later process given its number.
isOwnScreenwallRunning() {
  [ -f "$PID_FILE" ] && ps -p "$(cat "$PID_FILE")" -o command= | grep -qF "$SCREENWALL_COMMAND"
}

main "$@"
