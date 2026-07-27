#!/usr/bin/env bash
set -euo pipefail

project_dir="$(cd "$(dirname "$0")/.." && pwd)"
output="$project_dir/dist/fresh-reload-1.0.0.zip"

rm -f "$output"
cd "$project_dir"
zip -qr "$output" manifest.json assets src
echo "$output"
