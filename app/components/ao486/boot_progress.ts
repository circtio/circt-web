// The BIOS reads sectors, not file names. Index only the DOS startup files
// in the FAT12 root to identify real transfers and time the DOS startup key.
// Unrecognized layouts still boot normally without an automatic key.
export const bootFiles = ['', 'IO.SYS', 'MSDOS.SYS', 'CONFIG.SYS', 'COMMAND.COM', 'AUTOEXEC.BAT'] as const;

export function bootSectors(disk: Uint8Array) {
  const sectors = new Uint8Array(2880);
  if (disk.length !== sectors.length * 512) return sectors;
  const view = new DataView(disk.buffer, disk.byteOffset, disk.byteLength);
  const word = (n: number) => view.getUint16(n, true);
  // Standard 1.44 MB DOS format, one sector per cluster.
  if (word(11) !== 512 || disk[13] !== 1 || word(14) !== 1 || disk[16] !== 2 ||
      word(17) !== 224 || word(19) !== sectors.length || word(22) !== 9) return sectors;
  const root = 19 * 512, data = 33;
  for (let i = root; i < data * 512 && disk[i]; i += 32) {
    if (disk[i] === 0xe5 || disk[i + 11] & 0x18) continue;
    const name = String.fromCharCode(...disk.subarray(i, i + 8)).trimEnd();
    const ext = String.fromCharCode(...disk.subarray(i + 8, i + 11)).trimEnd();
    const id = bootFiles.findIndex(file => file === name + '.' + ext);
    if (id <= 0) continue;
    let cluster = word(i + 26);
    let bytes = view.getUint32(i + 28, true);
    while (bytes > 0 && cluster >= 2 && cluster < sectors.length - data + 2) {
      const lba = data + cluster - 2;
      if (sectors[lba]) break; // corrupt or circular chain
      sectors[lba] = id;
      const pair = word(512 + Math.floor(cluster * 3 / 2));
      cluster = cluster & 1 ? pair >>> 4 : pair & 0xfff;
      bytes -= 512;
    }
  }
  return sectors;
}

// The workspace floppy echoes commands starting with A:\> as part of
// AUTOEXEC.BAT. Wait for the prompt after its PROMPT command.
export function reachedPrompt(text: string) {
  return /PROMPT \$P\$G\s+A:\\>/i.test(text) || text.includes('MS-DOS Version 6.22');
}
