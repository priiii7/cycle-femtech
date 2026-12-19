#!/usr/bin/env bash
# Records the scripted walkthrough and joins the patient and doctor clips into demo.mp4.
#   bash demo/make-demo.sh        (from apps/web; needs Postgres, ffmpeg and Playwright's Chromium)
set -euo pipefail
cd "$(dirname "$0")/.."

rm -rf demo/raw
DEMO=1 npx playwright test demo --reporter=line

patient=$(ls demo/raw/patient/*.webm | head -1)
doctor=$(ls demo/raw/doctor/*.webm | head -1)
pause=$(node -p "require('./demo/raw/marks.json').patientPause")
resume=$(node -p "require('./demo/raw/marks.json').patientResume")

# Patient up to creating the link, the doctor's view, then the patient again (idle time cut out).
enc=(-c:v libx264 -preset veryfast -crf 23 -pix_fmt yuv420p -r 30 -an)
ffmpeg -y -loglevel error -i "$patient" -to "$pause" "${enc[@]}" demo/raw/a.mp4
ffmpeg -y -loglevel error -i "$doctor" "${enc[@]}" demo/raw/b.mp4
ffmpeg -y -loglevel error -ss "$resume" -i "$patient" "${enc[@]}" demo/raw/c.mp4
printf "file 'a.mp4'\nfile 'b.mp4'\nfile 'c.mp4'\n" > demo/raw/list.txt
ffmpeg -y -loglevel error -f concat -safe 0 -i demo/raw/list.txt -c copy demo/demo.mp4
echo "wrote demo/demo.mp4 ($(du -h demo/demo.mp4 | cut -f1))"
