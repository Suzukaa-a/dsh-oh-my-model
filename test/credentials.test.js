import test from 'node:test';
import assert from 'node:assert/strict';
import { credentialOperation } from '../credentials.js';

function fixture() {
  const values = new Map();
  const calls = [];
  const store = {
    async describe(ref) { calls.push(['describe', ref]); return { configured: values.has(ref), writable: true, source: 'fixture', value: values.get(ref) }; },
    async set(ref, value) { calls.push(['set', ref]); values.set(ref, value); },
    async unset(ref) { calls.push(['unset', ref]); values.delete(ref); },
  };
  return { ctx: { get: () => store }, store, values, calls };
}

test('credential operations write to the store and return metadata only', async () => {
  const { ctx, values } = fixture();
  const secret = 'test-secret-never-echo';
  const written = await credentialOperation(ctx, { action: 'set', ref: 'GATEWAY_API_KEY', value: secret });
  assert.equal(values.get('GATEWAY_API_KEY'), secret);
  assert.deepEqual(written, { status: 200, payload: { ok: true, info: { configured: true, writable: true, source: 'fixture' } } });
  const described = await credentialOperation(ctx, { action: 'describe', ref: 'GATEWAY_API_KEY' });
  assert.equal(JSON.stringify(described).includes(secret), false);
  const removed = await credentialOperation(ctx, { action: 'unset', ref: 'GATEWAY_API_KEY' });
  assert.equal(removed.payload.info.configured, false);
  assert.equal(values.size, 0);
});

test('malformed credential requests never reach the store', async () => {
  const { ctx, calls } = fixture();
  for (const body of [
    {}, { action: 'read', ref: 'KEY' }, { action: 'describe', ref: '../KEY' },
    { action: 'set', ref: 'KEY', value: '' }, { action: 'set', ref: 'KEY', value: '   ' },
    { action: 'set', ref: 'KEY', value: 123 }, { action: 'set', ref: 'KEY', value: 'x'.repeat(65537) },
  ]) assert.equal((await credentialOperation(ctx, body)).status, 400);
  assert.deepEqual(calls, []);
});

test('credentials unavailable and store failures produce redacted responses', async () => {
  assert.equal((await credentialOperation({ get: () => undefined }, { action: 'describe', ref: 'KEY' })).status, 503);
  const { ctx, store } = fixture();
  store.set = async (_ref, value) => { throw new Error(`store refused ${value}`); };
  const result = await credentialOperation(ctx, { action: 'set', ref: 'KEY', value: 'private-value' });
  assert.equal(result.status, 500);
  assert.equal(JSON.stringify(result).includes('private-value'), false);
});
