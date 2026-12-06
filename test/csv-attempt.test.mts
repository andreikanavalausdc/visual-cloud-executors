import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rmdir, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { TestContext } from 'node:test';
import { test } from 'node:test';

import { ZodError } from 'zod';

import type { AttemptFiles, AttemptJobV1 } from '../src/index.js';
import executors from '../src/index.js';

const { attemptResultV1Schema, executeCsvAttempt, LocalAttemptFiles } = executors;

const fixtureId = '40000000-0000-4000-8000-000000000001';
const validateId = '50000000-0000-4000-8000-000000000001';
const filterId = '50000000-0000-4000-8000-000000000002';

const validateJob: AttemptJobV1 = {
  contract_version: 1,
  attempt_id: validateId,
  input_kind: 'CSV',
  operation_code: 'validate',
  operation_version: 1,
  parameters: { required_columns: ['price'] },
  input: { upload_id: fixtureId },
};

const filterJob: AttemptJobV1 = {
  contract_version: 1,
  attempt_id: filterId,
  input_kind: 'CSV',
  operation_code: 'filter',
  operation_version: 1,
  parameters: { column: 'price', operator: 'GT', value: 10 },
  input: { upload_id: fixtureId },
};

async function localExample(t: TestContext, fixture: string) {
  const directory = await mkdtemp(join(tmpdir(), 'visual-cloud-csv-'));
  t.after(async () => {
    for (const file of await readdir(directory)) {
      await unlink(join(directory, file));
    }
    await rmdir(directory);
  });
  const fixturePath = resolve('test', 'fixtures', fixture);
  const files = new LocalAttemptFiles(directory, new Map([[fixtureId, fixturePath]]));
  const validated = attemptResultV1Schema.parse(await executeCsvAttempt(validateJob, files));
  const filtered =
    validated.outcome === 'SUCCEEDED'
      ? attemptResultV1Schema.parse(await executeCsvAttempt({ ...filterJob, input: validated.output }, files))
      : null;
  return { directory, files, fixturePath, validated, filtered };
}

await test('BE-02 filters the registered Validate output and retains header and row order', async (t) => {
  const { files, fixturePath, validated, filtered } = await localExample(t, 'input-valid.csv');
  assert.equal(validated.attempt_id, validateId);
  assert.equal(filtered?.attempt_id, filterId);
  assert.ok(validated.outcome === 'SUCCEEDED');
  assert.ok(filtered?.outcome === 'SUCCEEDED');
  assert.deepEqual(await files.readInput(validated.output), await readFile(fixturePath));
  assert.equal(new TextDecoder().decode(await files.readInput(filtered.output)), 'item,price\nB,15\nC,25\n');
});

await test('BE-02 identifies the missing price column and does not dispatch Filter', async (t) => {
  const { directory, validated, filtered } = await localExample(t, 'input-invalid.csv');
  assert.equal(validated.attempt_id, validateId);
  assert.equal(validated.outcome, 'FAILED');
  assert.equal(validated.error.code, 'INPUT_COLUMN_MISSING');
  assert.equal(validated.error.column, 'price');
  assert.equal(filtered, null);
  assert.deepEqual(await readdir(directory), []);
});

await test('BE-02 registers a successful header-only CSV when there are no matches', async (t) => {
  const { files, filtered } = await localExample(t, 'input-empty-result.csv');
  assert.ok(filtered?.outcome === 'SUCCEEDED');
  assert.equal(filtered.attempt_id, filterId);
  assert.equal(new TextDecoder().decode(await files.readInput(filtered.output)), 'item,price\n');
});

function inMemoryFiles(input: string | Uint8Array) {
  const outputs: Uint8Array[] = [];
  const files: AttemptFiles = {
    readInput: () => Promise.resolve(typeof input === 'string' ? new TextEncoder().encode(input) : input),
    registerOutput: (attemptId, content) => {
      outputs.push(content);
      return Promise.resolve({ upload_id: attemptId });
    },
  };
  return { files, outputs };
}

