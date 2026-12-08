# Brady Label Portal — agentic label printing for the M211

Owner: Alec Classen (Volt-X). Ordered 2026-11-18 in the main Muse chat.
Builder: Watson orchestrates; Claude Code implements.

## Goal

A phone web portal that prints labels on Alec's Brady M211 through Brady's
official Web SDK, designed for field electrical work, with an agent-driven
print queue: Alec tells Watson (or another agent) a list of labels in plain
words; the agent expands and queues them; the portal prints the run and
tracks per-label status.

## Verified SDK facts (sdk.bradyid.com, checked 2026-11-18)

- npm package: `brady-web-sdk`. It is NOT a Node module; load it in the page
  with an importmap: `"brady-web-sdk": "./node_modules/brady-web-sdk/dist/bundle.js"`.
- `import BradySdk from 'brady-web-sdk'`; `new BradySdk(printerUpdatesCallback, false)`
  (second arg `false` opts out of Brady analytics — always pass it).
- Connect: `await bradySdk.showDiscoveredBleDevices()` opens the Web Bluetooth
  picker; on success it returns a unique ID string for the M211. Save that ID
  in localStorage; it is required to reconnect while the printer's Bluetooth
  light is solid blue (ownership). If the ID is lost, holding the printer power
  button 5 s releases ownership.
- Print: `await bradySdk.printBitmap(image, 0.2, 0.0)` where image is an HTML
  image/bitmap of the rendered label. Returns truthy on success.
- Before printing: `bradySdk.setCopies(n)`; cut behavior via
  `bradySdk.setCutOption(x)` — 0 EndOfJob, 1 EndOfLabel, 2 Never,
  3 CutAfterRow (with `setCutAfterRowValue(n)`), 4 UsePrinterSettings.
- `bradySdk.feed()`, `bradySdk.cut()`, `bradySdk.disconnect()`,
  `bradySdk.isConnected`, `bradySdk.isSupportedBrowser()`.
- The updates callback exposes printer properties on the sdk object: `status`,
  `message`, `printerName`, `printerModel`, `batteryLevelPercentage`,
  `isAcConnected`, `supplyName`, `substrateYNumber`,
  `supplyRemainingPercentage`, `substrateWidth` (inches), `substrateHeight`,
  `dotsPerInch`, `mediaIsDieCut`.
- M211: 203 dpi, BLE only, media widths 0.25–0.75 in, continuous and die-cut
  cartridges. Web SDK prints bitmaps (and .BWT/.BWS templates); we render
  bitmaps ourselves on a canvas.

## Architecture

Zero-build static site: `index.html` + ES modules + the vendored SDK bundle
under `vendor/brady-web-sdk/` (copied from the npm package at build time).
Runs from any HTTPS static host, top-level page (Web Bluetooth does not work
in sandboxed iframes). No framework, no bundler, no backend of its own.

### Pieces

1. **Printer panel** — Connect/disconnect button, live status from the
   updates callback (model, battery, supply name, width, remaining %),
   Feed and Cut buttons, unsupported-browser warning.
2. **Label rendering** — canvas at the printer's `dotsPerInch` (fallback 203).
   Bitmap width = loaded supply width (from `substrateWidth`, fallback to a
   manual width select: 0.25 / 0.375 / 0.5 / 0.75 in). Black on white,
   auto-fit font, centered. Label types:
   - `tag` — plain equipment label, 1–3 lines.
   - `wrap` — wire wrap: the text repeated along the label length so it reads
     around a cable; label length selectable (default 1.5 in).
   - `flag` — flag label: text block at both ends with a blank middle fold.
   - `panel` — breaker directory style: up to 2 columns of short lines.
   Every render shows an on-screen preview at true aspect ratio before print.
3. **Composer** — pick a type, type or dictate text, set copies and cut
   option, Add to queue or Print now.
4. **Sequence expander** — one input, many labels. Grammar:
   - `M201-M207` (prefix + numeric range, zero-padding preserved: `M007-M012`)
   - `1-24` plain numeric range
   - `A1,A2,B1` comma list
   - Optional per-item copies suffix `x2` on the whole run.
   Expands client-side into individual queue items; the agent uses the same
   grammar when it writes queue files.
