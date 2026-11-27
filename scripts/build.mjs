import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { CONFIG } from '../src/engine.mjs';

const directory = new URL('../', import.meta.url);
const read = (path) => readFile(new URL(path, directory), 'utf8');
const [pkgText, engineText, uiText] = await Promise.all([
  read('package.json'), read('src/engine.mjs'), read('src/ui.mjs'),
]);
const pkg = JSON.parse(pkgText);
if (CONFIG.version !== pkg.version) throw new Error('Package and engine versions differ.');
if (pkg.author !== CONFIG.publisher || pkg.homepage !== `https://${CONFIG.publisher}`) {
  throw new Error('Package and userscript publisher metadata differ.');
}

function bundleSource(source) {
  return source.replace(/\r\n/g, '\n')
    .replace(/^import \{ [^\n]+ \} from '\.\/engine\.mjs';\n\n/m, '')
    .replace(/^export \{ [^\n]+ \};\n?/m, '')
    .trim();
}

const header = `// ==UserScript==
// @name         ${CONFIG.name}
// @name:fr      ${CONFIG.name} — Déplacement de conversations ChatGPT
// @namespace    ${pkg.homepage}
// @homepageURL  ${pkg.homepage}
// @version      ${CONFIG.version}
// @description  Preview and move ChatGPT conversations between projects or back to general history.
// @description:fr  Prévisualisez et déplacez des conversations ChatGPT entre projets ou vers l’historique général.
// @author       ${pkg.author}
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
 */`;

const entry = `// Keep the historical root and flags to avoid mounting beside older versions.
if (typeof window !== 'undefined' && window.top === window.self &&
    location.origin === CONFIG.origin && !window.__threadtrellisMounted &&
    !window.__convoferryV1 && !window.__chatgptProjectShuttleV2 &&
    !window.__chatgptProjectShuttleV3 && !document.getElementById('chatgpt-project-shuttle-root')) {
  mountUI();
  window.__threadtrellisMounted = true;
  window.__convoferryV1 = true;
  window.__chatgptProjectShuttleV2 = true;
  window.__chatgptProjectShuttleV3 = true;
}`;

const output = [header, "(() => {\n'use strict';", bundleSource(engineText), bundleSource(uiText), entry, '})();', ''].join('\n\n').trimEnd() + '\n';
const file = new URL(`dist/${pkg.name}.user.js`, directory);
if (process.argv.includes('--check')) {
  if (await readFile(file, 'utf8') !== output) throw new Error('Run npm run build to refresh the userscript.');
} else {
  await mkdir(new URL('dist/', directory), {recursive: true});
  await writeFile(file, output, 'utf8');
}
