# ready.sh : gets one of GitHub's computers ready for the tests (read by part.sh and plants.sh; H = .github/cloud)
sudo apt-get update -qq > /dev/null 2>&1; # all at once; if one name is not known on this system, one after the other, so that a missing typeface never costs the driver
sudo apt-get install -y -qq python3-websocket $(cat $H/fonts.txt) > /tmp/apt.txt 2>&1 || for p in python3-websocket $(cat $H/fonts.txt); do sudo apt-get install -y -qq $p > /tmp/apt.txt 2>&1 || echo "not here: $p"; done
python3 -c 'import websocket' 2>/dev/null || python3 -m pip install --quiet --break-system-packages websocket-client
google-chrome --version; nproc; free -m | sed -n 2p