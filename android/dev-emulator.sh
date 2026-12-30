#!/usr/bin/env bash
# Build the app, start the emulator (on the Mac's GPU) if needed, install and launch.
# Usage: ./dev-emulator.sh        In the app, use server address http://10.0.2.2:8080
set -euo pipefail
cd "$(dirname "$0")"
SDK="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
AVD="${AVD:-OpenPTT_Pixel}"
ADB="$SDK/platform-tools/adb"
[[ -z "${JAVA_HOME:-}" ]] && JAVA_HOME=$(ls -d "$HOME"/.openptt-devtools/jdk-17*/Contents/Home 2>/dev/null | head -1) && export JAVA_HOME

./gradlew -q assembleDebug
if ! "$ADB" get-state >/dev/null 2>&1; then
  echo "Starting emulator $AVD…"
  nohup "$SDK/emulator/emulator" -avd "$AVD" -gpu host -no-boot-anim >/dev/null 2>&1 &
  "$ADB" wait-for-device
  until [[ "$("$ADB" shell getprop sys.boot_completed | tr -d '\r')" == "1" ]]; do sleep 2; done
fi
"$ADB" install -r -g app/build/outputs/apk/debug/app-debug.apk >/dev/null
"$ADB" shell am start -n com.openptt.app/.MainActivity >/dev/null
echo "OpenPTT running on the emulator."
