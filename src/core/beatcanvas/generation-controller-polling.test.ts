import assert from 'node:assert/strict';
import test from 'node:test';

import { pollGenerationUntilComplete } from './generation-controller';

const statusLabels = {
  idle: 'Idle',
  pending: 'Pending',
  processing: 'Processing',
  succeeded: 'Succeeded',
  failed: 'Failed',
};

test('retries transient status failures and returns the eventual output', async () => {
  let attempts = 0;
  let sleeps = 0;
  const output = { resultUrl: '/api/app/projects/p/assets/video-1' };

  const result = await pollGenerationUntilComplete({
    wmTaskId: 'generation-1',
    modelId: 'seedance-2',
    statusLabels,
    translate: (key) => key,
    pollIntervalMs: 1,
    sleepImpl: async () => {
      sleeps += 1;
    },
    getEffectStatusImpl: async () => {
      attempts += 1;
      if (attempts <= 2) {
        return {
          ok: false,
          status: 500,
          data: { error: 'Failed to query task status.' },
        };
      }
      return {
        ok: true,
        status: 200,
        data: { status: 'succeeded', output },
      };
    },
  });

  assert.deepEqual(result, output);
  assert.equal(attempts, 3);
  assert.equal(sleeps, 2);
});

test('does not retry a permanent status request error', async () => {
  let attempts = 0;

  await assert.rejects(
    () =>
      pollGenerationUntilComplete({
        wmTaskId: 'missing-generation',
        modelId: 'seedance-2',
        statusLabels,
        translate: (key) => key,
        sleepImpl: async () => undefined,
        getEffectStatusImpl: async () => {
          attempts += 1;
          return {
            ok: false,
            status: 404,
            data: { error: 'Generation not found.' },
          };
        },
      }),
    /Generation not found/
  );
  assert.equal(attempts, 1);
});

const pollWith = (outputs: Array<{ status: string; output?: unknown }>) => {
  let i = 0;
  return pollGenerationUntilComplete({
    wmTaskId: 'chain-1',
    modelId: 'progen-video',
    statusLabels,
    translate: (key) => key,
    maxAttempts: 3,
    sleepImpl: async () => undefined,
    getEffectStatusImpl: async () => ({
      ok: true,
      status: 200,
      data: outputs[Math.min(i++, outputs.length - 1)] as never,
    }),
  });
};

test('a chain that keeps making progress is not timed out', async () => {
  const steps = [10, 10, 20, 20, 30, 30, 40, 40, 50].map((progress) => ({
    status: 'processing',
    output: { progress },
  }));
  const done = { result_url: '/stitched.mp4', progress: 100 };
  assert.deepEqual(await pollWith([...steps, { status: 'succeeded', output: done }]), done);
});

test('a task whose progress stops still times out', async () => {
  await assert.rejects(
    () => pollWith([{ status: 'processing', output: { progress: 40 } }]),
    /messages\.taskTimeout/
  );
});
