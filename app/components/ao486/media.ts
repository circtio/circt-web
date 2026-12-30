import { verifyDigest } from '../sim/runtime/execution_plan';
import type { BootMedia } from './pc';

export const firmware = [
  { id: 'boot0', name: 'boot0.rom', size: 65536, sha256: 'e70c8843ac9c6485856d360ad6a306934ccc8399fc4c777c930373da84c4331e' },
  { id: 'boot1', name: 'boot1.rom', size: 32768, sha256: 'fb0d673a4cc3a96c388b4404db262db70bdde0746ee1ef9284923a5661e08296' },
  { id: 'disk', name: 'msdos622_boot.img', size: 1474560, sha256: 'f9c1a93c69237b92ddb37e9d96ed843f07961b052fdd7d646b0da43539b66e83' }
] as const;

export function validateMedia(media: BootMedia) {
  for (const file of firmware) {
    const bytes = media[file.id];
    if (bytes?.length !== file.size) throw new Error('Expected ' + file.name + ' (' + file.size + ' bytes)');
    // Both the ROM patches and the DOS prompt detector assume the workspace revisions.
    verifyDigest(bytes, file.sha256, file.name);
  }
}

// The app and workers can be served from a subdirectory such as /simulator/.
export const mediaPath = 'assets/fixtures/ao486';

export async function fetchBootMedia(
  request: (url: string) => Promise<Response>,
  locate: (file: typeof firmware[number]) => string = file => './' + mediaPath + '/' + file.name
): Promise<BootMedia> {
  const [boot0, boot1, disk] = await Promise.all(firmware.map(async file => {
    const response = await request(locate(file));
    if (!response.ok) throw new Error('Could not load ' + file.name + ' (HTTP ' + response.status + ')');
    return new Uint8Array(await response.arrayBuffer());
  }));
  const media = { boot0, boot1, disk };
  validateMedia(media);
  return media;
}
