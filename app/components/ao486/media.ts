import { verifyDigest } from '../sim/runtime/execution_plan';
import type { BootMedia } from './pc';

export const firmware = [
  { id: 'boot0', name: 'boot0.rom', size: 65536, sha256: 'e70c8843ac9c6485856d360ad6a306934ccc8399fc4c777c930373da84c4331e' },
  { id: 'boot1', name: 'boot1.rom', size: 32768, sha256: 'fb0d673a4cc3a96c388b4404db262db70bdde0746ee1ef9284923a5661e08296' },
  { id: 'disk', name: 'msdos622_boot.img', size: 1474560 }
] as const;

export function validateMedia(media: BootMedia) {
  for (const file of firmware) {
    const bytes = media[file.id];
    if (bytes?.length !== file.size) throw new Error('Expected ' + file.name + ' (' + file.size + ' bytes)');
    // The native bootstrap patches are specific to these ROM revisions.
    if ('sha256' in file) verifyDigest(bytes, file.sha256, file.name);
  }
  if (media.disk[510] !== 0x55 || media.disk[511] !== 0xaa) {
    throw new Error('The floppy has no boot sector signature.');
  }
}

export async function readMedia(read: (file: typeof firmware[number]) => Promise<Uint8Array>): Promise<BootMedia> {
  const [boot0, boot1, disk] = await Promise.all(firmware.map(read));
  const media = { boot0, boot1, disk };
  validateMedia(media);
  return media;
}
