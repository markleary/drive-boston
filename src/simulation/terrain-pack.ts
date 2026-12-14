/**
 * DBE1, the production copy of the little-endian row-major elevation grid.
 * The header records width and height (uint32 little-endian). Each byte is
 * the zigzag-encoded error from the plane through the three preceding
 * neighbours. 255 escapes to an absolute int16, so even opposite extremes
 * of the height range are exact. Missing neighbours are zero.
 */
const MAGIC = 0x44424531; // "DBE1"
const HEADER = 12;
const ESCAPE = 255;

function view(buffer: ArrayBuffer | Uint8Array) {
  return buffer instanceof Uint8Array
    ? new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength)
    : new DataView(buffer);
}

function cellCount(width: number, height: number) {
  if (!Number.isInteger(width) || width < 1 || !Number.isInteger(height) || height < 1 || width * height > 0xffffffff) {
    throw new RangeError('Invalid terrain dimensions');
  }
  return width * height;
}

/** Build only. Gzip the result before shipping. */
export function packTerrain(buffer: ArrayBuffer | Uint8Array, width: number, height: number): ArrayBuffer {
  const source = view(buffer), cells = cellCount(width, height);
  if (source.byteLength !== 2 * cells) throw new RangeError('Unexpected terrain grid length');
  const data = new DataView(new ArrayBuffer(HEADER + 3 * cells));
  data.setUint32(0, MAGIC);
  data.setUint32(4, width, true);
  data.setUint32(8, height, true);
  let pos = HEADER;
  for (let y = 0, i = 0; y < height; y++) {
    // Carry left - upper left, so the prediction needs only one grid read.
    let slope = 0;
    for (let x = 0; x < width; x++, i++) {
      const value = source.getInt16(2 * i, true);
      const above = y ? source.getInt16(2 * (i - width), true) : 0;
      const error = value - above - slope;
      const code = (error << 1) ^ (error >> 31);
      if (code < ESCAPE) data.setUint8(pos++, code);
      else {
        data.setUint8(pos++, ESCAPE);
        data.setInt16(pos, value, true);
        pos += 2;
      }
      slope = value - above;
    }
  }
  return data.buffer.slice(0, pos);
}

/** Undo the transform after gunzip and before the normal elevation decoder. */
export function unpackTerrain(buffer: ArrayBuffer | Uint8Array, width: number, height: number): ArrayBuffer {
  const data = view(buffer), cells = cellCount(width, height);
  if (data.byteLength < HEADER + cells || data.getUint32(0) !== MAGIC ||
      data.getUint32(4, true) !== width || data.getUint32(8, true) !== height) {
    throw new RangeError('Invalid packed terrain header or dimensions');
  }
  const grid = new DataView(new ArrayBuffer(2 * cells));
  let pos = HEADER;
  for (let y = 0, i = 0; y < height; y++) {
    let slope = 0;
    for (let x = 0; x < width; x++, i++) {
      const above = y ? grid.getInt16(2 * (i - width), true) : 0;
      const code = data.getUint8(pos++);
      let value: number;
      if (code === ESCAPE) {
        value = data.getInt16(pos, true);
        pos += 2;
      } else value = above + slope + ((code >>> 1) ^ -(code & 1));
      grid.setInt16(2 * i, value, true);
      slope = value - above;
    }
  }
  if (pos !== data.byteLength) throw new RangeError('Unexpected trailing terrain bytes');
  return grid.buffer;
}
