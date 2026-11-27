// ==UserScript==
// @name         ThreadTrellis
// @namespace    https://github.com/MathieuLF/ThreadTrellis
// @homepageURL  https://github.com/MathieuLF/ThreadTrellis
// @version      1.2.0
// @description  Preview and move ChatGPT conversations between projects or back to general history.
// @author       Mathieu Lapointe-Fiset
// @license      MIT
// @match        https://chatgpt.com/*
// @grant        none
// @run-at       document-idle
// @noframes
// ==/UserScript==

/*
 * Copyright (c) 2026 Mathieu Lapointe-Fiset. MIT license, see LICENSE.
 * Unofficial. Uses private, undocumented ChatGPT web interfaces.
 * No remote dependencies, telemetry, or built-in update mechanism.
 * Generated from src/engine.mjs and src/ui.mjs. Run npm run build to regenerate.
 */

(() => {
'use strict';

const CONFIG = Object.freeze({
  name: 'ThreadTrellis',
  version: '1.2.0',
  origin: 'https://chatgpt.com',
  // Legacy keys preserve recovery data and coordination across upgrades.
  checkpointKey: 'chatgpt-project-shuttle:v2:checkpoint',
  lockName: 'chatgpt-project-shuttle:v2:mutations',
  throttleKey: 'chatgpt-project-shuttle:v3:not-before',
  requestIntervalMs: 2200,
  betweenMovesMs: 4500,
  requestTimeoutMs: 30000,
  maxInteractiveWaitMs: 60000,
  verificationBudgetMs: 90000,
  verificationPolls: 4,
  verificationPollMs: 2200,
  getRetries: 3,
  rateRetries: 5,
  maxProjectPages: 500,
  maxProjects: 10000,
  maxChatPages: 2000,
  maxEntries: 20000,
  maxPreviewTextUnits: 4 * 1024 * 1024,
  maxNodes: 250000,
  maxResponseBytes: 32 * 1024 * 1024,
  maxCheckpointBytes: 8 * 1024 * 1024,
  previewMaxAgeMs: 15 * 60 * 1000,
});

class ProjectMoveError extends Error {
  constructor(code, message) { super(message); this.name = 'ProjectMoveError'; this.code = code; }
}
class HttpError extends ProjectMoveError {
  constructor(status, retryAfter = null) {
    super('http', `The server returned HTTP ${status}.`);
    this.status = status; this.retryAfter = retryAfter;
  }
}
const fail = (code, message) => { throw new ProjectMoveError(code, message); };
const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const string = (value, max = 256) => typeof value === 'string' && value.length > 0 && value.length <= max;
const isoDate = (value) => typeof value === 'string' && /^\d{4}-\d\d-\d\dT/.test(value) && Number.isFinite(Date.parse(value));
const chatKey = (id) => typeof id === 'string' ? id.replace(/-/g, '').toLowerCase() : '';
const equalScope = (a, b) => !!a && !!b && a.userId === b.userId && a.accountId === b.accountId;
const errorMessage = (error) => error instanceof ProjectMoveError ? error.message : 'An unexpected error stopped the operation. Your local checkpoint is still available.';

const CORE = Object.freeze({
  isProjectId: (id) => typeof id === 'string' && /^g-p-[\da-f]{32}$/i.test(id),
  isChatId: (id) => typeof id === 'string' && /^(?:[\da-f]{32}|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/i.test(id),
  chatKey,
  equalScope,
  targetId: (mode, destination) => mode === 'extract' ? '' : destination,
  isAtTarget(value, mode, destination) {
    // An absent field is NOT evidence that a chat is outside a project.
    return mode === 'extract' ? value === null || value === '' : typeof value === 'string' && value === destination;
  },
  parseRetryAfter(raw, now = Date.now()) {
    if (typeof raw !== 'string' || !raw.trim()) return null;
    const value = raw.trim();
    if (/^\d+(?:\.\d+)?$/.test(value)) {
      const ms = Math.ceil(Number(value) * 1000);
      if (!Number.isSafeInteger(ms) || ms > 8640000000000000 - now - 1000)
        fail('cooldown', 'The server requested an invalid wait time. No further automatic requests will be sent.');
      return ms;
    }
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? Math.max(0, parsed - now) : null;
  },
  retryDelay(attempt, header, now = Date.now()) {
    const delay = this.parseRetryAfter(header, now);
    return (delay === null ? Math.min(300000, 30000 * 2 ** Math.min(8, Math.max(0, attempt - 1))) : delay) + 1000;
  },
  formatDuration(ms) {
    if (!Number.isFinite(ms) || ms < 0) return 'unavailable';
    const seconds = Math.ceil(ms / 1000);
    if (seconds < 60) return `${seconds} s`;
    const minutes = Math.ceil(seconds / 60);
    if (minutes < 60) return `${minutes} min`;
    return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
  },
  snapshot(data, expectedId) {
    const item = record(data) && record(data.conversation) ? data.conversation : data;
    if (!record(item)) fail('compatibility', 'The detailed conversation response is invalid.');
    const ids = [item.conversation_id, item.id].filter((id) => id != null);
    if (!ids.length || ids.some((id) => !this.isChatId(id)) || ids.some((id) => chatKey(id) !== chatKey(expectedId)))
      fail('integrity', 'The detailed response does not match the requested conversation.');
    if (!own(item, 'gizmo_id') || !(item.gizmo_id === null || typeof item.gizmo_id === 'string' && item.gizmo_id.length <= 256))
      fail('compatibility', 'The response has missing or invalid project membership.');
    if (typeof item.is_archived !== 'boolean') fail('compatibility', 'The response has missing or invalid archive status.');
    if (typeof item.title !== 'string' || item.title.length > 65536) fail('compatibility', 'The response has a missing or invalid title.');
    if (!record(item.mapping)) fail('compatibility', 'The complete message structure is unavailable, so this conversation cannot be moved.');
    const keys = Object.keys(item.mapping).sort();
    if (!keys.length || keys.length > CONFIG.maxNodes) fail('compatibility', 'The message structure is empty or too large.');
    const known = new Set(keys);
    const structure = keys.map((key) => {
      const node = item.mapping[key];
      if (!string(key, 256) || !record(node) || node.id != null && node.id !== key ||
          !(node.parent === null || string(node.parent)) || !Array.isArray(node.children) ||
          node.children.some((child) => !string(child) || !known.has(child)) ||
          node.parent !== null && !known.has(node.parent) ||
          !(node.message === null || record(node.message)))
        fail('compatibility', 'The message structure is incomplete or unsupported, so this conversation cannot be moved.');
      const messageId = node.message === null ? null : node.message.id;
      if (messageId !== null && !string(messageId)) fail('compatibility', 'A message identifier is missing.');
      const role = node.message?.author?.role;
      if (role != null && !string(role, 128)) fail('compatibility', 'A message role is invalid.');
      return [key, node.parent, [...node.children].sort(), messageId, role ?? null];
    });
    return {id: expectedId, project: item.gizmo_id, archived: item.is_archived, title: item.title, structure, nodeCount: keys.length};
  },
  async fingerprint(snapshot, crypto) {
    if (!crypto?.subtle?.digest) fail('capability', 'SHA-256 fingerprinting is unavailable in this browser context.');
    const digest = async (value) => {
      const bytes = new TextEncoder().encode(JSON.stringify(value));
      const hash = await crypto.subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
    };
    const [titleHash, structureHash] = await Promise.all([digest(snapshot.title), digest(snapshot.structure)]);
    return {titleHash, structureHash, nodeCount: snapshot.nodeCount};
  },
  sameFingerprint(a, b) {
    return !!a && !!b && a.titleHash === b.titleHash && a.structureHash === b.structureHash && a.nodeCount === b.nodeCount;
  },
  inspectListItem(item, source) {
    if (!record(item) || !this.isChatId(item.id)) return 'invalid';
    if (item.is_archived === true) return 'archived';
    if (item.gizmo_type === 'gpt') return 'ineligible';
    if (item.gizmo_id != null && item.gizmo_id !== source) return 'foreign';
    if (item.is_archived != null && typeof item.is_archived !== 'boolean') return 'invalid';
    return 'accepted';
  },
  parseSession(data) {
    if (!record(data) || !string(data.accessToken, 65536) || !/^[\x21-\x7e]+$/.test(data.accessToken) ||
        !record(data.user) || !string(data.user.id))
      fail('session', 'The ChatGPT session could not be identified. Sign in again, then reload your projects.');
    let accountId = null;
    // These private claims are an adapter, not a separate signature verification.
    // The token comes only from the same-origin authenticated session endpoint.
    try {
      const part = data.accessToken.split('.')[1];
      if (part) {
        const normalized = part.replace(/-/g, '+').replace(/_/g, '/');
        const bytes = Uint8Array.from(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')), (ch) => ch.charCodeAt(0));
        const claims = JSON.parse(new TextDecoder().decode(bytes));
        const candidate = claims?.['https://api.openai.com/auth']?.chatgpt_account_id;
        if (string(candidate) && /^[\w-]+$/.test(candidate)) accountId = candidate;
      }
    } catch { /* An opaque token permits reading, but cannot authorize a move. */ }
    return {token: data.accessToken, scope: {userId: data.user.id, accountId}};
  },
  parseCheckpoint(value) {
    const bad = () => fail('storage', 'The local checkpoint is invalid or incompatible. It will remain stored until you decide what to do.');
    if (!record(value) || ![2, 3].includes(value.schema) || !['merge', 'extract'].includes(value.mode)) return bad();
    if (!Array.isArray(value.sources) || !value.sources.length || value.sources.length > 10000 ||
        !value.sources.every(this.isProjectId)) return bad();
    const sources = new Set(value.sources);
    if (sources.size !== value.sources.length) return bad();
    if (value.mode === 'merge' ? !this.isProjectId(value.destination) || sources.has(value.destination) : value.destination !== '') return bad();
    if (!Array.isArray(value.pending) || !Array.isArray(value.done) || !Number.isSafeInteger(value.total) ||
        value.total < 1 || value.total > CONFIG.maxEntries || value.pending.length + value.done.length !== value.total) return bad();
    const seen = new Set();
    const entry = (item) => {
      if (!record(item) || !this.isChatId(item.id) || !sources.has(item.source)) return bad();
      const key = chatKey(item.id);
      if (seen.has(key)) return bad();
      seen.add(key);
      return {id: item.id, source: item.source};
    };
    const pending = value.pending.map(entry);
    const legacy = value.schema === 2;
    const done = value.done.map((item) => {
      const base = entry(item);
      if (!['moved', 'already', 'reconciled', 'legacy'].includes(item.outcome)) return bad();
      const verifiedAt = legacy ? item.verified_at : item.verifiedAt;
      if (!isoDate(verifiedAt)) return bad();
      if (!legacy && !['structure', 'membership', 'legacy'].includes(item.proof)) return bad();
      return {...base, outcome: item.outcome, verifiedAt, proof: legacy ? 'legacy' : item.proof};
    });
    const startedAt = value.startedAt, updatedAt = value.updatedAt;
    if (!isoDate(startedAt) || !isoDate(updatedAt)) return bad();
    const base = {schema: value.schema, mode: value.mode, sources: [...value.sources], destination: value.destination, total: value.total, pending, done, startedAt, updatedAt};
    if (legacy) {
      if (!string(value.userKey)) return bad();
      let integrityBlock = null;
      if (value.integrityBlock != null) {
        const block = value.integrityBlock;
        if (!record(block) || !string(block.reason, 2000) || block.id !== pending[0]?.id || !isoDate(block.at)) return bad();
        integrityBlock = {id: block.id, reason: block.reason, at: block.at};
      }
      return {...base, userKey: value.userKey, integrityBlock};
    }
    if (!this.isChatId(value.id) || !Number.isSafeInteger(value.revision) || value.revision < 1 ||
        !record(value.scope) || !string(value.scope.userId) || !string(value.scope.accountId) ||
        !/^[\w-]+$/.test(value.scope.accountId)) return bad();
    let inFlight = null;
    if (value.inFlight != null) {
      const f = value.inFlight, fingerprint = f.baseline;
      if (!record(f) || f.id !== pending[0]?.id || f.source !== pending[0]?.source ||
          f.target !== this.targetId(value.mode, value.destination) || !['prepared', 'sent'].includes(f.phase) ||
          !isoDate(f.preparedAt) || (f.phase === 'sent' ? !isoDate(f.sentAt) : f.sentAt !== null) ||
          !record(fingerprint) || !/^[a-f0-9]{64}$/.test(fingerprint.titleHash) || !/^[a-f0-9]{64}$/.test(fingerprint.structureHash) ||
          !Number.isSafeInteger(fingerprint.nodeCount) || fingerprint.nodeCount < 1 || fingerprint.nodeCount > CONFIG.maxNodes) return bad();
      inFlight = {id: f.id, source: f.source, target: f.target, phase: f.phase, preparedAt: f.preparedAt, sentAt: f.sentAt,
        baseline: {titleHash: fingerprint.titleHash, structureHash: fingerprint.structureHash, nodeCount: fingerprint.nodeCount}};
    }
    let block = null;
    if (value.block != null) {
      const b = value.block;
      if (!record(b) || !['integrity', 'uncertain', 'compatibility', 'legacy-review', 'legacy-integrity'].includes(b.code) ||
          b.id !== pending[0]?.id || !string(b.message, 2000) || !isoDate(b.at)) return bad();
      block = {code: b.code, id: b.id, message: b.message, at: b.at};
    }
    const timing = value.timing;
    if (!record(timing) || !Number.isSafeInteger(timing.samples) || timing.samples < 0 || timing.samples > value.total ||
        !Number.isFinite(timing.averageMs) || timing.averageMs < 0 || timing.averageMs > 86400000) return bad();
    return {...base, id: value.id, revision: value.revision, scope: {userId: value.scope.userId, accountId: value.scope.accountId},
      inFlight, block, timing: {samples: timing.samples, averageMs: timing.averageMs}, migratedFrom: value.migratedFrom === 2 ? 2 : null};
  },
  validateCheckpoint(value) { try { this.parseCheckpoint(value); return true; } catch { return false; } },
});

function createStore(storage, config = CONFIG) {
  const readRaw = () => {
    try { return storage.getItem(config.checkpointKey); }
    catch { fail('storage', 'Local storage is unavailable. No move can start.'); }
  };
  const read = () => {
    const raw = readRaw();
    if (raw === null) return {raw: null, job: null};
    if (typeof raw !== 'string' || raw.length * 2 > config.maxCheckpointBytes) fail('storage', 'The local checkpoint exceeds the allowed size.');
    let parsed;
    try { parsed = JSON.parse(raw); } catch { fail('storage', 'The local checkpoint contains invalid JSON and has been kept unchanged.'); }
    return {raw, job: CORE.parseCheckpoint(parsed)};
  };
  const assertCurrent = (expected) => {
    if (readRaw() !== expected) fail('conflict', 'The checkpoint changed in another tab. Reload its state before continuing.');
  };
  const commit = (value, expected) => {
    assertCurrent(expected);
    const job = CORE.parseCheckpoint(value);
    const raw = JSON.stringify(job);
    if (raw.length * 2 > config.maxCheckpointBytes) fail('storage', 'The local checkpoint is too large. No further changes are allowed.');
    try { storage.setItem(config.checkpointKey, raw); }
    catch { fail('storage', 'The local checkpoint could not be saved because storage is full or unavailable. The operation has stopped.'); }
    if (readRaw() !== raw) fail('conflict', 'The local checkpoint could not be confirmed. The operation has stopped.');
    return {raw, job};
  };
  const remove = (expected) => {
    assertCurrent(expected);
    try { storage.removeItem(config.checkpointKey); }
    catch { fail('storage', 'The local checkpoint could not be cleared.'); }
    if (readRaw() !== null) fail('storage', 'Clearing the local checkpoint could not be confirmed.');
  };
  const readCooldown = () => {
    let raw;
    try { raw = storage.getItem(config.throttleKey); }
    catch { fail('storage', 'The server-requested wait time could not be read from local storage.'); }
    if (raw === null) return 0;
    const until = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(until) || until < 0 || until > 8640000000000000)
      fail('storage', 'The stored server wait time is invalid. No automatic request is allowed.');
    return until;
  };
  const setCooldown = (until) => {
    const next = Math.max(readCooldown(), Math.ceil(until));
    try { storage.setItem(config.throttleKey, String(next)); }
    catch { fail('storage', 'The server wait time could not be saved. The operation has stopped.'); }
    if (readCooldown() < next) fail('storage', 'The server wait time could not be confirmed.');
    return next;
  };
  return Object.freeze({readRaw, read, assertCurrent, commit, remove, readCooldown, setCooldown});
}

function createTransport(env, store, state, config = CONFIG) {
  const now = env.now || Date.now;
  const sleep = env.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  let token = null, scope = null, expectedScope = null, nextRequest = 0, memoryNotBefore = 0;
  const changed = () => env.onChange?.();
  const checkStop = (settle = false) => { if (state.stopRequested && !settle) fail('stopped', 'Pause requested.'); };
  const pause = async (ms, reason, options = {}) => {
    const until = now() + Math.max(0, ms);
    if (ms > config.maxInteractiveWaitMs || options.deadline != null && until > options.deadline)
      fail('cooldown', `Wait ${CORE.formatDuration(ms)} before resuming. This delay has been saved.`);
    state.waitUntil = until; state.waitReason = reason; changed();
    try {
      while (now() < until) {
        checkStop(options.settle);
        await sleep(Math.min(250, until - now()));
      }
      checkStop(options.settle);
    } finally { state.waitUntil = 0; state.waitReason = ''; changed(); }
  };
  const pace = async (options = {}) => {
    const until = Math.max(nextRequest, memoryNotBefore, store.readCooldown());
    if (until > now()) {
      state.waitUntil = until; state.waitReason = until > nextRequest ? 'Server-requested wait' : 'Request pacing'; changed();
      await pause(until - now(), state.waitReason, options);
    }
    checkStop(options.settle);
    if (options.deadline != null && now() >= options.deadline) fail('uncertain', 'The verification deadline was reached.');
    nextRequest = now() + config.requestIntervalMs;
  };
  const routeAllowed = (method, path) => {
    if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) return false;
    const url = new URL(path, config.origin);
    if (url.origin !== config.origin || url.hash || url.pathname + url.search !== path) return false;
    if (method === 'GET' && url.pathname === '/api/auth/session') return !url.search;
    if (method === 'GET' && url.pathname === '/backend-api/gizmos/snorlax/sidebar') return true;
    if (method === 'GET' && /^\/backend-api\/gizmos\/g-p-[\da-f]{32}\/conversations$/i.test(url.pathname)) return true;
    return ['GET', 'PATCH'].includes(method) && /^\/backend-api\/conversation\/(?:[\da-f]{32}|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/i.test(url.pathname) && !url.search;
  };
  const send = async (method, path, body, options = {}) => {
    if (!routeAllowed(method, path)) fail('route', 'This route or HTTP method is not allowed.');
    if (method === 'PATCH' && (!record(body) || Object.keys(body).length !== 1 || !own(body, 'gizmo_id') ||
        !(body.gizmo_id === '' || CORE.isProjectId(body.gizmo_id)))) fail('route', 'Only project membership can be changed.');
    await pace(options);
    options.beforeSend?.();
    const controller = new AbortController();
    const timeoutMs = Math.max(1, Math.min(config.requestTimeoutMs, options.deadline == null ? Infinity : options.deadline - now()));
    let timer;
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new ProjectMoveError('timeout', 'The server did not respond in time.')); }, timeoutMs); });
    const operation = (async () => {
      const headers = {Accept: 'application/json'};
      if (path !== '/api/auth/session') {
        if (!token) fail('session', 'A verified ChatGPT session is required.');
        headers.Authorization = `Bearer ${token}`;
        if (scope?.accountId) headers['ChatGPT-Account-ID'] = scope.accountId;
      }
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      let response;
      try {
        // Absolute URLs keep credentials on the allowlisted origin even if the page sets a base URL.
        response = await env.fetch(new URL(path, config.origin).href, {
          method, credentials: 'same-origin', cache: 'no-store', redirect: 'error',
          referrerPolicy: 'no-referrer', headers, signal: controller.signal,
          ...(body === undefined ? {} : {body: JSON.stringify(body)}),
        });
      } catch { fail('network', 'No network response was received.'); }
      if (!response.ok) {
        const retryAfter = response.headers.get('Retry-After');
        if (response.status === 429 || response.status === 503 && retryAfter !== null) {
          let delay;
          try { delay = CORE.retryDelay(options.rateAttempt || 1, retryAfter, now()); }
          catch (error) { memoryNotBefore = 8640000000000000; store.setCooldown(memoryNotBefore); throw error; }
          memoryNotBefore = Math.max(memoryNotBefore, now() + delay);
          // Retain the lower bound in memory even when local storage is full.
          store.setCooldown(memoryNotBefore);
        }
        throw new HttpError(response.status, retryAfter);
      }
      // The controller verifies mutations by reading the canonical conversation.
      // A success response body provides no additional evidence of the move.
      if (method === 'PATCH') return;
      if (response.status === 204) fail('compatibility', 'The server returned an empty read response. Its format may have changed.');
      const type = response.headers.get('Content-Type') || '';
      if (!/^application\/(?:[\w.+-]+\+)?json(?:\s*;|\s*$)/i.test(type)) fail('compatibility', 'The server returned a non-JSON response. Its format may have changed.');
      const announced = Number(response.headers.get('Content-Length'));
      if (Number.isFinite(announced) && announced > config.maxResponseBytes) fail('compatibility', 'The server response exceeds the allowed size.');
      let raw = '';
      if (response.body?.getReader) {
        const reader = response.body.getReader(), decoder = new TextDecoder();
        let bytes = 0;
        try {
          for (;;) {
            const part = await reader.read();
            if (part.done) break;
            bytes += part.value.byteLength;
            if (bytes > config.maxResponseBytes) { await reader.cancel(); fail('compatibility', 'The server response is too large.'); }
            raw += decoder.decode(part.value, {stream: true});
          }
          raw += decoder.decode();
        } finally { reader.releaseLock(); }
      } else {
        raw = await response.text();
        if (new TextEncoder().encode(raw).byteLength > config.maxResponseBytes) fail('compatibility', 'The server response is too large.');
      }
      try { return JSON.parse(raw); } catch { fail('compatibility', 'The server returned unreadable JSON.'); }
    })();
    try { return await Promise.race([operation, timeout]); }
    finally { clearTimeout(timer); controller.abort(); }
  };
  const getWithRetries = async (path, options = {}) => {
    let transient = 0, limited = 0, refreshed = false;
    for (;;) {
      try { return await send('GET', path, undefined, {...options, rateAttempt: limited + 1}); }
      catch (error) {
        if (error instanceof HttpError && error.status === 401 && path !== '/api/auth/session' && !refreshed) {
          refreshed = true; await authenticate(expectedScope, options); continue;
        }
        if (error instanceof HttpError && error.status === 429 && limited < config.rateRetries) {
          limited++; env.onLog?.(`Server rate limit: read attempt ${limited}/${config.rateRetries}.`); continue;
        }
        if ((['network', 'timeout'].includes(error.code) || error instanceof HttpError && [500, 502, 503, 504].includes(error.status)) && transient < config.getRetries) {
          transient++; await pause(1000 * 2 ** transient, 'Read temporarily unavailable', options); continue;
        }
        throw error;
      }
    }
  };
  async function authenticate(expected = null, options = {}) {
    token = null;
    const parsed = CORE.parseSession(await getWithRetries('/api/auth/session', options));
    if (expected && !equalScope(parsed.scope, expected)) {
      token = null;
      fail('account', 'The ChatGPT account or workspace changed. No new move is allowed.');
    }
    token = parsed.token; scope = parsed.scope; expectedScope = expected || scope;
    state.scope = {...scope}; changed();
    return scope;
  }
  const get = async (path, options = {}) => {
    if (!routeAllowed('GET', path)) fail('route', 'This read route is not allowed.');
    if (!token) await authenticate(expectedScope, options);
    return getWithRetries(path, options);
  };
  // A PATCH is intentionally sent at most once per invocation. Reconciliation is
  // owned by the controller, including HTTP errors and lost response bodies.
  const patch = (path, body, options = {}) => send('PATCH', path, body, options);
  const clearSession = () => { token = null; scope = null; expectedScope = null; };
  return Object.freeze({authenticate, get, patch, pause, checkStop, routeAllowed, clearSession});
}

