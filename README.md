# ThreadTrellis

**Move ChatGPT conversations between projects with a clear preview, deliberate confirmation, and recoverable progress.**

[Download v1.2.0](https://github.com/MathieuLF/ThreadTrellis/releases/tag/v1.2.0) · [Install](#install) · [How it works](#how-it-works) · [Recovery](#safe-recovery) · [Privacy](#privacy-and-trust-boundaries)

ThreadTrellis is an open-source userscript that adds a focused conversation-moving panel to ChatGPT. Select one or more source projects, review the exact batch, then move the conversations into another project or return them to general history.

> [!IMPORTANT]
> ThreadTrellis is an unofficial integration. It uses undocumented ChatGPT web interfaces that may change without notice. The automated checks use synthetic data and a loopback-only mock. They do not validate compatibility with the live ChatGPT service.

<img src="docs/preview.png" width="560" alt="ThreadTrellis showing a preview of a fictional conversation move between projects.">

## Why ThreadTrellis

| Before a move | During a move | After an interruption |
| --- | --- | --- |
| Review projects, exclusions, titles, and destination | Verify every conversation after it moves | Resume from a durable local checkpoint |
| Try a single conversation first | Pause before the next conversation starts | Recheck uncertain state without replaying a sent move |
| Confirm the exact batch | Track progress and estimated time | Require manual review when integrity cannot be proven |

The interface is fully in English, keyboard accessible, and designed for desktop and narrow mobile viewports. Status messages, focus movement, live announcements, and disabled states make each step and its consequences visible.

## How it works

```text
Choose projects  →  Review conversations  →  Try one or move the batch  →  Verify each result
                                                                  ↓
                                                      Save recovery progress
```

1. **Choose sources and a destination.** Move conversations to another project you own or return them to general history.
2. **Review the batch.** The project form folds away when the preview is ready. Use **Edit projects** to revisit your choices. ThreadTrellis completes pagination before displaying the inventory.
3. **Confirm the operation.** A one-conversation trial is available before a larger batch.
4. **Verify every move.** The script reads the conversation again and checks its destination, archive state, title, and message structure.
5. **Keep recoverable progress.** The checkpoint advances only after the result is verified.

## Install

ThreadTrellis requires a current browser with Web Locks and Web Crypto, plus a userscript manager.

1. Download `threadtrellis.user.js` from the [v1.2.0 release](https://github.com/MathieuLF/ThreadTrellis/releases/tag/v1.2.0) and open it in your userscript manager. The [bundled source](dist/threadtrellis.user.js) is available for review.
2. Review the requested match pattern. ThreadTrellis runs only on `https://chatgpt.com/*`.
3. Enable the script and open ChatGPT.
4. Open **ThreadTrellis** from the lower corner of the page.
5. Choose your projects, review the conversations, then start with **Try one conversation**.

### Updating from any earlier version

Disable the previous ThreadTrellis, Convoferry, or ChatGPT Project Shuttle installation before enabling v1.2.0. This version uses a neutral userscript namespace, so your userscript manager may register it as a separate installation.

ThreadTrellis retains the historical checkpoint, lock, and throttle keys. Existing recovery data remains discoverable when you use the same browser profile and ChatGPT account or workspace. Schema 3 checkpoints load directly. Older schema 2 checkpoints require the explicit conversion offered in the panel.

## Safe recovery

If the browser closes or a request loses its response, reopen ThreadTrellis in the same browser profile and account or workspace.

- **Check last move** reads the current server state without replaying a move that may already have been sent.
- A prepared move that was never sent can safely return to the queue after verification.
- A sent move remains blocked while its destination is uncertain.
- A title or message-structure mismatch requires manual review in ChatGPT.
- Discarding a checkpoint removes only the local recovery record. Conversations already moved stay at their current destination.

<img src="docs/completed.png" width="560" alt="ThreadTrellis showing a completed fictional move with every conversation verified.">

## Privacy and trust boundaries

ThreadTrellis has no remote dependencies, telemetry, or built-in updater.

| Area | Behavior |
| --- | --- |
| Network | Sends allowlisted requests to `chatgpt.com` through the active browser session |
| Authentication | Keeps the session token in memory and excludes it from local storage and exports |
| Recovery | Stores account, project, and conversation identifiers in ChatGPT origin storage, plus title and message-structure hashes for an in-flight move |
| Inventory export | Includes project names and identifiers, plus conversation titles and identifiers. Keep this file private |
| Summary and diagnostic exports | Omit stable identifiers, hashes, and raw recovery data |
| Verification | Checks membership, archive state, title, and message structure after a move |

Code running on the same origin can access origin storage. ThreadTrellis does not verify message contents, attachments, project files, project instructions, or sharing permissions. Moving a conversation can change who can access it and which project context it uses. An export is not a backup.

Review the applicable [OpenAI Terms of Use](https://openai.com/policies/terms-of-use/) before use. The terms restrict automated extraction of data or output.

## Build and test

Node.js 22 or later is required. The userscript, build script, and Node test suite have no third-party runtime dependencies.

```sh
npm run build
npm run check
```

`npm run build` combines `src/engine.mjs` and `src/ui.mjs` into `dist/threadtrellis.user.js`.

`npm run check` verifies that the bundle is current, checks its JavaScript syntax, and runs the offline operation and privacy tests. The separate [`browser-check/`](browser-check/) harness exercises the built userscript in Microsoft Edge against a loopback-only mock with synthetic projects and conversations. It covers the desktop flow, narrow mobile layout, keyboard interaction, confirmation behavior, synthetic-click resistance, post-move verification, and durable recovery state.

## Project layout

```text
threadtrellis/
├── dist/           Installable userscript
├── src/            Controller, safety checks, and browser interface
├── test/           Offline operation and privacy tests
├── browser-check/  Loopback-only Edge smoke-test harness
├── docs/           Screenshots from the synthetic browser session
├── scripts/        Reproducible build script
└── LICENSE         MIT license
```

## License

ThreadTrellis is available under the [MIT License](LICENSE).

Copyright © 2026 Mathieu Lapointe-Fiset.
