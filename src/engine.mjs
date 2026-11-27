const CONFIG = Object.freeze({
  name: 'ThreadTrellis',
  version: '1.1.1',
  publisher: 'nethercore.dev',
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
    super('http', `Le serveur a répondu HTTP ${status}.`);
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
const errorMessage = (error) => error instanceof ProjectMoveError ? error.message : 'Erreur inattendue. Le traitement est arrêté; le suivi local est conservé.';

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
        fail('cooldown', 'Le serveur demande un délai hors limites; aucune nouvelle requête automatique.');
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
    if (!Number.isFinite(ms) || ms < 0) return 'indisponible';
    const seconds = Math.ceil(ms / 1000);
    if (seconds < 60) return `${seconds} s`;
    const minutes = Math.ceil(seconds / 60);
    if (minutes < 60) return `${minutes} min`;
    return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
  },
  snapshot(data, expectedId) {
    const item = record(data) && record(data.conversation) ? data.conversation : data;
    if (!record(item)) fail('compatibility', 'Réponse détaillée invalide.');
    const ids = [item.conversation_id, item.id].filter((id) => id != null);
    if (!ids.length || ids.some((id) => !this.isChatId(id)) || ids.some((id) => chatKey(id) !== chatKey(expectedId)))
      fail('integrity', 'La réponse détaillée ne correspond pas à la conversation demandée.');
    if (!own(item, 'gizmo_id') || !(item.gizmo_id === null || typeof item.gizmo_id === 'string' && item.gizmo_id.length <= 256))
      fail('compatibility', 'Appartenance au projet absente ou invalide dans la réponse.');
    if (typeof item.is_archived !== 'boolean') fail('compatibility', 'État d’archivage absent ou invalide.');
    if (typeof item.title !== 'string' || item.title.length > 65536) fail('compatibility', 'Titre absent ou invalide.');
    if (!record(item.mapping)) fail('compatibility', 'Structure complète des messages indisponible; déplacement refusé.');
    const keys = Object.keys(item.mapping).sort();
    if (!keys.length || keys.length > CONFIG.maxNodes) fail('compatibility', 'Structure des messages vide ou trop volumineuse.');
    const known = new Set(keys);
    const structure = keys.map((key) => {
      const node = item.mapping[key];
      if (!string(key, 256) || !record(node) || node.id != null && node.id !== key ||
          !(node.parent === null || string(node.parent)) || !Array.isArray(node.children) ||
          node.children.some((child) => !string(child) || !known.has(child)) ||
          node.parent !== null && !known.has(node.parent) ||
          !(node.message === null || record(node.message)))
        fail('compatibility', 'Structure de messages incomplète ou inconnue; aucun déplacement autorisé.');
      const messageId = node.message === null ? null : node.message.id;
      if (messageId !== null && !string(messageId)) fail('compatibility', 'Identifiant de message manquant.');
      const role = node.message?.author?.role;
      if (role != null && !string(role, 128)) fail('compatibility', 'Rôle de message invalide.');
      return [key, node.parent, [...node.children].sort(), messageId, role ?? null];
    });
    return {id: expectedId, project: item.gizmo_id, archived: item.is_archived, title: item.title, structure, nodeCount: keys.length};
  },
  async fingerprint(snapshot, crypto) {
    if (!crypto?.subtle?.digest) fail('capability', 'Le calcul des empreintes SHA-256 est indisponible dans ce contexte.');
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
      fail('session', 'Session non identifiable. Reconnectez-vous à ChatGPT, puis rechargez les projets.');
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
    const bad = () => fail('storage', 'Le suivi local est invalide ou incompatible. Il est conservé jusqu’à votre décision.');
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
    catch { fail('storage', 'Le stockage local est inaccessible. Aucun déplacement ne peut commencer.'); }
  };
  const read = () => {
    const raw = readRaw();
    if (raw === null) return {raw: null, job: null};
    if (typeof raw !== 'string' || raw.length * 2 > config.maxCheckpointBytes) fail('storage', 'Le suivi local dépasse la taille autorisée.');
    let parsed;
    try { parsed = JSON.parse(raw); } catch { fail('storage', 'Le suivi local contient un JSON invalide; il a été conservé.'); }
    return {raw, job: CORE.parseCheckpoint(parsed)};
  };
  const assertCurrent = (expected) => {
    if (readRaw() !== expected) fail('conflict', 'Le suivi a changé dans un autre onglet. Rechargez son état avant de continuer.');
  };
  const commit = (value, expected) => {
    assertCurrent(expected);
    const job = CORE.parseCheckpoint(value);
    const raw = JSON.stringify(job);
    if (raw.length * 2 > config.maxCheckpointBytes) fail('storage', 'Le suivi local est trop volumineux. Aucune nouvelle modification autorisée.');
    try { storage.setItem(config.checkpointKey, raw); }
    catch { fail('storage', 'Impossible d’enregistrer le suivi local (quota ou accès). Le traitement est arrêté.'); }
    if (readRaw() !== raw) fail('conflict', 'La sauvegarde locale n’a pas pu être confirmée. Arrêt du traitement.');
    return {raw, job};
  };
  const remove = (expected) => {
    assertCurrent(expected);
    try { storage.removeItem(config.checkpointKey); }
    catch { fail('storage', 'Impossible d’effacer le suivi local.'); }
    if (readRaw() !== null) fail('storage', 'L’effacement du suivi local n’a pas pu être confirmé.');
  };
  const readCooldown = () => {
    let raw;
    try { raw = storage.getItem(config.throttleKey); }
    catch { fail('storage', 'Impossible de vérifier le délai imposé par le serveur.'); }
    if (raw === null) return 0;
    const until = Number(raw);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(until) || until < 0 || until > 8640000000000000)
      fail('storage', 'Le délai serveur enregistré est invalide. Aucun appel automatique autorisé.');
    return until;
  };
  const setCooldown = (until) => {
    const next = Math.max(readCooldown(), Math.ceil(until));
    try { storage.setItem(config.throttleKey, String(next)); }
    catch { fail('storage', 'Impossible de conserver le délai du serveur; traitement arrêté.'); }
    if (readCooldown() < next) fail('storage', 'Le délai serveur n’a pas pu être confirmé.');
    return next;
  };
  return Object.freeze({readRaw, read, assertCurrent, commit, remove, readCooldown, setCooldown});
}

