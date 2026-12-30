import { html, nothing, render } from 'lit';
import { setReadoutText } from '../../core/lib/dom_updates';

interface Pins { peek(name: string): number }

// The VGA BIOS can spend many frames calibrating with an empty text page.
// Report the board's own progress without predicting boot time or inserting
// anything into the guest display.
export function boardStatus(pins: Pins, cycles: number, text: string) {
  const hz = pins.peek('clock_rate');
  const frames = pins.peek('frames');
  const startup = text.trim() || pins.peek('floppy_sectors_read') ? ''
    : pins.peek('reset') ? 'Board reset'
    : frames || pins.peek('vga_writes') ? 'VGA initialization' : 'BIOS startup';
  // MS-DOS 6.22 polls for startup keys for about 37 ticks of the BIOS
  // timer. Each tick is 65536 cycles of the 1.193182 MHz PIT input.
  const ticks = pins.peek('config_ticks');
  const startupKey = pins.peek('startup_key_sent') === 1;
  const checkingKeys = pins.peek('floppy_boot_file') === 3 && ticks > 0 && ticks < 37;
  return {
    startup, frames, milliseconds: hz > 0 ? (1000 * cycles / hz).toFixed(1) : null,
    startupKey, checkingKeys,
    waitMilliseconds: checkingKeys && !pins.peek('keyboard_count')
      ? Math.round((37 - ticks) * 65536 * 1000 / 1193182) : null,
    ddr: pins.peek('ddram_reads') + pins.peek('ddram_writes'),
    dma: pins.peek('dma_bytes'), interrupts: pins.peek('irq_count'),
    keyboardIrqs: pins.peek('irq1_count'), floppyIrqs: pins.peek('irq6_count')
  };
}

export function renderBoardStatus(panel: HTMLElement, message: HTMLElement, status: ReturnType<typeof boardStatus>) {
  const { startup, frames, milliseconds, waitMilliseconds, ddr, dma, interrupts, keyboardIrqs, floppyIrqs } = status;
  message.hidden = !startup;
  setReadoutText(message, startup ? startup + ' · Waiting for VGA text' : '');
  render(html`
    ${!status.checkingKeys ? nothing : html`
      <div id="dosWait">${status.startupKey ? 'Sent Backspace over PS/2 to skip the DOS startup wait.'
        : waitMilliseconds == null ? 'DOS is processing keyboard input.'
        : `DOS is checking for startup keys. About ${waitMilliseconds} ms of simulated time remain.`}</div>
    `}
    <span title="Elapsed time on the simulated system clock">Simulated <b>${milliseconds == null ? '—' : milliseconds + ' ms'}</b></span>
    <span title="Read and write requests on the DDR memory bus">DDR requests <b id="ddrTransfers">${ddr}</b></span>
    <span title="VGA vertical sync pulses">VGA frames <b>${frames}</b></span>
    <span title="Bytes written by the DMA controller">DMA bytes <b id="dmaBytes">${dma}</b></span>
    <span title=${`Interrupts acknowledged by the CPU, including ${keyboardIrqs} keyboard and ${floppyIrqs} floppy`}>
      IRQs <b data-keyboard=${keyboardIrqs} data-floppy=${floppyIrqs} data-startup-key=${Number(status.startupKey)}>${interrupts}</b>
    </span>
    <span>
      <a href="./assets/ao486/system_source.tar.gz" download title="Download HDL sources and build scripts">Source</a>
      <a href="./assets/ao486/system_licenses/NOTICE.txt" target="_blank" rel="noopener" title="License notices for system.v">Licenses</a>
    </span>
  `, panel);
}
