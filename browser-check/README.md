# Local browser smoke check

This check launches a real Microsoft Edge instance against a local HTTP server. The server implements only the ChatGPT routes used by the userscript and returns synthetic projects and one synthetic conversation. It never navigates to or calls ChatGPT.

From this directory, install the isolated test dependency and run the check:

```powershell
npm ci
npm test
```

By default, Playwright launches the installed `msedge` channel. Set `EDGE_PATH` when Edge is installed elsewhere or when a specific executable must be exercised:

```powershell
$env:EDGE_PATH = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
npm test
```

The server selects an available loopback port. The test adapts the built userscript in memory for that local origin and shorter delays. It does not alter `dist/*.user.js`.

The assertions cover English-only interface copy, accessible button names, project loading, source and destination selection, conversation preview, a canceled confirmation, rejection of an untrusted synthetic write click, one user-authorized move, post-write verification, the durable completion checkpoint, absence of requests outside the local mock origin, and touch interaction at a 390 by 844 viewport. Visible mobile buttons must provide a 40-pixel minimum target and the panel must not overflow horizontally.

To regenerate the README screenshots, set an output directory before running the check:

```powershell
$env:THREADTRELLIS_SCREENSHOTS = (Join-Path (Get-Location) ../docs)
npm test
```

This saves `preview.png` and `completed.png` from the mock session.
