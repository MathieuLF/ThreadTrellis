import { CONFIG, CORE, createController } from './engine.mjs';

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

export { mountUI };
