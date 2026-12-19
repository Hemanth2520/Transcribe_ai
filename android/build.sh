#!/bin/bash
set -eu
BT=${BT:-$ANDROID_HOME/build-tools/35.0.1}
JAR=${JAR:-$ANDROID_HOME/platforms/android-35/android.jar}
mkdir -p work/classes work/dex
if [ -n "${ECJ:-}" ];then
 java -jar "$ECJ" -8 -bootclasspath "$JAR:$BT/core-lambda-stubs.jar" -d work/classes android/src/dev/callscribe/sync/*.java
else
 javac -source 8 -target 8 -bootclasspath "$JAR:$BT/core-lambda-stubs.jar" -d work/classes android/src/dev/callscribe/sync/*.java
fi
"$BT/d8" --lib "$JAR" --min-api 26 --output work/dex work/classes/dev/callscribe/sync/*.class
"$BT/aapt2" link --manifest android/AndroidManifest.xml -I "$JAR" -o work/base.apk
zip -jq work/base.apk work/dex/classes.dex
"$BT/zipalign" -f 4 work/base.apk work/aligned.apk
if [ ! -f work/debug.jks ]; then
 keytool -genkeypair -keystore work/debug.jks -storepass android -alias debug -keyalg RSA -keysize 2048 -validity 3650 -dname "CN=CallScribe Test"
fi
"$BT/apksigner" sign --ks work/debug.jks --ks-pass pass:android --out public/CallScribe.apk work/aligned.apk
"$BT/apksigner" verify --verbose public/CallScribe.apk
