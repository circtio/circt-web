#!/usr/bin/env bash
# Standalone build of the W1 model exported from Ruby. No Ruby, firmware or checkout needed.
set -euo pipefail
export LC_ALL=C
output=${1:?Specify an output directory}
mkdir -p "$output"
output=$(cd "$output" && pwd)
cd "$(dirname "$0")"
expected=$(<verilator.version)
version=$(verilator --version)
if [[ "$version" != "Verilator $expected "* ]]; then
  echo "W1 requires Verilator $expected, found $version" >&2
  exit 1
fi
VERILATOR_ROOT=$(verilator --getenv VERILATOR_ROOT)
export VERILATOR_ROOT
if ! grep -Fq "#define VERILATOR_VERSION \"$expected " "$VERILATOR_ROOT/include/verilated_config.h"; then
  echo "Expected Verilator $expected headers in $VERILATOR_ROOT/include" >&2
  exit 1
fi
obj=$(mktemp -d "$output/objects.XXXXXX")
trap 'rm -rf -- "$obj"' EXIT
verilator --cc --top-module s1_top --prefix Vs1_top --x-assign 0 --x-initial 0 \
  --noassert -O3 --output-split 24000 --output-split-cfuncs 1024 --Mdir "$obj" \
  pins.vlt -f files.f
export obj
compile_unit() {
  local name
  name=$(basename "$1" .cpp)
  em++ -include cstdint -std=c++17 -I"$obj" -I"$VERILATOR_ROOT/include" -I"$VERILATOR_ROOT/include/vltstd" \
    -ffile-prefix-map="$VERILATOR_ROOT"=verilator -ffile-prefix-map="$obj"=obj \
    -ffile-prefix-map="$PWD"=source -frtti -DVL_IGNORE_UNKNOWN_ARCH -fno-stack-protector \
    -O2 -c "$1" -o "$obj/$name.o"
}
export -f compile_unit
printf '%s\0' adapter.cpp compat.cpp "$VERILATOR_ROOT/include/verilated.cpp" \
  "$VERILATOR_ROOT/include/verilated_threads.cpp" "$obj"/Vs1_top*.cpp |
  xargs -0 -P "${JOBS:-3}" -n 1 bash -ec 'compile_unit "$1"' compile

exports=(sim_wasm_alloc sim_wasm_dealloc sim_create sim_destroy sim_free_error
  sim_get_caps sim_signal sim_exec sim_trace sim_blob runner_get_caps runner_probe
  runner_mem runner_control runner_run sparc64_load sparc64_run)
em++ -O2 --no-entry -Wl,--export-memory -sASSERTIONS=0 -sWASM_BIGINT \
  -sSTACK_SIZE=1048576 -sINITIAL_MEMORY=16777216 -sALLOW_MEMORY_GROWTH=1 \
  "${exports[@]/#/-Wl,--export=}" "$obj"/*.o -o "$output/sparc64_verilator.wasm"