function createController(env) {
  const config = Object.freeze({...CONFIG, ...(env.config || {})});
  const now = env.now || Date.now;
  const stamp = () => new Date(now()).toISOString();
  const store = createStore(env.storage, config);
  const state = {job: null, legacy: null, raw: null, storageError: null, projects: [], loaded: false,
    selection: {mode: 'merge', sources: [], destination: ''}, inventory: [], previewReady: false,
    previewAt: 0, previewScope: null, excluded: {archived: 0, foreign: 0, invalid: 0, ineligible: 0},
    scope: null, busy: false, phase: 'Ready', stopRequested: false, waitUntil: 0, waitReason: '', lastError: null, itemStarted: 0};
  const notify = () => env.onChange?.();
  const log = (message) => env.onLog?.(message);
  const transport = createTransport(env, store, state, config);
  const projectName = (id) => state.projects.find((project) => project.id === id)?.name || id;
  const invalidate = () => { state.inventory = []; state.previewReady = false; state.previewScope = null; state.previewAt = 0; };
  const applyRecord = (saved) => {
    state.raw = saved.raw;
    state.job = saved.job?.schema === 3 ? saved.job : null;
    state.legacy = saved.job?.schema === 2 ? saved.job : null;
    state.storageError = null;
    const job = state.job || state.legacy;
    if (job) state.selection = {mode: job.mode, sources: [...job.sources], destination: job.destination};
  };
  const sync = () => {
    if (state.busy) {
      try { store.assertCurrent(state.raw); } catch { state.stopRequested = true; state.lastError = 'Another tab changed the checkpoint. A pause has been requested.'; }
      notify(); return;
    }
    try {
      const saved = store.read();
      if (saved.raw !== state.raw) { invalidate(); state.loaded = false; }
      applyRecord(saved);
    } catch (error) {
      state.storageError = {message: errorMessage(error)};
      state.job = null; state.legacy = null; invalidate();
      try { state.raw = store.readRaw(); } catch { state.raw = null; }
    }
    notify();
  };
  const save = (changes) => {
    if (!state.job) fail('storage', 'There is no active checkpoint.');
    const next = {...state.job, ...changes, revision: state.job.revision + 1, updatedAt: stamp()};
    const saved = store.commit(next, state.raw); // Commit first; never advance memory on failure.
    applyRecord(saved); notify();
  };
  const assertFresh = () => store.assertCurrent(state.raw);
  const lock = async (required, work) => {
    if (typeof env.locks?.request !== 'function') {
      if (required) fail('capability', 'Cross-tab locking is unavailable. Use a current browser on https://chatgpt.com and check its privacy restrictions.');
      return work();
    }
    let entered = false;
    try {
      return await env.locks.request(config.lockName, {mode: 'exclusive', ifAvailable: true}, async (held) => {
        if (!held) fail('locked', 'ThreadTrellis is active in another tab. Try again after it pauses.');
        entered = true; return work();
      });
    } catch (error) {
      if (!entered && !(error instanceof ProjectMoveError)) fail('capability', 'The browser refused cross-tab locking in this context.');
      throw error;
    }
  };
  const action = async (phase, writes, work) => {
    if (state.busy) return false;
    state.busy = true; state.phase = phase; state.stopRequested = false; state.lastError = null; notify();
    try { return await lock(writes, work); }
    catch (error) {
      state.lastError = errorMessage(error);
      if (phase === 'Loading projects') state.loaded = false;
      if (error.code === 'account') {
        state.loaded = false; state.projects = []; state.scope = null; invalidate();
      }
      // Persist failures while still inside the lock in run/recheck. This outer
      // handler only reports and never races a newly acquired lock in another tab.
      log(`${error.code === 'stopped' ? 'PAUSED' : 'STOPPED'}: ${state.lastError}`);
      return false;
    } finally {
      transport.clearSession();
      state.busy = false; state.itemStarted = 0;
      state.phase = state.lastError ? 'Paused' : state.job && !state.job.pending.length ? 'Complete' : 'Ready';
      notify();
    }
  };
  const validSelection = () => {
    const selected = state.selection, known = new Set(state.projects.map((project) => project.id));
    return state.loaded && selected.sources.length > 0 && selected.sources.every((id) => known.has(id)) &&
      (selected.mode === 'extract' || known.has(selected.destination) && !selected.sources.includes(selected.destination));
  };
  const supportedScope = () => {
    if (!state.scope?.accountId) fail('account', 'The ChatGPT workspace could not be identified. Conversations can be read, but moves are disabled.');
  };
  const checkProjects = (job) => {
    const ids = new Set(state.projects.map((project) => project.id));
    if (!state.loaded || !job.sources.every((id) => ids.has(id)) || job.mode === 'merge' && !ids.has(job.destination))
      fail('projects', 'Reload your projects. A source or destination is no longer in your owned-project list.');
  };
  const freshInsideLock = () => {
    const current = store.read();
    if (current.raw !== state.raw) {
      applyRecord(current); invalidate(); state.loaded = false; notify();
      fail('conflict', 'Another tab changed the checkpoint. Its current state has been loaded. Review it before continuing.');
    }
    applyRecord(current);
    return current;
  };
  // Reusable only from an already locked action; it never starts a nested action.
  // Return the complete list before replacing any recoverable operation.
  const readProjects = async (expected = null, legacyUserKey = null) => {
    const currentScope = await transport.authenticate(expected);
    if (legacyUserKey && legacyUserKey !== currentScope.userId) fail('account', 'The v2 checkpoint belongs to another account.');
    const projects = new Map(), cursors = new Set();
    let cursor = null, complete = false;
    for (let page = 0; page < config.maxProjectPages; page++) {
      const query = new URLSearchParams({owned_only: 'true', conversations_per_gizmo: '0', limit: '20'});
      if (cursor !== null) query.set('cursor', cursor);
      const data = await transport.get(`/backend-api/gizmos/snorlax/sidebar?${query}`);
      if (!record(data) || !Array.isArray(data.items) || !own(data, 'cursor')) fail('compatibility', 'The project-list format is unsupported or missing pagination.');
      for (const item of data.items) {
        const project = item?.gizmo?.gizmo || item?.gizmo;
        if (!CORE.isProjectId(project?.id)) continue;
        const name = project.display?.name ?? project.name ?? project.id;
        if (typeof name !== 'string' || name.length > 65536) fail('compatibility', 'A project name is invalid.');
        projects.set(project.id, {id: project.id, name: name.length > 512 ? `${name.slice(0, 512)}…` : name});
        if (projects.size > config.maxProjects) fail('capacity', 'The project list exceeds the allowed size.');
      }
      if (data.cursor === null || data.cursor === '') { complete = true; break; }
      if (!(string(data.cursor, 4096) || Number.isSafeInteger(data.cursor) && data.cursor >= 0)) fail('compatibility', 'The project cursor is invalid.');
      cursor = String(data.cursor);
      if (cursors.has(cursor)) fail('pagination', 'Project pagination repeated a cursor, so the list cannot be used.');
      cursors.add(cursor);
    }
    if (!complete) fail('pagination', 'The project pagination limit was reached.');
    return [...projects.values()].sort((a, b) => a.name.localeCompare(b.name, 'en'));
  };
  const loadProjectsInsideLock = async () => {
    state.loaded = false; invalidate(); notify();
    const projects = await readProjects(state.job?.scope || null, state.legacy?.userKey || null);
    assertFresh(); transport.checkStop();
    state.projects = projects;
    state.loaded = true;
    if (state.job || state.legacy) {
      try { checkProjects(state.job || state.legacy); }
      catch (error) { state.loaded = false; throw error; }
    }
    else {
      const known = new Set(state.projects.map((project) => project.id));
      state.selection.sources = state.selection.sources.filter((id) => known.has(id));
      if (!known.has(state.selection.destination)) state.selection.destination = '';
    }
    log(`${state.projects.length} owned project(s) loaded. Sharing settings were not checked.`);
    notify(); return true;
  };
  const loadProjects = () => action('Loading projects', false, async () => {
    // Loading is read-only, but a corrupt checkpoint must still remain visible.
    if (!state.storageError) freshInsideLock();
    return loadProjectsInsideLock();
  });
  const setSelection = (selection) => {
    if (state.busy || state.job || state.legacy || state.storageError) return false;
    const mode = selection.mode ?? state.selection.mode;
    if (!['merge', 'extract'].includes(mode)) return false;
    const sources = [...new Set(selection.sources ?? state.selection.sources)].filter(CORE.isProjectId);
    const destination = selection.destination ?? state.selection.destination;
    if (typeof destination !== 'string' || destination !== '' && !CORE.isProjectId(destination)) return false;
    state.selection = {mode, sources: sources.filter((id) => mode === 'extract' || id !== destination), destination};
    invalidate(); notify(); return true;
  };
  const preview = () => action('Previewing conversations', false, async () => {
    freshInsideLock();
    if (state.job || state.legacy || state.storageError || !validSelection()) fail('selection', 'Choose projects and load a valid project list.');
    invalidate();
    const scope = await transport.authenticate(state.scope);
    const entries = new Map(), excluded = {archived: 0, foreign: 0, invalid: 0, ineligible: 0};
    let titleUnits = 0;
    for (const source of state.selection.sources) {
      let cursor = '0', complete = false;
      const cursors = new Set(['0']);
      for (let page = 0; page < config.maxChatPages; page++) {
        const data = await transport.get(`/backend-api/gizmos/${source}/conversations?cursor=${encodeURIComponent(cursor)}`);
        if (!record(data) || !Array.isArray(data.items) || !own(data, 'cursor')) fail('compatibility', 'The conversation-list format is unsupported or missing pagination.');
        for (const item of data.items) {
          const reason = CORE.inspectListItem(item, source);
          if (reason !== 'accepted') { excluded[reason]++; continue; }
          const key = chatKey(item.id);
          if (entries.has(key)) fail('pagination', 'A conversation appears more than once. Preview again after the projects have settled.');
          const title = typeof item.title === 'string' ? item.title.slice(0, 65536) : '(untitled)';
          titleUnits += title.length;
          if (titleUnits > config.maxPreviewTextUnits) fail('capacity', 'The conversation titles in this batch are too large. Reduce your selection.');
          entries.set(key, {id: item.id, source, title});
          if (entries.size > config.maxEntries) fail('capacity', `This batch exceeds ${config.maxEntries} conversations. Reduce your selection.`);
        }
        if (data.cursor === null || data.cursor === '') { complete = true; break; }
        if (!(string(data.cursor, 4096) || Number.isSafeInteger(data.cursor) && data.cursor >= 0)) fail('compatibility', 'The conversation cursor is invalid.');
        cursor = String(data.cursor);
        if (cursors.has(cursor)) fail('pagination', 'Conversation pagination repeated a cursor. The partial preview will not be used.');
        cursors.add(cursor);
      }
      if (!complete) fail('pagination', 'The conversation pagination limit was reached.');
    }
    assertFresh(); transport.checkStop();
    state.inventory = [...entries.values()]; state.excluded = excluded; state.previewReady = true;
    state.previewAt = now(); state.previewScope = {...scope};
    log(`Preview complete: ${state.inventory.length} eligible conversation(s). Nothing has been moved.`);
    notify(); return true;
  });
  const createJob = () => {
    const selected = state.selection;
    const job = {schema: 3, id: env.crypto.randomUUID(), revision: 1, scope: {...state.scope}, mode: selected.mode,
      sources: [...selected.sources], destination: CORE.targetId(selected.mode, selected.destination), startedAt: stamp(), updatedAt: stamp(),
      total: state.inventory.length, pending: state.inventory.map(({id, source}) => ({id, source})), done: [],
      inFlight: null, block: null, timing: {samples: 0, averageMs: 0}, migratedFrom: null};
    applyRecord(store.commit(job, state.raw)); notify();
  };
  const confirm = async (plan) => typeof env.confirm === 'function' && await env.confirm(plan) === true;
  const finishEntry = (entry, outcome, proof, elapsed = 0) => {
    const job = state.job;
    if (job.pending[0]?.id !== entry.id) fail('storage', 'The move queue is inconsistent.');
    const samples = job.timing.samples + (elapsed > 0 ? 1 : 0);
    const timing = elapsed > 0 ? {samples, averageMs: job.timing.samples ? job.timing.averageMs * 0.7 + elapsed * 0.3 : elapsed} : job.timing;
    save({pending: job.pending.slice(1), done: [...job.done, {...entry, outcome, proof, verifiedAt: stamp()}], inFlight: null, block: null, timing});
    log(`✓ ${state.job.done.length}/${state.job.total} — ${entry.id}: ${outcome === 'already' ? 'already at the destination; membership verified' : 'destination, title, and message structure verified'}.`);
  };
  const readChat = async (entry, options = {}) => CORE.snapshot(await transport.get(`/backend-api/conversation/${entry.id}`, options), entry.id);
  const assertSnapshot = (snapshot, entry, job) => {
    if (snapshot.archived) fail('integrity', 'The conversation is archived. Review it manually.');
    const target = CORE.isAtTarget(snapshot.project, job.mode, job.destination);
    if (!target && snapshot.project !== entry.source) fail('integrity', 'The conversation belongs to an unexpected project. Review it manually.');
    return target;
  };
  const persistBlock = (error) => {
    if (!state.job?.pending.length) return;
    if (['storage', 'conflict', 'account', 'locked', 'capability'].includes(error.code)) return;
    const code = error.code === 'integrity' ? 'integrity' : state.job.inFlight ? 'uncertain' : error.code === 'compatibility' ? 'compatibility' : null;
    if (!code) return;
    try { save({block: {code, id: state.job.pending[0].id, message: errorMessage(error), at: stamp()}}); }
    catch (saveError) { log(`The previous checkpoint is intact. The additional error could not be saved: ${errorMessage(saveError)}`); }
  };
  const verifyFlight = async (allowSource, settle) => {
    const job = state.job, entry = job.pending[0], flight = job.inFlight;
    const deadline = now() + config.verificationBudgetMs;
    let sourceReadings = 0;
    for (let poll = 0; poll < config.verificationPolls; poll++) {
      state.phase = 'Verifying move'; notify();
      const snapshot = await readChat(entry, {settle, deadline});
      const target = assertSnapshot(snapshot, entry, job);
      const fingerprint = await CORE.fingerprint(snapshot, env.crypto);
      if (!CORE.sameFingerprint(flight.baseline, fingerprint)) fail('integrity', 'The title or message structure changed. The move may already have completed. Review the conversation.');
      if (target) return 'target';
      sourceReadings++;
      if (allowSource && sourceReadings >= 2) return 'source';
      if (poll + 1 < config.verificationPolls) await transport.pause(config.verificationPollMs, 'Waiting for server state', {settle, deadline});
    }
    fail('uncertain', 'The destination is still unconfirmed. Review the conversation in ChatGPT. Check recovery reads its state without sending the move again.');
  };
  const previewCurrent = () => state.previewReady && now() >= state.previewAt &&
    now() - state.previewAt <= config.previewMaxAgeMs;
  const moveOne = async (entry) => {
    const started = now(); state.itemStarted = started; state.phase = 'Checking conversation'; notify();
    supportedScope(); assertFresh(); transport.checkStop();
    const snapshot = await readChat(entry);
    const target = assertSnapshot(snapshot, entry, state.job);
    if (target) { transport.checkStop(); finishEntry(entry, 'already', 'membership', Math.max(1, now() - started + config.betweenMovesMs)); return; }
    const baseline = await CORE.fingerprint(snapshot, env.crypto);
    // Refresh AFTER a potentially slow preflight, before every new write.
    // Account headers remain pinned; a UI switch cannot redirect this request.
    await transport.authenticate(state.job.scope);
    transport.checkStop(); assertFresh();
    const flight = {id: entry.id, source: entry.source, target: CORE.targetId(state.job.mode, state.job.destination),
      phase: 'prepared', preparedAt: stamp(), sentAt: null, baseline};
    save({inFlight: flight, block: null});
    let patchError = null;
    try {
      await transport.patch(`/backend-api/conversation/${entry.id}`, {gizmo_id: flight.target}, {beforeSend: () => {
        // Persist the write intent after pacing and immediately before fetch.
        // A crash after this commit is ambiguous until the target is observed.
        assertFresh();
        transport.checkStop();
        state.phase = 'Moving conversation';
        save({inFlight: {...flight, phase: 'sent', sentAt: stamp()}});
      }});
    }
    catch (error) { patchError = error; }
    if (patchError && state.job.inFlight?.phase === 'prepared') throw patchError;
    // The server may have applied even a failed/timed-out request. Only reads
    // follow, including when Pause was requested while the PATCH was in flight.
    try {
      await verifyFlight(false, true);
      finishEntry(entry, patchError ? 'reconciled' : 'moved', 'structure', Math.max(1, now() - started + config.betweenMovesMs));
    } catch (verificationError) {
      if (patchError) log(`The move response was not confirmed: ${errorMessage(patchError)}`);
      throw verificationError;
    }
  };
  const run = (limit = Infinity) => action('Preparing move', true, async () => {
    freshInsideLock();
    if (state.legacy) fail('migration', 'Convert and review the v2 checkpoint before resuming.');
    if (!env.crypto?.subtle?.digest || typeof env.crypto.randomUUID !== 'function') fail('capability', 'The required cryptographic features are unavailable.');
    if (!(limit === Infinity || Number.isSafeInteger(limit) && limit >= 1)) fail('selection', 'The conversation count is invalid.');
    if (state.job) {
      if (!state.job.pending.length) { log('This batch is complete. You can start a new move.'); return true; }
      if (state.job.block || state.job.inFlight) fail('blocked', 'Check recovery before resuming this batch.');
      if (!state.loaded) await loadProjectsInsideLock();
      checkProjects(state.job);
    } else if (!previewCurrent() || !state.inventory.length || !validSelection()) {
      invalidate(); fail('preview', 'A complete preview less than 15 minutes old is required.');
    }
    const job = state.job, selected = job || state.selection;
    const count = Math.min(limit, job ? job.pending.length : state.inventory.length);
    if (!await confirm({kind: 'run', count, mode: selected.mode, test: limit === 1, resume: !!job,
      destinationName: selected.mode === 'extract' ? 'General history' : projectName(selected.destination), sourceNames: selected.sources.map(projectName)})) return false;
    assertFresh(); transport.checkStop();
    await transport.authenticate(job?.scope || state.previewScope); supportedScope();
    // A confirmation dialog or server cooldown can outlive the preview.
    if (!job && !previewCurrent()) {
      invalidate(); fail('preview', 'The preview expired. Preview the conversations again.');
    }
    if (!state.job) createJob();
    log(`Starting ${limit === 1 ? 'trial' : 'batch'}: up to ${count} conversation(s).`);
    try {
      let completed = 0;
      while (completed < count && state.job.pending.length) {
        transport.checkStop(); assertFresh();
        await moveOne(state.job.pending[0]); completed++;
        if (completed < count && state.job.pending.length) await transport.pause(config.betweenMovesMs, 'Pause between conversations');
      }
      log(state.job.pending.length ? `${limit === 1 ? 'Trial complete' : 'Pass complete'}: ${completed} confirmed, ${state.job.pending.length} remaining.` : `Move complete: ${state.job.done.length}/${state.job.total}. The summary is ready to download.`);
      return true;
    } catch (error) {
      if (error.code === 'stopped' && state.job.inFlight?.phase === 'prepared') {
        // No PATCH can have been attempted in the prepared phase.
        try { save({inFlight: null}); } catch (saveError) { log(errorMessage(saveError)); }
      }
      persistBlock(error); throw error;
    }
  });
  const recheck = () => action('Checking recovery', true, async () => {
    freshInsideLock();
    const job = state.job;
    if (!job?.pending.length) fail('blocked', 'There is no conversation to check.');
    if (['integrity', 'legacy-integrity'].includes(job.block?.code)) fail('integrity', 'This issue requires manual review and cannot be cleared automatically.');
    if (!state.loaded) await loadProjectsInsideLock();
    checkProjects(job); await transport.authenticate(job.scope); supportedScope();
    const entry = job.pending[0];
    try {
      if (job.inFlight) {
        // Two source reads can confirm an unsent preparation only. A sent
        // request can still apply later; never clear it based on source reads.
        const result = await verifyFlight(job.inFlight.phase === 'prepared', false);
        if (result === 'target') finishEntry(entry, 'reconciled', 'structure');
        else { save({inFlight: null, block: null}); log('Two reads confirmed the original state. No move was sent. You can resume explicitly.'); }
      } else {
        const snapshot = await readChat(entry);
        if (assertSnapshot(snapshot, entry, job)) finishEntry(entry, 'already', 'membership');
        else { save({block: null}); log('The conversation is still at its source. Recovery check completed without a move.'); }
      }
      return true;
    } catch (error) { persistBlock(error); throw error; }
  });
  const migrateLegacy = () => action('Converting v2 checkpoint', true, async () => {
    freshInsideLock();
    const legacy = state.legacy;
    if (!legacy) fail('migration', 'There is no v2 checkpoint to convert.');
    if (!await confirm({kind: 'migrate', pending: legacy.pending.length})) return false;
    if (!state.loaded) await loadProjectsInsideLock();
    // A legacy job has no account ID. Bind it only to the exact session used
    // for the project list just loaded or explicitly requested earlier.
    const scope = await transport.authenticate(state.scope); supportedScope();
    if (legacy.userKey !== scope.userId) fail('account', 'The v2 checkpoint belongs to another account.');
    checkProjects(legacy); assertFresh();
    const oldBlock = legacy.integrityBlock;
    const oldCompatibility = oldBlock && [
      `La réponse ne correspond pas à ${oldBlock.id}.`,
      `The response does not match ${oldBlock.id}.`,
    ].includes(oldBlock.reason);
    const block = legacy.pending.length ? {
      code: oldBlock && !oldCompatibility ? 'legacy-integrity' : 'legacy-review', id: legacy.pending[0].id, at: stamp(),
      message: oldBlock && !oldCompatibility ? oldBlock.reason : 'The v2 checkpoint was converted. Review is required because its previous fingerprints cannot be reconstructed.',
    } : null;
    const job = {schema: 3, id: env.crypto.randomUUID(), revision: 1, scope: {...scope}, mode: legacy.mode,
      sources: legacy.sources, destination: legacy.destination, total: legacy.total, pending: legacy.pending,
      done: legacy.done.map((entry) => ({...entry, proof: 'legacy'})), startedAt: legacy.startedAt, updatedAt: stamp(),
      inFlight: null, block, timing: {samples: 0, averageMs: 0}, migratedFrom: 2};
    applyRecord(store.commit(job, state.raw)); notify(); log('The v2 checkpoint was converted. No move was sent.'); return true;
  });
  const startNewOperation = () => action('Preparing a new move', true, async () => {
    const raw = state.raw;
    const checkUnchanged = () => {
      if (store.readRaw() === raw) return;
      state.loaded = false; invalidate();
      try { applyRecord(store.read()); }
      catch (error) {
        state.storageError = {message: errorMessage(error)};
        state.job = null; state.legacy = null;
        try { state.raw = store.readRaw(); } catch { state.raw = null; }
      }
      notify();
      fail('conflict', 'The move changed in another tab. Its current state is now displayed. Review it before continuing.');
    };
    checkUnchanged();
    // Validate the durable record again before deciding whether abandonment
    // needs consent. Corrupt bytes can only be discarded through this explicit path.
    if (!state.storageError) freshInsideLock();
    const job = state.job;
    const complete = !!job && job.pending.length === 0 && !job.inFlight && !job.block;
    if (raw !== null && !complete && !await confirm({kind: 'new-operation',
      pending: (job || state.legacy)?.pending.length ?? 0, corrupt: !!state.storageError,
      uncertain: !!(job?.inFlight || job?.block || state.legacy?.integrityBlock), legacy: !!state.legacy})) return false;
    checkUnchanged(); transport.checkStop();
    // A new operation uses the current session. It is independent of the old
    // operation's account and projects; resuming still requires the original scope.
    state.loaded = false; notify();
    const projects = await readProjects();
    checkUnchanged(); transport.checkStop();
    if (raw !== null) store.remove(raw);
    applyRecord({raw: null, job: null});
    state.selection = {mode: 'merge', sources: [], destination: ''};
    invalidate();
    state.excluded = {archived: 0, foreign: 0, invalid: 0, ineligible: 0};
    state.projects = projects; state.loaded = true;
    log('Projects are up to date. Choose the conversations to move.');
    notify(); return true;
  });
  const forget = () => action('Clearing local checkpoint', true, async () => {
    // Corrupt data is deletable only by this explicit operation, under the lock.
    const raw = store.readRaw();
    if (raw !== state.raw) { state.loaded = false; invalidate(); fail('conflict', 'The checkpoint changed. Reload its state before clearing it.'); }
    if (raw === null) return true;
    const pending = (state.job || state.legacy)?.pending.length ?? 0;
    if (!await confirm({kind: 'forget', pending, corrupt: !!state.storageError})) return false;
    store.remove(raw); applyRecord({raw: null, job: null}); invalidate();
    log('The local checkpoint was cleared. Conversations remain in their current locations.'); notify(); return true;
  });
  const stop = () => {
    if (!state.busy || state.stopRequested) return;
    state.stopRequested = true;
    log(state.job?.inFlight?.phase === 'sent' ? 'Pause requested. The active move will be verified before stopping.' : 'Pause requested. The current read may finish, but no new move will begin.');
    notify();
  };
  const capabilities = () => {
    const working = state.busy, tracked = !!(state.job || state.legacy || state.storageError);
    const mutable = typeof env.locks?.request === 'function' && !!env.crypto?.subtle?.digest && typeof env.crypto?.randomUUID === 'function';
    const remaining = state.job ? state.job.pending.length : state.previewReady ? state.inventory.length : 0;
    const ready = !state.storageError && !state.legacy &&
      (state.loaded ? !!state.scope?.accountId : !!state.job);
    return {
      canLoad: !working, canSelect: !working && !tracked && state.loaded,
      canPreview: !working && !tracked && validSelection(),
      canRun: !working && mutable && ready && remaining > 0 && !state.job?.block && !state.job?.inFlight &&
        (state.job ? true : validSelection() && previewCurrent()),
      canRecheck: !working && mutable && ready && !!state.job?.pending.length && !!(state.job.inFlight || state.job.block) &&
        !['integrity', 'legacy-integrity'].includes(state.job.block?.code),
      canMigrate: !working && mutable && !!state.legacy && (!state.loaded || !!state.scope?.accountId),
      canStartNew: !working && typeof env.locks?.request === 'function' && state.raw !== null,
      canForget: !working && typeof env.locks?.request === 'function' && state.raw !== null,
      canExport: !working && tracked, canStop: working && !state.stopRequested,
    };
  };
  const estimate = () => {
    let cooldown = 0;
    try { cooldown = store.readCooldown(); } catch { /* Exposed by network actions. */ }
    const waitUntil = Math.max(cooldown, state.waitUntil);
    const count = state.job ? state.job.pending.length : state.inventory.length;
    const average = state.job?.timing.samples ? state.job.timing.averageMs : 3 * config.requestIntervalMs + config.betweenMovesMs + 1500;
    const elapsed = state.itemStarted ? Math.min(average, Math.max(0, now() - state.itemStarted)) : 0;
    return {remainingMs: Math.max(0, count * average - elapsed) + Math.max(0, waitUntil - now()),
      approximate: true, waitUntil: Math.max(0, waitUntil), samples: state.job?.timing.samples || 0};
  };
  const getReport = () => {
    if (state.storageError) return {tool: CONFIG.name, version: config.version, exportedAt: stamp(),
      status: 'unreadable-checkpoint', savedBytes: typeof state.raw === 'string' ? state.raw.length * 2 : null,
      note: 'Local diagnostic. The unreadable checkpoint content is excluded.'};
    const job = state.job || state.legacy;
    if (!job) return null;
    // Export a narrow summary. Scope, fingerprints, free-form legacy errors
    // and the queue of conversation IDs stay in the local recovery record.
    const outcomes = {moved: 0, already: 0, reconciled: 0, legacy: 0};
    for (const entry of job.done) outcomes[entry.outcome]++;
    return {tool: CONFIG.name, version: config.version, exportedAt: stamp(), mode: job.mode,
      total: job.total, remaining: job.pending.length, outcomes,
      inFlight: job.inFlight?.phase ?? null, block: job.block?.code ?? (job.integrityBlock ? 'legacy-integrity' : null),
      note: 'Move summary. Verification covers the destination, title, and message structure.'};
  };
  const getInventory = () => state.previewReady ? {tool: CONFIG.name, version: config.version, exportedAt: stamp(),
    mode: state.selection.mode, sources: state.selection.sources.map((id) => ({id, name: projectName(id)})),
    destination: state.selection.mode === 'extract' ? null : {id: state.selection.destination, name: projectName(state.selection.destination)},
    excluded: {...state.excluded}, conversations: state.inventory.map((entry) => ({...entry})),
    note: 'This inventory contains conversation and project titles and identifiers. Keep it private.'} : null;
  sync();
  return Object.freeze({state, loadProjects, setSelection, preview, run, recheck, migrateLegacy, startNewOperation, forget, stop, sync, getReport, getInventory, estimate, capabilities});
}

