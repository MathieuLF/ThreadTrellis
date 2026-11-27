import { CONFIG, CORE, createController } from './engine.mjs';

/* Browser interface. Network operations and durable state belong to the controller. */
function mountUI() {
  const host = document.createElement('div');
  host.id = 'chatgpt-project-shuttle-root';
  host.style.cssText = 'all:initial;font:14px/1.5 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#f2f4f7;position:fixed;right:16px;bottom:20px;z-index:2147483000;color-scheme:dark;';
  const root = host.attachShadow({mode: 'open'});
  // This template is static. API data, titles, IDs and error text are added with textContent.
  root.innerHTML = `
    <style>
      :host{font:14px/1.5 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#f2f4f7;color-scheme:dark}
      *,*::before,*::after{box-sizing:border-box}
      [hidden]{display:none!important}
      button,input,select{font:inherit}
      button{cursor:pointer}
      button:disabled,input:disabled,select:disabled{cursor:not-allowed;opacity:.5}
      button:focus-visible,input:focus-visible,select:focus-visible,summary:focus-visible,a:focus-visible,[tabindex]:focus-visible{outline:3px solid #ffc280;outline-offset:3px}
      button{touch-action:manipulation}
      .launch{display:flex;align-items:center;gap:9px;min-height:44px;padding:10px 16px;border:1px solid #dd7a43;border-radius:999px;background:#9c4019;color:white;box-shadow:0 5px 24px #0005;font-weight:700;font-size:13px}
      .launch-dot{width:8px;height:8px;border-radius:50%;background:#ffd2ab;flex:none}
      .panel{position:absolute;right:0;bottom:56px;width:min(520px,calc(100vw - 32px));max-height:calc(100vh - 96px);max-height:min(850px,calc(100dvh - 96px));overflow:auto;overscroll-behavior:contain;background:#1b1e24;border:1px solid #59616e;border-radius:16px;box-shadow:0 14px 48px #0009;scrollbar-color:#646d7a #20252d}
      .head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:15px 17px 13px;border-bottom:1px solid #39414c;background:#20252d}
      h2{margin:0;font-size:18px;font-weight:750;letter-spacing:-.3px}
      h3{margin:0 0 7px;font-size:14px;font-weight:700}
      .meta{margin-top:2px;color:#b7c0cf;font-size:11px}
      .close{border:1px solid transparent;background:transparent;color:#e9edf3;border-radius:8px;min-width:40px;min-height:40px;font-size:24px;line-height:1}
      .close:hover{background:#323b47}
      .content{padding:14px 17px 16px}
      p{margin:6px 0 10px}
      .small{font-size:12px;color:#b8c2d1}
      .help{font-size:12px;color:#c2cbd8;margin:6px 0 0}
      .muted{color:#b8c2d1}
      .section{margin-top:16px;padding-top:14px;border-top:1px solid #39414c}
      .setup-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:14px}
      .setup-head h3{margin:0}
      .setup-head .action{font-size:11px;padding:6px 8px;flex:none}
      .buttons{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}
      .action{min-height:38px;padding:8px 11px;border:1px solid #657184;border-radius:8px;background:#303947;color:#f7f8fb;font-size:12px;font-weight:650;line-height:1.3}
      .action:hover:enabled{background:#3b4657}
      .primary{background:#9c4019;border-color:#dc7e4c;color:#fff}
      .primary:hover:enabled{background:#b44c1f}
      .success{background:#135b46;border-color:#4da98a;color:#edfff8}
      .success:hover:enabled{background:#1a7359}
      .stop{background:#6b303b;border-color:#c47783;color:white}
      .stop:hover:enabled{background:#803c48}
      .quiet{background:transparent}
      .banner{padding:10px 12px;margin:0 0 12px;border:1px solid #806d44;border-radius:9px;background:#332e23;color:#ffe5ad;font-size:12px;white-space:pre-wrap;overflow-wrap:anywhere}
      .error{border-color:#a76673;background:#39262d;color:#ffd9e1}
      fieldset{padding:0;border:0;margin:12px 0}
      legend,.caption{display:block;padding:0;margin:0 0 7px;font-size:12px;font-weight:700;color:#edf1f8}
      .modes{display:grid;grid-template-columns:1fr 1fr;gap:8px}
      .mode{display:flex;align-items:flex-start;gap:7px;padding:9px;border:1px solid #596474;border-radius:8px;background:#242c37;font-size:12px}
      input[type=radio],input[type=checkbox]{accent-color:#e6935d;flex:none;width:16px;height:16px;margin:2px 0 0}
      .field{display:block;width:100%;min-height:38px;border:1px solid #657184;border-radius:8px;padding:8px 10px;background:#242c37;color:#fff;font-size:13px}
      .field::placeholder{color:#adb8c8;opacity:1}
      .source-tools{display:flex;flex-wrap:wrap;gap:7px;align-items:center;margin:8px 0}
      .source-tools .action{min-height:32px;font-size:11px;padding:6px 8px}
      .source-count{margin-left:auto;color:#c2cbd8;font-size:11px}
      .source-list{max-height:172px;overflow:auto;overscroll-behavior:contain;border:1px solid #596474;border-radius:9px;background:#222a34;padding:5px;scrollbar-color:#646d7a #20252d}
      .source{display:flex;align-items:flex-start;gap:9px;padding:7px 6px;border-radius:6px;overflow-wrap:anywhere;font-size:12px}
      .source:hover{background:#303b49}
      .source-name{flex:1;min-width:0}
      .source-id{display:none}
      .badge{font-size:10px;padding:2px 5px;border:1px solid #9b7548;border-radius:5px;color:#ffdaa8;background:#3d3224;white-space:nowrap}
      .empty{padding:9px 7px;color:#b8c2d1;font-size:12px}
      .destination-wrap{margin-top:12px}
      .summary{background:#242c37;border:1px solid #4e5a6c;border-radius:9px;padding:10px 12px;white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px}
      details{margin-top:9px;font-size:12px}
      summary{cursor:pointer;min-height:30px;padding:5px 0;color:#d1dbe9}
      .samples{max-height:140px;overflow:auto;margin:5px 0 0;padding:0 0 0 20px;font-size:11px;color:#c8d2df;overflow-wrap:anywhere}
      .samples li{padding:4px 0}
      .checkpoint{border:1px solid #657184;border-radius:10px;background:#242d38;padding:12px;overflow-wrap:anywhere}
      .checkpoint.complete{background:#1c322b;border-color:#498b70}
      .checkpoint.blocked{border-color:#ba7881;background:#35272e}
      .checkpoint-title{font-size:14px;font-weight:750;margin:0 0 7px}
      .checkpoint-description{font-size:12px;white-space:pre-wrap;color:#d1dce9}
      progress{display:block;width:100%;height:10px;margin:11px 0 7px;border:none;border-radius:999px;overflow:hidden;accent-color:#ed9a66;background:#4a5668}
      progress::-webkit-progress-bar{background:#4a5668;border-radius:999px}
      progress::-webkit-progress-value{background:#ed9a66;border-radius:999px}
      progress::-moz-progress-bar{background:#ed9a66;border-radius:999px}
      .complete progress{accent-color:#70c8a8}
      .complete progress::-webkit-progress-value{background:#70c8a8}
      .complete progress::-moz-progress-bar{background:#70c8a8}
      .numbers{display:flex;align-items:baseline;justify-content:space-between;gap:10px;font-size:12px;color:#e0e8f3}
      .eta{font-size:12px;color:#ced8e6;margin:6px 0 0;font-variant-numeric:tabular-nums}
      .phase{border-left:3px solid #ed9a66;background:#292d35;padding:8px 10px;margin:12px 0 0;font-size:12px;white-space:pre-wrap;overflow-wrap:anywhere}
      .log{max-height:170px;overflow:auto;background:#151a21;border:1px solid #465367;border-radius:8px;padding:9px;font:11px/1.55 ui-monospace,SFMono-Regular,Consolas,monospace;overflow-wrap:anywhere;color:#c9d4e4}
      .log-line{padding:2px 0}
      .footer{margin:12px 0 0;color:#afbdd0;font-size:11px}
      .sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
      @media(max-width:420px){.content{padding:12px}.head{padding:12px}.modes{grid-template-columns:1fr}.source-count{margin-left:0;width:100%}.action{min-height:40px}}
      @media(forced-colors:active){.panel,.summary,.checkpoint,.source-list,.banner{border:1px solid CanvasText}.launch-dot{background:ButtonText}progress{forced-color-adjust:auto}}
    </style>
    <button class="launch" id="launch" type="button" aria-expanded="false" aria-controls="panel">
      <span class="launch-dot" aria-hidden="true"></span><span id="launch-label">ThreadTrellis</span>
    </button>
    <section class="panel" id="panel" aria-labelledby="heading" tabindex="-1" hidden>
      <header class="head">
        <div><h2 id="heading">ThreadTrellis</h2><div class="meta" id="version"></div></div>
        <button class="close" id="close" type="button" aria-label="Fermer ThreadTrellis">×</button>
      </header>
      <div class="content">
        <div class="banner" id="capability-banner" hidden></div>
        <div class="banner error" id="storage-banner" hidden></div>
        <p class="small">Déplacez les conversations de vos projets vers un autre projet ou vers l’historique général.</p>
        <div id="setup-view">
        <div class="setup-head">
          <h3 id="setup-heading" tabindex="-1">1. Choisir les projets</h3>
          <button class="action quiet" id="refresh" type="button">Actualiser la liste</button>
        </div>
        <p class="help" id="projects-status" role="status">Chargement de vos projets à l’ouverture du panneau.</p>
        <div id="selection-view" hidden>
        <fieldset id="mode-fields">
          <legend>Où voulez-vous ranger les conversations ?</legend>
          <div class="modes">
            <label class="mode"><input id="mode-merge" type="radio" name="threadtrellis-mode" value="merge" checked><span>Vers un autre projet</span></label>
            <label class="mode"><input id="mode-extract" type="radio" name="threadtrellis-mode" value="extract"><span>Vers l’historique général</span></label>
          </div>
        </fieldset>
        <fieldset id="sources-fields" aria-describedby="source-count">
          <legend>Projets de départ</legend>
          <label class="sr" for="search">Rechercher un projet source</label>
          <input class="field" id="search" type="search" placeholder="Rechercher un projet…" autocomplete="off" spellcheck="false">
          <div class="source-tools">
            <button class="action quiet" id="all-sources" type="button">Tout sélectionner</button>
            <button class="action quiet" id="none-sources" type="button">Tout désélectionner</button>
            <span class="source-count" id="source-count">0 sélectionné</span>
          </div>
          <div id="source-list" class="source-list" role="group" aria-label="Sélection des projets sources"></div>
          <div id="source-empty" class="empty">Chargement des projets…</div>
        </fieldset>
        <div class="destination-wrap" id="destination-wrap">
          <label class="caption" for="destination">Projet de destination</label>
          <select class="field" id="destination"><option value="">Choisir un projet…</option></select>
          <p class="help">Choisissez un projet différent des projets de départ.</p>
        </div>
        <div class="section" id="preview-section">
          <h3>2. Vérifier les conversations</h3>
          <p class="help" id="selection-help">Choisissez les projets de départ et leur destination.</p>
          <div class="buttons">
            <button class="action primary" id="preview" type="button">Voir les conversations</button>
            <button class="action quiet" id="manifest" type="button" hidden>Télécharger la liste</button>
          </div>
          <div id="summary" class="summary" tabindex="-1" hidden></div>
          <details id="samples-wrap" hidden><summary id="samples-label">Aperçu des conversations</summary><ol id="samples" class="samples"></ol></details>
          <p class="help" id="inventory-help" hidden>Gardez la liste téléchargée en privé. Elle contient les titres et les identifiants des conversations et des projets.</p>
        </div>
        </div>
        </div>
        <div class="section" id="operation-view" hidden>
          <h3 id="operation-heading">3. Déplacer les conversations</h3>
          <p class="help" id="run-help">Vous pouvez essayer sur une conversation avant de déplacer le reste.</p>
          <div class="checkpoint" id="checkpoint" hidden>
            <div class="checkpoint-title" id="checkpoint-title" tabindex="-1"></div>
            <div class="checkpoint-description" id="checkpoint-description"></div>
            <progress id="progress" max="1" value="0" aria-label="Conversations vérifiées"></progress>
            <div class="numbers"><span id="progress-count"></span><span id="progress-percent"></span></div>
            <p class="eta" id="eta" aria-live="off"></p>
            <p class="help" id="checkpoint-note"></p>
          </div>
          <div class="banner" id="legacy-banner" hidden></div>
          <div class="buttons" id="move-actions">
            <button class="action" id="test" type="button">Essayer sur 1 conversation</button>
            <button class="action primary" id="run" type="button">Déplacer les conversations</button>
            <button class="action stop" id="stop" type="button">Mettre en pause</button>
          </div>
          <div class="buttons" id="recovery-actions" hidden>
            <button class="action primary" id="recheck" type="button">Vérifier le déplacement</button>
            <button class="action primary" id="migrate" type="button" hidden>Récupérer l’opération précédente</button>
          </div>
          <p class="banner error" id="next-operation-error" tabindex="-1" hidden></p>
          <div class="buttons" id="result-actions" hidden>
            <button class="action quiet" id="forget" type="button" hidden>Déplacer d’autres conversations</button>
            <button class="action quiet" id="audit" type="button" hidden>Télécharger le bilan</button>
          </div>
        </div>
        <div class="phase" id="phase">Prêt.</div>
        <div class="banner error" id="error-banner" hidden></div>
        <span class="sr" id="announcement" role="status" aria-live="polite" aria-atomic="true"></span>
        <details id="log-wrap"><summary>Journal des opérations</summary><div class="log" id="log" tabindex="0" aria-label="Journal des opérations" aria-live="off"></div></details>
        <details class="footer"><summary>À propos du script</summary><p>Outil non officiel. Les interfaces internes de ChatGPT peuvent changer. Aucun projet ni conversation n’est supprimé par cet outil. Les fichiers et instructions des projets de départ ne sont pas transférés. Les conversations déplacées utilisent le contexte et les règles d’accès du projet de destination.</p></details>
      </div>
    </section>`;
  document.body.appendChild(host);
  const $ = (id) => root.getElementById(id);
  $('version').textContent = `v${CONFIG.version} · ${CONFIG.publisher} · Outil non officiel`;

  let controller;
  let destroyed = false;
  let lastProjects = null;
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
  const rows = new Map();
  const projectName = (id) => projectNames.get(id) || id;
  const normaliseSearch = (value) => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr');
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
    line.textContent = `[${new Date().toLocaleTimeString('fr-CA')}] ${String(message)}`;
    holder.appendChild(line);
    while (holder.childElementCount > 180) holder.firstElementChild.remove();
    if (atBottom) holder.scrollTop = holder.scrollHeight;
  }

  async function confirmAction(plan) {
    if (plan.kind === 'new-operation') {
      if (plan.corrupt) return window.confirm('Recommencer sans reprendre l’opération précédente ?\n\nLes informations permettant de la reprendre seront supprimées. Vos conversations resteront à leur emplacement actuel. Vous pouvez annuler pour télécharger d’abord le diagnostic.');
      const pending = Number.isSafeInteger(plan.pending) ? plan.pending : 0;
      return window.confirm(`Abandonner ce déplacement${pending ? ` (${pending} ${plural(pending, 'conversation restante', 'conversations restantes')})` : ''} ?\n\nLes conversations déjà déplacées resteront à leur emplacement. Cette opération ne pourra plus être reprise automatiquement.` +
        (plan.uncertain ? '\n\nLe résultat du dernier déplacement est encore incertain. Vérifiez cette conversation dans ChatGPT avant de la sélectionner de nouveau.' : '') +
        '\n\nLes projets seront actualisés pour préparer votre prochain déplacement.');
    }
    if (plan.kind === 'migrate') {
      return window.confirm(`Récupérer l’opération précédente (${plan.pending ?? '?'} conversations à vérifier) ?\n\nThreadTrellis vérifiera le compte et les projets. Vous pourrez ensuite vérifier les conversations restantes et reprendre le déplacement.`);
    }
    if (plan.kind !== 'run') return false;
    const count = plan.count;
    if (!Number.isSafeInteger(count) || count < 1) return false;
    const extraction = plan.mode === 'extract';
    const target = extraction ? 'Historique général' : String(plan.destinationName || 'Projet sélectionné');
    const label = (value) => String(value).replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, ' ').slice(0, 120);
    const sourceNames = Array.isArray(plan.sourceNames) ? plan.sourceNames : [];
    const sources = sourceNames.slice(0, 8).map(label).join(', ') +
      (sourceNames.length > 8 ? ` et ${sourceNames.length - 8} autre(s)` : '');
    const heading = plan.test
      ? 'Tester le déplacement d’une conversation ?'
      : `${plan.resume ? 'Reprendre le déplacement de' : 'Déplacer'} ${count} ${plural(count, 'conversation')} ?`;
    const details = `${heading}\n\nSources : ${sources}\nDestination : ${label(target)}\n\n` +
      (extraction
        ? 'Les conversations rejoindront l’historique général et quitteront le contexte des projets sources.'
        : 'Les conversations utiliseront le contexte du projet de destination et pourront être visibles aux personnes qui y ont accès.') +
      '\nLes fichiers et instructions des projets sources ne sont pas transférés. Aucun projet ni conversation ne sera supprimé.';
    if (count === 1) return window.confirm(details);
    const keyword = extraction ? 'EXTRAIRE' : 'DEPLACER';
    return window.prompt(`${details}\n\nPour confirmer, saisissez exactement ${keyword}.`) === keyword;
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
    onChange: () => { if (controller && !destroyed) render(); },
    onLog: log,
  });

  function renderCapabilities(state = controller?.state) {
    const issues = [];
    if (typeof navigator.locks?.request !== 'function') {
      issues.push('Le verrouillage entre onglets (Web Locks) est indisponible. Cette fonction existe dans les navigateurs modernes, dont Chrome, Edge, Firefox et Safari, mais peut être limitée par certains réglages de confidentialité ou environnements. Le déplacement est désactivé pour protéger les opérations simultanées.');
    }
    if (!window.crypto?.subtle || typeof window.crypto.subtle.digest !== 'function' || typeof window.crypto.randomUUID !== 'function') {
      issues.push('La vérification cryptographique locale est indisponible dans ce contexte. Le déplacement est désactivé.');
    }
    if (!window.isSecureContext) issues.push('Cet outil requiert un contexte sécurisé HTTPS.');
    if (state?.loaded && !state.scope?.accountId) {
      issues.push('L’espace du compte ne peut pas être identifié dans la session. Vous pouvez consulter les conversations, mais les déplacements restent désactivés.');
    }
    $('capability-banner').textContent = issues.join('\n\n');
    $('capability-banner').hidden = issues.length === 0;
  }

  function renderProjectLists(state, caps) {
    const query = normaliseSearch($('search').value.trim());
    if (state.projects !== lastProjects) {
      lastProjects = state.projects;
      lastProjectSelection = null;
      projectNames = new Map(state.projects.map(({id, name}) => [id, name]));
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
          const id = document.createElement('span');
          id.className = 'source-id';
          id.textContent = project.id;
          name.append(text, id);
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
      const options = [new Option('Choisir un projet…', '')];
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
    $('search').disabled = !state.projects.length;
    $('source-list').hidden = shown === 0;
    $('source-empty').hidden = shown > 0;
    $('source-empty').textContent = !state.loaded
      ? 'Chargement des projets…'
      : state.projects.length ? 'Aucun projet ne correspond à votre recherche.' : 'Aucun projet admissible trouvé.';
    $('source-count').textContent = `${selected.size} ${plural(selected.size, 'sélectionné')} · ${shown} ${plural(shown, 'affiché')}`;
    $('all-sources').textContent = query ? 'Sélectionner les résultats' : 'Tout sélectionner';
    $('all-sources').disabled = !caps.canSelect || shown === 0;
    $('none-sources').disabled = !caps.canSelect || selected.size === 0;
    $('mode-fields').disabled = !caps.canSelect;
    $('mode-merge').checked = selection.mode === 'merge';
    $('mode-extract').checked = selection.mode === 'extract';
    $('destination-wrap').hidden = selection.mode === 'extract';
    $('destination').disabled = !caps.canSelect;
    $('destination').value = selection.destination || '';
  }

  function renderInventory(state) {
    $('summary').hidden = !state.previewReady;
    $('samples-wrap').hidden = !state.previewReady || !state.inventory.length;
    $('inventory-help').hidden = !state.previewReady;
    if (!state.previewReady) {
      $('summary').textContent = state.job
        ? 'La progression du déplacement est affichée ci-dessous.'
        : 'Choisissez les projets, puis consultez les conversations.';
      if (lastInventory !== null) { $('samples').replaceChildren(); lastInventory = null; }
      return;
    }
    if (lastInventory === state.inventory) return;
    const groups = new Map();
    for (const item of state.inventory) groups.set(item.source, (groups.get(item.source) || 0) + 1);
    const excluded = state.excluded || {};
    const lines = [`${state.inventory.length} ${plural(state.inventory.length, 'conversation à déplacer', 'conversations à déplacer')}.`];
    for (const source of state.selection.sources) lines.push(`${projectName(source)} : ${groups.get(source) || 0}`);
    const rejected = Object.values(excluded).reduce((sum, value) => sum + (Number.isFinite(value) ? value : 0), 0);
    if (rejected) lines.push(`Exclues : ${excluded.archived || 0} archivées, ${excluded.foreign || 0} dans un autre projet, ${excluded.ineligible || 0} inadmissibles, ${excluded.invalid || 0} invalides.`);
    $('summary').textContent = lines.join('\n');
    lastInventory = state.inventory;
    const samples = $('samples');
    samples.replaceChildren();
    for (const item of state.inventory.slice(0, 40)) {
      const row = document.createElement('li');
      const title = item.title.length > 512 ? `${item.title.slice(0, 512)}…` : item.title;
      row.textContent = `${projectName(item.source)} · ${title || '(sans titre)'}`;
      samples.appendChild(row);
    }
    $('samples-label').textContent = state.inventory.length > 40
      ? `Aperçu : 40 premières conversations sur ${state.inventory.length}`
      : `Aperçu des ${state.inventory.length} ${plural(state.inventory.length, 'conversation')}`;
  }

  function phaseText(state) {
    if (state.stopRequested && state.busy) return state.job?.inFlight
      ? 'Pause demandée. Vérification du déplacement en cours avant l’arrêt.'
      : 'Pause demandée. Arrêt avant le prochain déplacement.';
    if (state.busy) {
      const names = {
        'Chargement des projets': 'Chargement de vos projets…',
        'Préparation d’un nouveau déplacement': 'Actualisation des projets pour votre prochain déplacement…',
        'Prévisualisation': 'Lecture de la liste des conversations…',
        'Préparation du traitement': 'Préparation du déplacement…',
        'Vérification de la reprise': 'Vérification du déplacement auprès de ChatGPT…',
        'Conversion du suivi v2': 'Récupération de l’opération précédente…',
        load: 'Chargement des projets…', loading: 'Chargement des projets…', projects: 'Chargement des projets…',
        preview: 'Inventaire des conversations en cours…', inventory: 'Inventaire des conversations en cours…',
        run: 'Traitement en cours…', running: 'Traitement en cours…', move: 'Déplacement en cours…',
        verify: 'Vérification auprès de ChatGPT…', verifying: 'Vérification auprès de ChatGPT…',
        recheck: 'Revérification de la conversation en cours…', migrate: 'Contrôle de l’ancien suivi…',
        forget: 'Préparation du prochain déplacement…', session: 'Vérification du compte…',
        wait: 'Attente du serveur ou de la cadence prévue…',
      };
      return names[state.phase] || (typeof state.phase === 'string' && state.phase && state.phase !== 'Prêt' ? `${state.phase}…` : 'Opération en cours…');
    }
    if (newOperationRetry) return 'Le prochain déplacement n’est pas encore prêt. Réessayez la préparation ci-dessus.';
    if (state.storageError) return 'Vous pouvez télécharger un diagnostic ou recommencer avec une nouvelle sélection.';
    if (state.job?.block) return ['integrity', 'legacy-integrity'].includes(state.job.block.code)
      ? 'Vérifiez la conversation concernée dans ChatGPT avant de décider de la suite.'
      : 'Vérifiez le déplacement pour préparer sa reprise.';
    if (state.job?.inFlight) return 'Vérifiez le résultat du dernier déplacement avant de reprendre.';
    if (state.job && state.job.pending.length === 0) return 'C’est terminé. Vous pouvez fermer le panneau ou déplacer d’autres conversations.';
    if (state.job) return 'Votre progression est enregistrée. Reprenez le déplacement quand vous le souhaitez.';
    if (state.legacy) return 'Récupérez l’opération précédente pour retrouver les conversations restantes.';
    if (state.previewReady) return state.inventory.length ? 'La liste est prête. Vous pouvez essayer sur une conversation ou déplacer le lot.' : 'Aucune conversation à déplacer dans cette sélection. Choisissez d’autres projets.';
    if (state.loaded) return 'Choisissez les projets de départ et la destination, puis cliquez sur « Voir les conversations ».';
    return state.lastError ? 'Le chargement des projets a échoué. Cliquez sur « Réessayer le chargement ».' : 'Vos projets seront chargés à l’ouverture du panneau.';
  }

  function renderEstimate() {
    if (destroyed || !controller) return;
    const state = controller.state;
    const job = state.job;
    if (!job) { $('eta').textContent = ''; return; }
    const estimate = controller.estimate();
    const waitUntil = Math.max(Number(estimate?.waitUntil) || 0, Number(state.waitUntil) || 0);
    const wait = Math.max(0, waitUntil - Date.now());
    const parts = [];
    // Persisted Retry-After remains relevant after a pause or a blocked result.
    // Reading this estimate is local only and never schedules a network action.
    if (wait > 0) parts.push(`${state.waitReason || 'Délai du serveur'} : ${CORE.formatDuration(wait)}.`);
    if (job.pending.length === 0 && !job.inFlight && !job.block) {
      parts.push(job.done.some((entry) => entry.proof === 'legacy')
        ? 'Toutes les conversations de l’opération ont un résultat consigné.'
        : 'Toutes les conversations du lot ont été vérifiées.');
    } else if (job.block) {
      parts.push('Le temps restant sera estimé après la vérification.');
    } else if (!state.busy) {
      parts.push('Le temps restant sera estimé à la reprise.');
    } else if (Number.isFinite(estimate?.remainingMs) && estimate.remainingMs >= 0) {
      parts.push(`Temps restant estimé : ${estimate.approximate ? 'environ ' : ''}${CORE.formatDuration(estimate.remainingMs)}.`);
    } else parts.push('Calcul du temps restant…');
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
    const proofSummary = `${verified} ${plural(verified, 'conversation vérifiée', 'conversations vérifiées')} avec cette version; ` +
      `${inherited} ${plural(inherited, 'résultat provenant', 'résultats provenant')} d’une ancienne version sans nouvelle vérification.`;
    const complete = job.pending.length === 0 && !job.inFlight && !job.block;
    $('checkpoint').classList.toggle('complete', complete);
    $('checkpoint').classList.toggle('blocked', !!job.block);
    $('checkpoint-title').textContent = complete ? 'Déplacement terminé' : job.block || job.inFlight ? 'Un déplacement doit être vérifié' : state.busy ? 'Déplacement en cours' : 'Déplacement en pause';
    const knownSources = job.sources.map((id) => projectNames.get(id));
    const sourceLabel = knownSources.every(Boolean) ? knownSources.join(', ')
      : `${job.sources.length} ${plural(job.sources.length, 'projet de départ', 'projets de départ')}`;
    const targetLabel = job.mode === 'extract' ? 'Historique général'
      : projectNames.get(job.destination) || 'Projet choisi lors du lancement';
    $('checkpoint-description').textContent = `Depuis : ${sourceLabel}\nVers : ${targetLabel}`;
    $('progress').max = Math.max(1, job.total);
    $('progress').value = done;
    $('progress').setAttribute('aria-label', inherited ? 'Conversations traitées' : 'Conversations vérifiées');
    $('progress').setAttribute('aria-valuetext', inherited
      ? `${done} conversations traitées sur ${job.total}. ${proofSummary}`
      : `${done} conversations vérifiées sur ${job.total}`);
    $('progress-count').textContent = `${done} / ${job.total} ${plural(done, inherited ? 'traitée' : 'vérifiée')}`;
    $('progress-percent').textContent = `${Math.floor(done / Math.max(1, job.total) * 100)} %`;
    const blockReason = typeof job.block === 'string' ? job.block : job.block?.reason || job.block?.message;
    $('checkpoint-note').textContent = job.block
      ? String(blockReason || 'Le déplacement est suspendu. Téléchargez le bilan pour consulter le motif détaillé.')
      : job.inFlight
        ? 'La conversation en cours ne sera comptée comme terminée qu’après vérification.'
        : complete
          ? 'Téléchargez le bilan si vous souhaitez le conserver, ou préparez directement le prochain déplacement.'
          : `${job.pending.length} ${plural(job.pending.length, 'conversation restante', 'conversations restantes')}. Les conversations déjà déplacées restent à leur destination.`;
    if (inherited) $('checkpoint-note').textContent += ` ${proofSummary}`;
    const jobIdentity = job.id || job.jobId || job.startedAt || `${job.mode}:${job.total}:${job.destination}`;
    if (lastAnnouncedJob !== jobIdentity) { lastAnnouncedJob = jobIdentity; lastAnnouncedMilestone = -1; }
    const milestone = Math.floor(done / Math.max(1, job.total) * 10);
    if (state.busy && milestone > lastAnnouncedMilestone && done > 0) {
      lastAnnouncedMilestone = milestone;
      announce(inherited ? `${done} conversations traitées sur ${job.total}, dont ${inherited} résultats hérités de la version 2.` : `${done} conversations vérifiées sur ${job.total}.`);
    }
    renderEstimate();
  }

  function updateTimer() {
    const state = controller.state;
    const waitUntil = Math.max(Number(controller.estimate()?.waitUntil) || 0, Number(state.waitUntil) || 0);
    const needed = !$('panel').hidden && !!state.job && (state.busy || waitUntil > Date.now());
    if (needed && refreshTimer === null) refreshTimer = window.setInterval(() => { renderEstimate(); updateTimer(); }, 1000);
    if (!needed && refreshTimer !== null) { window.clearInterval(refreshTimer); refreshTimer = null; }
  }

  function render() {
    if (destroyed) return;
    const state = controller.state;
    const caps = controller.capabilities();
    const complete = !!state.job && state.job.pending.length === 0 && !state.job.inFlight && !state.job.block;
    const tracked = !!(state.job || state.legacy || state.storageError);
    const needsCheck = !!(state.job?.inFlight || state.job?.block);
    const preparingNew = state.busy && state.phase === 'Préparation d’un nouveau déplacement';
    if (!tracked) newOperationRetry = false;
    renderCapabilities(state);
    renderProjectLists(state, caps);
    renderInventory(state);
    renderCheckpoint(state);
    $('setup-view').hidden = tracked;
    $('selection-view').hidden = !state.loaded;
    $('projects-status').hidden = state.loaded;
    $('projects-status').textContent = state.busy ? 'Chargement de vos projets…'
      : state.lastError ? 'Impossible de charger vos projets pour le moment.' : 'Vos projets seront chargés à l’ouverture du panneau.';
    $('refresh').disabled = !caps.canLoad;
    $('refresh').hidden = state.busy && !state.loaded;
    $('refresh').textContent = state.loaded ? 'Actualiser la liste' : state.lastError ? 'Réessayer le chargement' : 'Charger mes projets';
    $('selection-help').textContent = !state.selection.sources.length ? 'Cochez au moins un projet de départ.'
      : state.selection.mode === 'merge' && !state.selection.destination ? 'Choisissez le projet de destination.'
      : state.previewReady ? 'Vérifiez les conversations ci-dessous avant de les déplacer.' : 'Affichez les conversations de ces projets avant de les déplacer.';
    $('preview').disabled = !caps.canPreview;
    $('preview').textContent = state.previewReady ? 'Actualiser les conversations' : 'Voir les conversations';
    $('manifest').hidden = !state.previewReady;
    $('manifest').disabled = state.busy || !state.previewReady;
    $('operation-view').hidden = !tracked && !(state.previewReady && state.inventory.length);
    $('operation-view').classList.toggle('section', !tracked);
    $('operation-heading').hidden = !!state.job || !!state.storageError;
    $('operation-heading').textContent = state.legacy ? 'Opération précédente' : '3. Déplacer les conversations';
    $('run-help').hidden = tracked;
    $('move-actions').hidden = complete || !!state.legacy || !!state.storageError || needsCheck && !state.busy;
    $('test').hidden = tracked;
    $('test').disabled = !caps.canRun;
    $('run').hidden = complete || !!state.legacy || !!state.storageError || needsCheck || state.busy;
    $('run').disabled = !caps.canRun;
    $('run').textContent = state.job ? 'Reprendre le déplacement' : 'Déplacer les conversations';
    $('stop').hidden = !state.busy || complete;
    $('stop').disabled = !caps.canStop || !!state.stopRequested;
    $('stop').textContent = state.stopRequested && state.busy ? 'Pause demandée…' : 'Mettre en pause';
    $('recovery-actions').hidden = state.busy || !needsCheck && !state.legacy;
    $('recheck').disabled = !caps.canRecheck;
    $('recheck').hidden = !needsCheck || ['integrity', 'legacy-integrity'].includes(state.job?.block?.code);
    $('migrate').hidden = !state.legacy;
    $('migrate').disabled = !caps.canMigrate;
    $('result-actions').hidden = !tracked;
    $('audit').hidden = !tracked;
    $('audit').disabled = !caps.canExport;
    $('audit').textContent = state.storageError ? 'Télécharger le diagnostic' : 'Télécharger le bilan';
    $('forget').hidden = !tracked || state.busy && !preparingNew;
    $('forget').disabled = !caps.canStartNew;
    $('forget').textContent = preparingNew ? 'Actualisation des projets…' : newOperationRetry ? 'Réessayer la préparation'
      : complete ? 'Déplacer d’autres conversations' : state.storageError ? 'Recommencer' : 'Abandonner ce déplacement';
    $('forget').classList.toggle('success', complete);
    $('forget').classList.toggle('primary', !!state.storageError);
    $('forget').classList.toggle('quiet', !complete && !state.storageError);
    $('next-operation-error').hidden = !newOperationRetry || state.busy;
    $('next-operation-error').textContent = newOperationRetry ? 'La préparation du prochain déplacement a échoué. Votre opération précédente reste disponible. Consultez le message ci-dessous, puis réessayez.' : '';
    $('storage-banner').hidden = !state.storageError;
    $('storage-banner').textContent = state.storageError
      ? 'Impossible de reprendre l’opération précédente : sa progression enregistrée ne peut pas être lue. Vous pouvez télécharger un diagnostic, puis recommencer avec une nouvelle sélection.'
      : '';
    $('legacy-banner').hidden = !state.legacy;
    $('legacy-banner').textContent = state.legacy
      ? `Une opération précédente a été retrouvée : ${state.legacy.pending?.length ?? '?'} conversations restent à vérifier. Récupérez-la pour préparer la reprise.`
      : '';
    const error = ownError || (state.lastError ? String(state.lastError) : '');
    $('error-banner').hidden = !error;
    $('error-banner').textContent = error;
    const phase = phaseText(state);
    const changed = $('phase').textContent !== phase;
    $('phase').textContent = phase;
    if (changed) announce(phase);
    if (error) announce(error);
    $('launch-label').textContent = state.busy ? 'ThreadTrellis · en cours' : complete ? 'ThreadTrellis · terminé' : 'ThreadTrellis';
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
    $('panel').scrollTop = 0;
    target.focus({preventScroll: true});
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
    if (value === null || value === undefined) throw new Error('Aucune donnée disponible pour cet export.');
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
      renderEstimate();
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
  onUserClick('preview', () => action(() => controller.preview()));
  onUserClick('test', () => continueOperation(() => controller.run(1)));
  onUserClick('run', () => continueOperation(() => controller.run()));
  onUserClick('recheck', () => continueOperation(() => controller.recheck()));
  onUserClick('migrate', () => continueOperation(() => controller.migrateLegacy()));
  onUserClick('forget', startNextOperation);
  onUserClick('stop', () => { controller.stop(); render(); });
  onUserClick('manifest', () => action(() => downloadJSON('inventaire', controller.getInventory())));
  onUserClick('audit', () => action(() => downloadJSON(controller.state.storageError ? 'diagnostic' : 'rapport', controller.getReport())));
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
    controller.stop();
    if (refreshTimer !== null) window.clearInterval(refreshTimer);
    window.removeEventListener('storage', storageListener);
    window.removeEventListener('beforeunload', beforeUnload);
    host.remove();
  };
}

export { mountUI };
