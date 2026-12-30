// The stock CPU8 guest wraps its five cells across all four corners of
// the 80 × 24 text page. Put those corners side by side in a 20 × 14 crop.
// Use the bytes already read for display, including mid-erase samples.
const columns = 20;
const rows = 14;
const left = 7;
const top = 4;

export class GliderDetail {
  private readonly cells: { offset: number; el: HTMLElement }[] = [];

  constructor(host: HTMLElement) {
    const grid = document.createElement('div');
    grid.style.gridTemplateColumns = `repeat(${columns}, 1fr)`;
    grid.style.gridTemplateRows = `repeat(${rows}, 1fr)`;
    grid.style.aspectRatio = `${columns} / ${rows}`;
    grid.style.setProperty('--wrap-x', left / columns * 100 + '%');
    grid.style.setProperty('--wrap-y', top / rows * 100 + '%');
    for (let y = 0; y < rows; y++) {
      const row = (y + 24 - top) % 24;
      for (let x = 0; x < columns; x++) {
        const col = (x + 80 - left) % 80;
        const el = document.createElement('span');
        grid.appendChild(el);
        this.cells.push({ offset: row * 80 + col, el });
      }
    }
    host.replaceChildren(grid);
  }

  update(bytes: Uint8Array) {
    for (const { offset, el } of this.cells) {
      const live = bytes[offset] === 0x23; // '#'
      if (live !== el.hasChildNodes()) el.textContent = live ? '#' : '';
    }
  }
}