/* Browser interface. Network operations and durable state belong to the controller. */
function mountUI() {
  const host = document.createElement('div');
  host.id = 'chatgpt-project-shuttle-root';
  host.lang = 'en';
  host.style.cssText = 'display:block;margin:0;padding:0;border:0';
  const root = host.attachShadow({mode: 'open'});
  // This template is static. API data, titles, IDs and error text are added with textContent.
  root.innerHTML = `
    <style>
      :host {
        --canvas:#101620; --surface:#17202d; --raised:#1c2736; --line:#35465c;
        --text:#f4f7fc; --muted:#b3c0d2; --accent:#bef29d; --accent-ink:#142611;
        --focus:#b5e7ff; --danger:#ffd0d9;
        position:fixed; right:max(16px,env(safe-area-inset-right)); bottom:max(16px,env(safe-area-inset-bottom));
        z-index:2147483000; color:var(--text); color-scheme:dark;
        font:14px/1.5 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
      }
      *,*::before,*::after { box-sizing:border-box }
      [hidden] { display:none!important }
      button,input,select { font:inherit }
      button { cursor:pointer; touch-action:manipulation }
      button:disabled,input:disabled,select:disabled { cursor:not-allowed; opacity:.55 }
      :focus-visible { outline:2px solid var(--focus); outline-offset:2px }
      .launch {
        display:flex; align-items:center; gap:10px; min-height:48px; padding:8px 14px; border:1px solid #48624e;
        border-radius:16px; background:var(--surface); color:var(--text); box-shadow:0 5px 24px #0008;
        font-size:13px; font-weight:720;
      }
      .launch:hover { background:#243346 }
      .mark {
        display:grid; place-items:center; flex:none; width:30px; height:30px; border-radius:9px;
        background:var(--accent); color:var(--accent-ink);
      }
      .mark::before { content:"↗"; font-size:21px; font-weight:750; line-height:1 }
      .panel {
        position:absolute; right:0; bottom:60px; display:flex; flex-direction:column;
        width:min(540px,calc(100vw - 32px)); max-height:calc(100vh - 96px); max-height:min(820px,calc(100dvh - 96px));
        overflow:hidden; border:1px solid #455771; border-radius:22px; background:var(--canvas); box-shadow:0 22px 64px #0009;
      }
      .head {
        display:flex; align-items:center; gap:13px; padding:15px 18px;
        border-bottom:1px solid var(--line); background:linear-gradient(115deg,#1d302d,#182234 68%);
      }
      .head .mark { width:40px; height:40px; border-radius:12px }
      .head .mark::before { font-size:26px }
      .head-copy { flex:1; min-width:0 }
      h2 { margin:0; font-size:20px; line-height:1.2; letter-spacing:-.45px }
      h3 { margin:0 0 8px; font-size:16px; line-height:1.35; font-weight:720 }
      .meta { margin:3px 0 0; color:var(--muted); font-size:12px }
      .close {
        min-width:44px; min-height:44px; padding:0; border:1px solid var(--line); border-radius:12px;
        background:#101925; color:var(--text); font-size:24px; line-height:1;
      }
      .close:hover { background:#2a3b50 }
      .content {
        min-height:0; padding:16px 18px; overflow:auto; overscroll-behavior:contain; scrollbar-color:#667990 var(--canvas);
      }
      p { margin:0 0 10px }
      .help { margin:6px 0 0; color:var(--muted); font-size:13px; overflow-wrap:anywhere }
      .muted { color:var(--muted) }
      .section { margin-top:16px; padding-top:16px; border-top:1px solid var(--line) }
      .setup-head { display:flex; align-items:center; justify-content:space-between; gap:12px }
      .setup-head h3 { margin:0 }
      .route { margin-top:8px; color:var(--muted); font-size:13px; line-height:1.6; overflow-wrap:anywhere }
      .buttons { display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin:12px 0 }
      .action {
        min-height:44px; padding:9px 12px; border:1px solid #52657e; border-radius:10px;
        background:var(--raised); color:var(--text); font-size:13px; font-weight:650; line-height:1.3;
      }
      .action:hover:enabled { background:#2b3c53 }
      .primary,.success { background:var(--accent); border-color:var(--accent); color:var(--accent-ink) }
      .primary:hover:enabled,.success:hover:enabled { background:#d2ffc0 }
      .stop { border-color:#996d7d; background:#392631; color:var(--danger) }
      .stop:hover:enabled { background:#523344 }
      .quiet { background:transparent }
      .banner {
        margin:0 0 12px; padding:10px 12px; border:1px solid #826d47; border-radius:12px;
        background:#31291d; color:#ffe6b5; font-size:13px; white-space:pre-wrap; overflow-wrap:anywhere;
      }
      .error { border-color:#996072; background:#36242f; color:var(--danger) }
      fieldset { min-width:0; margin:14px 0; padding:0; border:0 }
      legend,.caption { display:block; margin:0 0 7px; padding:0; color:var(--text); font-size:13px; font-weight:690 }
      .modes { display:grid; grid-template-columns:1fr 1fr; gap:8px }
      .mode {
        display:flex; align-items:center; gap:9px; min-height:46px; padding:8px 10px; border:1px solid var(--line);
        border-radius:12px; background:var(--surface); font-size:13px; cursor:pointer;
      }
      .mode:has(:checked) { border-color:#83b980; background:#22372e }
      input[type=radio],input[type=checkbox] { flex:none; width:17px; height:17px; margin:0; accent-color:var(--accent) }
      .field {
        display:block; width:100%; min-height:44px; padding:8px 12px; border:1px solid #536781;
        border-radius:10px; background:var(--surface); color:var(--text); font-size:14px;
      }
      .field::placeholder { color:var(--muted); opacity:1 }
      .source-tools { display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin:5px 0 }
      .source-tools .action { min-height:38px; padding:6px 9px; font-size:12px }
      .source-count { margin-left:auto; color:var(--muted); font-size:12px }
      .source-list {
        max-height:200px; padding:4px; overflow:auto; overscroll-behavior:contain;
        border:1px solid var(--line); border-radius:12px; background:var(--surface); scrollbar-color:#667990 var(--surface);
      }
      .source { display:flex; align-items:center; gap:10px; min-height:40px; padding:6px 9px; border-radius:8px; overflow-wrap:anywhere; cursor:pointer }
      .source:hover { background:#233249 }
      .source:has(:checked) { background:#23382f }
      .source:has(:disabled) { cursor:default }
      .source-name { flex:1; min-width:0 }
      .badge { flex:none; padding:2px 6px; border:1px solid #5b7b76; border-radius:6px; color:#d4ede1; background:#28433f; font-size:11px }
      .empty { padding:9px; color:var(--muted); font-size:13px }
      .destination-wrap { margin-top:12px }
      .summary {
        padding:12px; border:1px solid #496881; border-radius:12px;
        background:#18293a; font-size:13px; white-space:pre-wrap; overflow-wrap:anywhere;
      }
      details { margin-top:8px; font-size:13px }
      summary { min-height:40px; padding:9px 2px; color:var(--muted); cursor:pointer }
      .samples { max-height:164px; overflow:auto; margin:2px 0 0; padding-left:24px; color:var(--text); overflow-wrap:anywhere }
      .samples li { padding:4px 0 }
      .checkpoint { padding:14px; border:1px solid #526781; border-radius:14px; background:var(--surface); overflow-wrap:anywhere }
      .checkpoint.complete { border-color:#5f916f; background:#192d27 }
      .checkpoint.blocked { border-color:#9a6377; background:#2e232f }
      .checkpoint-title { margin:0 0 7px; font-size:17px; font-weight:720 }
      .checkpoint-description { color:var(--muted); font-size:13px; white-space:pre-wrap }
      progress { display:block; width:100%; height:8px; margin:12px 0 8px; border:0; border-radius:999px; overflow:hidden; accent-color:var(--accent); background:#37475b }
      progress::-webkit-progress-bar { background:#37475b }
      progress::-webkit-progress-value { background:var(--accent) }
      progress::-moz-progress-bar { background:var(--accent) }
      .numbers { display:flex; justify-content:space-between; gap:10px; color:var(--text); font-size:13px; font-variant-numeric:tabular-nums }
      .eta { margin:6px 0 0; color:var(--muted); font-size:13px; font-variant-numeric:tabular-nums }
      .phase {
        flex:none; padding:9px 18px; border-top:1px solid var(--line); background:var(--surface);
        color:var(--muted); font-size:12px; white-space:pre-wrap; overflow-wrap:anywhere;
      }
      .log {
        max-height:170px; overflow:auto; padding:9px; border:1px solid var(--line); border-radius:10px;
        background:#111824; color:var(--muted); font:12px/1.55 ui-monospace,SFMono-Regular,Consolas,monospace; overflow-wrap:anywhere;
      }
      .log-line { padding:2px 0 }
      .footer { color:var(--muted); font-size:12px }
      .sr { position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0,0,0,0); white-space:nowrap; border:0 }
      @media(max-width:560px) {
        :host { right:max(8px,env(safe-area-inset-right)); bottom:max(8px,env(safe-area-inset-bottom)) }
        .panel { width:calc(100vw - 16px); max-height:calc(100vh - 78px); max-height:calc(100dvh - 78px); border-radius:17px }
        .head,.content,.phase { padding-inline:12px }
        .field { font-size:16px }
        .source,.source-tools .action { min-height:44px }
        .source-count { width:100%; margin-left:0 }
      }
      @media(max-width:360px) { .modes { grid-template-columns:1fr } }
      @media(forced-colors:active) {
        .panel,.summary,.checkpoint,.source-list,.banner,.mode { border:1px solid CanvasText }
        .mode:has(:checked) { border-color:Highlight }
        .mark { border:1px solid ButtonText }
      }
    </style>
    <button class="launch" id="launch" type="button" aria-expanded="false" aria-controls="panel">
      <span class="mark" aria-hidden="true"></span><span id="launch-label">ThreadTrellis</span>
    </button>
    <section class="panel" id="panel" aria-labelledby="heading" tabindex="-1" hidden>
      <header class="head">
        <span class="mark" aria-hidden="true"></span>
        <div class="head-copy"><h2 id="heading">ThreadTrellis</h2><p class="meta">Move conversations between projects</p></div>
        <button class="close" id="close" type="button" aria-label="Close ThreadTrellis">×</button>
      </header>
      <div class="content" id="panel-scroll">
        <div class="banner" id="capability-banner" hidden></div>
        <div class="banner error" id="storage-banner" hidden></div>
        <div class="banner error" id="error-banner" tabindex="-1" hidden></div>
        <div id="setup-view">
        <div class="setup-head">
          <h3 id="setup-heading" tabindex="-1">Choose projects</h3>
          <button class="action quiet" id="refresh" type="button">Refresh projects</button>
          <button class="action quiet" id="edit-selection" type="button" aria-controls="project-fields" hidden>Edit projects</button>
        </div>
        <p class="help" id="projects-status" role="status">Your projects load when you open this panel.</p>
        <div id="selection-view" hidden>
        <p class="route" id="selection-route" hidden></p>
        <div id="project-fields">
        <fieldset id="mode-fields">
          <legend>Where should these conversations go?</legend>
          <div class="modes">
            <label class="mode"><input id="mode-merge" type="radio" name="threadtrellis-mode" value="merge" checked><span>Another project</span></label>
            <label class="mode"><input id="mode-extract" type="radio" name="threadtrellis-mode" value="extract"><span>Main history</span></label>
          </div>
        </fieldset>
        <fieldset id="sources-fields" aria-describedby="source-count">
          <legend>Source projects</legend>
          <label class="sr" for="search">Search source projects</label>
          <input class="field" id="search" type="search" placeholder="Search projects…" autocomplete="off" spellcheck="false">
          <div class="source-tools">
            <button class="action quiet" id="all-sources" type="button">Select all</button>
            <button class="action quiet" id="none-sources" type="button">Clear selection</button>
            <span class="source-count" id="source-count">0 selected</span>
          </div>
          <div id="source-list" class="source-list" role="group" aria-label="Source project selection"></div>
          <div id="source-empty" class="empty">Loading projects…</div>
        </fieldset>
        <div class="destination-wrap" id="destination-wrap">
          <label class="caption" for="destination">Destination project</label>
          <select class="field" id="destination"><option value="">Choose a project…</option></select>
          <p class="help">Choose a project that is not selected as a source.</p>
        </div>
        </div>
        <div class="section" id="preview-section">
          <h3>Review conversations</h3>
          <p class="help" id="selection-help">Choose source projects and a destination.</p>
          <div class="buttons">
            <button class="action primary" id="preview" type="button">Preview conversations</button>
            <button class="action quiet" id="manifest" type="button" hidden>Download list</button>
          </div>
          <div id="summary" class="summary" tabindex="-1" hidden></div>
          <details id="samples-wrap" hidden><summary id="samples-label">Conversation preview</summary><ol id="samples" class="samples"></ol></details>
          <p class="help" id="inventory-help" hidden>Keep the downloaded list private. It contains conversation and project titles and identifiers.</p>
        </div>
        </div>
        </div>
        <div class="section" id="operation-view" hidden>
          <h3 id="operation-heading">Move conversations</h3>
          <p class="help" id="run-help">Try one conversation first, then move the rest.</p>
          <div class="checkpoint" id="checkpoint" hidden>
            <div class="checkpoint-title" id="checkpoint-title" tabindex="-1"></div>
            <div class="checkpoint-description" id="checkpoint-description"></div>
            <progress id="progress" max="1" value="0" aria-label="Verified conversations"></progress>
            <div class="numbers"><span id="progress-count"></span><span id="progress-percent"></span></div>
            <p class="eta" id="eta" aria-live="off"></p>
            <p class="help" id="checkpoint-note"></p>
          </div>
          <div class="banner" id="legacy-banner" hidden></div>
          <div class="buttons" id="move-actions">
            <button class="action" id="test" type="button">Try one conversation</button>
            <button class="action primary" id="run" type="button">Move conversations</button>
            <button class="action stop" id="stop" type="button">Pause</button>
          </div>
          <div class="buttons" id="recovery-actions" hidden>
            <button class="action primary" id="recheck" type="button">Check last move</button>
            <button class="action primary" id="migrate" type="button" hidden>Recover previous operation</button>
          </div>
          <p class="banner error" id="next-operation-error" tabindex="-1" hidden></p>
          <div class="buttons" id="result-actions" hidden>
            <button class="action quiet" id="forget" type="button" hidden>Move more conversations</button>
            <button class="action quiet" id="audit" type="button" hidden>Download summary</button>
          </div>
        </div>
        <span class="sr" id="announcement" role="status" aria-live="polite" aria-atomic="true"></span>
        <details id="log-wrap"><summary>Activity log</summary><div class="log" id="log" tabindex="0" aria-label="Activity log" aria-live="off"></div></details>
        <details class="footer">
          <summary>About ThreadTrellis</summary>
          <p>This unofficial tool uses ChatGPT’s internal interfaces. Moved conversations use the destination project’s context and access rules. Project files and instructions stay in their original project.</p>
          <p id="version"></p>
        </details>
      </div>
      <div class="phase" id="phase">Ready</div>
    </section>`;
  document.body.appendChild(host);
  const $ = (id) => root.getElementById(id);
  $('version').textContent = `Version ${CONFIG.version} · Unofficial tool`;

  let controller;
  let destroyed = false;
  let renderFrame = null;
  let lastProjects = null;
  let namedProjects = null;
  let projectNames = new Map();
  let lastProjectSelection = null;
  let lastProjectFilter = null;
  let lastCheckpoint = null;
  let inheritedResults = 0;
  let lastInventory = null;
  let lastAnnouncement = '';
  let lastAnnouncedMilestone = -1;
  let lastAnnouncedJob = null;
  let refreshTimer = null;
  let ownError = '';
  let focusBeforeOpen = null;
  let initialLoadRequested = false;
  let newOperationRetry = false;
  let editingProjects = false;
  const rows = new Map();
  const projectName = (id) => projectNames.get(id) || id;
  const normaliseSearch = (value) => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('en');
  const plural = (count, singular, multiple = `${singular}s`) => count === 1 ? singular : multiple;
  const messageOf = (error) => error instanceof Error ? error.message : String(error);

  function announce(message) {
    if (!message || message === lastAnnouncement) return;
    lastAnnouncement = message;
    $('announcement').textContent = message;
  }

  function log(message) {
    if (destroyed) return;
    const holder = $('log');
    const atBottom = holder.scrollHeight - holder.scrollTop - holder.clientHeight < 40;
    const line = document.createElement('div');
    line.className = 'log-line';
    line.textContent = `[${new Date().toLocaleTimeString('en-CA')}] ${String(message)}`;
    holder.appendChild(line);
    while (holder.childElementCount > 180) holder.firstElementChild.remove();
    if (atBottom) holder.scrollTop = holder.scrollHeight;
  }

  async function confirmAction(plan) {
    if (plan.kind === 'new-operation') {
      if (plan.corrupt) return window.confirm('Start over without recovering the previous operation?\n\nIts recovery data will be removed. Your conversations will stay where they are. Cancel if you want to download the diagnostic first.');
      const pending = Number.isSafeInteger(plan.pending) ? plan.pending : 0;
      return window.confirm(`Abandon this operation${pending ? ` (${pending} ${plural(pending, 'conversation remaining', 'conversations remaining')})` : ''}?\n\nConversations already moved will stay where they are. You will no longer be able to resume this operation automatically.` +
        (plan.uncertain ? '\n\nThe result of the last move is still uncertain. Check that conversation in ChatGPT before selecting it again.' : '') +
        '\n\nYour projects will refresh for the next operation.');
    }
    if (plan.kind === 'migrate') {
      return window.confirm(`Recover the previous operation (${plan.pending ?? '?'} conversations to check)?\n\nThreadTrellis will verify the account and projects. You can then check the remaining conversations and resume.`);
    }
    if (plan.kind !== 'run') return false;
    const count = plan.count;
    if (!Number.isSafeInteger(count) || count < 1) return false;
    const extraction = plan.mode === 'extract';
    const target = extraction ? 'Main history' : String(plan.destinationName || 'Selected project');
    const label = (value) => String(value).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').slice(0, 120);
    const sourceNames = Array.isArray(plan.sourceNames) ? plan.sourceNames : [];
    const sources = sourceNames.slice(0, 8).map(label).join(', ') +
      (sourceNames.length > 8 ? ` and ${sourceNames.length - 8} more` : '');
    const heading = plan.test
      ? 'Try moving one conversation?'
      : `${plan.resume ? 'Resume moving' : 'Move'} ${count} ${plural(count, 'conversation')}?`;
    const details = `${heading}\n\nSources: ${sources}\nDestination: ${label(target)}\n\n` +
      (extraction
        ? 'These conversations will return to your main history and leave the source project context.'
        : 'These conversations will use the destination project context and may be visible to people who can access it.') +
      '\nSource project files and instructions will not be transferred. No project or conversation will be deleted.';
    if (count === 1) return window.confirm(details);
    const keyword = extraction ? 'REMOVE' : 'MOVE';
    return window.prompt(`${details}\n\nType ${keyword} to confirm.`) === keyword;
  }

  const storage = {
    getItem: (key) => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value),
    removeItem: (key) => window.localStorage.removeItem(key),
  };
  controller = createController({
    storage,
    locks: navigator.locks,
    fetch: window.fetch.bind(window),
    crypto: window.crypto,
    confirm: confirmAction,
    onChange: queueRender,
    onLog: log,
  });

  function renderCapabilities(state = controller?.state) {
    const issues = [];
    if (typeof navigator.locks?.request !== 'function') {
      issues.push('Cross-tab locking is unavailable. Your browser or privacy settings may block Web Locks. Moving is disabled to prevent overlapping operations.');
    }
    if (!window.crypto?.subtle || typeof window.crypto.subtle.digest !== 'function' || typeof window.crypto.randomUUID !== 'function') {
      issues.push('Local cryptographic verification is unavailable. Moving is disabled.');
    }
    if (!window.isSecureContext) issues.push('ThreadTrellis requires a secure HTTPS context.');
    if (state?.loaded && !state.scope?.accountId) {
      issues.push('ThreadTrellis cannot identify the active account workspace. You can preview conversations, but moving is disabled.');
    }
    $('capability-banner').textContent = issues.join('\n\n');
    $('capability-banner').hidden = issues.length === 0;
  }

  function renderProjectLists(state, caps) {
    const query = normaliseSearch($('search').value.trim());
    if (state.projects !== lastProjects) {
      lastProjects = state.projects;
      lastProjectSelection = null;
      const holder = $('source-list');
      for (const [id, row] of rows) {
        if (!projectNames.has(id)) { row.label.remove(); rows.delete(id); }
      }
      for (const project of state.projects) {
        let row = rows.get(project.id);
        if (!row) {
          const label = document.createElement('label');
          label.className = 'source';
          const input = document.createElement('input');
          input.type = 'checkbox';
          input.dataset.sourceId = project.id;
          const name = document.createElement('span');
          name.className = 'source-name';
          const text = document.createElement('span');
          name.append(text);
          const badge = document.createElement('span');
          badge.className = 'badge';
          badge.textContent = 'Destination';
          label.append(input, name, badge);
          input.addEventListener('change', (event) => {
            if (!event.isTrusted || !controller.capabilities().canSelect) {
              input.checked = controller.state.selection.sources.includes(project.id);
              return;
            }
            const selected = new Set(controller.state.selection.sources);
            if (input.checked) selected.add(project.id); else selected.delete(project.id);
            select({sources: [...selected]});
          });
          row = {label, input, text, badge};
          rows.set(project.id, row);
        }
        row.text.textContent = project.name;
        row.searchText = normaliseSearch(`${project.name} ${project.id}`);
        row.label.title = project.id;
        holder.appendChild(row.label);
      }
      const options = [new Option('Choose a project…', '')];
      for (const project of state.projects) options.push(new Option(project.name, project.id));
      $('destination').replaceChildren(...options);
    }
    const selection = state.selection;
    const filter = `${caps.canSelect}:${state.loaded}:${query}`;
    if (selection === lastProjectSelection && filter === lastProjectFilter) return;
    lastProjectSelection = selection;
    lastProjectFilter = filter;
    const selected = new Set(selection.sources);
    let shown = 0;
    for (const project of state.projects) {
      const row = rows.get(project.id);
      const isDestination = selection.mode === 'merge' && selection.destination === project.id;
      row.input.checked = selected.has(project.id);
      row.input.disabled = !caps.canSelect || isDestination;
      row.badge.hidden = !isDestination;
      row.label.hidden = !!query && !row.searchText.includes(query);
      if (!row.label.hidden) shown++;
    }
    const showSearch = state.projects.length > 5 || !!query;
    $('search').hidden = !showSearch;
    $('all-sources').hidden = !showSearch;
    $('none-sources').hidden = !showSearch;
    $('search').disabled = !state.projects.length;
    $('source-list').hidden = shown === 0;
    $('source-empty').hidden = shown > 0;
    $('source-empty').textContent = !state.loaded
      ? 'Loading projects…'
      : state.projects.length ? 'No projects match your search.' : 'No eligible projects found.';
    $('source-count').textContent = `${selected.size} selected · ${shown} shown`;
    $('all-sources').textContent = query ? 'Select results' : 'Select all';
    $('all-sources').disabled = !caps.canSelect || shown === 0;
    $('none-sources').disabled = !caps.canSelect || selected.size === 0;
    $('mode-fields').disabled = !caps.canSelect;
    $('mode-merge').checked = selection.mode === 'merge';
    $('mode-extract').checked = selection.mode === 'extract';
    $('destination-wrap').hidden = selection.mode === 'extract';
    $('destination').disabled = !caps.canSelect;
    for (const option of $('destination').options) {
      option.disabled = selected.has(option.value);
    }
    $('destination').value = selection.destination || '';
  }

  function renderInventory(state) {
    $('summary').hidden = !state.previewReady;
    $('samples-wrap').hidden = !state.previewReady || !state.inventory.length;
    $('inventory-help').hidden = !state.previewReady;
    if (!state.previewReady) {
      $('summary').textContent = state.job
        ? 'Move progress appears below.'
        : 'Choose projects, then preview the conversations.';
      if (lastInventory !== null) { $('samples').replaceChildren(); lastInventory = null; }
      return;
    }
    if (lastInventory === state.inventory) return;
    const groups = new Map();
    for (const item of state.inventory) groups.set(item.source, (groups.get(item.source) || 0) + 1);
    const excluded = state.excluded || {};
    const lines = [`${state.inventory.length} ${plural(state.inventory.length, 'conversation ready to move', 'conversations ready to move')}.`];
    for (const source of state.selection.sources) lines.push(`${projectName(source)} : ${groups.get(source) || 0}`);
    const rejected = Object.values(excluded).reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0);
    if (rejected) lines.push(`Excluded: ${excluded.archived || 0} archived, ${excluded.foreign || 0} in another project, ${excluded.ineligible || 0} ineligible, ${excluded.invalid || 0} invalid.`);
    $('summary').textContent = lines.join('\n');
    lastInventory = state.inventory;
    $('samples-wrap').open = state.inventory.length > 0;
    const samples = $('samples');
    samples.replaceChildren();
    for (const item of state.inventory.slice(0, 40)) {
      const row = document.createElement('li');
      const title = item.title.length > 512 ? `${item.title.slice(0, 512)}…` : item.title;
      row.textContent = `${projectName(item.source)} · ${title || '(untitled)'}`;
      samples.appendChild(row);
    }
    $('samples-label').textContent = state.inventory.length > 40
      ? `Previewing the first 40 of ${state.inventory.length} conversations`
      : `${state.inventory.length} ${plural(state.inventory.length, 'conversation', 'conversations')} in preview`;
  }

  function phaseText(state) {
    if (state.stopRequested && state.busy) return state.job?.inFlight
      ? 'Pause requested. Verifying the current move before stopping.'
      : 'Pause requested. Stopping before the next move.';
    if (state.busy) {
      const names = {
        'Loading projects': 'Loading your projects…',
        'Preparing a new move': 'Refreshing projects for your next move…',
        'Previewing conversations': 'Reading the conversation list…',
        'Preparing move': 'Preparing the move…',
        'Checking recovery': 'Checking the last move with ChatGPT…',
        'Converting v2 checkpoint': 'Recovering the previous operation…',
        'Clearing local checkpoint': 'Clearing local recovery data…',
        'Checking conversation': 'Checking the next conversation…',
        'Moving conversation': 'Moving the conversation…',
        'Verifying move': 'Verifying the move with ChatGPT…',
        load: 'Loading projects…', loading: 'Loading projects…', projects: 'Loading projects…',
        preview: 'Building the conversation inventory…', inventory: 'Building the conversation inventory…',
        run: 'Moving conversations…', running: 'Moving conversations…', move: 'Moving conversation…',
        verify: 'Verifying with ChatGPT…', verifying: 'Verifying with ChatGPT…',
        recheck: 'Rechecking the current conversation…', migrate: 'Checking the old recovery record…',
        forget: 'Preparing the next move…', session: 'Checking the account…',
        wait: 'Waiting for the server or request interval…',
      };
      return names[state.phase] || (typeof state.phase === 'string' && state.phase && state.phase !== 'Ready' ? `${state.phase}…` : 'Operation in progress…');
    }
    if (newOperationRetry) return 'The next move is not ready yet. Try preparing it again above.';
    if (state.storageError) return 'Download a diagnostic or start over with a new selection.';
    if (state.job?.block) return ['integrity', 'legacy-integrity'].includes(state.job.block.code)
      ? 'Review the affected conversation in ChatGPT before deciding what to do next.'
      : 'Check the last move before resuming.';
    if (state.job?.inFlight) return 'Check the result of the last move before resuming.';
    if (state.job && state.job.pending.length === 0) return 'Done. Close the panel or move more conversations.';
    if (state.job) return 'Your progress is saved. Resume whenever you are ready.';
    if (state.legacy) return 'Recover the previous operation to review its remaining conversations.';
    if (state.previewReady) return state.inventory.length ? 'The list is ready. Try one conversation or move the full batch.' : 'No conversations in this selection are ready to move. Choose other projects.';
    if (state.loaded) return 'Choose source projects and a destination, then select “Preview conversations”.';
    return state.lastError ? 'Projects could not be loaded. Select “Try again”.' : 'Your projects load when you open this panel.';
  }

  function renderEstimate(state, estimate) {
    const job = state.job;
    const waitUntil = estimate.waitUntil;
    const wait = Math.max(0, waitUntil - Date.now());
    const parts = [];
    // Persisted Retry-After remains relevant after a pause or a blocked result.
    // Reading this estimate is local only and never schedules a network action.
    if (wait > 0) parts.push(`${state.waitReason || 'Server delay'}: ${CORE.formatDuration(wait)}.`);
    if (state.busy && job.pending.length && !job.block && Number.isFinite(estimate.remainingMs)) {
      parts.push(`About ${CORE.formatDuration(estimate.remainingMs)} remaining.`);
    }
    $('eta').hidden = !parts.length;
    $('eta').textContent = parts.join(' ');
  }

  function renderCheckpoint(state) {
    const job = state.job;
    $('checkpoint').hidden = !job;
    if (!job) { lastCheckpoint = null; lastAnnouncedJob = null; lastAnnouncedMilestone = -1; return; }
    const done = job.done.length;
    if (lastCheckpoint !== job.id) {
      lastCheckpoint = job.id;
      // Legacy outcomes cannot grow once their checkpoint has been converted.
      inheritedResults = job.done.filter((entry) => entry.proof === 'legacy').length;
    }
    const inherited = inheritedResults;
    const verified = done - inherited;
    const proofSummary = `${verified} ${plural(verified, 'conversation verified', 'conversations verified')} with this version; ` +
      `${inherited} ${plural(inherited, 'result inherited', 'results inherited')} from an earlier version without new verification.`;
    const complete = job.pending.length === 0 && !job.inFlight && !job.block;
    $('checkpoint').classList.toggle('complete', complete);
    $('checkpoint').classList.toggle('blocked', !!job.block);
    $('checkpoint-title').textContent = complete ? 'Move complete' : state.busy ? 'Move in progress'
      : job.block || job.inFlight ? 'A move needs verification' : 'Move paused';
    const knownSources = job.sources.map((id) => projectNames.get(id));
    const sourceLabel = knownSources.every(Boolean) ? knownSources.join(', ')
      : `${job.sources.length} source ${plural(job.sources.length, 'project', 'projects')}`;
    const targetLabel = job.mode === 'extract' ? 'Main history'
      : projectNames.get(job.destination) || 'Project selected when the move started';
    $('checkpoint-description').textContent = `From: ${sourceLabel}\nTo: ${targetLabel}`;
    $('progress').max = Math.max(1, job.total);
    $('progress').value = done;
    $('progress').setAttribute('aria-label', inherited ? 'Processed conversations' : 'Verified conversations');
    $('progress').setAttribute('aria-valuetext', inherited
      ? `${done} of ${job.total} conversations processed. ${proofSummary}`
      : `${done} of ${job.total} conversations verified`);
    $('progress-count').textContent = `${done} / ${job.total} ${inherited ? 'processed' : 'verified'}`;
    $('progress-percent').textContent = `${Math.floor(done / Math.max(1, job.total) * 100)} %`;
    // Earlier versions stored localized prose. Render current guidance from
    // the stable recovery code so their checkpoints still appear in English.
    const blockGuidance = {
      integrity: 'Review the affected conversation in ChatGPT. Its content structure or project did not match expectations.',
      uncertain: 'The destination is still unconfirmed. Check the last move to verify it.',
      compatibility: 'ChatGPT returned an unexpected response. Check the last move before resuming.',
      'legacy-review': 'Check the last move before resuming this older operation.',
      'legacy-integrity': 'Review the affected conversation in ChatGPT before continuing this older operation.',
    };
    $('checkpoint-note').textContent = job.block
      ? blockGuidance[job.block.code]
      : job.inFlight
        ? 'The current conversation counts as complete only after verification.'
        : complete
          ? 'Download the summary if you want to keep it, or start another move.'
          : `${job.pending.length} ${plural(job.pending.length, 'conversation remains', 'conversations remain')}. Conversations already moved stay at their destination.`;
    if (inherited) $('checkpoint-note').textContent += ` ${proofSummary}`;
    const jobIdentity = job.id || job.jobId || job.startedAt || `${job.mode}:${job.total}:${job.destination}`;
    if (lastAnnouncedJob !== jobIdentity) { lastAnnouncedJob = jobIdentity; lastAnnouncedMilestone = -1; }
    const milestone = Math.floor(done / Math.max(1, job.total) * 10);
    if (state.busy && milestone > lastAnnouncedMilestone && done > 0) {
      lastAnnouncedMilestone = milestone;
      announce(inherited ? `${done} of ${job.total} conversations processed, including ${inherited} results inherited from version 2.` : `${done} of ${job.total} conversations verified.`);
    }
  }

  function updateTimer() {
    const state = controller.state;
    const estimate = !$('panel').hidden && state.job ? controller.estimate() : null;
    if (estimate) renderEstimate(state, estimate);
    const needed = estimate && (state.busy || estimate.waitUntil > Date.now());
    if (needed && refreshTimer === null) refreshTimer = window.setInterval(updateTimer, 1000);
    if (!needed && refreshTimer !== null) { window.clearInterval(refreshTimer); refreshTimer = null; }
  }

  function queueRender() {
    if (!controller || destroyed || renderFrame !== null) return;
    renderFrame = window.requestAnimationFrame(render);
  }

  function render() {
    if (renderFrame !== null) window.cancelAnimationFrame(renderFrame);
    renderFrame = null;
    if (destroyed) return;
    const state = controller.state;
    const caps = controller.capabilities();
    const complete = !!state.job && state.job.pending.length === 0 && !state.job.inFlight && !state.job.block;
    const tracked = !!(state.job || state.legacy || state.storageError);
    const needsCheck = !!(state.job?.inFlight || state.job?.block);
    const preparingNew = state.busy && state.phase === 'Preparing a new move';
    const hasReview = state.previewReady && state.inventory.length > 0;
    const compactReview = hasReview && !editingProjects;
    if (!tracked) newOperationRetry = false;
    renderCapabilities(state);
    if (namedProjects !== state.projects) {
      namedProjects = state.projects;
      projectNames = new Map(state.projects.map(({id, name}) => [id, name]));
    }
    if (!tracked) {
      renderProjectLists(state, caps);
      renderInventory(state);
    }
    renderCheckpoint(state);
    $('setup-view').hidden = tracked;
    $('selection-view').hidden = !state.loaded;
    $('projects-status').hidden = state.loaded;
    $('projects-status').textContent = state.busy ? 'Loading your projects…'
      : state.lastError ? 'Your projects could not be loaded.' : 'Your projects load when you open this panel.';
    $('refresh').disabled = !caps.canLoad;
    $('refresh').hidden = compactReview || state.busy && !state.loaded;
    $('refresh').textContent = state.loaded ? 'Refresh projects' : state.lastError ? 'Try again' : 'Load projects';
    $('project-fields').hidden = compactReview;
    $('setup-heading').textContent = compactReview ? 'Selected projects' : 'Choose projects';
    $('edit-selection').hidden = !compactReview;
    $('selection-route').hidden = !compactReview;
    if (compactReview) {
      const {sources, mode, destination} = state.selection;
      const sourceText = sources.length === 1 ? projectName(sources[0]) : `${sources.length} source projects`;
      $('selection-route').textContent = `${sourceText} → ${mode === 'extract' ? 'Main history' : projectName(destination)}`;
    }
    $('selection-help').textContent = !state.selection.sources.length ? 'Select at least one source project.'
      : state.selection.mode === 'merge' && !state.selection.destination ? 'Choose a destination project.'
      : state.previewReady ? 'Review these conversations before moving them.' : 'Preview the conversations in these projects before moving them.';
    $('preview').disabled = !caps.canPreview;
    $('preview').textContent = state.previewReady ? 'Refresh preview' : 'Preview conversations';
    $('preview').classList.toggle('primary', !hasReview);
    $('preview').classList.toggle('quiet', hasReview);
    $('manifest').hidden = !state.previewReady;
    $('manifest').disabled = state.busy || !state.previewReady;
    $('operation-view').hidden = !tracked && !(state.previewReady && state.inventory.length);
    $('operation-view').classList.toggle('section', !tracked);
    $('operation-heading').hidden = !!state.job || !!state.storageError;
    $('operation-heading').textContent = state.legacy ? 'Previous operation' : 'Move conversations';
    $('run-help').hidden = tracked;
    $('move-actions').hidden = complete || !!state.legacy || !!state.storageError || needsCheck && !state.busy;
    $('test').hidden = tracked;
    $('test').disabled = !caps.canRun;
    $('run').hidden = complete || !!state.legacy || !!state.storageError || needsCheck || state.busy;
    $('run').disabled = !caps.canRun;
    $('run').textContent = state.job ? 'Resume move' : 'Move conversations';
    $('stop').hidden = !state.busy || complete;
    $('stop').disabled = !caps.canStop || !!state.stopRequested;
    $('stop').textContent = state.stopRequested && state.busy ? 'Pausing…' : 'Pause';
    $('recovery-actions').hidden = state.busy || !needsCheck && !state.legacy;
    $('recheck').disabled = !caps.canRecheck;
    $('recheck').hidden = !needsCheck || ['integrity', 'legacy-integrity'].includes(state.job?.block?.code);
    $('migrate').hidden = !state.legacy;
    $('migrate').disabled = !caps.canMigrate;
    $('result-actions').hidden = !tracked;
    $('audit').hidden = !tracked;
    $('audit').disabled = !caps.canExport;
    $('audit').textContent = state.storageError ? 'Download diagnostic' : 'Download summary';
    $('forget').hidden = !tracked || state.busy && !preparingNew;
    $('forget').disabled = !caps.canStartNew;
    $('forget').textContent = preparingNew ? 'Refreshing projects…' : newOperationRetry ? 'Try preparing again'
      : complete ? 'Move more conversations' : state.storageError ? 'Start over' : 'Abandon this move';
    $('forget').classList.toggle('success', complete);
    $('forget').classList.toggle('primary', !!state.storageError);
    $('forget').classList.toggle('quiet', !complete && !state.storageError);
    $('next-operation-error').hidden = !newOperationRetry || state.busy;
    $('next-operation-error').textContent = newOperationRetry ? 'Could not prepare the next move. Your previous operation is still available.' : '';
    $('storage-banner').hidden = !state.storageError;
    $('storage-banner').textContent = state.storageError
      ? 'The previous operation cannot be resumed because its saved progress is unreadable. Download a diagnostic, then start over with a new selection.'
      : '';
    $('legacy-banner').hidden = !state.legacy;
    $('legacy-banner').textContent = state.legacy
      ? `A previous operation was found with ${state.legacy.pending?.length ?? '?'} conversations left to verify. Recover it to prepare the resume.`
      : '';
    const error = ownError || (state.lastError ? String(state.lastError) : '');
    $('error-banner').hidden = !error;
    $('error-banner').textContent = error;
    const phase = phaseText(state);
    const changed = $('phase').textContent !== phase;
    $('phase').textContent = phase;
    if (changed) announce(phase);
    if (error) announce(error);
    $('launch-label').textContent = state.busy ? 'ThreadTrellis · Working' : complete ? 'ThreadTrellis · Done' : 'ThreadTrellis';
    updateTimer();
  }

  function select(patch) {
    if (!controller.capabilities().canSelect) return;
    ownError = '';
    try { controller.setSelection({...controller.state.selection, ...patch}); }
    catch (error) { ownError = messageOf(error); }
    render();
  }

  async function action(work) {
    ownError = '';
    try { return await work(); }
    catch (error) { ownError = messageOf(error); log(ownError); announce(ownError); return false; }
    finally { if (!destroyed) render(); }
  }

  function focusStep(id) {
    if (destroyed || $('panel').hidden) return;
    if (document.activeElement !== host && document.activeElement !== document.body) return;
    const target = $(id);
    if (!target || target.hidden) return;
    target.focus({preventScroll: true});
    target.scrollIntoView({block: 'nearest'});
  }

  async function startNextOperation() {
    newOperationRetry = false;
    const result = await action(() => controller.startNewOperation());
    if (result) {
      $('search').value = '';
      $('samples-wrap').open = false;
      render();
      focusStep('setup-heading');
    } else if (controller.state.lastError) {
      newOperationRetry = true;
      render();
      focusStep('next-operation-error');
    }
  }

  async function continueOperation(work) {
    newOperationRetry = false;
    const result = await action(work);
    if (result && controller.state.job) focusStep('checkpoint-title');
  }

  function downloadJSON(kind, value) {
    if (value === null || value === undefined) throw new Error('No data is available for this download.');
    const blob = new Blob([JSON.stringify(value, null, 2)], {type: 'application/json;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `threadtrellis-${kind}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  function setOpen(open) {
    if (open === !$('panel').hidden) return;
    if (open) {
      focusBeforeOpen = root.activeElement || document.activeElement;
      $('panel').hidden = false;
      $('launch').setAttribute('aria-expanded', 'true');
      $('panel').focus({preventScroll: true});
      const state = controller.state;
      if (!initialLoadRequested && !state.loaded && !state.busy && !state.job && !state.legacy && !state.storageError) {
        initialLoadRequested = true;
        action(() => controller.loadProjects());
      }
    } else {
      $('panel').hidden = true;
      $('launch').setAttribute('aria-expanded', 'false');
      const target = focusBeforeOpen?.isConnected && !$('panel').contains(focusBeforeOpen) ? focusBeforeOpen : $('launch');
      if (target && typeof target.focus === 'function') target.focus({preventScroll: true});
    }
    updateTimer();
  }

  // Same-origin page code can discover the panel. Do not accept synthetic
  // UI activation as consent to read, mutate, export, or clear local state.
  const onUserClick = (id, handler) => $(id).addEventListener('click', (event) => {
    if (event.isTrusted) handler();
  });
  onUserClick('launch', () => setOpen($('panel').hidden));
  onUserClick('close', () => setOpen(false));
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !$('panel').hidden) { event.preventDefault(); event.stopPropagation(); setOpen(false); }
  });
  onUserClick('refresh', () => action(() => controller.loadProjects()));
  onUserClick('edit-selection', () => {
    editingProjects = true;
    render();
    focusStep('setup-heading');
  });
  onUserClick('preview', async () => {
    if (await action(() => controller.preview())) {
      editingProjects = false;
      render();
      focusStep('summary');
    }
    else if (controller.state.lastError) focusStep('error-banner');
  });
  onUserClick('test', () => continueOperation(() => controller.run(1)));
  onUserClick('run', () => continueOperation(() => controller.run()));
  onUserClick('recheck', () => continueOperation(() => controller.recheck()));
  onUserClick('migrate', () => continueOperation(() => controller.migrateLegacy()));
  onUserClick('forget', startNextOperation);
  onUserClick('stop', () => { controller.stop(); render(); });
  onUserClick('manifest', () => action(() => downloadJSON('inventory', controller.getInventory())));
  onUserClick('audit', () => action(() => downloadJSON(controller.state.storageError ? 'diagnostic' : 'summary', controller.getReport())));
  $('search').addEventListener('input', () => renderProjectLists(controller.state, controller.capabilities()));
  $('destination').addEventListener('change', (event) => {
    if (!event.isTrusted) {
      $('destination').value = controller.state.selection.destination;
      return;
    }
    const destination = $('destination').value;
    select({destination, sources: controller.state.selection.sources.filter((id) => id !== destination)});
  });
  for (const mode of ['merge', 'extract']) {
    $(`mode-${mode}`).addEventListener('change', (event) => {
      const state = controller.state;
      if (!event.isTrusted) {
        $('mode-merge').checked = state.selection.mode === 'merge';
        $('mode-extract').checked = state.selection.mode === 'extract';
        return;
      }
      select({mode, sources: mode === 'merge' ? state.selection.sources.filter((id) => id !== state.selection.destination) : state.selection.sources});
    });
  }
  onUserClick('all-sources', () => {
    const selection = controller.state.selection;
    const sources = new Set(selection.sources);
    for (const [id, row] of rows) {
      if (!row.label.hidden && !(selection.mode === 'merge' && selection.destination === id)) sources.add(id);
    }
    select({sources: [...sources]});
  });
  onUserClick('none-sources', () => select({sources: []}));

  const storageListener = (event) => {
    if (event.key === null || (typeof event.key === 'string' && event.key.startsWith('chatgpt-project-shuttle:'))) {
      action(() => controller.sync());
    }
  };
  const beforeUnload = (event) => {
    const state = controller.state;
    if (state.busy && state.job && (state.job.inFlight || state.job.pending.length > 0)) {
      event.preventDefault();
      event.returnValue = '';
    }
  };
  window.addEventListener('storage', storageListener);
  window.addEventListener('beforeunload', beforeUnload);
  renderCapabilities();
  action(() => controller.sync());
  render();

  return function cleanup() {
    destroyed = true;
    if (renderFrame !== null) window.cancelAnimationFrame(renderFrame);
    controller.stop();
    if (refreshTimer !== null) window.clearInterval(refreshTimer);
    window.removeEventListener('storage', storageListener);
    window.removeEventListener('beforeunload', beforeUnload);
    host.remove();
  };
}

// Keep the historical root and flags to avoid mounting beside older versions.
if (typeof window !== 'undefined' && window.top === window.self &&
    location.origin === CONFIG.origin && !window.__threadtrellisMounted &&
    !window.__convoferryV1 && !window.__chatgptProjectShuttleV2 &&
    !window.__chatgptProjectShuttleV3 && !document.getElementById('chatgpt-project-shuttle-root')) {
  mountUI();
  window.__threadtrellisMounted = true;
  window.__convoferryV1 = true;
  window.__chatgptProjectShuttleV2 = true;
  window.__chatgptProjectShuttleV3 = true;
}

})();
