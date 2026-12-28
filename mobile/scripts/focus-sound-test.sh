#!/usr/bin/env bash
# Proves focus sound on a real Android system: it starts with a session, keeps
# playing with the app in the background, and gives way to the alarm at the end.
# Run after screenshots.sh, which leaves the app signed in with sample data.
set -euo pipefail
PKG=com.sulvatech.sprintroom

wait_for() { # description, seconds, command...
  local what=$1 left=$2; shift 2
  until "$@"; do
    left=$((left - 2))
    if [ $left -le 0 ]; then
      echo "FAILED: $what"
      adb exec-out screencap -p > look-focus-sound-failed.png
      adb shell dumpsys audio | grep "AudioPlaybackConfiguration" | tail -20
      adb logcat -d | grep -E "ReactNativeJS|expo-audio|SprintAlarm|AndroidRuntime" | tail -60
      exit 1
    fi
    sleep 2
  done
  echo "ok: $what"
}
has() { grep -E "$1" > /dev/null; }
playing() { adb shell dumpsys audio | grep "state:started" | has "USAGE_MEDIA"; }
quiet() { ! playing; }
ringing() { adb shell dumpsys audio | grep "state:started" | has "USAGE_ALARM"; }
kept_alive() { adb shell dumpsys activity services $PKG | grep -A15 AudioControlsService | has "isForeground=true"; }
tap() { # the first thing on screen with this text
  local at
  adb shell uiautomator dump /sdcard/ui.xml > /dev/null
  at=$(adb shell cat /sdcard/ui.xml | python3 -c '
import re, sys
m = re.search(r"(?:text|content-desc)=\"[^\"]*" + re.escape(sys.argv[1]) + r"[^>]*?bounds=\"\[(\d+),(\d+)\]\[(\d+),(\d+)\]\"", sys.stdin.read())
if m: a, b, c, d = map(int, m.groups()); print((a + c) // 2, (b + d) // 2)' "$1")
  [ -n "$at" ] || return 1
  adb shell input tap $at
}

adb shell input keyevent KEYCODE_WAKEUP
adb shell am force-stop $PKG
adb shell am start -W -a android.intent.action.VIEW -d "sprintroom://focus" $PKG > /dev/null
wait_for "a two minute session starts" 40 tap "Just 2 minutes"
wait_for "sound plays" 20 playing
sleep 3
adb exec-out screencap -p > look-focus-running.png
adb shell input keyevent KEYCODE_HOME
sleep 20
wait_for "sound still plays with the app in the background" 2 playing
wait_for "Android is told to keep it going" 2 kept_alive
wait_for "the alarm rings when the two minutes are up" 130 ringing
sleep 2
wait_for "the background sound gave way to it" 2 quiet
adb exec-out screencap -p > look-focus-done.png
