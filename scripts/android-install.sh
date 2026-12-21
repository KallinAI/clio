#!/usr/bin/env bash
# Builds the Android app and installs it on the phone or emulator adb is connected to.
#   scripts/android-install.sh            build the real app, then install it
#   scripts/android-install.sh --build    build only
#   scripts/android-install.sh --e2e      build and install the test version for the emulator.
#                                         It talks to the test stack (scripts/e2e/stack.sh) over
#                                         plain HTTP and is never the one to put on a real phone.
# The real app reads the server address from apps/mobile/.env.production.local.
# Results land in apps/mobile/build/: log-my-life.apk and log-my-life-e2e.apk.
# Phone setup: Developer options > Wireless debugging, then `adb pair` and `adb connect`.
set -euo pipefail
cd "$(dirname "$0")/../apps/mobile"

install=1; e2e=0
for arg in "$@"; do
  case "$arg" in
    --build) install=0 ;;
    --e2e) e2e=1 ;;
    *) echo "Unknown option: $arg"; exit 2 ;;
  esac
done

export JAVA_HOME="${JAVA_HOME:-$(/usr/libexec/java_home -v 17 2>/dev/null || echo /opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home)}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export NODE_ENV=production
ADB="$ANDROID_HOME/platform-tools/adb"

if [ "$e2e" = 1 ]; then
  export LML_ALLOW_HTTP=1
  # 10.0.2.2 is how the emulator reaches this computer.
  export EXPO_PUBLIC_API_URL="${LML_E2E_URL:-http://10.0.2.2:8791}"
  out=build/log-my-life-e2e.apk
else
  unset LML_ALLOW_HTTP EXPO_PUBLIC_API_URL
  [ -f .env.production.local ] || { echo "Create apps/mobile/.env.production.local first (see .env.example)."; exit 1; }
  out=build/log-my-life.apk
fi

# Regenerate the Android project so changes in app.json and app.config.ts take effect.
npx expo prebuild --platform android --no-install > /dev/null
# Phones are arm64; building only that keeps the build short.
(cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a --console=plain -q)
mkdir -p build
cp android/app/build/outputs/apk/release/app-release.apk "$out"
ls -lh "$out"

[ "$install" = 1 ] || exit 0
"$ADB" devices | grep -qw device || { echo "No phone or emulator connected to adb. The app file is at apps/mobile/$out"; exit 1; }
if [ "$e2e" = 1 ] && ! "$ADB" devices | grep -q "^emulator-"; then
  echo "The test version is for the emulator only. Start one first."; exit 1
fi
"$ADB" install -r "$out"
