# Volt-X Label Portal — Brady M211

A phone web page that prints labels on a Brady M211 through Brady's official
Web SDK, built for field electrical work. Two ways labels get in:

1. **By hand** — type text or a sequence (M201-M207) in the portal.
2. **By agent** — Watson writes a job file; the portal polls for it and
   prints the run. Alec dictates the list in chat; Watson expands and queues
   it; the portal prints.

## Live site (2026-12-08)

Hosted on GitHub Pages from the repo `classA19/classA19.github.io`:
**https://classa19.github.io/** — open that in Chrome on the Pixel, Connect
printer, leave the page open. The portal polls `queue.json` in the same repo;
Watson queues a job by updating the local `queue.json` (tools/queue-push.mjs)
and pushing it to the repo — Pages republishes in about a minute, and the
portal picks the job up on its next poll. The acpc copy
(C:\Users\class\brady-label-portal) is a standby for moving the portal
in-house later (would need a static server + Tailscale Serve there).

## Run it (self-hosted)

The page must be served over **HTTPS** (Web Bluetooth refuses plain HTTP and
sandboxed iframes). Any static host works: GitHub Pages, Netlify, or a local
server for testing (`python3 -m http.server` in this folder, then open the
page on the same network — note Web Bluetooth still requires HTTPS or
localhost).

On the Pixel: open the page in Chrome → **Connect printer** → pick the M211
in the Bluetooth picker → leave the page open while printing.

**Simulation mode** (checkbox in the Printer panel) replaces the printer
with a fake one so the whole flow, including agent jobs, can be tried with
no hardware.

## Printer ownership

The M211 lets one app own it at a time. The portal saves the printer's
ownership ID in the browser so reconnects are one tap. If the portal cannot
connect because another app (e.g. Brady Express Labels) owns the printer,
hold the M211 power button for 5 seconds to release ownership, then connect.

## Agent jobs

Watson queues a job with:

```
node tools/queue-push.mjs --out queue.json --note "1013 car wash motors" \
  "wrap:M201-M207 x2" "tag:WASH PANEL|CKT 12" "flag:FEED PUMP 1" "panel:A1|A2|B1|B2"
```

Spec grammar: `type:body [xN]` — wrap/flag bodies can be a range
(`M201-M207`), a comma list, or one text; tag/panel bodies are `|`-separated
lines/entries; `xN` sets copies. The script expands ranges itself and
appends one job object to the queue file (schema in SPEC.md).

The portal polls the queue file every 5 seconds (address is editable in the
Agent jobs panel). Finished jobs are recorded in the browser and never
print twice, even across page reloads; a run that fails stops with the
failed label kept at the head of the queue.

**Hosting note:** the queue file must live at the address the portal polls.
When the portal is hosted (e.g. GitHub Pages from this repo), Watson updates
the hosted `queue.json` and the portal picks it up within seconds. Status
write-back to the agent (so Watson can say "the run finished") is phase 2:
it lands when the queue moves to the AIOS Supabase hub, which waits on the
pending Supabase connection fix described in SPEC.md.

## First physical test

1. Load any cartridge, open the portal, Connect.
2. Queue one tag that says TEST and print it.
3. Check orientation and margins. Rendering assumes the bitmap's width runs
   across the tape and its height along the feed. If the test label comes
   out rotated or offset, the fix is in `js/render.js` (one place) — tell
   Watson what the label looks like.

## Files

- `index.html` — page, styles, importmap
- `js/app.js` — UI wiring · `js/printer.js` — SDK wrapper + simulator
- `js/render.js` — label bitmaps · `js/queue.js` — queue + agent intake
- `js/expand.js` — sequence grammar (shared with the agent tool)
- `tools/queue-push.mjs` — agent-side job writer
- `vendor/brady-web-sdk/bundle.js` — Brady's official Web SDK bundle,
  vendored from sdk.bradyid.com (the npm package was unpublished in 2024;
  see SPEC.md)
