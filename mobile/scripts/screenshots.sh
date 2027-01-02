#!/usr/bin/env bash
# Opens the real app signed in, in light and dark, and photographs it. Fails if
# the app closes itself. Leaves the app signed in to sample data. Needs an emulator that allows `adb root` with the app installed.
set -euo pipefail
PKG=com.sulvatech.sprintroom
cd "$(dirname "$0")/.."
adb wait-for-device && adb root && sleep 3 && adb wait-for-device
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS || true

shot() { # name, link
  adb shell am start -W -a android.intent.action.VIEW -d "sprintroom://$2" $PKG > /dev/null
  sleep 4
  [ -n "$(adb shell pidof $PKG | tr -d '\r')" ] || { echo "FAILED: the app closed on $1"; adb logcat -d | grep -E "AndroidRuntime|ReactNativeJS" | tail -60; exit 1; }
  adb exec-out screencap -p > "look-$1.png"
}

adb shell cmd uimode night no
adb shell am start -W -n $PKG/.MainActivity && sleep 12
shot light-signup sign-up

adb shell am force-stop $PKG
data=$(mktemp -d) && python3 scripts/screenshots.py "$data"
home=/data/data/$PKG/files/SQLite
uid=$(adb shell stat -c %u /data/data/$PKG | tr -d '\r')
adb shell "rm -rf $home && mkdir -p $home"
adb push "$data/." $home/
adb shell "chown -R $uid:$uid $home; restorecon -R $home"
for mode in light dark; do
  adb shell cmd uimode night "$([ $mode = dark ] && echo yes || echo no)"
  adb shell am force-stop $PKG && adb shell am start -W -n $PKG/.MainActivity && sleep 8
  shot $mode-day ""
  adb shell input swipe 500 1400 500 900 300 && sleep 1 && adb exec-out screencap -p > look-$mode-scrolled.png
  shot $mode-more settings
  shot $mode-focus focus
  shot $mode-inbox inbox
  shot $mode-task task/new
  shot $mode-tour tour
done
adb shell cmd uimode night no
echo "Photographed every screen."
