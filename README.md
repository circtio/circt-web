# CIRCT web simulator

This Bun project provides the browser application, simulation workers,
checks for packaged assets and production bundle. It consumes the
[visualizer](https://github.com/circtio/circt-visualizer) from a sibling checkout.

## Test the web UI independently

Install [Bun](https://bun.sh/) and check out both repositories under the
same parent directory.

```sh
git clone https://github.com/circtio/circt-visualizer.git
git clone https://github.com/circtio/circt-web.git
cd circt-web
bun install --frozen-lockfile
bun run typecheck
bun run test:short
bun run build:prod
```

These commands exercise the browser code, check the shipped simulator
binaries in unit tests and bundle the app and workers. Repeat the frozen
install after editing the visualizer. Loading the board presets also
requires the generated hardware plans, source bundles and software assets.

## Build and run the complete simulator

The [workspace](https://github.com/circtio/circt-workspace) pins the compiler,
hardware examples and web projects as submodules. Follow its setup
instructions and the [web simulator guide](https://github.com/circtio/circt-docs/blob/main/docs/web_simulator.md)
for the pinned CIRCT tools. Run these commands from the workspace root.

```sh
bundle exec rake web:check
(cd packages/circt-web && bun run verify:bundle)
bundle exec rake web:start
```

The `web:check` task checks the committed binaries against newly compiled
designs, generates fixtures and builds `packages/circt-web/dist/`. The
bundle verifier checks the entry point, workers, default inputs, execution
plans, checkpoints and WASM. To package the Ruby terminal for the
[desktop app](https://github.com/circtio/circt-desktop), activate Emscripten
and run `bundle exec rake web:mruby web:check` before `bun run verify:bundle --desktop`
in the web directory.

Use `bun run test:med` here for Chromium coverage with available fixtures.
`bun run test:full` requires all optional fixtures in both the source and
production bundle. See the [test levels](https://github.com/circtio/circt-docs/blob/main/docs/web_simulator.md#run-tests)
for the required browser install and asset generation.

Tools that read board software or write documentation look for the
workspace two levels above this package. Set `CIRCT_WORKSPACE_ROOT` to
the workspace's absolute path to run them from another checkout. The
`desktop/` link points to the optional `../circt-desktop` sibling.

## Embeddable widgets

Try a [running circuit](https://circt.io/#examples) or use the **Embed**
button on any example. Load the module once per page and add a widget
where you want it. Each instance has its own simulation worker.

```html
<script type="module" src="https://circt.io/embed/v1/embed.js"></script>
<circt-widget demo="counter" id="counter"></circt-widget>
<p>Take <button id="step">one step</button>. The count is <output id="count">…</output>.</p>
<script type="module">
  await customElements.whenDefined('circt-widget');
  const counter = document.querySelector('#counter');
  counter.addEventListener('sample', ({ detail }) => {
    document.querySelector('#count').textContent = detail.pins.count;
  });
  document.querySelector('#step').onclick = () => counter.action('step');
</script>
```

A host that only accepts an iframe can use a fixed height and omit the
module. The **iframe** option in each widget provides a suggested height.

```html
<iframe title="Full adder simulator" loading="lazy" width="100%" height="530"
  style="border:0" allow="clipboard-write"
  src="https://circt.io/embed/v1/index.html?demo=adder"></iframe>
```

### Drive a widget from your page

The custom element handles sizing and sends commands to its own iframe.
Listen for `ready` on that element after the first load and `sample` for
new values. Each sample includes numeric `detail.pins`, `detail.ticks` and
a boolean `detail.running`. Gates also include `detail.gate`. Read the
pins after the worker responds. A command returns before the circuit has
advanced. Commands sent before startup queue the latest 32 requests.

Use `widget.action('step')`, `'run'`, `'pause'` or `'reset'` on clocked
designs. Use `widget.control(name, value)` to drive an input. For example,
`widget.control('lhs', 253)` changes the first byte of the CPU8 program.

| Demo | What to try | Example sampled pins |
| --- | --- | --- |
| `adder` | Set `a`, `b` and `cin` to 0 or 1. Pick a gate to probe it. | `sum`, `cout`, `propagate_bit` |
| `gates` | Change `a`, `b` or `gate` (and, or, xor, not, nand, nor). | `and_out`, `xor_out`, `not_out` |
| `counter` | Step one rising edge or reset to zero. | `count` |
| `cpu` | Set `lhs` and `rhs` to bytes. Step one instruction. | `pc_out`, `acc_out`, `result` |
| `mos6502` | Set `pointer` to 254 or 255. Change any of `m12fe`, `m12ff`, `m1200` and `m1300` and `seek` to replay a bus read. | `addr`, `data`, `pc` |
| `apple2` | Set `address` (0x400–0x7ff) or `byte` (0xa0–0xdf). Step to the next store. | `addr`, `byte`, `we` |
| `riscv` | Set `example` to 0 or 1 for a complete signed or unsigned run, or set `bit13` and `seek` to a clock edge. | `debug_pc`, `taken`, `uartByte` |
| `gameboy` | Set `scene` to title, menu or level1. Use `tap` with a button name. Step one LCD frame. | `frame`, `pc`, `buttons` |

Widgets load lazily. Use `loading="eager"` for a widget at the top of a
page. Explicit input and step commands work offscreen, while automatic
clocks pause there. Keyboard input belongs to the focused handheld.
Removing a widget releases its worker. Changing `demo` starts a fresh one.

### Build and test the embed directory

With the two sibling checkouts from the independent build above,
`bun run build:widgets` creates `dist/embed/v1/` for the seven designs
that need no cartridge media. Serve the entire directory over HTTPS or
localhost, preserving all relative paths. A separate origin needs CORS
for the module and permission to load the publisher in a frame. Restrict
frame and script sources in your page policy to publishers you trust.
The frame checks message source and origin. The worker verifies model and
binary digests before running. Each build uses local Wasm and compiled
designs, so readers need neither Ruby nor compiler tools.

For the complete build, start from the pinned workspace root. Use only
media you are entitled to run and distribute. The optional `--roms`
directory must contain the matching cartridge and boot firmware for
the bundled checkpoints.

```sh
bundle exec rake web:check
bundle exec ruby web/tools/compile_widgets.rb --check
cd packages/circt-web
bun run verify:bundle
bun run build:widgets --roms ../../examples/gameboy/software/roms
bunx playwright install chromium --only-shell
bun run test:widgets
```

The small designs in [widgets/rtl](widgets/rtl) compile through CIRCT.
CPU8, MOS 6502, RISC-V and Game Boy use the generated models from the
full simulator. Apple II uses the packaged Verilator runner. After changing a
design, regenerate the full simulator fixtures and run
`bundle exec ruby web/tools/compile_widgets.rb` from the workspace to
refresh the checked-in models. Run the check again before committing.
The [interactive articles](https://circt.io/blog/)
show how to connect controls, figures and text to live results.