5. **Queue** — ordered list of items {id, type, lines[], copies, status}.
   Statuses: queued, printing, done, failed, skipped. Start/Pause/Stop,
   retry-failed, clear-done. Prints sequentially via printBitmap with the
   item's copies and the run's cut option. A failure stops the run and keeps
   the failed item at the head (no silent skips, no double prints on resume:
   resume starts at the failed item only when the user taps Resume).
6. **Remote queue intake (the agentic path)** — the portal polls a
   configurable endpoint (default `./queue.json`, interval 5 s) for a job
   file in the schema below. New job ids are appended to the local queue and
   auto-print when the portal is in "agent mode" (a toggle, default ON when
   a printer is connected). Job file schema:
   ```json
   {
     "jobs": [
       {"id": "2026-11-18-1013-motors-1", "source": "watson",
        "note": "1013 car wash motors",
        "items": [{"type": "wrap", "text": "M201", "copies": 2},
                  {"type": "tag", "lines": ["WASH PANEL", "CKT 12"], "copies": 1}],
        "expand": ["M201-M207"]}
     ]
   }
   ```
   `expand` entries run through the same sequence expander. The portal keeps
   a localStorage ledger of printed job ids so a re-polled file never
   reprints a finished job.
7. **Simulation mode** — a toggle that replaces the printer with a fake one
   (3 s per label, random supply values) so the whole flow, including remote
   queue intake, can be tested with no hardware.

## Agent side

- `tools/queue-push.mjs` — Node script Watson runs: takes a compact spec
  string (e.g. `wrap:M201-M207 x2`, `tag:WASH PANEL|CKT 12`) plus --note and
  --out, and writes/appends a job in the schema above to the queue file.
  Deterministic job ids (date + slug + counter).
- `README.md` — how to host (any HTTPS static host; GitHub Pages or Netlify),
  how Alec runs it on the Pixel (Chrome, open page, Connect once), the
  ownership/power-button note, how Watson queues jobs, and the phase-2 note:
  when the AIOS Supabase DDL path is restored, the queue moves to a
  `label_print_jobs` table with realtime status write-back; the portal's
  intake is already endpoint-configurable for that swap.

## Design constraints

- Field UI: large tap targets, high contrast, works one-handed; Volt-X brand
  accent #0082FB on neutral grays; no tiny text for primary actions.
- Plain declarative copy in the UI. No marketing language.
- Everything client-side; the only network calls are the queue poll.
- Handle the not-connected and unsupported-browser cases with plain messages.

## Out of scope for v1

- Native app / background printing (browser must stay open — known limit).
- Supabase-backed queue and status write-back to the agent (phase 2).
- Barcode/QR label types (phase 2 if wanted).
- Brady template files (.BWT/.BWS).

## Build notes and deviations (2026-11-18)

- The npm package `brady-web-sdk` was **unpublished from npm on 2024-04-02**
  (npm returns 404 "Unpublished"). Brady's docs still point at npm. The
  bundle vendored in `vendor/brady-web-sdk/bundle.js` is Brady's own file,
  downloaded from https://sdk.bradyid.com/bundle.js — the same file Brady's
  official demo (WebSdkDemo.html / view_model.js) imports.
- The first build attempt (Codex headless) hung for over an hour with zero
  output and zero files. Watson killed the attempt and wrote v1 directly.
- `tools/queue-push.mjs` expands ranges itself (using js/expand.js) and
  emits concrete items; the portal still accepts `expand` entries in job
  files for hand-written jobs.
- All acceptance checks below pass as of 2026-11-18, except "page loads with
  no console errors in simulation mode," which was verified only to the
  extent of static serving (index, bundle, queue all HTTP 200) and module
  syntax checks — no headless browser was available on the build machine.
  The physical print test is Alec's (only he has the printer).

## Acceptance checks

- `npm i brady-web-sdk` resolves and the bundle exists at the importmap path.
- Page loads with no console errors in simulation mode.
- Sequence expander: `M201-M207` → 7 items; `M007-M012` keeps padding;
  `1-3` → 3 items; comma list passes through.
- Queue push script emits schema-valid JSON.
- Print path code matches the SDK demo's call order (setCopies →
  setCutOption → printBitmap).
