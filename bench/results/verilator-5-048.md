# Verilator 5.048 in Chromium

The largest gains were on SPARC64 and Apple II. Both RISC-V workloads
lost about 4% of their throughput. Game Boy was effectively unchanged.
The two DOS runners reached the same guest milestones sooner in both runs.

## Work per second

Median simulated clocks per elapsed second with no display or frame pacing.
Each row uses four paired trials after one warmup batch. The harness alternates
the execution order and compares the program counter, exposed pins and
available output after each batch. For W1 each trial starts from reset and
runs the same two-core triangle on both modules. The other trials continue
from the preceding state. Game Boy starts from the matching level 1 save.

| Guest | Clocks per trial | 5.032 | 5.048 | Change |
| --- | ---: | ---: | ---: | ---: |
| SPARC64 W1, triangle | 94,039 | 12,830 | 16,981 | +32.4% |
| Apple II | 120,000 | 154,646 | 193,393 | +25.1% |
| RISC-V, xv6 | 1,200,000 | 92,301 | 88,351 | -4.3% |
| RISC-V, Linux | 120,000 | 107,751 | 103,661 | -3.8% |
| Game Boy, 36 frames | 2,528,064 | 2,825,550 | 2,834,387 | +0.3% |

All four RISC-V pairs slowed down for both workloads. In a separate run
with more contention the changes were +21.8%, +4.9%, -6.7%, -1.9%, -9.1%
in table order. In particular, the Game Boy result varied with machine load.
These are measurements of two packaged releases, including the necessary
build and adapter changes. They do not isolate the cost of the compiler.

## DOS cold boots

Each pair starts from power on with the same disk, ROMs, RTC input and
automatic startup key. Times are cumulative seconds of machine execution.
The first pair checked the echoed text. The second required a separate
output line containing only `CIRCT`. Both pairs had identical screen hashes,
pin hashes, clock counts and program counters at the three checkpoints.

| Runner and checkpoint | Clocks | 5.032, run 1 | 5.048, run 1 | 5.032, run 2 | 5.048, run 2 |
| --- | ---: | ---: | ---: | ---: | ---: |
| CPU only, prompt | 7,360,000 | 96.2 | 83.2 | 150.1 | 125.7 |
| CPU only, VER | 7,970,000 | 104.2 | 89.9 | 160.7 | 135.2 |
| CPU only, ECHO | 8,550,000 | 111.7 | 96.5 | 171.3 | 144.3 |
| Full board, prompt | 18,750,000 | 298.3 | 275.8 | 357.9 | 333.2 |
| Full board, VER | 19,560,000 | 313.1 | 289.4 | 370.1 | 344.9 |
| Full board, ECHO | 21,650,000 | 349.7 | 322.8 | 401.3 | 373.7 |

Both releases matched at all 87 CPU-only and 218 board sample points
within each pair. The CPU-only PC host takes BIOS shortcuts. The board
executes the HDL peripherals and full power-on tests, so the clock counts
differ between the two machines.

## Reproduction

Follow [Compare Verilator releases](../../README.md#compare-verilator-releases).
The reference modules and Game Boy save are from `a3271a0c`. The 5.048
modules are from `a226220e`. Tests ran on a shared Linux VM with an Intel
Xeon Platinum 8573C and headless Chromium 145.0.7632.6 on 2026-12-30.
Each browser process was pinned to a single logical CPU. CPU availability
and cache contention varied. Load, compilation, reset between W1 trials,
screen comparisons and rendering are outside the timer. Use
[`bench:ao486 --ui`](../../tools/ao486/system/README.md#benchmark) for
the time a user sees in the running simulator.
