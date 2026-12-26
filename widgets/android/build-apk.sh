#!/usr/bin/env bash
set -euo pipefail
# Android SDK Platform 35 and Build Tools 35.0.0, no third-party dependencies.
# Pass a persistent PKCS12 signing key. Never copy that key into the project.
root=$(cd "$(dirname -- "$0")" && pwd)
: "${ANDROID_SDK_ROOT:?Point to the Android SDK}"
: "${WIDGET_KEYSTORE:?Set the path to the local PKCS12 keystore}"
: "${WIDGET_KS_PASS:?Supply keystore password privately in the environment}"
platform=${ANDROID_PLATFORM:-$ANDROID_SDK_ROOT/platforms/android-35/android.jar}
tools=${ANDROID_BUILD_TOOLS:-$ANDROID_SDK_ROOT/build-tools/35.0.0}
output=${1:-"$root/../../public/widget/lich-hoc-widget-android.apk"}
mkdir -p "$(dirname -- "$output")"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
mkdir -p "$work/r" "$work/classes" "$work/dex"
"$tools/aapt2" compile --dir "$root/src/res" -o "$work/compiled.zip"
"$tools/aapt2" link -I "$platform" --manifest "$root/src/AndroidManifest.xml" --java "$work/r" -o "$work/empty.apk" "$work/compiled.zip"
mapfile -t code < <(find "$root/src/java" "$work/r" -name '*.java' -type f | sort)
javac --release 8 -encoding UTF-8 -classpath "$platform" -d "$work/classes" "${code[@]}"
jar cf "$work/java.jar" -C "$work/classes" .
"$tools/d8" --release --min-api 26 --lib "$platform" --output "$work/dex" "$work/java.jar"
python3 - "$work" <<'PY'
from pathlib import Path
from zipfile import ZipFile,ZIP_DEFLATED
import sys
p=Path(sys.argv[1]); source=p/'empty.apk'; target=p/'full.apk'
with ZipFile(source) as inp, ZipFile(target,'w') as out:
 for info in inp.infolist(): out.writestr(info,inp.read(info))
 out.write(p/'dex'/'classes.dex','classes.dex',ZIP_DEFLATED)
PY
"$tools/zipalign" -f -P 16 4 "$work/full.apk" "$work/aligned.apk"
"$tools/apksigner" sign --ks "$WIDGET_KEYSTORE" --ks-key-alias lichhoc-widget --ks-pass env:WIDGET_KS_PASS --out "$output" "$work/aligned.apk"
"$tools/apksigner" verify --verbose --print-certs "$output"
"$tools/zipalign" -c -P 16 4 "$output"
rm -f -- "$output.idsig"
