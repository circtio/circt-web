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
