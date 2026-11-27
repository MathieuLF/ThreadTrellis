import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import test from 'node:test';

import { CONFIG, createController } from '../src/engine.mjs';

const ORIGIN = 'https://chatgpt.com';
const SOURCE = `g-p-${'a'.repeat(32)}`;
const DESTINATION = `g-p-${'b'.repeat(32)}`;
const CHAT = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
const CHECKPOINT_KEY = CONFIG.checkpointKey;

function jsonResponse(value, status = 200, extraHeaders = {}) {
  const text = JSON.stringify(value);
  const headers = new Headers({
    'Content-Type': 'application/json',
    'Content-Length': String(Buffer.byteLength(text)),
    ...extraHeaders,
  });
  return {
    ok: status >= 200 && status < 300,
    status,
    headers,
    body: null,
    text: async () => text,
  };
}

function emptyResponse(status = 204) {
  return {
    ok: true,
    status,
    headers: new Headers(),
    body: null,
    text: async () => '',
  };
}

function accessToken(accountId) {
  const claims = {
    'https://api.openai.com/auth': { chatgpt_account_id: accountId },
  };
  return `header.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`;
}

function session(accountId = 'account-one', userId = 'user-one') {
  return { accessToken: accessToken(accountId), user: { id: userId } };
}

function projectList(cursor = null) {
  return {
    items: [
      { gizmo: { id: SOURCE, display: { name: 'Source' } } },
      { gizmo: { id: DESTINATION, display: { name: 'Destination' } } },
    ],
    cursor,
  };
}

function conversationList(cursor = null) {
  return {
    items: [{ id: CHAT, title: 'Synthetic conversation', gizmo_id: SOURCE, is_archived: false }],
    cursor,
  };
}

function conversation(project) {
  return {
    id: CHAT,
    conversation_id: CHAT,
    gizmo_id: project,
    is_archived: false,
    title: 'Synthetic conversation',
    mapping: {
      root: {
        id: 'root',
        parent: null,
        children: [],
        message: { id: 'message-one', author: { role: 'user' } },
      },
    },
  };
}

