#!/usr/bin/env bash
# Proves an alarm survives a restart and rings before the phone is unlocked.
# Needs a booted emulator that allows `adb root` (an AOSP "default" image) and
# the app installed. Used by .github/workflows/mobile.yml.
set -euo pipefail
PKG=com.sulvatech.sprintroom
PREFS=/data/user_de/0/$PKG/shared_prefs/sprint_alarm.xml

ready() {
  adb wait-for-device
  until [ "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1 ]; do sleep 2; done
}
wait_for() { # description, seconds, command...
  local what=$1 left=$2; shift 2
  until "$@"; do
    left=$((left - 2))
    if [ $left -le 0 ]; then
      echo "FAILED: $what"
      adb logcat -d | grep -E "SprintAlarm|AndroidRuntime|$PKG" | tail -60
      exit 1
    fi
    sleep 2
  done
  echo "ok: $what"
}
# Not `grep -q`: it hangs up early, and pipefail then reports adb as failed.
has() { grep -E "$1" > /dev/null; }
running() { [ -n "$(adb shell pidof $PKG | tr -d '\r')" ]; }
armed() { adb shell dumpsys alarm | has "expo.modules.sprintalarm.FIRE"; }
ringing() { adb shell dumpsys activity services $PKG | grep -A15 AlarmService | has "isForeground=true"; }
audible() { adb shell dumpsys audio | grep "state:started" | has "USAGE_ALARM"; }
locked() { adb shell dumpsys user | has "RUNNING_LOCKED"; }

ready
adb root && sleep 3 && adb wait-for-device
# Opening the app once is what lets Android start it after a restart.
adb shell pm grant $PKG android.permission.POST_NOTIFICATIONS || true
adb shell am start -W -n $PKG/.MainActivity
sleep 15
wait_for "the app opens and stays open" 10 running
adb exec-out screencap -p > app.png

at=$(( ($(adb shell date +%s | tr -d '\r') + 240) * 1000 ))
json="[{\"group\":\"alarms\",\"item\":{\"id\":\"restart\",\"title\":\"After restart\",\"body\":\"Still here\",\"url\":\"\",\"snoozeMinutes\":9,\"at\":$at}}]"
adb shell am force-stop $PKG   # so a cached copy can't overwrite the file
uid=$(adb shell stat -c %u /data/user_de/0/$PKG | tr -d '\r')
printf '<map><string name="items">%s</string></map>' "$(sed 's/"/\&quot;/g' <<< "$json")" > /tmp/sprint_alarm.xml
adb shell mkdir -p "$(dirname $PREFS)"
adb push /tmp/sprint_alarm.xml $PREFS
adb shell "chown -R $uid:$uid $(dirname $PREFS); restorecon -R /data/user_de/0/$PKG"
adb shell am start -W -n $PKG/.MainActivity   # undo the force-stop
sleep 5

adb shell locksettings set-pin 1234
adb logcat -c
adb reboot
sleep 10
ready
adb root && sleep 3 && adb wait-for-device
wait_for "the phone is waiting for its PIN" 60 locked
wait_for "the alarm is set again after the restart" 60 armed
wait_for "it rings before anyone unlocks the phone" 280 ringing
wait_for "the alarm sound is playing" 10 audible
wait_for "the user still hasn't unlocked it" 2 locked
sleep 3
adb exec-out screencap -p > ringing.png
adb shell locksettings clear --old 1234 || true
echo "Alarm survived the restart."
