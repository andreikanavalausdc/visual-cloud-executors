import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';

import {
  SendTaskFailureCommand,
  SendTaskHeartbeatCommand,
  SendTaskSuccessCommand,
  SFNClient,
  TaskTimedOut,
} from '@aws-sdk/client-sfn';
import { DeleteMessageCommand, SQSClient } from '@aws-sdk/client-sqs';

import aws from '../src/aws/aws-attempt.js';
import type { RuntimeEnvironment } from '../src/aws/contracts/types/runtime-environment.type.js';
import worker from '../src/aws/process-worker-message.js';
import executors from '../src/index.js';
import { dispatch } from './fixtures/attempt-dispatch.mjs';
import { splitPng } from './png-fixtures.mjs';

const settings = {
  RUNS_ORIGIN: 'https://runs.example.test',
  AWS_EXECUTOR_TOKEN: 'a'.repeat(43),
  UPLOADS_ORIGIN: 'https://uploads.example.test',
  UPLOADS_INTERNAL_TOKEN: 'b'.repeat(43),
  AWS_ATTEMPT_QUEUE_URL: 'https://queue.example.test/attempts',
};
const payload = { attempt_id: dispatch.job.attempt_id, task_token: randomUUID() };

await test('only an explicitly cancelled 204 closes an unclaimed AWS task without work or telemetry', async (t) => {
  const commands: unknown[] = [];
  const requests: string[] = [];
  const logs = t.mock.method(console, 'info', () => undefined);
  let marker: string | undefined;
  t.mock.method(SFNClient.prototype, 'send', (command: unknown) => {
    commands.push(command);
    return Promise.resolve({});
  });
  t.mock.method(globalThis, 'fetch', (url: string) => {
    requests.push(url);
    const headers = marker === undefined ? undefined : { 'x-attempt-cancelled': marker };
    return Promise.resolve(new Response(null, { status: 204, headers }));
  });

  for (marker of [undefined, 'false', 'true']) {
    commands.length = 0;
    requests.length = 0;
    await aws.executeAwsAttempt(settings, 'WORKER', payload);
    assert.deepEqual(requests, [settings.RUNS_ORIGIN + '/internal/v1/attempts/' + payload.attempt_id + '/claim']);
    assert.equal(logs.mock.callCount(), 0);
    assert.ok(commands[0] instanceof SendTaskHeartbeatCommand);
    assert.equal(commands.length, marker === 'true' ? 2 : 1);
    if (marker === 'true') {
      const callback = commands[1];
      assert.ok(callback instanceof SendTaskSuccessCommand && callback.input.output);
      assert.equal(callback.input.taskToken, payload.task_token);
      assert.deepEqual(JSON.parse(callback.input.output), {
        contract_version: 1,
        attempt_id: payload.attempt_id,
        outcome: 'CANCELLED',
      });
    }
  }
});

