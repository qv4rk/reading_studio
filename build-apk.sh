#!/data/data/com.termux/files/usr/bin/bash
set -euo pipefail
VER="3.1.0"; VCODE="310"
ROOT="$(cd "$(dirname "$0")" && pwd)"
ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
ANDROID_JAR="$ANDROID_HOME/platforms/android-35/android.jar"
D8="$ANDROID_HOME/cmdline-tools/latest/bin/d8"
SHERPA_VER="1.13.8"
GENIEX_VERSION="${GENIEX_VERSION:-0.8.0}"
cd "$ROOT"

mkdir -p build/classes build/dex build/apkroot/lib/arm64-v8a build/aars libs "$ROOT/cache"
# Reuse cached sherpa-onnx from v3.0.0 if present
if [ -d "$HOME/reading-room/cache/sherpa-$SHERPA_VER" ] && [ ! -d "$ROOT/cache/sherpa-$SHERPA_VER" ]; then
  cp -r "$HOME/reading-room/cache/sherpa-$SHERPA_VER" "$ROOT/cache/"
fi

/data/data/com.termux/files/home/aapt2-sandbox/aapt2-safe compile --dir res -o build/res.zip
cp "$HOME/reading-room/build/cp.txt" build/cp.txt 2>/dev/null || true
if [ ! -s build/cp.txt ] || [ ! -d "$HOME/reading-room/libs" ]; then
  echo "Run reading-room-setup_v3.0.0.sh dependencies once or copy ~/reading-room/libs here." >&2
fi
CP="$ANDROID_JAR:$(paste -sd: build/cp.txt)"
rm -rf src && mkdir -p src/com/feisttech/readingroom src/com/k2fsa
cp src.tpl/*.kt src/com/feisttech/readingroom/
rm -f src/com/feisttech/readingroom/LocalTtsDisabled.kt
[ -s "$ROOT/cache/sherpa-$SHERPA_VER/Tts.kt" ] && cp "$ROOT/cache/sherpa-$SHERPA_VER/Tts.kt" src/com/k2fsa/Tts.kt || rm -f src/com/feisttech/readingroom/LocalTts.kt

kotlinc -jvm-target 17 -nowarn -cp "$CP" -d build/classes $(find src -name '*.kt' | sort)
mapfile -t classes < <(find build/classes -name '*.class' -type f | sort)
mapfile -t jars < build/cp.txt
"$D8" --lib "$ANDROID_JAR" --min-api 27 --output build/dex "${classes[@]}" "${jars[@]}"

ASSET_ARGS=(-A assets)
for d in build/aars/*/assets; do [ -d "$d" ] && ASSET_ARGS+=(-A "$d"); done
/data/data/com.termux/files/home/aapt2-sandbox/aapt2-safe link -I "$ANDROID_JAR" "${ASSET_ARGS[@]}" --manifest AndroidManifest.xml \
  --min-sdk-version 27 --target-sdk-version 35 --version-code "$VCODE" --version-name "$VER" \
  -o build/base.apk build/res.zip
cp build/base.apk build/unsigned.apk
(cd build/dex && zip -q -D ../unsigned.apk *.dex)
[ -d "$HOME/reading-room/build/apkroot/lib" ] && cp -r "$HOME/reading-room/build/apkroot/lib" build/apkroot/
for so in libsherpa-onnx-jni.so libonnxruntime.so; do
  [ -s "$ROOT/cache/sherpa-$SHERPA_VER/$so" ] && cp "$ROOT/cache/sherpa-$SHERPA_VER/$so" build/apkroot/lib/arm64-v8a/
done
(cd build/apkroot && zip -q -r -D ../unsigned.apk lib)
SIGN_IN="build/unsigned.apk"
command -v zipalign >/dev/null && { zipalign -f -p 4 build/unsigned.apk build/aligned.apk; SIGN_IN="build/aligned.apk"; }

KS="$HOME/.feisttech-suite.keystore"; KSPW="123456"
APK="build/FeistTech-Reading-Room-v$VER.apk"
cp "$SIGN_IN" "$APK"
apksigner sign --ks "$KS" --ks-key-alias suite --ks-pass pass:"$KSPW" --key-pass pass:"$KSPW" "$APK"
apksigner verify "$APK"
cp "$APK" "/storage/emulated/0/Download/FeistTech-Reading-Room-v$VER.apk"
echo "Built: $APK (copied to Download/)"