await test('Filter supports LT and EQ and preserves quoted CSV values', async () => {
  const input = '\uFEFFitem,price\r\n"one,\r\n""two""",-2\r\nthree,0\r\nfour, 0e1 \r\n';
  const { files, outputs } = inMemoryFiles(input);
  const less = await executeCsvAttempt(
    { ...filterJob, parameters: { column: 'price', operator: 'LT', value: 0 } },
    files,
  );
  assert.equal(less.outcome, 'SUCCEEDED');
  const equal = await executeCsvAttempt(
    { ...filterJob, parameters: { column: 'price', operator: 'EQ', value: 0 } },
    files,
  );
  assert.equal(equal.outcome, 'SUCCEEDED');
  assert.deepEqual(
    outputs.map((bytes) => new TextDecoder().decode(bytes)),
    ['item,price\n"one,\r\n""two""",-2\n', 'item,price\nthree,0\nfour, 0e1 \n'],
  );
});

await test('the executor rejects malformed UTF-8, quotes, headers, and record widths', async () => {
  const invalidCsvs = [
    new Uint8Array([0xc3, 0x28]),
    'item,price\n"unclosed,15\n',
    'price,price\n1,2\n',
    'item,\nA,15\n',
    'item,price\nA\n',
    '',
  ];
  for (const csv of invalidCsvs) {
    const { files, outputs } = inMemoryFiles(csv);
    const result = await executeCsvAttempt(validateJob, files);
    assert.equal(result.outcome, 'FAILED');
    assert.equal(result.error.code, 'INPUT_CSV_INVALID');
    assert.deepEqual(outputs, []);
  }
});

await test('Filter diagnoses a bad numeric cell after a valid match without publishing a partial CSV', async () => {
  for (const cell of ['', '0x10', '1e999', '"1,5"']) {
    const { files, outputs } = inMemoryFiles('item,price\nB,15\nC,' + cell + '\n');
    const result = await executeCsvAttempt(filterJob, files);
    assert.equal(result.outcome, 'FAILED');
    assert.equal(result.error.code, 'INPUT_NUMBER_INVALID');
    assert.equal(result.error.column, 'price');
    assert.equal(result.error.record_number, 3);
    assert.deepEqual(outputs, []);
  }
});

await test('the job schema rejects unsupported versions, parameters and references before reading files', async () => {
  let wasRead = false;
  const files: AttemptFiles = {
    readInput: () => {
      wasRead = true;
      return Promise.resolve(new Uint8Array());
    },
    registerOutput: () => Promise.reject(new Error('Unexpected output')),
  };
  const badJobs = [
    { ...filterJob, contract_version: 2 },
    { ...filterJob, operation_version: 2 },
    { ...filterJob, input: { upload_id: '../fixture.csv' } },
    { ...filterJob, parameters: { column: 'price', operator: 'GTE', value: 10 } },
    { ...filterJob, parameters: { column: 'price', operator: 'GT', value: Infinity } },
    { ...filterJob, parameters: { column: 'price', operator: 'GT', value: 10, extra: true } },
    { ...validateJob, parameters: { required_columns: [] } },
  ];
  for (const job of badJobs) {
    await assert.rejects(executeCsvAttempt(job, files), ZodError);
  }
  assert.equal(wasRead, false);
  assert.equal(
    attemptResultV1Schema.safeParse({ contract_version: 1, attempt_id: validateId, outcome: 'SUCCEEDED' }).success,
    false,
  );
});

await test('the executor propagates an output registration failure', async () => {
  const { files } = inMemoryFiles('item,price\nB,15\n');
  const failure = new Error('Output storage unavailable');
  await assert.rejects(
    executeCsvAttempt(filterJob, { ...files, registerOutput: () => Promise.reject(failure) }),
    failure,
  );
});

await test('parallel local registration reuses the same reference and rejects conflicting bytes', async (t) => {
  const { directory, files, filtered } = await localExample(t, 'input-valid.csv');
  assert.ok(filtered?.outcome === 'SUCCEEDED');
  const content = await files.readInput(filtered.output);
  const attempt = '50000000-0000-4000-8000-000000000003';
  const [first, second] = await Promise.all([
    files.registerOutput(attempt, content),
    files.registerOutput(attempt, content),
  ]);
  assert.deepEqual(first, second);
  await assert.rejects(files.registerOutput(attempt, new Uint8Array([0])), /different registered output/);
  assert.deepEqual(await files.readInput(first), content);
  assert.deepEqual((await readdir(directory)).sort(), [validateId + '.csv', filterId + '.csv', attempt + '.csv']);
});
