#!/usr/bin/env bash
# Копируем только файлы, необходимые для сборки WebAssembly.
set -euo pipefail
if [[ $# != 1 || ! -e "$1" ]]; then
  echo "Запуск: scripts/build.sh <semester-planner.zip или папка проекта>" >&2
  exit 2
fi

root="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
python3 - "$1" "$work" "$root/scripts/source.sha256" <<'PYTHON'
import hashlib
from pathlib import Path
import sys
from zipfile import ZipFile

source, target, manifest = map(Path, sys.argv[1:])
archive = ZipFile(source) if source.is_file() else None
for record in manifest.read_text().splitlines():
    digest, name = record.split()
    content = archive.read('semester-planner/' + name) if archive else (source / name).read_bytes()
    if hashlib.sha256(content).hexdigest() != digest:
        sys.exit('Версия исходников отличается от ожидаемой в ' + name)
    output = target / name
    output.parent.mkdir(exist_ok=True, parents=True)
    output.write_bytes(content)
if archive:
    archive.close()
PYTHON

cd "$work"
em++ -std=c++20 -Oz -flto -fexceptions -lembind -Iinclude \
  src/calendar.cpp src/event.cpp src/planner.cpp src/file_storage.cpp \
  "$root/bridge/web.cpp" --embed-file examples/december.plan@/example.plan \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createPlanner \
  -sENVIRONMENT=web -sALLOW_MEMORY_GROWTH=1 -sEXPORTED_RUNTIME_METHODS=FS \
  --no-entry -o "$work/planner.mjs"
mkdir -p "$root/assets"
cp "$work/planner.mjs" "$work/planner.wasm" "$root/assets/"
chmod 644 "$root/assets/planner.wasm"
