import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gzipSync, gunzipSync } from 'node:zlib';
import { packTerrain, unpackTerrain } from '../src/simulation/terrain-pack.ts';
import { gunzip } from '../src/simulation/tile-format.ts';

function heights(values) {
  // Exercise a view with a nonzero byteOffset, as a Node Buffer may have.
  const bytes = Buffer.alloc(2 * values.length + 2).subarray(1, -1);
  values.forEach((value, i) => bytes.writeInt16LE(value, i * 2));
  return bytes;
}

test('DBE1 stores planar slopes as zero errors and resets the prediction at row starts', () => {
  const source = heights([1, 3, 5, 3, 5, 7]);
  const packed = packTerrain(source, 3, 2);
  assert.deepEqual([...new Uint8Array(packed)], [
    68, 66, 69, 49, 3, 0, 0, 0, 2, 0, 0, 0,
    2, 4, 4, 4, 0, 0,
  ]);
  assert.deepEqual(Buffer.from(unpackTerrain(packed, 3, 2)), source);
  assert.deepEqual(packTerrain(source, 3, 2), packed);
});

test('terrain escapes preserve large steps, signed extremes and one-cell dimensions', () => {
  const source = heights([127, 0, -128, 0, 32767, -32768]);
  const row = packTerrain(source, 6, 1);
  assert.deepEqual([...new Uint8Array(row, 12)], [
    254, 253, 255, 0x80, 0xff, 255, 0, 0, 255, 0xff, 0x7f, 255, 0, 0x80,
  ]);
  for (const width of [1, 2, 3, 6]) {
    const height = 6 / width;
    const restored = unpackTerrain(packTerrain(source, width, height), width, height);
    assert.deepEqual(Buffer.from(restored), source);
  }
  const one = heights([-32768]);
  assert.deepEqual(Buffer.from(unpackTerrain(packTerrain(one, 1, 1), 1, 1)), one);
});

test('terrain codec rejects inconsistent shape, bad version, short escapes and trailing data', () => {
  const source = heights([-1, -32768]);
  assert.throws(() => packTerrain(source, 0, 2), RangeError);
  assert.throws(() => packTerrain(source, 1, 1), RangeError);
  const packed = Buffer.from(packTerrain(source, 2, 1));
  assert.throws(() => unpackTerrain(packed, 1, 2), RangeError);
  assert.throws(() => unpackTerrain(packed.subarray(0, -1), 2, 1), RangeError);
  assert.throws(() => unpackTerrain(Buffer.concat([packed, Buffer.alloc(1)]), 2, 1), RangeError);
  packed[3]++;
  assert.throws(() => unpackTerrain(packed, 2, 1), RangeError);
});

test('the entire graded Boston grid survives build gzip and browser unpack byte for byte', async t => {
  const dataDir = new URL('../public/data/', import.meta.url);
  const { width, height, file } = JSON.parse(readFileSync(new URL('city.json', dataDir), 'utf8')).elevation;
  const original = readFileSync(new URL(file, dataDir));
  const source = gunzipSync(original);
  const compressed = gzipSync(new Uint8Array(packTerrain(source, width, height)), { level: 9 });
  const bytes = await gunzip(compressed.buffer.slice(compressed.byteOffset, compressed.byteOffset + compressed.byteLength));
  const restored = unpackTerrain(bytes, width, height);
  assert.equal(source.compare(new Uint8Array(restored)), 0);
  assert.ok(compressed.length < original.length);
  t.diagnostic(`${width} × ${height} cells, ${original.length} → ${compressed.length} bytes`);
});
