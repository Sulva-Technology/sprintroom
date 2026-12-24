#!/usr/bin/env bash
# Everything that needs a running Android emulator. Runs both parts even if the
# first fails, so one run shows every problem.
set -uo pipefail
cd "$(dirname "$0")/.."
status=0
(cd android && ./gradlew :sprint-alarm:connectedDebugAndroidTest -PreactNativeArchitectures=x86_64) || status=1
adb install -r android/app/build/outputs/apk/release/app-release.apk && ./scripts/alarm-restart-test.sh || status=1
exit $status
