#!/usr/bin/env bash
# Copyright (c) 2027 onelpawarai. All rights reserved.
#
# Wires capture.sh into the lock screen's PAM stack.
#
# A hook appended after `@include common-auth` never runs: common-auth ends with
# `auth requisite pam_deny.so`, which aborts the stack the moment a password is
# wrong, so the appended line is never reached. And a second `pam_unix.so` added
# after the include asks for the password a second time, which is what breaks the
# lock screen. This script instead replaces the include with an inline copy of
# common-auth that carries the hook directly behind pam_unix, and moves the jump
# on pam_unix from `success=1` to `success=2` so a good password skips the hook
# and the deny that follows it.
#
# usage: sudo ./install.sh [--services "kde lightdm"] [--uninstall] [--no-selftest]

set -uo pipefail

PAM_DIR=/etc/pam.d
HOOK=/usr/local/bin/zyraxon-lockfail-capture.sh
LOG=/var/log/zyraxon-lockfail.log
TEST_USER=zyraxon-pamtest
SELFTEST_SVC=zz-zyraxon-selftest
DEFAULT_SERVICES=(kde lightdm gdm-password sddm xfce4-screensaver mate-screensaver cinnamon-screensaver gnome-screensaver)
SERVICES=()
DO_UNINSTALL=0
DO_SELFTEST=1

while [ $# -gt 0 ]; do
  case "$1" in
  --services) SERVICES=($2); shift 2 ;;
  --uninstall) DO_UNINSTALL=1; shift ;;
  --no-selftest) DO_SELFTEST=0; shift ;;
  -h | --help) sed -n '2,20p' "$0"; exit 0 ;;
  *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

[ "$(id -u)" -eq 0 ] || {
  echo "run this with sudo" >&2
  exit 1
}

hook_line="auth [default=ignore] pam_exec.so quiet $HOOK"

# Rewrites the pam_unix auth line so a wrong password falls through to the hook
# instead of aborting, and a right one jumps over the hook and the deny behind it.
bump_and_hook() {
  awk -v hook="$hook_line" '
    {
      line = $0
      if (line ~ /^[[:space:]]*auth/ && line ~ /pam_unix\.so/) {
        if (line ~ /success=[0-9]+/) {
          match(line, /success=[0-9]+/)
          n = substr(line, RSTART + 8, RLENGTH - 8) + 1
          print substr(line, 1, RSTART - 1) "success=" n substr(line, RSTART + RLENGTH)
          print hook
        } else {
          sub(/^[[:space:]]*auth[[:space:]]+[a-z]*[[:space:]]*/, "auth [success=2 default=ignore] ", line)
          print line
          print hook
          print "auth requisite pam_deny.so"
        }
        next
      }
      print
    }'
}

patch_service() {
  local svc=$1 file="$PAM_DIR/$1"
  if grep -q "zyraxon-lockfail-capture" "$file"; then
    echo "  $svc: already patched"
    return 0
  fi
  cp -a "$file" "$file.bak.$(date +%s)"
  local backup
  backup=$(ls -t "$file".bak.* | head -1)
  if grep -qE '^[[:space:]]*@include[[:space:]]+common-auth' "$file"; then
    local block
    block=$(mktemp)
    bump_and_hook <"$PAM_DIR/common-auth" >"$block"
    awk -v block="$block" '
      !done && /^[[:space:]]*@include[[:space:]]+common-auth/ {
        while ((getline l < block) > 0) print l
        close(block); done = 1; next
      }
      { print }' "$file" >"$file.new" && mv -f "$file.new" "$file"
    rm -f "$block"
  else
    bump_and_hook <"$file" >"$file.new" && mv -f "$file.new" "$file"
  fi
  chmod 0644 "$file"
  echo "  $svc: patched (backup $backup)"
}

