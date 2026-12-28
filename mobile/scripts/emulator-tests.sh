#!/usr/bin/env bash
# Everything that needs a running Android emulator. Runs every part even if the
# first fails, so one run shows every problem.
set -uo pipefail
cd "$(dirname "$0")/.."
status=0
(cd android && ./gradlew :sprint-alarm:connectedDebugAndroidTest -PreactNativeArchitectures=x86_64) || status=1
adb install -r android/app/build/outputs/apk/release/app-release.apk || exit 1
./scripts/screenshots.sh || status=1
./scripts/focus-sound-test.sh || status=1
adb shell pm clear com.sulvatech.sprintroom > /dev/null
./scripts/alarm-restart-test.sh || status=1
exit $status
