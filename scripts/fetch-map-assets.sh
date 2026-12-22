#!/bin/sh
# Fetches the fonts and icons the offline map needs, so labels show with no internet.
# From github.com/protomaps/basemaps-assets (fonts: SIL Open Font License; sprites: CC0).
set -e
A=vendor/offline/assets
BASE=https://raw.githubusercontent.com/protomaps/basemaps-assets/main
mkdir -p "$A/sprites/v4"
for font in "Noto Sans Regular" "Noto Sans Medium" "Noto Sans Italic"; do
  mkdir -p "$A/fonts/$font"
  for r in 0-255 256-511 512-767 768-1023 1024-1279 8192-8447; do
    enc=$(printf '%s' "$font" | sed 's/ /%20/g')
    curl -sfL "$BASE/fonts/$enc/$r.pbf" -o "$A/fonts/$font/$r.pbf" || echo "missing $font $r"
  done
done
for f in light dark; do
  for s in "" "@2x"; do
    curl -sfL "$BASE/sprites/v4/$f$s.json" -o "$A/sprites/v4/$f$s.json"
    curl -sfL "$BASE/sprites/v4/$f$s.png" -o "$A/sprites/v4/$f$s.png"
  done
done
du -sh "$A"
