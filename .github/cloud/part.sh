#!/bin/bash
# part.sh <width> <part> <of> : one slice of the suite on one of GitHub's computers, its reds asked again alone, the result as a note of the run (say.py)
set -u; W=$1 K=$2 N=$3; T0=$(date +%s); H=.github/cloud
. $H/ready.sh
sh tools/serve.sh 8777 . & S=$!
for i in $(seq 60); do curl -s -o /dev/null http://localhost:8777/tests/run.html && break; sleep .25; done
sed -i '/window.__fmSlow = (window.__fmSlow/s/\.slice(0, 8)//' tests/tests.js   # on this machine only: the time of every test is kept, not of the eight slowest, so that the next run is cut by time (say.py, pace)
U=$(python3 -B $H/slices.py tests/tests.js "$N" "$K") || { echo "::error title=slice::$U"; exit 1; }
echo "$U" | cut -c1-300; T1=$(date +%s)
timeout 6000 python3 -B tests/_cdp.py --url "$U" --width "$W" --timeout 5700 --names > out.json; RC=$?
T2=$(date +%s); python3 -B $H/slices.py --reds out.json > alone.txt; : > alone.json
if [ -s alone.txt ]; then timeout 1500 python3 -B tests/_cdp.py --url "$(cat alone.txt)" --width "$W" --timeout 1400 --names > alone.json; fi
python3 -B $H/say.py "$W" "$K" "$N" "$RC" $((T1-T0)) $((T2-T1)); kill $S; exit 0