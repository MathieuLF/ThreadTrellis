import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { chromium } from 'playwright-core';

const testDirectory = path.dirname(fileURLToPath(import.meta.url));
const projectDirectory = path.resolve(testDirectory, '..');
const distDirectory = path.join(projectDirectory, 'dist');
const screenshotDirectory = process.env.THREADTRELLIS_SCREENSHOTS;
let origin;
let bundle;
const sourceProject = 'g-p-11111111111111111111111111111111';
const destinationProject = 'g-p-22222222222222222222222222222222';
const conversationId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const accountId = 'acct-test';
const userId = 'user-test';
const requestLog = [];
let currentProject = sourceProject;

const json = (response, value, status = 200) => {
  const body = JSON.stringify(value);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  response.end(body);
};

const base64Url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const accessToken = `${base64Url({ alg: 'none' })}.${base64Url({
  'https://api.openai.com/auth': { chatgpt_account_id: accountId },
})}.signature`;

function conversation() {
  return {
    id: conversationId,
    conversation_id: conversationId,
    title: 'Notes de recherche',
    gizmo_id: currentProject,
    is_archived: false,
    mapping: {
      root: { id: 'root', parent: null, children: ['message'], message: null },
      message: {
        id: 'message',
        parent: 'root',
        children: [],
        message: { id: 'message-id', author: { role: 'user' } },
      },
    },
  };
}

async function findBundle() {
  const candidates = (await readdir(distDirectory))
    .filter((name) => name.endsWith('.user.js'))
    .sort();
  assert.equal(candidates.length, 1, `Expected one built userscript in ${distDirectory}, found ${candidates.length}`);
  return path.join(distDirectory, candidates[0]);
}

function adaptBundleForLocalOrigin(source) {
  const replacements = [
    ["origin: 'https://chatgpt.com'", `origin: '${origin}'`],
    ['requestIntervalMs: 2200', 'requestIntervalMs: 5'],
    ['betweenMovesMs: 4500', 'betweenMovesMs: 5'],
    ['verificationPollMs: 2200', 'verificationPollMs: 5'],
  ];
  let adapted = source;
  for (const [before, after] of replacements) {
    assert.ok(adapted.includes(before), `Test adapter could not find ${before}`);
    adapted = adapted.replace(before, after);
  }
  return adapted;
}

const bundlePath = await findBundle();

const server = createServer(async (request, response) => {
  const url = new URL(request.url, origin);
  requestLog.push({ method: request.method, url: url.href, pathname: url.pathname });

  if (request.method === 'GET' && url.pathname === '/') {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end('<!doctype html><html lang="fr"><meta charset="utf-8"><link rel="icon" href="data:,"><title>Local userscript smoke test</title><body><main>Mock ChatGPT</main><script src="/userscript.js"></script></body></html>');
    return;
  }
  if (request.method === 'GET' && url.pathname === '/userscript.js') {
    response.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(bundle);
    return;
  }
  if (request.method === 'GET' && url.pathname === '/api/auth/session') {
    json(response, { accessToken, user: { id: userId } });
    return;
  }
  if (request.method === 'GET' && url.pathname === '/backend-api/gizmos/snorlax/sidebar') {
    json(response, {
      items: [
        { gizmo: { gizmo: { id: sourceProject, display: { name: 'Recherche' } } } },
        { gizmo: { gizmo: { id: destinationProject, display: { name: 'Documentation' } } } },
      ],
      cursor: null,
    });
    return;
  }
  if (request.method === 'GET' && url.pathname === `/backend-api/gizmos/${sourceProject}/conversations`) {
    json(response, {
      items: currentProject === sourceProject ? [{
        id: conversationId,
        title: 'Notes de recherche',
        gizmo_id: sourceProject,
        is_archived: false,
      }] : [],
      cursor: null,
    });
    return;
  }
  if (request.method === 'GET' && url.pathname === `/backend-api/conversation/${conversationId}`) {
    json(response, conversation());
    return;
  }
  if (request.method === 'PATCH' && url.pathname === `/backend-api/conversation/${conversationId}`) {
    let raw = '';
    for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw);
    assert.deepEqual(body, { gizmo_id: destinationProject });
    assert.equal(request.headers['chatgpt-account-id'], accountId);
    assert.match(request.headers.authorization || '', /^Bearer /);
    currentProject = destinationProject;
    response.writeHead(204);
    response.end();
    return;
  }
  json(response, { error: `Unexpected mock route ${request.method} ${url.pathname}` }, 404);
});

await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolve);
});
const address = server.address();
assert.ok(address && typeof address === 'object');
origin = `http://127.0.0.1:${address.port}`;
bundle = adaptBundleForLocalOrigin(await readFile(bundlePath, 'utf8'));

