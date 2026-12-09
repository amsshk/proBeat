# proGen Flow (fork of BeatDesign)

proGen Flow is this workspace hosted for proGen customers on the Ultra and
Ultra+ plans. It's a modified version of BeatDesign under Apache-2.0: see
[NOTICE](../NOTICE). With `PROGEN_FLOW` unset, the app still runs as upstream's
single-user local workspace with BeatAPI.

Status: **isolated preview only. Not deployed.**

## How it fits together

```
browser ── proGen (/flow) ── Ultra / Ultra+? ──no──> upgrade prompt (Flow stays in the nav)
                │ yes: one-time ticket (2 min), POST
                ▼
        Flow  /progen/enter ── redeems ticket with proGen ──> __Host-progen_flow cookie (12 h)
                │ every request: cookie + plan re-checked with proGen (30 s cache)
                ▼
        Studio / Canvas / Editor / Assets, run as that customer
        (own folder: $BEATDESIGN_DATA_DIR/users/<proGen user id>/, own SQLite file)
                │ Generate
                ▼
        proGen /api/flow/{quote,generate,status,result}   (server to server, bearer key)
        same Director, price, hold and charge as proGen Studio
```

- **Sign-in.** proGen's `/flow` page issues a signed, single-use ticket. Flow
  redeems it server-to-server and sets its own host-only cookie. Flow never sees
  a proGen password or proGen session cookie.
- **Plan gate.** Enforced in three places: proGen's `/flow` page, Flow's gate on
  every request, and proGen's `/api/flow/generate`, which refuses below Ultra.
- **Data.** Each customer has their own data folder and SQLite database. With
  no customer in the request context, data access fails rather than falling
  back to a shared folder.
- **Generation.** The only provider is `progen`, with two models: *proGen Image*
  and *proGen Video* (5–15 s; 480p/720p/1080p shown as quality; 16:9, 9:16,
  1:1). proGen's Director picks the underlying model from the plan, so customers
  never see a model or provider name. Flow quotes first and passes the quote as
  `max_token_spend`, so proGen refuses if the price changed.
- **Hidden in hosted mode:** the BeatAPI key/storage dialog, the GitHub link,
  and AI redo (BeatAPI video-to-video only).

## Configuration

Flow (Node):

| Variable | Meaning |
|---|---|
| `PROGEN_FLOW=1` | hosted mode (server) |
| `VITE_PROGEN_FLOW=1` | hosted mode (browser bundle; set at build time) |
| `PROGEN_FLOW_PUBLIC_ORIGIN` | Flow's https origin |
| `PROGEN_PUBLIC_ORIGIN` | proGen's https origin (links, redirects) |
| `PROGEN_API_ORIGIN` | where Flow's server reaches proGen |
| `PROGEN_FLOW_SERVICE_KEY` | shared with proGen, 32+ chars |
| `PROGEN_FLOW_COOKIE_KEY` | Flow's cookie signing key, 32+ chars |
| `PROGEN_FLOW_MEDIA_HOSTS` | hosts of proGen's signed result URLs |
| `PROGEN_FLOW_MOCK_MEDIA=1` | preview: placeholder media instead of results |
| `BEATDESIGN_DATA_DIR` | root of `template/` and `users/` |

proGen (engine-preview, `progen_flow_bridge.py`): `PROGEN_FLOW_URL`,
`PROGEN_FLOW_SERVICE_KEY`. The bridge only turns on with `GENERATION_MODE=fake`.

## Preview build

`progen/preview/` has the Dockerfile, entrypoint and Caddyfile used for the
isolated preview. Build the app with `VITE_PROGEN_FLOW=1 pnpm build`, create the
schema template with `BEATDESIGN_DATA_DIR=<dir> pnpm db:push`, then copy
`.output` and `<dir>/local.db` (as `template.db`) next to the Dockerfile.

## Not done yet

- Reference images and videos (image-to-video) need an upload path into proGen;
  the proGen models are prompt-only for now.
- Flow doesn't show the credit quote before Generate; the price is only checked
  server-side. proGen Studio shows it first.
- MCP and agent access are not exposed in hosted mode.
- Going live needs proGen's real generation mode. Today the bridge refuses to
  start outside fake mode.
