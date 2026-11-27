# ThreadTrellis

**Move ChatGPT conversations between projects with a preview, a one-item trial, and a recoverable checkpoint.**

Version **1.1.1** · [MIT license](LICENSE) · [nethercore.dev](https://nethercore.dev)

[Download v1.1.1](https://github.com/MathieuLF/ThreadTrellis/releases/tag/v1.1.1) · [Install](#install) · [Démarrage rapide](#démarrage-rapide-en-français) · [Recovery](#recovery-behavior)

ThreadTrellis adds a panel to ChatGPT for moving conversations into another project you own or back to general history. The panel is in French.

> ThreadTrellis is an unofficial integration. Validation covers an Edge browser session with synthetic data and a local mock of ChatGPT.

<img src="docs/preview.png" width="420" alt="ThreadTrellis previews a move from Recherche to Documentation with one fictional conversation.">

## How it works

```text
Choose projects  →  Preview  →  Confirm the trial or batch  →  Verify the moves
```

- **Preview first.** Review the selected projects, destination, exclusions, and conversation titles before a write is allowed.
- **Start small.** Run a one-conversation trial before moving the rest of the batch.
- **Verify each move.** ThreadTrellis reads the conversation again and checks its destination, archive state, title, and message structure.
- **Resume carefully.** Progress is stored locally. A write with an uncertain result remains blocked until its destination can be confirmed.
- **Pause safely.** A pause stops the next move. A write already in progress is verified before processing stops.

## Install

ThreadTrellis requires a current browser with Web Locks and Web Crypto, plus a userscript manager.

1. Download `threadtrellis.user.js` from the [v1.1.1 release](https://github.com/MathieuLF/ThreadTrellis/releases/tag/v1.1.1) and open it in your userscript manager. The [bundled source](dist/threadtrellis.user.js) is available for review.
2. Review the requested match pattern. ThreadTrellis runs only on `https://chatgpt.com/*`.
3. Enable the script, open ChatGPT, then select **ThreadTrellis** in the lower corner of the page.
4. Choose one or more source projects and either a destination project or general history.
5. Preview the batch. Use the one-conversation trial before starting a larger move.

### Démarrage rapide en français

1. Installez [`dist/threadtrellis.user.js`](dist/threadtrellis.user.js) avec votre gestionnaire de scripts.
2. Ouvrez ChatGPT, puis le panneau **ThreadTrellis**.
3. Sélectionnez les projets de départ et la destination.
4. Affichez les conversations, vérifiez la liste, puis essayez le déplacement d’une conversation.
5. Lancez le lot complet lorsque le résultat du test est confirmé.

## Upgrading

Disable the old **ThreadTrellis 1.1.0**, **Convoferry** or **ChatGPT Project Shuttle** installation before enabling this version. The userscript namespace is now `https://nethercore.dev`, so a userscript manager may register it as a separate installation.

ThreadTrellis keeps the historical checkpoint, lock, and throttle keys so an existing recovery record remains discoverable. Schema 3 checkpoints are read directly. Schema 2 checkpoints require the explicit conversion shown in the panel. Keep the same browser profile and ChatGPT account or workspace while recovering an interrupted batch.

## Privacy and trust boundaries

ThreadTrellis has no remote dependencies, telemetry, or built-in updater.

| Area | What ThreadTrellis does |
| --- | --- |
| Network | Sends allowlisted requests to `chatgpt.com` using the active browser session |
| Authentication | Keeps the session token in memory and never writes it to local storage or an export |
| Recovery | Stores account, project, and conversation identifiers in ChatGPT origin storage, plus title and message-structure hashes for an in-flight move. Code on the same origin can access this storage |
| Inventory export | Includes project names and identifiers, plus conversation titles and identifiers. Keep this file private |
| Summary and diagnostic exports | Omit stable identifiers, hashes, and raw recovery data |
| Verification | Checks membership, archive state, title, and message structure after a move |

ThreadTrellis does not verify message contents, attachments, project files, project instructions, or sharing permissions. Moving a conversation can change who can access it and which project context it uses. An inventory, summary, or diagnostic export is not a backup.

The script uses undocumented ChatGPT web interfaces that can change without notice. The terms restrict automated extraction of data or output. [OpenAI Terms of Use](https://openai.com/policies/terms-of-use/)

## Recovery behavior

If the browser closes or a request loses its response, reopen ThreadTrellis in the same browser profile and account or workspace.

- **Vérifier la reprise** reads the current server state without replaying a sent move.
- A prepared move that was never sent can return safely to the queue after verification.
- A sent move whose destination remains uncertain stays blocked.
- An integrity mismatch requires manual review in ChatGPT.
- Abandoning a checkpoint removes the local recovery record. Conversations already moved stay at their current destination.

<img src="docs/completed.png" width="420" alt="ThreadTrellis confirms the fictional move with a green progress bar and one verified conversation.">

## Build and test

Node.js 22 or later is required. The userscript, build script, and Node test suite have no third-party runtime dependencies.

```sh
npm run build
npm run check
```

`npm run build` combines `src/engine.mjs` and `src/ui.mjs` into `dist/threadtrellis.user.js`.

`npm run check` verifies that the bundle is current, checks its JavaScript syntax, and runs the offline test suite. The separate [`browser-check/`](browser-check/) harness exercises the built userscript in Microsoft Edge against a loopback-only mock with synthetic projects and conversations.

## Project layout

```text
threadtrellis/
├── dist/           Installable userscript
├── src/            Controller, safety checks, and browser interface
├── test/           Offline operation and privacy tests
├── browser-check/  Local Edge smoke-test harness
├── docs/           Screenshots from the synthetic browser session
├── scripts/        Reproducible build script
└── LICENSE         MIT license
```

## License

ThreadTrellis is available under the [MIT License](LICENSE).

Copyright © 2026 Mathieu Lapointe-Fiset.

---

Maintained by [nethercore.dev](https://nethercore.dev)
