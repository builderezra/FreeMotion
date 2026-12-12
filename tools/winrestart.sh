#!/bin/bash
# WOULD WINDOWS RESTART THE PC UNDER THIS SHIP? (12 Dec.) Windows Update restarted the laptop by itself twice in one week to finish
# an update (10 Dec 01:56 and 12 Dec 02:00), and each update had started installing the evening before. Windows does that only while
# a restart is WAITING and the time is outside its active hours. A ship killed by a restart ships again; a restart in the middle of
# the push is the case to fear. tools/ship-bg.sh asks this before it launches, with the seconds the ship will take:
#
#   tools/winrestart.sh <seconds>      0 = fine.  1 = REFUSE: a restart is waiting and the ship would run past the active hours.
#                                      2 = Windows could not be asked (no Windows side, or its registry did not answer).
#   tools/winrestart.sh --self-test    the decision on made-up times; asks Windows nothing.
#
# FM_WIN_PENDING (0 or 1), FM_WIN_ACTIVE ("<start hour> <end hour>") and FM_WIN_NOW (seconds since midnight) stand in for what
# Windows and the clock say, so the refusal can be tried without waiting for an update.
set -uo pipefail

# decide WAITING START END NOW SECONDS — "refuse" or "ok". The active hours may run past midnight (20 to 8).
decide() {
  [ "$1" = 1 ] || { echo ok; return; }
  local len=$(( ($3 - $2 + 24) % 24 * 3600 )) off=$(( ($4 - $2 * 3600 + 86400) % 86400 ))
  # inside the active hours from the launch to the end of the run, or Windows may restart under it (equal hours: none are active)
  if [ "$len" -gt 0 ] && [ "$off" -lt "$len" ] && [ $(( off + $5 )) -le "$len" ]; then echo ok; else echo refuse; fi
}

if [ "${1:-}" = "--self-test" ]; then
  bad=0; H=3600
  t() { local got; got="$(decide "$2" "$3" "$4" "$5" "$6")"; if [ "$got" = "$1" ]; then echo "  ok    $7"; else echo "  FAIL  $7 (got $got, want $1)"; bad=1; fi; }
  t ok     0 8 17 $((3*H))  $((3*H)) "nothing waiting, 3 am: launch"
  t ok     1 8 17 $((9*H))  $((3*H)) "a restart waiting, 9 am to noon inside 8 to 17: launch"
  t refuse 1 8 17 $((15*H)) $((3*H)) "a restart waiting, 3 pm to 6 pm runs past 17: refuse"
  t refuse 1 8 17 $((3*H))  $((3*H)) "a restart waiting, 3 am is outside the active hours: refuse"
  t refuse 1 8 17 $((23*H)) $((3*H)) "a restart waiting, 11 pm past midnight: refuse"
  t ok     1 20 8 $((22*H)) $((3*H)) "active hours past midnight (20 to 8), 10 pm to 1 am: launch"
  t refuse 1 20 8 $((6*H))  $((3*H)) "active hours past midnight (20 to 8), 6 am to 9 am: refuse"
  t refuse 1 9 9  $((10*H)) $((1*H)) "equal hours read as none active: refuse"
  # a ship's real length (two suite passes plus an hour: about 5 h 24 min on the laptop, 12 Dec), the length ship-bg.sh asks with
  t refuse 1 8 17 $((13*H)) 19440 "a restart waiting, 1 pm with a 5 h 24 min ship ends 6:24 pm, past 17: refuse"
  t ok     1 12 6 $((20*H)) 19440 "active hours 12 to 6 (past midnight), 8 pm with a 5 h 24 min ship ends 1:24 am: launch"
  [ "$bad" = 0 ] && { echo "winrestart: right on all 10 cases"; exit 0; }
  exit 1
fi

secs="${1:-}"
case "$secs" in ''|*[!0-9]*) echo "usage: tools/winrestart.sh <seconds the ship takes> | --self-test" >&2; exit 2 ;; esac

if [ -n "${FM_WIN_PENDING:-}" ]; then
  waiting="$FM_WIN_PENDING"; read -r start end <<<"${FM_WIN_ACTIVE:-}"
else
  PS=/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe
  [ -e "$PS" ] || exit 2
  out="$(timeout 40 "$PS" -NoProfile -NonInteractive -Command '$u = Get-ItemProperty -Path "HKLM:\SOFTWARE\Microsoft\WindowsUpdate\UX\Settings" -ErrorAction SilentlyContinue; $r = (Test-Path "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired") -or (Test-Path "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing\RebootPending"); Write-Output ("{0} {1} {2}" -f [int]$r, $u.ActiveHoursStart, $u.ActiveHoursEnd)' </dev/null 2>/dev/null | tr -d '\r' | head -1)"
  read -r waiting start end <<<"$out"
fi
case "${waiting:-}" in 0) exit 0 ;; 1) ;; *) exit 2 ;; esac
# Windows' own default when the hours cannot be read
case "${start:-}" in ''|*[!0-9]*) start=8 ;; esac
case "${end:-}" in ''|*[!0-9]*) end=17 ;; esac
now="${FM_WIN_NOW:-$(( 10#$(date +%H) * 3600 + 10#$(date +%M) * 60 ))}"
[ "$(decide 1 "$start" "$end" "$now" "$secs")" = ok ] && exit 0
printf '❌ NOT LAUNCHED: Windows has an update waiting to restart the PC, and this ship (about %d h %02d min) would still be running\n' $(( secs / 3600 )) $(( secs % 3600 / 60 ))
printf '   outside Windows’ active hours (%02d:00 to %02d:00), when it may restart by itself. Restart Windows first, then ship.\n' "$start" "$end"
exit 1
