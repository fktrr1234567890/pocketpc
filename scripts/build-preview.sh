#!/usr/bin/env bash
# 把 web/ 打包成一个自包含 HTML（方便发链接、离线打开、丢进任何静态托管）
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
out="$root/build/pocketpc-preview.html"
mkdir -p "$root/build"

python3 - "$root" "$out" <<'PY'
import sys, pathlib, re

root = pathlib.Path(sys.argv[1])
out = pathlib.Path(sys.argv[2])
html = (root / "web/index.html").read_text(encoding="utf-8")

css = (root / "web/css/app.css").read_text(encoding="utf-8")
js_files = ["js/pe.js", "js/store.js", "js/app.js"]
js = "\n".join((root / "web" / f).read_text(encoding="utf-8") for f in js_files)

html = re.sub(r'<link rel="manifest"[^>]*>\s*', '', html)
html = re.sub(r'<link rel="stylesheet" href="css/app.css"\s*/?>', "<style>\n" + css + "\n</style>", html)
html = re.sub(r'<script src="js/[^"]+"\s*></script>\s*', '', html)
html = html.replace("</body>", "<script>\n" + js + "\n</script>\n</body>")

out.write_text(html, encoding="utf-8")
print(f"built: {out} ({out.stat().st_size // 1024} KB)")
PY
