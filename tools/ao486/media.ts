import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { firmware, validateMedia } from '../../app/components/ao486/media';
import type { BootMedia } from '../../app/components/ao486/pc';

export const mediaPath = 'assets/fixtures/ao486';

export function loadMedia(root: string, workspace = false): BootMedia {
  const [boot0, boot1, disk] = firmware.map(file => {
    const dir = workspace ? (file.id === 'disk' ? 'bin' : 'rom') : '';
    return readFileSync(join(root, dir, file.name));
  });
  const media = { boot0, boot1, disk };
  validateMedia(media);
  return media;
}

// Only an explicitly private build may copy firmware or the DOS floppy.
// Avoid leaving these files in a subsequent public build in the same dist/.
export function writeMedia(dist: string, media?: BootMedia) {
  const dir = join(dist, mediaPath);
  if (media) mkdirSync(dir, { recursive: true });
  for (const { id, name } of firmware) {
    const file = join(dir, name);
    if (media) writeFileSync(file, media[id]);
    else if (existsSync(file)) unlinkSync(file);
  }
}
