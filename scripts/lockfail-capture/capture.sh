#!/usr/bin/env bash
# Copyright (c) 2027 onelpawarai. All rights reserved.
#
# Photographs the screen after a rejected unlock.
#
# PAM runs this through pam_exec straight after pam_unix refuses a password, so
# it executes as root inside the authentication stack. Three rules follow from
# that: it never blocks the stack (the capture is detached), it never changes
# the stack's result (always exit 0), and it never runs for a successful unlock
# (the installed stack jumps over it on success).
#
# install.sh puts this at /usr/local/bin/zyraxon-lockfail-capture.sh.

[ "${PAM_TYPE:-auth}" = "auth" ] || exit 0

account=${PAM_USER:-}
[ -n "$account" ] || exit 0

STATE_DIR=/var/lib/zyraxon-lockfail
LOG=/var/log/zyraxon-lockfail.log
# Two attempts inside two seconds are one person hitting Enter, not two events.
MIN_INTERVAL=2
MAX_PER_HOUR=30

stamp=$(date '+%d %b %Y, %I:%M:%S %p')

# The parent decides whether this attempt is worth a picture, records it, and
# hands the capture to its own session: PAM has a timeout and the locker shows
# nothing until this process returns. The child must not re-run the throttle,
# or it would skip itself the instant the parent stamped the attempt.
if [ -z "${ZYRAXON_LOCKFAIL_CAPTURE:-}" ]; then
  mkdir -p "$STATE_DIR" 2>/dev/null
  now=$(date +%s)
  last=$(cat "$STATE_DIR/last" 2>/dev/null || echo 0)
  hour_start=$(cat "$STATE_DIR/hour-start" 2>/dev/null || echo 0)
  hour_count=$(cat "$STATE_DIR/hour-count" 2>/dev/null || echo 0)
  if [ $((now - hour_start)) -ge 3600 ]; then
    hour_start=$now
    hour_count=0
  fi
  echo "$now" >"$STATE_DIR/last" 2>/dev/null
  echo "$hour_start" >"$STATE_DIR/hour-start" 2>/dev/null
  echo $((hour_count + 1)) >"$STATE_DIR/hour-count" 2>/dev/null
  if [ $((now - last)) -lt "$MIN_INTERVAL" ]; then
    echo "$stamp | $account | skipped: $((now - last))s since the last attempt" >>"$LOG" 2>/dev/null
    exit 0
  fi
  if [ "$hour_count" -ge "$MAX_PER_HOUR" ]; then
    echo "$stamp | $account | skipped: $hour_count captures in the last hour" >>"$LOG" 2>/dev/null
    exit 0
  fi
  echo "$stamp | $account | capture starting" >>"$LOG" 2>/dev/null
  ZYRAXON_LOCKFAIL_CAPTURE=1 nohup setsid "$0" </dev/null >/dev/null 2>&1 &
  exit 0
fi

home=$(getent passwd "$account" | cut -d: -f6)
[ -n "$home" ] || exit 0
dir=$(sed -n 's/^XDG_PICTURES_DIR="\(.*\)"/\1/p' "$home/.config/user-dirs.dirs" 2>/dev/null | head -1)
[ -n "$dir" ] || dir="$home/Pictures"

target="$dir/Failed-Unlock-$(date +%Y%m%d-%H%M%S).png"
raw=$(mktemp /tmp/zyraxon-lockfail-XXXXXX.png)

# X11 and Wayland need different tools, and a locked session gives no say in
# which one is running, so every candidate is tried until one writes a file.
shot() {
  if [ -n "${WAYLAND_DISPLAY:-}" ] || [ "${XDG_SESSION_TYPE:-}" = "wayland" ]; then
    command -v grim >/dev/null && grim "$raw" 2>/dev/null && return 0
    command -v spectacle >/dev/null && spectacle -b -n -o "$raw" 2>/dev/null && return 0
    command -v gnome-screenshot >/dev/null && gnome-screenshot -f "$raw" 2>/dev/null && return 0
    return 1
  fi
  command -v import >/dev/null && import -window root -silent "$raw" 2>/dev/null && return 0
  command -v scrot >/dev/null && scrot -o "$raw" 2>/dev/null && return 0
  command -v maim >/dev/null && maim "$raw" 2>/dev/null && return 0
  command -v grim >/dev/null && grim "$raw" 2>/dev/null && return 0
  return 1
}

if ! shot || [ ! -s "$raw" ]; then
  echo "$stamp | $account | failed: no screen capture tool answered (x11=${DISPLAY:-none} wayland=${WAYLAND_DISPLAY:-none})" >>"$LOG" 2>/dev/null
  rm -f "$raw"
  exit 0
fi

caption="WRONG PASSWORD ATTEMPT | $stamp"
if command -v magick >/dev/null; then
  magick "$raw" -gravity SouthEast -pointsize 38 -fill white -undercolor '#000000a0' \
    -annotate +15+15 "$caption" "$raw" 2>/dev/null
elif command -v convert >/dev/null; then
  convert "$raw" -gravity SouthEast -pointsize 38 -fill white -undercolor '#000000a0' \
    -annotate +15+15 "$caption" "$raw" 2>/dev/null
fi

if mkdir -p "$dir" 2>/dev/null && mv -f "$raw" "$target" 2>/dev/null; then
  chown "$account": "$target" 2>/dev/null
  chmod 0600 "$target" 2>/dev/null
  echo "$stamp | $account | saved: $target" >>"$LOG" 2>/dev/null
else
  echo "$stamp | $account | failed: could not write to $dir" >>"$LOG" 2>/dev/null
  rm -f "$raw"
fi
exit 0
