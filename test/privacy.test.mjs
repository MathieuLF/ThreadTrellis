import assert from 'node:assert/strict';
import test from 'node:test';

import {
  CONFIG,
  CORE,
  createController,
  createStore,
  createTransport,
} from '../src/engine.mjs';

function createMemoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));

  return {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
    removeItem(key) {
      values.delete(key);
    },
  };
}

function createValidCheckpoint(overrides = {}) {
  const source = 'g-p-11111111111111111111111111111111';
  const destination = 'g-p-22222222222222222222222222222222';
  const conversation = '33333333-3333-4333-8333-333333333333';

  return {
    schema: 3,
    id: '44444444-4444-4444-8444-444444444444',
    revision: 2,
    scope: {
      userId: 'user-private-sentinel',
      accountId: 'account-private-sentinel',
    },
    mode: 'merge',
    sources: [source],
    destination,
    total: 1,
    pending: [],
    done: [{
      id: conversation,
      source,
      outcome: 'moved',
      proof: 'structure',
      verifiedAt: '2026-11-27T12:01:00.000Z',
    }],
    startedAt: '2026-11-27T12:00:00.000Z',
    updatedAt: '2026-11-27T12:01:00.000Z',
    inFlight: null,
    block: null,
    timing: {samples: 1, averageMs: 2500},
    migratedFrom: null,
    ...overrides,
  };
}

function createControllerForStorage(storage) {
  return createController({
    storage,
    locks: {request: async (_name, _options, callback) => callback({name: 'test-lock'})},
    fetch: async () => {
      throw new Error('Network access is not expected in this test.');
    },
    crypto: globalThis.crypto,
    confirm: async () => false,
  });
}

test('summary reports do not expose recovery records or stable identifiers', () => {
  const checkpoint = createValidCheckpoint();
  const storage = createMemoryStorage({
    [CONFIG.checkpointKey]: JSON.stringify(checkpoint),
  });
  const controller = createControllerForStorage(storage);

  const report = controller.getReport();
  const serialized = JSON.stringify(report);

  assert.ok(report, 'a completed operation should have a summary report');
  assert.equal(report.job, undefined, 'the durable checkpoint must not be embedded');
  assert.doesNotMatch(serialized, /user-private-sentinel/);
  assert.doesNotMatch(serialized, /account-private-sentinel/);
  assert.doesNotMatch(serialized, /g-p-11111111111111111111111111111111/);
  assert.doesNotMatch(serialized, /33333333-3333-4333-8333-333333333333/);
  assert.doesNotMatch(serialized, /titleHash|structureHash/i);
});

test('corrupt-checkpoint diagnostics never echo unvalidated storage bytes', () => {
  const secret = 'BEGIN PRIVATE SENTINEL VALUE';
  const raw = `{this is not JSON: ${secret}}`;
  const storage = createMemoryStorage({[CONFIG.checkpointKey]: raw});
  const controller = createControllerForStorage(storage);

  const diagnostic = controller.getReport();
  const serialized = JSON.stringify(diagnostic);

  assert.ok(diagnostic, 'a diagnostic should remain available');
  assert.equal(diagnostic.raw, undefined);
  assert.doesNotMatch(serialized, /BEGIN PRIVATE SENTINEL VALUE/);
  assert.equal(diagnostic.status, 'unreadable-checkpoint');
  assert.ok(Number.isSafeInteger(diagnostic.savedBytes));
  assert.ok(diagnostic.savedBytes > 0);
});

test('session parsing rejects control characters in bearer tokens', () => {
  assert.throws(
    () => CORE.parseSession({
      accessToken: 'printable-prefix\u0000hidden-suffix',
      user: {id: 'user-1'},
    }),
    /session|token|identifiable/i,
  );
});

test('transport accepts only the intended same-origin route shapes', () => {
  const storage = createMemoryStorage();
  const store = createStore(storage);
  const state = {stopRequested: false, waitUntil: 0, waitReason: ''};
  const transport = createTransport({
    storage,
    fetch: async () => {
      throw new Error('Network access is not expected in this test.');
    },
  }, store, state);

  assert.equal(transport.routeAllowed('GET', '/api/auth/session'), true);
  assert.equal(transport.routeAllowed('GET', '//attacker.invalid/api/auth/session'), false);
  assert.equal(transport.routeAllowed('GET', 'https://attacker.invalid/api/auth/session'), false);
  assert.equal(transport.routeAllowed('GET', '/api/auth/session?unexpected=true'), false);
  assert.equal(transport.routeAllowed('GET', '/backend-api/conversation/33333333-3333-4333-8333-333333333333?x=1'), false);
  assert.equal(transport.routeAllowed('POST', '/backend-api/conversation/33333333-3333-4333-8333-333333333333'), false);
});

test('transport fetches absolute same-origin URLs without a referrer', async () => {
  const storage = createMemoryStorage();
  const store = createStore(storage);
  const state = {stopRequested: false, waitUntil: 0, waitReason: ''};
  const calls = [];
  const responses = [
    {accessToken: 'opaque-printable-token', user: {id: 'user-1'}},
    {items: [], cursor: null},
  ];
  const transport = createTransport({
    storage,
    now: () => 1_800_000_000_000,
    sleep: async () => {},
    fetch: async (url, init) => {
      calls.push({url, init});
      return new Response(JSON.stringify(responses.shift()), {
        status: 200,
        headers: {'Content-Type': 'application/json; charset=utf-8'},
      });
    },
  }, store, state, {...CONFIG, requestIntervalMs: 0});

  await transport.authenticate();
  await transport.get('/backend-api/gizmos/snorlax/sidebar?owned_only=true');

  assert.deepEqual(calls.map(({url}) => url), [
    `${CONFIG.origin}/api/auth/session`,
    `${CONFIG.origin}/backend-api/gizmos/snorlax/sidebar?owned_only=true`,
  ]);
  for (const {init} of calls) {
    assert.equal(init.redirect, 'error');
    assert.equal(init.referrerPolicy, 'no-referrer');
    assert.equal(init.credentials, 'same-origin');
  }
  assert.equal(new Headers(calls[0].init.headers).has('Authorization'), false);
  assert.equal(
    new Headers(calls[1].init.headers).get('Authorization'),
    'Bearer opaque-printable-token',
  );
});
