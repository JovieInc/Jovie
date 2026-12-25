#!/usr/bin/env bash
# Throwaway capture lane for JOV-17949. Never merge this branch.
set -uo pipefail
OUT=/tmp/login-out
mkdir -p "$OUT/shots" /tmp/login-shots
DD=.build/ios-ci
BASE=(-project apps/ios/Jovie.xcodeproj -scheme Jovie -derivedDataPath "$DD" -parallel-testing-enabled NO CODE_SIGNING_ALLOWED=NO)
make_device() {
  local name="$1"; shift
  for type in "$@"; do
    xcrun simctl create "$name" "com.apple.CoreSimulator.SimDeviceType.$type" 2>/dev/null && return 0
  done
}
PHONE="$(make_device Login844 iPhone-17e iPhone-16e iPhone-15 iPhone-14)"
SMALL="$(make_device LoginSmall iPhone-SE-3rd-generation iPhone-13-mini)"
echo "phone=$PHONE small=$SMALL"; xcrun simctl list devices available
for id in $PHONE $SMALL; do xcrun simctl boot "$id" || true; xcrun simctl ui "$id" appearance dark || true; done
TESTS=(-only-testing:JovieUITests/LoginUITests/testLoginRestingScreenOffersEveryMethod
  -only-testing:JovieUITests/LoginUITests/testLoginEmailStepRisesAsOnePieceAndBackReturns
  -only-testing:JovieUITests/LoginUITests/testLoginStatusStatesNeverMoveTheRows
  -only-testing:JovieUITests/LoginUITests/testLoginLargestTextKeepsEveryControlReachable)
status=0
run() {
  local name="$1" id="$2"; shift 2
  xcodebuild test "${BASE[@]}" -destination "id=$id" -resultBundlePath "/tmp/$name.xcresult" "$@" 2>&1 | tee "$OUT/$name.log" | grep -E "error:|warning: .*(Login|GoogleMark)|Test Case|\*\* "
  [[ "${PIPESTATUS[0]}" == 0 ]] || status=1
  xcrun xcresulttool export attachments --path "/tmp/$name.xcresult" --output-path "$OUT/shots/$name" || true
}
run phone "$PHONE" "${TESTS[@]}"
xcrun simctl io "$PHONE" recordVideo --codec h264 --force "$OUT/shots/motion.mp4" & rec=$!
run motion "$PHONE" "${TESTS[1]}"
kill -INT "$rec"; wait "$rec" || true
[[ -z "$SMALL" ]] || run small "$SMALL" "${TESTS[@]:0:2}"
cp "$OUT/shots/motion.mp4" /tmp/login-shots/motion.mp4.png
python3 - <<'PY'
import json, pathlib, shutil
for manifest in pathlib.Path("/tmp/login-out/shots").glob("*/manifest.json"):
    for group in json.loads(manifest.read_text()):
        for item in group["attachments"]:
            name = item.get("suggestedHumanReadableName", "")
            if name.startswith("iOS "):
                shutil.copy(manifest.parent / item["exportedFileName"],
                            f"/tmp/login-shots/{manifest.parent.name}-{name[4:].split('_')[0]}.png")
PY
ls -la /tmp/login-shots
echo "login tests status=$status"
exit 0
