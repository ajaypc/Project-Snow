/**
 * Reads a GIF so a page can show any frame of it. A browser's own GIF player can't pause, step or change speed.
 * readGif(bytes) gives { width, height, frames: [{ at, ms }], length, draw(number) }; draw returns that frame's RGBA pixels.
 */
export function readGif(bytes) {
  let at = 0;
  const byte = () => bytes[at++];
  const word = () => byte() | (byte() << 8);
  const palette = (size) => {
    const colors = new Uint32Array(size);
    for (let i = 0; i < size; i++) colors[i] = (byte() | (byte() << 8) | (byte() << 16) | 0xff000000) >>> 0;
    return colors;
  };
  const blocks = () => {
    const parts = [];
    let length = 0;
    for (let size = byte(); size; size = byte()) { parts.push(bytes.subarray(at, at + size)); at += size; length += size; }
    const all = new Uint8Array(length);
    let to = 0;
    for (const part of parts) { all.set(part, to); to += part.length; }
    return all;
  };

  if (String.fromCharCode(...bytes.subarray(0, 3)) !== "GIF") throw new Error("Not a GIF");
  at = 6;
  const width = word(), height = word(), flags = byte();
  at += 2;
  const shared = flags & 0x80 ? palette(2 << (flags & 7)) : null;
  const frames = [];
  let next = { ms: 100, clear: -1, after: 0 }, length = 0;
  for (let kind = byte(); kind !== undefined && kind !== 0x3b; kind = byte()) {
    if (kind === 0x21) {
      if (byte() !== 0xf9) { blocks(); continue; }
      const [how, low, high, clear] = blocks();
      next = { ms: (low | (high << 8)) * 10 || 100, clear: how & 1 ? clear : -1, after: (how >> 2) & 7 };
    } else if (kind === 0x2c) {
      const box = { x: word(), y: word(), w: word(), h: word() }, how = byte();
      const colors = how & 0x80 ? palette(2 << (how & 7)) : shared;
      frames.push({ ...next, ...box, at: length, colors, rows: how & 0x40, bits: byte(), data: blocks() });
      length += next.ms;
      next = { ms: 100, clear: -1, after: 0 };
    } else throw new Error("This GIF is damaged");
  }

  const screen = new Uint32Array(width * height);
  let shown = -1, before = null;
  const paint = (frame) => {
    frame.pixels ??= unpack(frame.data, frame.bits, frame.w * frame.h);
    if (frame.after === 3) before = screen.slice();
    const order = frame.rows ? [[0, 8], [4, 8], [2, 4], [1, 2]].flatMap(([from, by]) => Array.from({ length: Math.ceil((frame.h - from) / by) }, (_, i) => from + i * by)) : null;
    for (let row = 0, from = 0; row < frame.h; row++) {
      let to = (frame.y + (order ? order[row] : row)) * width + frame.x;
      for (let x = 0; x < frame.w; x++, from++, to++) if (frame.pixels[from] !== frame.clear) screen[to] = frame.colors[frame.pixels[from]];
    }
  };
  const tidy = (frame) => {
    if (frame.after === 2) for (let y = frame.y; y < frame.y + frame.h; y++) screen.fill(0, y * width + frame.x, y * width + frame.x + frame.w);
    if (frame.after === 3 && before) screen.set(before);
  };
  return {
    width, height, length, frames,
    draw(number) {
      if (number < shown) { screen.fill(0); shown = -1; }
      while (shown < number) { if (shown >= 0) tidy(frames[shown]); paint(frames[++shown]); }
      return new Uint8ClampedArray(screen.buffer);
    },
  };
}

/** Undoes GIF's compression (LZW): each code stands for a run of pixels already seen. */
function unpack(data, bits, count) {
  const out = new Uint8Array(count), prefix = new Uint16Array(4096), suffix = new Uint8Array(4096), stack = new Uint8Array(4097);
  const clear = 1 << bits, end = clear + 1;
  for (let i = 0; i < clear; i++) suffix[i] = i;
  let size = bits + 1, free = end + 1, old = -1, first = 0, held = 0, have = 0, at = 0, to = 0;
  while (to < count) {
    while (have < size && at < data.length) { held |= data[at++] << have; have += 8; }
    if (have < size) break;
    let code = held & ((1 << size) - 1);
    held >>>= size; have -= size;
    if (code === end) break;
    if (code === clear) { size = bits + 1; free = end + 1; old = -1; continue; }
    const now = code;
    let top = 0;
    if (code >= free) { stack[top++] = first; code = old; }
    while (code >= clear) { stack[top++] = suffix[code]; code = prefix[code]; }
    first = suffix[code];
    stack[top++] = first;
    while (top && to < count) out[to++] = stack[--top];
    if (old >= 0 && free < 4096) {
      prefix[free] = old; suffix[free++] = first;
      if (free === 1 << size && size < 12) size++;
    }
    old = now;
  }
  return out;
}
