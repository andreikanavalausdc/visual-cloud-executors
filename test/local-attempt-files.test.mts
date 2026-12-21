import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { LocalAttemptFiles } from '../src/index.js';

await test('one output ID remains immutable across media types and retries', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'visual-cloud-output-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const files = new LocalAttemptFiles(directory);
  const bytes = Buffer.from('same bytes');
  for (const [first, second] of [
    ['PNG', ','],
    [',', 'PNG'],
    ['JPEG', 'PNG'],
  ] satisfies ['PNG' | 'JPEG' | ',', 'PNG' | ','][]) {
    const id = randomUUID();
    const results = await Promise.allSettled([
      files.registerOutput(id, bytes, first),
      files.registerOutput(id, bytes, second),
    ]);
    const winner = results[0]?.status === 'fulfilled' ? first : second;
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
    const ref = await files.registerOutput(id, bytes, winner);
    await assert.rejects(
      files.registerOutput(id, Buffer.from('different bytes'), winner),
      /different registered output/,
    );
    assert.deepEqual(await files.readInput(ref), bytes);
  }
  const csvId = randomUUID();
  await writeFile(join(directory, csvId + '.csv'), bytes);
  await assert.rejects(files.registerOutput(csvId, bytes, 'PNG'), /different registered output/);
  assert.deepEqual(await files.readInput(await files.registerOutput(csvId, bytes)), bytes);
  const imageId = randomUUID();
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  await writeFile(join(directory, imageId + '.image'), png);
  await assert.rejects(files.registerOutput(imageId, png, ','), /different registered output/);
  assert.deepEqual(await files.readInput(await files.registerOutput(imageId, png, 'PNG')), png);
});
