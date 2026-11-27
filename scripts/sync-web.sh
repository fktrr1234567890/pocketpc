#!/usr/bin/env bash
# 把 web/ 同步进 Android 的 assets/www（Gradle 构建也会自动执行一次）
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
dest="$root/android/app/src/main/assets/www"

rm -rf "$dest"
mkdir -p "$dest"
cp -R "$root/web/." "$dest/"

echo "synced: web/ -> android/app/src/main/assets/www"