function createTransport(env, store, state, config = CONFIG) {
  const now = env.now || Date.now;
  const sleep = env.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  let token = null, scope = null, expectedScope = null, nextRequest = 0, memoryNotBefore = 0;
  const changed = () => env.onChange?.();
  const checkStop = (settle = false) => { if (state.stopRequested && !settle) fail('stopped', 'Pause demandée.'); };
  const pause = async (ms, reason, options = {}) => {
    const until = now() + Math.max(0, ms);
    if (ms > config.maxInteractiveWaitMs || options.deadline != null && until > options.deadline)
      fail('cooldown', `Attente nécessaire : ${CORE.formatDuration(ms)}. Reprenez après ce délai; il reste mémorisé.`);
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
      state.waitUntil = until; state.waitReason = until > nextRequest ? 'Délai du serveur' : 'Cadence des requêtes'; changed();
      await pause(until - now(), state.waitReason, options);
    }
    checkStop(options.settle);
    if (options.deadline != null && now() >= options.deadline) fail('uncertain', 'Le délai maximal de vérification est atteint.');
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
    if (!routeAllowed(method, path)) fail('route', 'Route ou méthode non autorisée.');
    if (method === 'PATCH' && (!record(body) || Object.keys(body).length !== 1 || !own(body, 'gizmo_id') ||
        !(body.gizmo_id === '' || CORE.isProjectId(body.gizmo_id)))) fail('route', 'Seule l’appartenance au projet peut être modifiée.');
    await pace(options);
    options.beforeSend?.();
    const controller = new AbortController();
    const timeoutMs = Math.max(1, Math.min(config.requestTimeoutMs, options.deadline == null ? Infinity : options.deadline - now()));
    let timer;
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new ProjectMoveError('timeout', 'Le serveur n’a pas répondu dans le délai prévu.')); }, timeoutMs); });
    const operation = (async () => {
      const headers = {Accept: 'application/json'};
      if (path !== '/api/auth/session') {
        if (!token) fail('session', 'Une session vérifiée est requise.');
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
      } catch { fail('network', 'La réponse réseau n’a pas été reçue.'); }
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
      if (response.status === 204) fail('compatibility', 'Réponse de lecture vide; format serveur incompatible.');
      const type = response.headers.get('Content-Type') || '';
      if (!/^application\/(?:[\w.+-]+\+)?json(?:\s*;|\s*$)/i.test(type)) fail('compatibility', 'Réponse non JSON; le serveur a peut-être changé de format.');
      const announced = Number(response.headers.get('Content-Length'));
      if (Number.isFinite(announced) && announced > config.maxResponseBytes) fail('compatibility', 'La réponse du serveur dépasse la taille autorisée.');
      let raw = '';
      if (response.body?.getReader) {
        const reader = response.body.getReader(), decoder = new TextDecoder();
        let bytes = 0;
        try {
          for (;;) {
            const part = await reader.read();
            if (part.done) break;
            bytes += part.value.byteLength;
            if (bytes > config.maxResponseBytes) { await reader.cancel(); fail('compatibility', 'La réponse du serveur est trop volumineuse.'); }
            raw += decoder.decode(part.value, {stream: true});
          }
          raw += decoder.decode();
        } finally { reader.releaseLock(); }
      } else {
        raw = await response.text();
        if (new TextEncoder().encode(raw).byteLength > config.maxResponseBytes) fail('compatibility', 'La réponse du serveur est trop volumineuse.');
      }
      try { return JSON.parse(raw); } catch { fail('compatibility', 'Réponse JSON illisible.'); }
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
          limited++; env.onLog?.(`Limite du serveur : tentative de lecture ${limited}/${config.rateRetries}.`); continue;
        }
        if ((['network', 'timeout'].includes(error.code) || error instanceof HttpError && [500, 502, 503, 504].includes(error.status)) && transient < config.getRetries) {
          transient++; await pause(1000 * 2 ** transient, 'Lecture temporairement indisponible', options); continue;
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
      fail('account', 'Le compte ou l’espace de la session a changé. Aucun nouveau déplacement autorisé.');
    }
    token = parsed.token; scope = parsed.scope; expectedScope = expected || scope;
    state.scope = {...scope}; changed();
    return scope;
  }
  const get = async (path, options = {}) => {
    if (!routeAllowed('GET', path)) fail('route', 'Route de lecture non autorisée.');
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
    scope: null, busy: false, phase: 'Prêt', stopRequested: false, waitUntil: 0, waitReason: '', lastError: null, itemStarted: 0};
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
      try { store.assertCurrent(state.raw); } catch { state.stopRequested = true; state.lastError = 'Un autre onglet a modifié le suivi. Pause demandée.'; }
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
    if (!state.job) fail('storage', 'Aucun suivi actif.');
    const next = {...state.job, ...changes, revision: state.job.revision + 1, updatedAt: stamp()};
    const saved = store.commit(next, state.raw); // Commit first; never advance memory on failure.
    applyRecord(saved); notify();
  };
  const assertFresh = () => store.assertCurrent(state.raw);
  const lock = async (required, work) => {
    if (typeof env.locks?.request !== 'function') {
      if (required) fail('capability', 'Le verrouillage entre onglets est indisponible dans ce contexte. Utilisez un navigateur à jour sur https://chatgpt.com et vérifiez ses restrictions de confidentialité.');
      return work();
    }
    let entered = false;
    try {
      return await env.locks.request(config.lockName, {mode: 'exclusive', ifAvailable: true}, async (held) => {
        if (!held) fail('locked', 'Un autre onglet du script est occupé. Réessayez après sa pause.');
        entered = true; return work();
      });
    } catch (error) {
      if (!entered && !(error instanceof ProjectMoveError)) fail('capability', 'Le navigateur refuse le verrouillage entre onglets dans ce contexte.');
      throw error;
    }
  };
  const action = async (phase, writes, work) => {
    if (state.busy) return false;
    state.busy = true; state.phase = phase; state.stopRequested = false; state.lastError = null; notify();
    try { return await lock(writes, work); }
    catch (error) {
      state.lastError = errorMessage(error);
      if (phase === 'Chargement des projets') state.loaded = false;
      if (error.code === 'account') {
        state.loaded = false; state.projects = []; state.scope = null; invalidate();
      }
      // Persist failures while still inside the lock in run/recheck. This outer
      // handler only reports and never races a newly acquired lock in another tab.
      log(`${error.code === 'stopped' ? 'PAUSE' : 'ARRÊT'} : ${state.lastError}`);
      return false;
    } finally {
      transport.clearSession();
      state.busy = false; state.itemStarted = 0;
      state.phase = state.lastError ? 'En pause' : state.job && !state.job.pending.length ? 'Terminé' : 'Prêt';
      notify();
    }
  };
  const validSelection = () => {
    const selected = state.selection, known = new Set(state.projects.map((project) => project.id));
    return state.loaded && selected.sources.length > 0 && selected.sources.every((id) => known.has(id)) &&
      (selected.mode === 'extract' || known.has(selected.destination) && !selected.sources.includes(selected.destination));
  };
  const supportedScope = () => {
    if (!state.scope?.accountId) fail('account', 'L’espace du compte ne peut pas être identifié dans la session. Les lectures sont possibles, mais les déplacements sont désactivés.');
  };
  const checkProjects = (job) => {
    const ids = new Set(state.projects.map((project) => project.id));
    if (!state.loaded || !job.sources.every((id) => ids.has(id)) || job.mode === 'merge' && !ids.has(job.destination))
      fail('projects', 'Chargez les projets : une source ou la destination n’est plus accessible dans la liste des projets possédés.');
  };
  const freshInsideLock = () => {
    const current = store.read();
    if (current.raw !== state.raw) {
      applyRecord(current); invalidate(); state.loaded = false; notify();
      fail('conflict', 'Un autre onglet a changé le suivi. Son état a été rechargé; vérifiez-le avant de continuer.');
    }
    applyRecord(current);
    return current;
  };
  // Reusable only from an already locked action; it never starts a nested action.
  // Return the complete list before replacing any recoverable operation.
  const readProjects = async (expected = null, legacyUserKey = null) => {
    const currentScope = await transport.authenticate(expected);
    if (legacyUserKey && legacyUserKey !== currentScope.userId) fail('account', 'Le suivi v2 appartient à un autre compte.');
    const projects = new Map(), cursors = new Set();
    let cursor = null, complete = false;
    for (let page = 0; page < config.maxProjectPages; page++) {
      const query = new URLSearchParams({owned_only: 'true', conversations_per_gizmo: '0', limit: '20'});
      if (cursor !== null) query.set('cursor', cursor);
      const data = await transport.get(`/backend-api/gizmos/snorlax/sidebar?${query}`);
      if (!record(data) || !Array.isArray(data.items) || !own(data, 'cursor')) fail('compatibility', 'Format de la liste de projets inconnu ou pagination absente.');
      for (const item of data.items) {
        const project = item?.gizmo?.gizmo || item?.gizmo;
        if (!CORE.isProjectId(project?.id)) continue;
        const name = project.display?.name ?? project.name ?? project.id;
        if (typeof name !== 'string' || name.length > 65536) fail('compatibility', 'Nom de projet invalide.');
        projects.set(project.id, {id: project.id, name: name.length > 512 ? `${name.slice(0, 512)}…` : name});
        if (projects.size > config.maxProjects) fail('capacity', 'La liste des projets dépasse la taille autorisée.');
      }
      if (data.cursor === null || data.cursor === '') { complete = true; break; }
      if (!(string(data.cursor, 4096) || Number.isSafeInteger(data.cursor) && data.cursor >= 0)) fail('compatibility', 'Curseur de projets invalide.');
      cursor = String(data.cursor);
      if (cursors.has(cursor)) fail('pagination', 'La pagination des projets se répète. La liste reste inutilisable.');
      cursors.add(cursor);
    }
    if (!complete) fail('pagination', 'La limite de pagination des projets est atteinte.');
    return [...projects.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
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
    log(`${state.projects.length} projet(s) dont vous êtes propriétaire. Leur partage n’est pas vérifié.`);
    notify(); return true;
  };
  const loadProjects = () => action('Chargement des projets', false, async () => {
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
  const preview = () => action('Prévisualisation', false, async () => {
    freshInsideLock();
    if (state.job || state.legacy || state.storageError || !validSelection()) fail('selection', 'Sélectionnez les projets et chargez une liste valide.');
    invalidate();
    const scope = await transport.authenticate(state.scope);
    const entries = new Map(), excluded = {archived: 0, foreign: 0, invalid: 0, ineligible: 0};
    let titleUnits = 0;
    for (const source of state.selection.sources) {
      let cursor = '0', complete = false;
      const cursors = new Set(['0']);
      for (let page = 0; page < config.maxChatPages; page++) {
        const data = await transport.get(`/backend-api/gizmos/${source}/conversations?cursor=${encodeURIComponent(cursor)}`);
        if (!record(data) || !Array.isArray(data.items) || !own(data, 'cursor')) fail('compatibility', 'Format de conversations inconnu ou pagination absente.');
        for (const item of data.items) {
          const reason = CORE.inspectListItem(item, source);
          if (reason !== 'accepted') { excluded[reason]++; continue; }
          const key = chatKey(item.id);
          if (entries.has(key)) fail('pagination', 'Une conversation apparaît plusieurs fois. Refaites la prévisualisation après stabilisation des projets.');
          const title = typeof item.title === 'string' ? item.title.slice(0, 65536) : '(sans titre)';
          titleUnits += title.length;
          if (titleUnits > config.maxPreviewTextUnits) fail('capacity', 'Les titres de ce lot sont trop volumineux. Réduisez la sélection.');
          entries.set(key, {id: item.id, source, title});
          if (entries.size > config.maxEntries) fail('capacity', `Le lot dépasse ${config.maxEntries} conversations. Réduisez la sélection.`);
        }
        if (data.cursor === null || data.cursor === '') { complete = true; break; }
        if (!(string(data.cursor, 4096) || Number.isSafeInteger(data.cursor) && data.cursor >= 0)) fail('compatibility', 'Curseur de conversations invalide.');
        cursor = String(data.cursor);
        if (cursors.has(cursor)) fail('pagination', 'La pagination des conversations se répète. Aucun inventaire partiel ne sera utilisé.');
        cursors.add(cursor);
      }
      if (!complete) fail('pagination', 'La limite de pagination des conversations est atteinte.');
    }
    assertFresh(); transport.checkStop();
    state.inventory = [...entries.values()]; state.excluded = excluded; state.previewReady = true;
    state.previewAt = now(); state.previewScope = {...scope};
    log(`Prévisualisation complète : ${state.inventory.length} conversation(s) admissible(s). Aucun déplacement effectué.`);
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
    if (job.pending[0]?.id !== entry.id) fail('storage', 'La file de traitement est incohérente.');
    const samples = job.timing.samples + (elapsed > 0 ? 1 : 0);
    const timing = elapsed > 0 ? {samples, averageMs: job.timing.samples ? job.timing.averageMs * 0.7 + elapsed * 0.3 : elapsed} : job.timing;
    save({pending: job.pending.slice(1), done: [...job.done, {...entry, outcome, proof, verifiedAt: stamp()}], inFlight: null, block: null, timing});
    log(`✓ ${state.job.done.length}/${state.job.total} — ${entry.id} : ${outcome === 'already' ? 'déjà à destination; appartenance vérifiée' : 'destination, titre et structure vérifiés'}.`);
  };
  const readChat = async (entry, options = {}) => CORE.snapshot(await transport.get(`/backend-api/conversation/${entry.id}`, options), entry.id);
  const assertSnapshot = (snapshot, entry, job) => {
    if (snapshot.archived) fail('integrity', 'La conversation est archivée. Vérification manuelle nécessaire.');
    const target = CORE.isAtTarget(snapshot.project, job.mode, job.destination);
    if (!target && snapshot.project !== entry.source) fail('integrity', 'La conversation appartient à un projet inattendu. Vérification manuelle nécessaire.');
    return target;
  };
  const persistBlock = (error) => {
    if (!state.job?.pending.length) return;
    if (['storage', 'conflict', 'account', 'locked', 'capability'].includes(error.code)) return;
    const code = error.code === 'integrity' ? 'integrity' : state.job.inFlight ? 'uncertain' : error.code === 'compatibility' ? 'compatibility' : null;
    if (!code) return;
    try { save({block: {code, id: state.job.pending[0].id, message: errorMessage(error), at: stamp()}}); }
    catch (saveError) { log(`Le suivi préalable est conservé; l’erreur supplémentaire n’a pas été enregistrée : ${errorMessage(saveError)}`); }
  };
  const verifyFlight = async (allowSource, settle) => {
    const job = state.job, entry = job.pending[0], flight = job.inFlight;
    const deadline = now() + config.verificationBudgetMs;
    let sourceReadings = 0;
    for (let poll = 0; poll < config.verificationPolls; poll++) {
      state.phase = 'Vérification du déplacement'; notify();
      const snapshot = await readChat(entry, {settle, deadline});
      const target = assertSnapshot(snapshot, entry, job);
      const fingerprint = await CORE.fingerprint(snapshot, env.crypto);
      if (!CORE.sameFingerprint(flight.baseline, fingerprint)) fail('integrity', 'Le titre ou la structure des messages a changé. Le déplacement peut déjà être effectué; vérifiez la conversation.');
      if (target) return 'target';
      sourceReadings++;
      if (allowSource && sourceReadings >= 2) return 'source';
      if (poll + 1 < config.verificationPolls) await transport.pause(config.verificationPollMs, 'Synchronisation du serveur', {settle, deadline});
    }
    fail('uncertain', 'La destination reste non confirmée. Vérifiez la conversation dans ChatGPT. La commande « Vérifier la reprise » relit son état sans renvoyer le déplacement.');
  };
  const previewCurrent = () => state.previewReady && now() >= state.previewAt &&
    now() - state.previewAt <= config.previewMaxAgeMs;
  const moveOne = async (entry) => {
    const started = now(); state.itemStarted = started; state.phase = 'Vérification avant déplacement'; notify();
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
        state.phase = 'Déplacement en cours';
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
      if (patchError) log(`Réponse du déplacement non confirmée : ${errorMessage(patchError)}`);
      throw verificationError;
    }
  };
  const run = (limit = Infinity) => action('Préparation du traitement', true, async () => {
    freshInsideLock();
    if (state.legacy) fail('migration', 'Convertissez et vérifiez le suivi v2 avant de reprendre.');
    if (!env.crypto?.subtle?.digest || typeof env.crypto.randomUUID !== 'function') fail('capability', 'Les fonctions cryptographiques requises ne sont pas disponibles.');
    if (!(limit === Infinity || Number.isSafeInteger(limit) && limit >= 1)) fail('selection', 'Nombre de conversations invalide.');
    if (state.job) {
      if (!state.job.pending.length) { log('Le lot est entièrement terminé. Vous pouvez démarrer une nouvelle opération.'); return true; }
      if (state.job.block || state.job.inFlight) fail('blocked', 'Une vérification du suivi est nécessaire avant la reprise.');
      if (!state.loaded) await loadProjectsInsideLock();
      checkProjects(state.job);
    } else if (!previewCurrent() || !state.inventory.length || !validSelection()) {
      invalidate(); fail('preview', 'Une prévisualisation complète de moins de 15 minutes est requise.');
    }
    const job = state.job, selected = job || state.selection;
    const count = Math.min(limit, job ? job.pending.length : state.inventory.length);
    if (!await confirm({kind: 'run', count, mode: selected.mode, test: limit === 1, resume: !!job,
      destinationName: selected.mode === 'extract' ? 'Historique général' : projectName(selected.destination), sourceNames: selected.sources.map(projectName)})) return false;
    assertFresh(); transport.checkStop();
    await transport.authenticate(job?.scope || state.previewScope); supportedScope();
    // A confirmation dialog or server cooldown can outlive the preview.
    if (!job && !previewCurrent()) {
      invalidate(); fail('preview', 'La prévisualisation a expiré. Affichez de nouveau les conversations.');
    }
    if (!state.job) createJob();
    log(`Début du ${limit === 1 ? 'test' : 'traitement'} : ${count} conversation(s) au maximum.`);
    try {
      let completed = 0;
      while (completed < count && state.job.pending.length) {
        transport.checkStop(); assertFresh();
        await moveOne(state.job.pending[0]); completed++;
        if (completed < count && state.job.pending.length) await transport.pause(config.betweenMovesMs, 'Pause entre les conversations');
      }
      log(state.job.pending.length ? `${limit === 1 ? 'Test terminé' : 'Passage terminé'} : ${completed} résultat(s) confirmé(s), ${state.job.pending.length} restant(s).` : `Opération terminée : ${state.job.done.length}/${state.job.total}. Le rapport peut être exporté.`);
      return true;
    } catch (error) {
      if (error.code === 'stopped' && state.job.inFlight?.phase === 'prepared') {
        // No PATCH can have been attempted in the prepared phase.
        try { save({inFlight: null}); } catch (saveError) { log(errorMessage(saveError)); }
      }
      persistBlock(error); throw error;
    }
  });
  const recheck = () => action('Vérification de la reprise', true, async () => {
    freshInsideLock();
    const job = state.job;
    if (!job?.pending.length) fail('blocked', 'Aucune conversation à revérifier.');
    if (['integrity', 'legacy-integrity'].includes(job.block?.code)) fail('integrity', 'Ce blocage exige une vérification manuelle. Il ne peut pas être levé automatiquement.');
    if (!state.loaded) await loadProjectsInsideLock();
    checkProjects(job); await transport.authenticate(job.scope); supportedScope();
    const entry = job.pending[0];
    try {
      if (job.inFlight) {
        // Two source reads can confirm an unsent preparation only. A sent
        // request can still apply later; never clear it based on source reads.
        const result = await verifyFlight(job.inFlight.phase === 'prepared', false);
        if (result === 'target') finishEntry(entry, 'reconciled', 'structure');
        else { save({inFlight: null, block: null}); log('État initial confirmé par deux lectures. Aucun déplacement envoyé; vous pouvez reprendre explicitement.'); }
      } else {
        const snapshot = await readChat(entry);
        if (assertSnapshot(snapshot, entry, job)) finishEntry(entry, 'already', 'membership');
        else { save({block: null}); log('Conversation toujours à la source. Vérification terminée sans déplacement; reprise disponible.'); }
      }
      return true;
    } catch (error) { persistBlock(error); throw error; }
  });
  const migrateLegacy = () => action('Conversion du suivi v2', true, async () => {
    freshInsideLock();
    const legacy = state.legacy;
    if (!legacy) fail('migration', 'Aucun suivi v2 à convertir.');
    if (!await confirm({kind: 'migrate', pending: legacy.pending.length})) return false;
    if (!state.loaded) await loadProjectsInsideLock();
    // A legacy job has no account ID. Bind it only to the exact session used
    // for the project list just loaded or explicitly requested earlier.
    const scope = await transport.authenticate(state.scope); supportedScope();
    if (legacy.userKey !== scope.userId) fail('account', 'Le suivi v2 appartient à un autre compte.');
    checkProjects(legacy); assertFresh();
    const oldBlock = legacy.integrityBlock;
    const oldCompatibility = oldBlock && oldBlock.reason === `La réponse ne correspond pas à ${oldBlock.id}.`;
    const block = legacy.pending.length ? {
      code: oldBlock && !oldCompatibility ? 'legacy-integrity' : 'legacy-review', id: legacy.pending[0].id, at: stamp(),
      message: oldBlock && !oldCompatibility ? oldBlock.reason : 'Suivi v2 converti. Une relecture est requise; les anciennes empreintes ne peuvent pas être reconstituées.',
    } : null;
    const job = {schema: 3, id: env.crypto.randomUUID(), revision: 1, scope: {...scope}, mode: legacy.mode,
      sources: legacy.sources, destination: legacy.destination, total: legacy.total, pending: legacy.pending,
      done: legacy.done.map((entry) => ({...entry, proof: 'legacy'})), startedAt: legacy.startedAt, updatedAt: stamp(),
      inFlight: null, block, timing: {samples: 0, averageMs: 0}, migratedFrom: 2};
    applyRecord(store.commit(job, state.raw)); notify(); log('Suivi v2 converti. Aucun déplacement n’a été envoyé.'); return true;
  });
  const startNewOperation = () => action('Préparation d’un nouveau déplacement', true, async () => {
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
      fail('conflict', 'L’opération a changé dans un autre onglet. Son nouvel état est affiché; vérifiez-le avant de continuer.');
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
    log('Les projets sont à jour. Choisissez les conversations à déplacer.');
    notify(); return true;
  });
  const forget = () => action('Effacement du suivi local', true, async () => {
    // Corrupt data is deletable only by this explicit operation, under the lock.
    const raw = store.readRaw();
    if (raw !== state.raw) { state.loaded = false; invalidate(); fail('conflict', 'Le suivi a changé. Rechargez son état avant de l’effacer.'); }
    if (raw === null) return true;
    const pending = (state.job || state.legacy)?.pending.length ?? 0;
    if (!await confirm({kind: 'forget', pending, corrupt: !!state.storageError})) return false;
    store.remove(raw); applyRecord({raw: null, job: null}); invalidate();
    log('Suivi local effacé. Les conversations restent dans leur emplacement actuel.'); notify(); return true;
  });
  const stop = () => {
    if (!state.busy || state.stopRequested) return;
    state.stopRequested = true;
    log(state.job?.inFlight?.phase === 'sent' ? 'Pause demandée. Le déplacement déjà engagé sera vérifié avant l’arrêt.' : 'Pause demandée. La lecture en cours peut se terminer; aucun nouveau déplacement ne sera engagé.');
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
      note: 'Diagnostic local. Le contenu du suivi illisible est exclu.'};
    const job = state.job || state.legacy;
    if (!job) return null;
    // Export a narrow summary. Scope, fingerprints, free-form legacy errors
    // and the queue of conversation IDs stay in the local recovery record.
    const outcomes = {moved: 0, already: 0, reconciled: 0, legacy: 0};
    for (const entry of job.done) outcomes[entry.outcome]++;
    return {tool: CONFIG.name, version: config.version, exportedAt: stamp(), mode: job.mode,
      total: job.total, remaining: job.pending.length, outcomes,
      inFlight: job.inFlight?.phase ?? null, block: job.block?.code ?? (job.integrityBlock ? 'legacy-integrity' : null),
      note: 'Bilan du déplacement. La vérification porte sur la destination, le titre et la structure des messages.'};
  };
  const getInventory = () => state.previewReady ? {tool: CONFIG.name, version: config.version, exportedAt: stamp(),
    mode: state.selection.mode, sources: state.selection.sources.map((id) => ({id, name: projectName(id)})),
    destination: state.selection.mode === 'extract' ? null : {id: state.selection.destination, name: projectName(state.selection.destination)},
    excluded: {...state.excluded}, conversations: state.inventory.map((entry) => ({...entry})),
    note: 'Cet inventaire contient les titres et les identifiants des conversations et des projets. Conservez-le en privé.'} : null;
  sync();
  return Object.freeze({state, loadProjects, setSelection, preview, run, recheck, migrateLegacy, startNewOperation, forget, stop, sync, getReport, getInventory, estimate, capabilities});
}

export { CONFIG, CORE, ProjectMoveError, HttpError, createStore, createTransport, createController };