function memoryStorage() {
  const values = new Map();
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

function exclusiveLocks() {
  return {
    async request(_name, _options, callback) {
      return callback({ mode: 'exclusive' });
    },
  };
}

function createFixture(options = {}) {
  const storage = options.storage ?? memoryStorage();
  const calls = [];
  const logs = [];
  let currentProject = SOURCE;
  let currentAccount = 'account-one';
  let now = Date.parse('2026-11-27T17:00:00.000Z');
  let uuidCounter = 0;

  const fixture = {
    storage,
    calls,
    logs,
    get currentProject() {
      return currentProject;
    },
    set currentProject(value) {
      currentProject = value;
    },
    setAccount(value) {
      currentAccount = value;
    },
  };

  const defaultFetch = async (input, init = {}) => {
    const url = new URL(String(input), ORIGIN);
    const method = init.method ?? 'GET';
    const call = { url, method, init };
    calls.push(call);

    if (url.pathname === '/api/auth/session') return jsonResponse(session(currentAccount));
    if (url.pathname === '/backend-api/gizmos/snorlax/sidebar') return jsonResponse(projectList());
    if (url.pathname === `/backend-api/gizmos/${SOURCE}/conversations`) return jsonResponse(conversationList());
    if (url.pathname === `/backend-api/conversation/${CHAT}` && method === 'GET') {
      return jsonResponse(conversation(currentProject));
    }
    if (url.pathname === `/backend-api/conversation/${CHAT}` && method === 'PATCH') {
      const body = JSON.parse(init.body);
      currentProject = body.gizmo_id === '' ? null : body.gizmo_id;
      return emptyResponse();
    }
    throw new Error(`Unexpected request: ${method} ${url.pathname}${url.search}`);
  };

  const fetch = options.fetch
    ? (input, init) => options.fetch({
      input,
      init,
      fixture,
      defaultFetch,
      url: new URL(String(input), ORIGIN),
      method: init?.method ?? 'GET',
    })
    : defaultFetch;

  const controller = createController({
    storage,
    locks: exclusiveLocks(),
    fetch,
    crypto: {
      subtle: webcrypto.subtle,
      randomUUID() {
        uuidCounter += 1;
        return `11111111-1111-1111-1111-${String(uuidCounter).padStart(12, '0')}`;
      },
    },
    now: () => now,
    sleep: async (milliseconds) => {
      now += Math.max(0, milliseconds);
      await options.onSleep?.({ milliseconds, fixture });
    },
    confirm: options.confirm
      ? (plan) => options.confirm({ plan, fixture, advance: (milliseconds) => { now += milliseconds; } })
      : async () => true,
    onLog: (message) => logs.push(message),
    config: {
      requestIntervalMs: 0,
      betweenMovesMs: 0,
      verificationPollMs: 0,
      verificationBudgetMs: 10_000,
      requestTimeoutMs: 10_000,
      getRetries: 0,
      rateRetries: 0,
      ...options.config,
    },
  });

  fixture.controller = controller;
  return fixture;
}

async function prepare(fixture, mode = 'merge') {
  const { controller } = fixture;
  assert.equal(await controller.loadProjects(), true);
  assert.equal(controller.setSelection({
    mode,
    sources: [SOURCE],
    destination: mode === 'merge' ? DESTINATION : '',
  }), true);
  assert.equal(await controller.preview(), true);
  assert.equal(controller.state.inventory.length, 1);
}

function patchCalls(fixture) {
  return fixture.calls.filter((call) => call.method === 'PATCH');
}

for (const [mode, expectedTarget] of [['merge', DESTINATION], ['extract', '']]) {
  test(`${mode} moves a conversation and records verified completion`, async () => {
    const fixture = createFixture();
    await prepare(fixture, mode);

    assert.equal(await fixture.controller.run(), true);
    assert.equal(patchCalls(fixture).length, 1);
    assert.deepEqual(JSON.parse(patchCalls(fixture)[0].init.body), { gizmo_id: expectedTarget });
    assert.equal(fixture.controller.state.job.pending.length, 0);
    assert.equal(fixture.controller.state.job.done.length, 1);
    assert.equal(fixture.controller.state.job.done[0].outcome, 'moved');
    assert.equal(fixture.controller.state.job.done[0].proof, 'structure');
    assert.equal(fixture.controller.state.job.inFlight, null);
    assert.equal(fixture.controller.state.job.block, null);
  });
}

test('a write applied before a network failure is reconciled by a read', async () => {
  const fixture = createFixture({
    async fetch(context) {
      if (context.method === 'PATCH') {
        context.fixture.calls.push({ url: context.url, method: context.method, init: context.init });
        const body = JSON.parse(context.init.body);
        context.fixture.currentProject = body.gizmo_id;
        throw new TypeError('Synthetic connection loss after commit');
      }
      return context.defaultFetch(context.input, context.init);
    },
  });
  await prepare(fixture);

  assert.equal(await fixture.controller.run(), true);
  assert.equal(patchCalls(fixture).length, 1);
  assert.equal(fixture.controller.state.job.pending.length, 0);
  assert.equal(fixture.controller.state.job.done[0].outcome, 'reconciled');
  assert.equal(fixture.controller.state.job.done[0].proof, 'structure');
});

test('account drift after preview prevents checkpoint creation and PATCH', async () => {
  const fixture = createFixture();
  await prepare(fixture);
  fixture.setAccount('account-two');

  assert.equal(await fixture.controller.run(), false);
  assert.match(fixture.controller.state.lastError, /account|workspace/i);
  assert.equal(fixture.controller.state.job, null);
  assert.equal(fixture.storage.getItem(CHECKPOINT_KEY), null);
  assert.equal(patchCalls(fixture).length, 0);
});

test('a preview that expires while confirmation is open cannot create a checkpoint', async () => {
  const fixture = createFixture({
    confirm({ advance }) {
      advance(CONFIG.previewMaxAgeMs + 1);
      return true;
    },
  });
  await prepare(fixture);

  assert.equal(await fixture.controller.run(), false);
  assert.match(fixture.controller.state.lastError, /preview.*expir/i);
  assert.equal(fixture.controller.state.job, null);
  assert.equal(fixture.storage.getItem(CHECKPOINT_KEY), null);
  assert.equal(patchCalls(fixture).length, 0);
});

test('a checkpoint conflict discovered during preflight prevents PATCH', async () => {
  let conflictInjected = false;
  const fixture = createFixture({
    async fetch(context) {
      if (!conflictInjected && context.method === 'GET' && context.url.pathname === `/backend-api/conversation/${CHAT}`) {
        conflictInjected = true;
        const job = JSON.parse(context.fixture.storage.getItem(CHECKPOINT_KEY));
        job.revision += 1;
        job.updatedAt = '2026-11-27T17:00:01.000Z';
        context.fixture.storage.setItem(CHECKPOINT_KEY, JSON.stringify(job));
      }
      return context.defaultFetch(context.input, context.init);
    },
  });
  await prepare(fixture);

  assert.equal(await fixture.controller.run(), false);
  assert.match(fixture.controller.state.lastError, /another tab|checkpoint changed/i);
  assert.equal(patchCalls(fixture).length, 0);
});

test('a conflict during PATCH pacing leaves the operation prepared and unsent', async () => {
  let conflictInjected = false;
  const fixture = createFixture({
    config: { requestIntervalMs: 100 },
    onSleep({ fixture: current }) {
      if (conflictInjected || current.controller.state.job?.inFlight?.phase !== 'prepared') return;
      conflictInjected = true;
      const job = JSON.parse(current.storage.getItem(CHECKPOINT_KEY));
      job.revision += 1;
      job.updatedAt = '2026-11-27T17:00:02.000Z';
      current.storage.setItem(CHECKPOINT_KEY, JSON.stringify(job));
    },
  });
  await prepare(fixture);

  assert.equal(await fixture.controller.run(), false);
  assert.equal(conflictInjected, true);
  assert.equal(patchCalls(fixture).length, 0);
  assert.equal(fixture.controller.state.job.inFlight?.phase, 'prepared');
  assert.match(fixture.controller.state.lastError, /another tab|checkpoint changed/i);
});

test('a repeated conversation cursor rejects the preview without a partial inventory', async () => {
  const fixture = createFixture({
    async fetch(context) {
      if (context.url.pathname === `/backend-api/gizmos/${SOURCE}/conversations`) {
        context.fixture.calls.push({ url: context.url, method: context.method, init: context.init });
        if (context.url.searchParams.get('cursor') === '0') {
          return jsonResponse(conversationList('again'));
        }
        return jsonResponse({ items: [], cursor: 'again' });
      }
      return context.defaultFetch(context.input, context.init);
    },
  });
  assert.equal(await fixture.controller.loadProjects(), true);
  assert.equal(fixture.controller.setSelection({ mode: 'merge', sources: [SOURCE], destination: DESTINATION }), true);

  assert.equal(await fixture.controller.preview(), false);
  assert.match(fixture.controller.state.lastError, /pagination.*repeated/i);
  assert.equal(fixture.controller.state.previewReady, false);
  assert.deepEqual(fixture.controller.state.inventory, []);
  assert.equal(patchCalls(fixture).length, 0);
});

test('an uncertain sent write remains blocked and is never replayed automatically', async () => {
  const fixture = createFixture({
    async fetch(context) {
      if (context.method === 'PATCH') {
        context.fixture.calls.push({ url: context.url, method: context.method, init: context.init });
        throw new TypeError('Synthetic failure before commit confirmation');
      }
      return context.defaultFetch(context.input, context.init);
    },
  });
  await prepare(fixture);

  assert.equal(await fixture.controller.run(), false);
  assert.equal(patchCalls(fixture).length, 1);
  assert.equal(fixture.controller.state.job.inFlight?.phase, 'sent');
  assert.equal(fixture.controller.state.job.block?.code, 'uncertain');

  assert.equal(await fixture.controller.recheck(), false);
  assert.equal(patchCalls(fixture).length, 1);
  assert.equal(fixture.controller.state.job.inFlight?.phase, 'sent');
  assert.equal(fixture.controller.state.job.block?.code, 'uncertain');

  assert.equal(await fixture.controller.run(), false);
  assert.equal(patchCalls(fixture).length, 1);
  assert.equal(fixture.controller.state.job.pending.length, 1);

  // The previously sent request becomes visible later, without another write.
  fixture.currentProject = DESTINATION;
  assert.equal(await fixture.controller.recheck(), true);
  assert.equal(patchCalls(fixture).length, 1);
  assert.equal(fixture.controller.state.job.done[0].outcome, 'reconciled');
});

test('a legacy checkpoint can be converted, reviewed, and resumed', async () => {
  const storage = memoryStorage();
  const timestamp = '2026-11-27T17:00:00.000Z';
  storage.setItem(CHECKPOINT_KEY, JSON.stringify({
    schema: 2,
    mode: 'merge',
    sources: [SOURCE],
    destination: DESTINATION,
    total: 1,
    pending: [{id: CHAT, source: SOURCE}],
    done: [],
    userKey: 'user-one',
    startedAt: timestamp,
    updatedAt: timestamp,
  }));
  const fixture = createFixture({storage});
  const {controller} = fixture;

  assert.equal(await controller.run(), false);
  assert.equal(await controller.migrateLegacy(), true);
  assert.equal(controller.state.job.schema, 3);
  assert.equal(controller.state.job.block.code, 'legacy-review');
  assert.equal(await controller.recheck(), true);
  assert.equal(patchCalls(fixture).length, 0);
  assert.equal(await controller.run(), true);
  assert.equal(patchCalls(fixture).length, 1);
});

test('a failed intent commit prevents the write and preserves the prepared checkpoint', async () => {
  const storage = memoryStorage();
  const save = storage.setItem;
  storage.setItem = (key, value) => {
    if (key === CHECKPOINT_KEY && JSON.parse(value).inFlight?.phase === 'sent') {
      throw new Error('Synthetic storage quota');
    }
    save(key, value);
  };
  const fixture = createFixture({storage});
  await prepare(fixture);

  assert.equal(await fixture.controller.run(), false);
  assert.equal(patchCalls(fixture).length, 0);
  assert.equal(JSON.parse(storage.getItem(CHECKPOINT_KEY)).inFlight.phase, 'prepared');
  assert.equal(await fixture.controller.recheck(), true);
  assert.equal(fixture.controller.state.job.inFlight, null);
  assert.equal(patchCalls(fixture).length, 0);
});

test('a structural change after writing blocks the operation even at the destination', async () => {
  const fixture = createFixture({
    async fetch(context) {
      if (context.method === 'GET' && context.url.pathname === `/backend-api/conversation/${CHAT}` &&
        context.fixture.currentProject === DESTINATION) {
        const changed = conversation(DESTINATION);
        changed.mapping.root.message.id = 'changed-message';
        return jsonResponse(changed);
      }
      return context.defaultFetch(context.input, context.init);
    },
  });
  await prepare(fixture);

  assert.equal(await fixture.controller.run(), false);
  assert.equal(patchCalls(fixture).length, 1);
  assert.equal(fixture.controller.state.job.block.code, 'integrity');
  assert.equal(fixture.controller.state.job.done.length, 0);
  assert.equal(await fixture.controller.recheck(), false);
  assert.equal(patchCalls(fixture).length, 1);
});
