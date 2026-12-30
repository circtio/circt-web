import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fetchBootMedia, firmware, mediaPath, validateMedia } from '../../app/components/ao486/media';
import type { BootMedia } from '../../app/components/ao486/pc';

function workspaceFile(file: typeof firmware[number]) {
  return (file.id === 'disk' ? 'bin/' : 'rom/') + file.name;
}

export function loadMedia(root: string, workspace = false): BootMedia {
  const [boot0, boot1, disk] = firmware.map(file =>
    readFileSync(join(root, workspace ? workspaceFile(file) : file.name)));
  const media = { boot0, boot1, disk };
  validateMedia(media);
  return media;
}

// Standalone checkouts lack the parent workspace. Use the same three
// pinned files at build time and keep every browser request same-origin.
export async function buildMedia(workspace: string): Promise<BootMedia> {
  const dir = join(workspace, 'examples/ao486/software');
  if (existsSync(dir)) return loadMedia(dir, true);
  const revision = '2955f0cee99118559d8b091dca342403f3cd1bb8';
  const base = 'https://raw.githubusercontent.com/circtio/circt-workspace/' + revision + '/examples/ao486/software/';
  return fetchBootMedia(fetch, file => base + workspaceFile(file));
}

export function writeMedia(dist: string, media: BootMedia) {
  const dir = join(dist, mediaPath);
  mkdirSync(dir, { recursive: true });
  for (const { id, name } of firmware) writeFileSync(join(dir, name), media[id]);
}
