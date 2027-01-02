// Rendering helpers consume only the bytes in the worker's last snapshot.
export const sampleRate = 3579545 / 64;

export function serialOutput(bytes: Uint8Array, total: number) {
  const start = Math.max(0, total - bytes.length);
  let text = '';
  for (let i = start; i < total; i++) {
    const ch = bytes[i % bytes.length];
    if (ch === 10) text += '\n';
    else if (ch >= 32 && ch < 127) text += String.fromCharCode(ch);
  }
  return text;
}

export function displayDigits(bytes: Uint8Array) {
  return Array.from(bytes, (value, i) => {
    // B=9 blanks the cell. In the sign positions A=9 selects a minus.
    const digit = value & 15, mask = value >> 4;
    if (mask === 9) return ' ';
    const part = i === 0 || i === 11 ? (digit === 9 ? '−' : ' ') : String(digit);
    return part + (mask === 0 ? '' : '.');
  });
}

export function pcmOutput(bytes: Uint8Array, count: number, channel: 0 | 1) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  return Float32Array.from({ length: count }, (_, i) => view.getInt16(4 * i + channel * 2, true) / 32768);
}

export function drawScope(canvas: HTMLCanvasElement, bytes: Uint8Array, count: number) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width, height } = canvas;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const stride = bytes.length / 4 / width;
  for (const side of [0, 1]) {
    const base = height * (side ? 0.75 : 0.25);
    ctx.clearRect(0, side * height / 2, width, height / 2);
    ctx.fillStyle = side ? '#ffba74' : '#5fe1cb';
    for (let x = 0; x < width && x * stride < count; ++x) {
      let lo = 32767, hi = -32768;
      const end = Math.min(Math.floor((x + 1) * stride), count);
      for (let i = Math.floor(x * stride); i < end; ++i) {
        const sample = view.getInt16(4 * i + 2 * side, true);
        lo = Math.min(lo, sample);
        hi = Math.max(hi, sample);
      }
      const gain = height / (4 * 4096);
      ctx.fillRect(x, base - hi * gain, 1, Math.max(1, (hi - lo) * gain));
    }
  }
}

export function drawVideo(canvas: HTMLCanvasElement, bytes: Uint8Array, mono: boolean) {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return;
  if (mono) {
    const frame = ctx.createImageData(canvas.width, canvas.height);
    for (let i = 0; i < bytes.length; i++) {
      const light = bytes[i];
      frame.data[4 * i] = 5 + 0.65 * light;
      frame.data[4 * i + 1] = 22 + light;
      frame.data[4 * i + 2] = 19 + 0.7 * light;
      frame.data[4 * i + 3] = 255;
    }
    ctx.putImageData(frame, 0, 0);
  } else {
    // The worker transfers a detached copy of the Verilator framebuffer.
    const rgba = new Uint8ClampedArray(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength);
    ctx.putImageData(new ImageData(rgba, canvas.width, canvas.height), 0, 0);
  }
}
