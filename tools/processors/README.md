# Processor and accelerator models

Open a URL below relative to the simulator. A demo starts automatically.
Omit `demo` to start paused, then use Step or Run. Reset clears the
live counters. Selecting a different input reruns the hardware without
reloading the app.

| Model | URL | What to inspect |
| --- | --- | --- |
| Berkeley BOOM | `?runner=boom&demo=pixels&variant=mixed` | 16 lit pixels out of 32, branch recoveries and commits. Try `alternating` and `grouped`. |
| IBM A2O | `?runner=a2o&demo=chains&variant=split` | Four independent multiply chains. Compare the span of the last four multiplies with `serial`. |
| OpenSPARC T2 | `?runner=sparc_t2&demo=strands&variant=all` | Eight strands on one core. Compare simultaneous picks in `same` and `split`. |
| OpenSPARC T1 | `?runner=sparc_t1&demo=barrier` | A real chip8 boot, 32 strands and a shared-cache readback. Live simulation takes time. |
| NVIDIA NVDLA | `?runner=nvdla&demo=mnist&variant=7` | Choose digits `0` through `9` or draw one. Inspect the hidden layers and the ten signed outputs. |
| NVDLA filters | `?runner=nvdla&demo=filters&variant=edges` | Inspect the signed result stored by the accelerator at any pixel. Compare `identity` and `sharpen`. |

Each example runs a Verilated Ruby export in a worker. The guest is part of
the WebAssembly module. The single-thread build works without cross-origin
isolation. The board drives reset and buses, exposes the probes in `pins.def`
and checks the workload before reporting completion. The hierarchy view
shows two levels of instances from the exported FIRRTL. Only sampled board
probes have live values.

On T1, pause and choose **Recorded run** for a quick look at the native
comparison. The slider shows 32 sets of milestones from the W-stage trace.
Switch back to **Live chip** to continue the worker at its original clock.

On NVDLA, **Draw** accepts pointer or keyboard input. **Classify** fits
the ink into a 20 × 20 box, centers it in a 28 × 28 grayscale image and
sends just those pixels to the worker. **Reset** keeps the drawing.
Selecting a sample or reloading the page discards it. Only the bundled
samples have shareable variant IDs.

The Verilated accelerator runs all five convolutions, including ReLU in
the first four. The board checks each layer before issuing the next one.
The display reads the feature maps and signed output bytes directly from
AXI memory. The largest score at `0x7000` through `0x7009` wins.
**Hardware verified** describes the 8,240 byte checks. The sample label
is compared with the prediction separately. See the
[training and validation notes](https://github.com/circtio/circt-workspace/tree/main/examples/nvdla#reproduce-the-model-and-accuracy)
to generate the optional vectors. From this repository, run
`bun test/scripts/check_mnist.ts VECTOR_DIR 0 12` for the first twelve
images, or omit both numbers for the complete 10,000-image test split.

In the filter demo, a coverage mask distinguishes unwritten cells from zeros. The sum
includes the products across all eight inputs before saturation. Use the
input and output selectors to see one kernel slice and its contribution.
The board checks all 512 output bytes.

## Rebuild one downloaded model

Use **Model source** in the display header, or take
`assets/processors/<id>/source.tar.gz` from this repository. The source
archive includes the RTL, board, guest inputs, editable Ruby design,
licenses, notices and build tool. From an empty directory, with Python
3.10+, Verilator 5.048 and Emscripten 3.1.69 on `PATH`, run

```sh
tar -xzf /path/to/source.tar.gz
cd processor
sha256sum -c SHA256SUMS
python3 -B rebuild.py ../output -j 2
```

The result is a matched pair of `<id>_verilator.wasm` and `ports.json`.
Allow several GB of RAM and disk for the larger designs. `-j` sets the
number of parallel compiler jobs. The optional `--clang clang++-19` uses
the SDK's own Clang for those jobs. Use it only when that binary is the
exact compiler behind `em++`.

To change the small CPU guests, edit `guest/*.s` and add `--assemble`.
This replaces the binaries under `guest/`. It requires LLVM 19 with the
RISC-V, PowerPC and SPARC targets. `LLVM_MC` and `LLVM_OBJCOPY` override
`llvm-mc-19` and `llvm-objcopy-19`. T1 uses Sun's diagnostic toolchain
and its own cache loader. NVDLA uses `guest/mnist.hpp` for the CNN,
`guest/mnist/` for the learned weights, shifts and examples,
`guest/layer.hpp` for register programming and the single-layer filters,
and `guest/accelerator.hpp` for CSB and AXI. Edit these inputs and rebuild
directly. Model training is optional.

## Refresh a checked-in model

Run the following from a configured
[circt-workspace](https://github.com/circtio/circt-workspace) checkout.
Use the matching version of circt-web at `web`. Install the workspace Ruby
and CIRCT dependencies and the tools above. Staging needs the reference
submodule for BOOM’s provenance and the OpenSPARC notices and diagnostic.
For T1, set `CIRCT_T1_TOOLS` and follow
the [diagnostic setup](https://github.com/circtio/circt-workspace/tree/main/examples/sparc_t1)
first.

Choose `boom`, `a2o`, `sparc_t2`, `sparc_t1` or `nvdla`. Run in Bash.

```bash
set -eu
board=nvdla
work=$(mktemp -d)
cli="examples/$board/bin/${board//_/-}"
case "$board" in
  boom|sparc_t1|sparc_t2)
    git submodule update --init --depth 1 -- "examples/$board/reference" ;;
esac
if [[ "$board" == sparc_t1 ]]; then
  bundle exec "$cli" export --out "$work/rtl"
  bundle exec ruby web/tools/processors/chip8.rb "$PWD" "$work/chip8"
else
  bundle exec "$cli" export --system --out "$work/rtl"
fi
python3 -B web/tools/processors/stage.py "$board" "$work/source" \
  --workspace "$PWD" --export "$work/rtl" --chip8 "$work/chip8"
python3 -B "$work/source/rebuild.py" "$work/compiled" -j 2
python3 -B web/tools/processors/package.py "$work/source" "$work/compiled"
bundle exec ruby web/tools/processors/verify.rb --fresh "$PWD" "$board"
```

Stage into a new directory each time. A fresh export writes
`provenance.json` next to the FIRRTL and SystemVerilog. Staging checks
the `circt.construction.v2` Ruby frontend record and both RTL hashes,
then assembles the small guests and records the inputs. Packaging
verifies the manifest, writes a source
archive with fixed timestamps, installs the binary and updates the app's
asset hashes. If a shared build input changes, refresh every affected
model. Keep `assets/pkg`, `assets/processors` and
`app/components/processors/models.ts` together.

To verify T1's recording, run the workspace comparison with
`--diagnostic tso_fs8cvs:chip8`. Pass the resulting `raised/retire.tsv`
to `python3 -B web/tools/processors/record.py` and compare its standard
output with `web/app/components/processors/chip8.ts`. The script checks
the exact trace digest before extracting milestones.

## Check the release

From the workspace run `bundle exec rake web:check`. In `web/` run

```sh
python3 -B -m unittest discover -s tools/processors/test
bun run typecheck
bun run test:short
bun run build:prod
bun run verify:bundle
RHDL_REQUIRE_CHROMIUM=1 RHDL_TEST_DIST_ONLY=1 bun test test/integration/processors.test.ts
```

The regular tests check T1's boot inputs, step, pause, reset and recording.
For a full live run, add `CIRCT_WEB_CHIP8_FULL=1` to the Chromium command.
It should reach 32 good traps, perform 128 stores and verify the barrier
and 128 result bytes after 27,168 monitored clocks.