await test('AWS confirms cancelled image attempts through the task result and keeps measurements', async (t) => {
  const image = {
    owner_id: dispatch.owner_id,
    cancellation: true,
    job: {
      contract_version: 1,
      attempt_id: payload.attempt_id,
      input_kind: 'IMAGE',
      input: dispatch.job.input,
      operation_version: 1,
      operation_code: 'export',
      parameters: { format: 'PNG' },
    },
  };
  const endpoint = settings.RUNS_ORIGIN + '/internal/v1/attempts/' + payload.attempt_id;
  const callbacks: unknown[] = [];
  const probes: RequestInit[] = [];
  let measurements = 0;
  let outputs = 0;
  t.mock.method(SFNClient.prototype, 'send', (command: unknown) => {
    if (!(command instanceof SendTaskHeartbeatCommand)) callbacks.push(command);
    return Promise.resolve({});
  });
  t.mock.method(globalThis, 'fetch', (url: string, init: RequestInit) => {
    if (url === endpoint + '/claim') return Promise.resolve(Response.json(image));
    if (url === endpoint + '/cancellation') {
      probes.push(init);
      return Promise.resolve(Response.json({ cancel_requested: probes.length === 3 }));
    }
    if (url === endpoint + '/measurements') {
      measurements++;
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    if (url.endsWith('/output')) {
      outputs++;
      return Promise.resolve(Response.json({ upload_id: randomUUID() }));
    }
    return Promise.resolve(new Response(splitPng));
  });

  for (const environment of ['LAMBDA', 'WORKER', 'FARGATE'] satisfies RuntimeEnvironment[]) {
    probes.length = 0;
    await aws.executeAwsAttempt(settings, environment, payload);
    assert.equal(probes.length, 3);
    for (const probe of probes) {
      assert.equal(probe.method, 'POST');
      assert.equal(new Headers(probe.headers).get('authorization'), 'Bearer ' + settings.AWS_EXECUTOR_TOKEN);
      assert.equal(probe.body, JSON.stringify({ environment }));
      assert.equal(probe.redirect, 'error');
    }
    const command = callbacks.shift();
    assert.ok(command instanceof SendTaskSuccessCommand && command.input.output);
    assert.equal(command.input.taskToken, payload.task_token);
    assert.deepEqual(JSON.parse(command.input.output), {
      contract_version: 1,
      attempt_id: payload.attempt_id,
      outcome: 'CANCELLED',
    });
  }
  assert.equal(measurements, 3);
  assert.equal(outputs, 0);
});

await test('an unreachable Runs checkpoint fails the AWS task without reading input or confirming cancellation', async (t) => {
  const callbacks: unknown[] = [];
  const requests: string[] = [];
  t.mock.method(SFNClient.prototype, 'send', (command: unknown) => {
    if (!(command instanceof SendTaskHeartbeatCommand)) callbacks.push(command);
    return Promise.resolve({});
  });
  t.mock.method(globalThis, 'fetch', (url: string) => {
    if (url.endsWith('/measurements')) return Promise.resolve(new Response(null, { status: 204 }));
    requests.push(url);
    if (url.endsWith('/claim')) return Promise.resolve(Response.json({ ...dispatch, cancellation: true }));
    return Promise.reject(new Error('Connection lost'));
  });
  await aws.executeAwsAttempt(settings, 'WORKER', payload);
  const endpoint = settings.RUNS_ORIGIN + '/internal/v1/attempts/' + payload.attempt_id;
  assert.deepEqual(requests, [endpoint + '/claim', endpoint + '/cancellation']);
  assert.equal(callbacks.length, 1);
  assert.ok(callbacks[0] instanceof SendTaskFailureCommand);
  assert.equal(callbacks[0].input.error, 'ExecutorFailed');
});

await test('a closed Step Functions task exits before requesting a claim', async (t) => {
  const request = t.mock.method(globalThis, 'fetch', () => Promise.reject(new Error('Unexpected claim')));
  t.mock.method(SFNClient.prototype, 'send', () =>
    Promise.reject(new TaskTimedOut({ $metadata: {}, message: 'Closed' })),
  );

  await aws.executeAwsAttempt(settings, 'LAMBDA', payload);

  assert.equal(request.mock.callCount(), 0);
});

await test('Step Functions receives a FAILED result for CSV errors and task failure for execution errors', async (t) => {
  const callbacks: unknown[] = [];
  let readStatus = 200;

  t.mock.method(SFNClient.prototype, 'send', (command: unknown) => {
    if (!(command instanceof SendTaskHeartbeatCommand)) {
      callbacks.push(command);
    }

    return Promise.resolve({});
  });
  t.mock.method(globalThis, 'fetch', (url: string) => {
    if (url.endsWith('/claim')) {
      return Promise.resolve(Response.json(dispatch));
    }

    if (url.endsWith('/measurements')) {
      return Promise.resolve(new Response(null, { status: 204 }));
    }

    return Promise.resolve(new Response('item,item\nA,B\n', { status: readStatus }));
  });

  await aws.executeAwsAttempt(settings, 'FARGATE', payload);
  readStatus = 503;
  await aws.executeAwsAttempt(settings, 'FARGATE', payload);

  assert.equal(callbacks.length, 2);
  const [rejected, failed] = callbacks;

  assert.ok(rejected instanceof SendTaskSuccessCommand && rejected.input.output);
  const result = executors.attemptResultV1Schema.parse(JSON.parse(rejected.input.output));

  assert.equal(result.outcome, 'FAILED');
  assert.equal(result.error.code, 'INPUT_CSV_INVALID');
  assert.ok(failed instanceof SendTaskFailureCommand);
  assert.equal(failed.input.error, 'ExecutorFailed');
});

await test('Worker retains the message on a callback error and acknowledges a duplicate claim on redelivery', async (t) => {
  const client = new SQSClient({});
  const message = { Body: JSON.stringify(payload), ReceiptHandle: randomUUID() };
  const events: string[] = [];
  let claimed = false;

  t.after(() => client.destroy());
  t.mock.method(client, 'send', (command: unknown) => {
    assert.ok(command instanceof DeleteMessageCommand);
    assert.equal(command.input.ReceiptHandle, message.ReceiptHandle);
    events.push('delete');

    return Promise.resolve({});
  });
  t.mock.method(SFNClient.prototype, 'send', (command: unknown) => {
    if (command instanceof SendTaskHeartbeatCommand) {
      events.push('heartbeat');
      return Promise.resolve({});
    }

    assert.ok(command instanceof SendTaskSuccessCommand);
    events.push('callback');

    return Promise.reject(new Error('Callback lost'));
  });
  t.mock.method(globalThis, 'fetch', (url: string) => {
    if (url.endsWith('/claim')) {
      events.push('claim');

      if (claimed) {
        return Promise.resolve(new Response(null, { status: 204 }));
      }

      claimed = true;
      return Promise.resolve(Response.json(dispatch));
    }

    if (url.endsWith('/measurements')) {
      return Promise.resolve(new Response(null, { status: 204 }));
    }

    if (url.endsWith('/output')) {
      events.push('register');
      return Promise.resolve(Response.json({ upload_id: randomUUID() }));
    }

    events.push('read');
    return Promise.resolve(new Response('item,price\nA,5\n'));
  });

  await assert.rejects(worker.processWorkerMessage(client, settings, message), /Callback lost/);
  assert.deepEqual(events, ['heartbeat', 'claim', 'read', 'register', 'callback']);

  events.length = 0;
  await worker.processWorkerMessage(client, settings, message);
  assert.deepEqual(events, ['heartbeat', 'claim', 'delete']);
});

await test('a mismatched claim fails the task without processing a different attempt', async (t) => {
  const commands: unknown[] = [];
  const unrelated = { owner_id: dispatch.owner_id, job: { ...dispatch.job, attempt_id: randomUUID() } };
  const request = t.mock.method(globalThis, 'fetch', () => Promise.resolve(Response.json(unrelated)));

  t.mock.method(SFNClient.prototype, 'send', (command: unknown) => {
    commands.push(command);

    if (command instanceof SendTaskFailureCommand) {
      return Promise.reject(new TaskTimedOut({ $metadata: {}, message: 'Closed during callback' }));
    }

    return Promise.resolve({});
  });

  await aws.executeAwsAttempt(settings, 'LAMBDA', payload);

  assert.equal(request.mock.callCount(), 1);
  assert.equal(commands.length, 2);
  assert.ok(commands[0] instanceof SendTaskHeartbeatCommand);
  assert.ok(commands[1] instanceof SendTaskFailureCommand);
  assert.equal(commands[1].input.taskToken, payload.task_token);
});