const edgePath = process.env.EDGE_PATH;
const browser = await chromium.launch({
  ...(edgePath ? { executablePath: edgePath } : { channel: 'msedge' }),
  headless: true,
});
const context = await browser.newContext({
  acceptDownloads: true, locale: 'fr-CA', viewport: { width: 1280, height: 1080 },
});
const unexpectedTraffic = [];
await context.route('**/*', async (route) => {
  if (route.request().url().startsWith(`${origin}/`)) {
    await route.continue();
    return;
  }
  await route.abort('blockedbyclient');
});
context.on('request', (request) => {
  if (!request.url().startsWith(`${origin}/`)) unexpectedTraffic.push(request.url());
});
const page = await context.newPage();
const consoleErrors = [];
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text());
});
page.on('pageerror', (error) => consoleErrors.push(error.message));

try {
  await page.goto(origin, { waitUntil: 'networkidle' });
  const host = page.locator('#chatgpt-project-shuttle-root');
  await assert.doesNotReject(() => host.waitFor({ state: 'attached' }));
  const shadow = host;

  await shadow.locator('#launch').click();
  await shadow.locator('#selection-view').waitFor({ state: 'visible' });
  assert.match(await shadow.locator('#heading').textContent(), /[A-Za-z]/);
  assert.match(await shadow.locator('#version').textContent(), /nethercore\.dev/);
  assert.equal(await shadow.locator('#projects-status').isHidden(), true);

  await shadow.locator(`input[type="checkbox"][data-source-id="${sourceProject}"]`).check();
  await shadow.locator('#destination').click();
  await shadow.locator('#destination').press('Home');
  await shadow.locator('#destination').press('ArrowDown');
  await shadow.locator('#destination').press('Enter');
  assert.equal(await shadow.locator('#destination').inputValue(), destinationProject);
  await shadow.locator('#preview').click();
  await shadow.locator('#summary').waitFor({ state: 'visible' });
  assert.match(await shadow.locator('#summary').textContent(), /1 conversation/);
  assert.match(await shadow.locator('#samples').textContent(), /Notes de recherche/);
  if (screenshotDirectory) {
    await mkdir(screenshotDirectory, { recursive: true });
    await shadow.locator('#samples-label').click();
    await shadow.locator('#panel').screenshot({ path: path.join(screenshotDirectory, 'preview.png') });
  }

  const patchesBeforeSyntheticClick = requestLog.filter((entry) => entry.method === 'PATCH').length;
  await shadow.locator('#test').dispatchEvent('click');
  await page.waitForTimeout(100);
  assert.equal(
    requestLog.filter((entry) => entry.method === 'PATCH').length,
    patchesBeforeSyntheticClick,
    'A synthetic click must not authorize a write',
  );

  page.once('dialog', (dialog) => dialog.accept());
  await shadow.locator('#test').click();
  await shadow.locator('#checkpoint-title').waitFor({ state: 'visible' });
  await page.waitForFunction(() => {
    const hostElement = document.getElementById('chatgpt-project-shuttle-root');
    return hostElement?.shadowRoot?.getElementById('checkpoint-title')?.textContent?.includes('terminé');
  }, null, { timeout: 15_000 });

  assert.equal(currentProject, destinationProject);
  assert.equal(requestLog.filter((entry) => entry.method === 'PATCH').length, 1);
  assert.match(await shadow.locator('#progress-count').textContent(), /1 \/ 1/);
  assert.match(await shadow.locator('#phase').textContent(), /terminé/i);

  const checkpoint = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((candidate) => candidate.includes('checkpoint'));
    return key ? JSON.parse(localStorage.getItem(key)) : null;
  });
  assert.ok(checkpoint, 'Expected a durable checkpoint');
  assert.equal(checkpoint.pending.length, 0);
  assert.equal(checkpoint.done.length, 1);
  assert.equal(checkpoint.done[0].proof, 'structure');
  if (screenshotDirectory) {
    await shadow.locator('#panel').screenshot({ path: path.join(screenshotDirectory, 'completed.png') });
  }

  assert.deepEqual(unexpectedTraffic, [], 'The smoke test observed traffic outside the local mock origin');
  assert.deepEqual(consoleErrors, [], 'The page emitted console or runtime errors');
  assert.equal(requestLog.some((entry) => entry.pathname === '/favicon.ico'), false);
  await page.setViewportSize({ width: 390, height: 844 });
  const mobilePanel = await shadow.locator('#panel').boundingBox();
  assert.ok(mobilePanel, 'Expected the panel to be visible at the mobile viewport');
  assert.ok(mobilePanel.x >= 0 && mobilePanel.y >= 0, 'The mobile panel starts outside the viewport');
  assert.ok(mobilePanel.x + mobilePanel.width <= 390.5, 'The mobile panel overflows horizontally');
  assert.ok(mobilePanel.y + mobilePanel.height <= 844.5, 'The mobile panel overflows vertically');

  console.log(JSON.stringify({
    result: 'passed',
    bundle: path.relative(projectDirectory, bundlePath),
    requests: requestLog.length,
    patchRequests: 1,
    unexpectedTraffic,
    verified: [
      'French UI project loading',
      'source and destination selection',
      'conversation preview',
      'untrusted synthetic click rejected',
      'trusted one-conversation move',
      'post-write structure verification',
      'durable completion checkpoint',
      '390 x 844 viewport fit',
    ],
  }, null, 2));
} finally {
  await context.close();
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
