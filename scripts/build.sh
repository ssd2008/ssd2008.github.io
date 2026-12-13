#!/usr/bin/env bash
# Сборка из исходного дистрибутива. Рабочий каталог планировщика не нужен.
set -euo pipefail
if [[ $# != 1 || ! -f "$1" ]]; then
  echo "Запуск: scripts/build.sh /путь/к/semester-planner.zip" >&2
  exit 2
fi

root="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
python3 - "$1" "$work" <<'PY'
import hashlib, pathlib, sys, zipfile
archive = pathlib.Path(sys.argv[1])
digest = hashlib.sha256(archive.read_bytes()).hexdigest()
if digest != '04ff35fb3e261cb6fbd6db44ee26ed27f9fcfaaa4b3e429e24d93c6805ea35c2':
    sys.exit('Нужен архив semester-planner.zip из версии d94649e.')
with zipfile.ZipFile(archive) as z:
    z.extractall(sys.argv[2])
PY

cd "$work/semester-planner"
em++ -std=c++20 -Oz -flto -fexceptions -lembind -Iinclude \
  src/calendar.cpp src/event.cpp src/planner.cpp src/file_storage.cpp \
  "$root/bridge/web.cpp" --embed-file examples/december.plan@/example.plan \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createPlanner \
  -sENVIRONMENT=web -sALLOW_MEMORY_GROWTH=1 -sEXPORTED_RUNTIME_METHODS=FS \
  --no-entry -o "$work/planner.mjs"
mkdir -p "$root/assets"
cp "$work/planner.mjs" "$work/planner.wasm" "$root/assets/"
chmod 644 "$root/assets/planner.wasm"