selftest() {
  local svc=$1 file="$PAM_DIR/$1" pw before after_wrong after_right wrong_result right_result
  if ! command -v pamtester >/dev/null; then
    echo "  self-test skipped: pamtester is not installed (apt install pamtester)"
    return 0
  fi
  pw=$(head -c 18 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 14)
  id "$TEST_USER" >/dev/null 2>&1 || useradd -M -d /nonexistent -s /usr/sbin/nologin "$TEST_USER"
  printf '%s:%s\n' "$TEST_USER" "$pw" | chpasswd
  cp -f "$file" "$PAM_DIR/$SELFTEST_SVC"
  touch "$LOG"
  before=$(wc -l <"$LOG" 2>/dev/null || echo 0)

  printf 'definitely-not-the-password\n' | pamtester "$SELFTEST_SVC" "$TEST_USER" authenticate >/dev/null 2>&1
  wrong_result=$?
  sleep 1
  after_wrong=$(wc -l <"$LOG" 2>/dev/null || echo 0)
  printf '%s\n' "$pw" | pamtester "$SELFTEST_SVC" "$TEST_USER" authenticate >/dev/null 2>&1
  right_result=$?
  sleep 1
  after_right=$(wc -l <"$LOG" 2>/dev/null || echo 0)

  rm -f "$PAM_DIR/$SELFTEST_SVC"
  userdel "$TEST_USER" >/dev/null 2>&1
  rm -rf "/home/$TEST_USER" 2>/dev/null

  local ok=1
  [ "$wrong_result" -ne 0 ] || { echo "  self-test: a wrong password was ACCEPTED" >&2; ok=0; }
  [ "$after_wrong" -gt "$before" ] || { echo "  self-test: the hook did not run on a wrong password" >&2; ok=0; }
  [ "$right_result" -eq 0 ] || { echo "  self-test: a CORRECT password was refused" >&2; ok=0; }
  [ "$after_right" -eq "$after_wrong" ] || { echo "  self-test: the hook ran on a correct password" >&2; ok=0; }
  [ "$ok" -eq 1 ] && echo "  $svc: self-test passed (wrong rejected + captured, correct accepted silently)"
  return $((1 - ok))
}

uninstall() {
  local svc file backup
  for svc in "$@"; do
    file="$PAM_DIR/$svc"
    [ -f "$file" ] || continue
    grep -q "zyraxon-lockfail-capture" "$file" || {
      echo "  $svc: not patched"
      continue
    }
    backup=$(ls -t "$file".bak.* 2>/dev/null | head -1)
    if [ -n "$backup" ]; then
      cp -a "$backup" "$file"
      echo "  $svc: restored from $backup"
    fi
  done
  rm -f "$HOOK"
  echo "removed $HOOK"
}

if [ ${#SERVICES[@]} -eq 0 ]; then
  for svc in "${DEFAULT_SERVICES[@]}"; do
    [ -f "$PAM_DIR/$svc" ] && SERVICES+=("$svc")
  done
fi

if [ ${#SERVICES[@]} -eq 0 ]; then
  echo "no lock screen PAM service found in $PAM_DIR (looked for: ${DEFAULT_SERVICES[*]})" >&2
  exit 1
fi

if [ "$DO_UNINSTALL" -eq 1 ]; then
  uninstall "${SERVICES[@]}"
  exit 0
fi

install -m 0755 "$(dirname "$0")/capture.sh" "$HOOK" || exit 1
echo "installed $HOOK"

failed=0
for svc in "${SERVICES[@]}"; do
  patch_service "$svc" || failed=1
done

if [ "$DO_SELFTEST" -eq 1 ] && [ "$failed" -eq 0 ]; then
  for svc in "${SERVICES[@]}"; do
    selftest "$svc" || failed=1
  done
fi

if [ "$failed" -ne 0 ]; then
  echo "self-test failed, restoring every backup" >&2
  uninstall "${SERVICES[@]}"
  exit 1
fi

cat <<EOF

done. a wrong unlock attempt now writes to
  ~/Pictures/Failed-Unlock-<date>-<time>.png
and every attempt is logged to $LOG

check it without locking the screen:
  sudo pamtester ${SERVICES[0]} \$USER authenticate   # type a wrong password

undo everything:
  sudo $0 --uninstall
EOF
