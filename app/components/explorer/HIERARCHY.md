# Hardware hierarchy

Open **Hierarchy** to explore the loaded hardware as nested blocks. Select a block to see its children. Use the path to return to a parent, or **Board** to return to the top. The search button finds instance names, paths, module names and signals across the whole model. Large groups have previous and next buttons.

For example, in the full AO486 system, open **AO486 CPU → Pipeline → Execute → Shift**. The CPU diagram also lets you jump straight to Shift. In the dual-core W1 system, search for `sparc_1.exu.irf.bw_r_irf_core.register00.mux4_1` to inspect a multiplexer inside the second core’s integer register file.

The **System** tab uses the same diagram when you select a device in its board view. Going up from the first device returns to that board. **Clear selection** beside the board caption removes the device focus. A host-backed device such as external DDR memory opens the actual interface pins.

Use the expand button on **Diagram** to carry the selected block or pin into **Hierarchy**. The schematic button follows the selection to its wiring. Both actions keep the display pinned when it was visible in **System**. Use the inset’s **System** button to return to the board, or dismiss the inset to give the explorer more room. Switching tabs directly keeps the previous schematic view.

## Signals and source

The pulse button shows the selected block’s signals. For a large block, use **Filter signals** or the page arrows to narrow the list. Clearing the filter returns to the page containing the selected pin. A value appears only for a sampled signal. An em dash means that the simulator has no value for that pin. Select a pin and open **Source** to jump to its assignment or first declaration. **Show in schematic** opens the wiring view for the current selection.

The source reader opens beside the blocks. Use **Definition** for the module declaration and **Instance** for the site in its parent. The line field uses one-based file numbers. Selecting another language keeps the same signal in focus when possible.

The reader offers only files associated with the selected hardware. For the raised AO486 and W1 cores it opens generated SystemVerilog first, with the Ruby implementation and original reference files available where they exist. Other machines may include Ruby and generated Verilog in their source bundle. External interfaces and generated signal groups have no source action.

## Implementation and checks

Both views use the same component model and selection. The hierarchy carries no separate wiring graph. Source archives load on demand when the explorer opens. The index shares file text across repeated instances, keeps module boundaries within multi-module files, and stays out of simulator snapshots.

From the package directory run the model tests with the following command.

```sh
bun test test/components/explorer/lib/hierarchy*.test.ts
```

After building the web app, run the browser checks for live counters, compact navigation, the W1 register file, source links and small screens.

```sh
bun test test/integration/hierarchy.test.ts
```
