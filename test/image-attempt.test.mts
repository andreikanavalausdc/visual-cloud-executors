import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';

import sharp from 'sharp';

import { attemptJobV1Schema, executeAttempt } from '../src/index.js';
import { animatedPng, invalidPngs, splitPng } from './png-fixtures.mjs';
import { resizeCases } from './resize-cases.mjs';

const envelope = { contract_version: 1, input_kind: 'IMAGE', operation_version: 1, input: { upload_id: randomUUID() } };
const resize = { operation_code: 'resize', parameters: { max_width: 80, max_height: 60 } };
const jpeg = { operation_code: 'export', parameters: { format: 'JPEG', quality: 85 } };
async function execute(content: Buffer, operation: object) {
  const job = attemptJobV1Schema.parse({ ...envelope, attempt_id: randomUUID(), ...operation });
  const outputs: Buffer[] = [];
  const cpu: number[] = [];
  const result = await executeAttempt(
    job,
    {
      readInput: () => Promise.resolve(content),
      registerOutput: (id, data, format) => {
        assert.ok(format === 'JPEG' || format === 'PNG');
        outputs.push(Buffer.from(data));
        return Promise.resolve({ upload_id: id });
      },
    },
    (value) => cpu.push(value),
  );
  assert.equal(cpu.length, 1);
  if (result.outcome === 'FAILED') {
    assert.equal(outputs.length, 0);
    return result.error.code;
  }
  const [bytes] = outputs;
  assert.ok(bytes);
  return bytes;
}

await test('image v1 rejects unknown parameters, delimiters and incompatible quality', () => {
  for (const bad of [
    { ...resize, input_delimiter: ',' },
    { ...resize, operation_version: 2 },
    { operation_code: 'resize', parameters: { max_width: 0, max_height: 42 } },
    { operation_code: 'export', parameters: { format: 'PNG', quality: 70 } },
    { operation_code: 'export', parameters: { format: 'JPEG', quality: 101 } },
    { operation_code: 'export', parameters: { format: 'JPEG' } },
  ]) {
    assert.equal(attemptJobV1Schema.safeParse({ ...envelope, attempt_id: randomUUID(), ...bad }).success, false);
  }
});
await test('resize fits landscape, portrait, square and small photos, respecting orientation', async () => {
  for (const [width, height, orientation, w, h] of [
    [160, 90, 1, 80, 45],
    [100, 200, 1, 30, 60],
    [200, 100, 6, 30, 60],
    [100, 100, 1, 60, 60],
    [32, 24, 1, 32, 24],
  ] satisfies [number, number, number, number, number][]) {
    const input = await sharp({ create: { width, height, channels: 3, background: 'blue' } })
      .withMetadata({ orientation })
      .jpeg()
      .toBuffer();
    const bytes = await execute(input, resize);
    assert.ok(Buffer.isBuffer(bytes));
    const meta = await sharp(bytes).metadata();
    assert.deepEqual([meta.width, meta.height, meta.format, meta.exif], [w, h, 'png', undefined]);
  }
});
await test('transparent PNG remains transparent and JPEG is flattened onto white', async () => {
  const input = await sharp({
    create: { width: 20, height: 30, channels: 4, background: { r: 255, g: 0, b: 0, alpha: 0 } },
  })
    .png()
    .toBuffer();
  const png = await execute(input, { operation_code: 'export', parameters: { format: 'PNG' } });
  assert.ok(Buffer.isBuffer(png));
  assert.equal((await sharp(png).metadata()).hasAlpha, true);
  const output = await execute(png, jpeg);
  assert.ok(Buffer.isBuffer(output));
  assert.equal((await sharp(output).metadata()).format, 'jpeg');
  const pixels = await sharp(output).raw().toBuffer();
  assert.ok(pixels.every((value) => value >= 254));
});
await test('invalid and oversized images cannot publish output', async () => {
  const large = await sharp({ create: { width: 5001, height: 4000, channels: 3, background: 'blue' } })
    .png()
    .toBuffer();
  const png = await sharp({ create: { width: 10, height: 10, channels: 3, background: 'red' } })
    .png()
    .toBuffer();
  const animated = Buffer.concat([
    png.subarray(0, 33),
    Buffer.from('000000086163544c0000000200000000f38d9370', 'hex'),
    png.subarray(33),
  ]);
  for (const input of [animated, large, Buffer.from('bad'), Buffer.from([255, 216, 255, 1])]) {
    assert.equal(await execute(input, resize), 'INPUT_IMAGE_INVALID');
  }
});

await test('requires a complete static PNG with valid chunk checksums', async () => {
  assert.ok(Buffer.isBuffer(await execute(splitPng, resize)));
  for (const input of [animatedPng, ...invalidPngs]) assert.equal(await execute(input, resize), 'INPUT_IMAGE_INVALID');
});
await test('applies the same integer geometry to oriented inputs as Runs', async () => {
  for (const [width, height, max_width, max_height, w, h] of resizeCases) {
    const source = sharp({ create: { width, height, channels: 3, background: 'blue' } });
    const input = await (width === 200 ? source.jpeg() : source.png()).toBuffer();
    const bytes = await execute(input, { operation_code: 'resize', parameters: { max_width, max_height } });
    assert.ok(Buffer.isBuffer(bytes));
    const meta = await sharp(bytes).metadata();
    assert.deepEqual([meta.width, meta.height], [w, h]);
  }
});
await test('JPEG sides above 65500 fail as output errors without blocking PNG or prior resize', async () => {
  for (const length of [65500, 65501, 70000]) {
    for (const [width, height] of [
      [length, 2],
      [2, length],
    ] satisfies [number, number][]) {
      const png = await sharp({ create: { width, height, channels: 3, background: 'orange' } })
        .png()
        .toBuffer();
      const result = await execute(png, jpeg);
      if (length === 65500) assert.ok(Buffer.isBuffer(result));
      else assert.equal(result, 'OUTPUT_INVALID');
      assert.ok(Buffer.isBuffer(await execute(png, { operation_code: 'export', parameters: { format: 'PNG' } })));
      const small = await execute(png, resize);
      assert.ok(Buffer.isBuffer(small));
      assert.ok(Buffer.isBuffer(await execute(small, jpeg)));
    }
  }
});
