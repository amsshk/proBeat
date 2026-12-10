# proGen Flow (fork of BeatDesign)

proGen Flow is this workspace hosted for proGen customers on the Max, Ultra
and Ultra+ plans. It's a modified version of BeatDesign under Apache-2.0: see
[NOTICE](../NOTICE). With `PROGEN_FLOW` unset, the app still runs as upstream's
single-user local workspace with BeatAPI.

Status: **live since 2026-12-10** at https://flow.ezdevsoft.net (entry: gen.ezdevsoft.net/flow), image `progen-flow:3ac0971` built with `VITE_PROGEN_DUB=0` (Dub hidden until the dubbing key is on the live worker). Release: proGen-Design-Handover/release-20261210-flow.

## How it fits together

```
browser ── proGen (/flow) ── Max / Ultra / Ultra+? ──no──> upgrade prompt (Flow stays in the nav)
                │ yes: one-time ticket (2 min), POST
                ▼
        Flow  /progen/enter ── redeems ticket with proGen ──> __Host-progen_flow cookie (12 h)
                │ every request: cookie + plan re-checked with proGen (30 s cache)
                ▼
        Studio / Canvas / Editor / Assets, run as that customer
        (own folder: $BEATDESIGN_DATA_DIR/users/<proGen user id>/, own SQLite file)
                │ Generate
                ▼
        proGen /api/flow/{quote,generate,status,result,reference,reference-video,dub,dub/quote}
        (server to server, bearer key)
        same Director, price, hold and charge as proGen Studio
```

- **Sign-in.** proGen's `/flow` page issues a signed, single-use ticket. Flow
  redeems it server-to-server and sets its own host-only cookie. Flow never sees
  a proGen password or proGen session cookie.
- **Plan gate.** Enforced in three places: proGen's `/flow` page, Flow's gate on
  every request, and proGen's `/api/flow/generate`, which refuses below Max.
- **Data.** Each customer has their own data folder and SQLite database. With
  no customer in the request context, data access fails rather than falling
  back to a shared folder.
- **Generation.** The only provider is `progen`, with three models: *proGen Image*,
  *proGen Video* and *proGen Dub* (below). proGen Video (5, 8, 10, 15, 30, 45 or 60 s; 480p/720p/1080p shown as
  quality; 16:9, 9:16, 1:1). proGen's Director picks the underlying model from
  the plan, so customers never see a model or provider name.
- **Price before Generate.** Studio and Canvas show proGen's price next to
  Generate (`/progen/quote`, asked from proGen every time; Flow never computes a
  price). The price shown goes with the request as `progenMaxCredits`; the
  precheck re-quotes and refuses (409) if the price went up, the same rule as
  proGen Studio, and the adapter passes it to proGen as `max_token_spend`.
- **Video from an image.** proGen Video takes one image as its first frame.
  Studio's image button uploads it into the project; on Generate, Flow sends it
  to proGen's private reference store (`/api/flow/reference`, JPEG/PNG; other
  image types are converted to PNG first). proGen Image is prompt-only.
- **30–60 s videos.** Chained 15 s clips: each clip starts from the previous
  clip's last frame, Flow stitches them with ffmpeg, and the price is the sum
  of the clips' prices. The chain's state travels in the generation's task id;
  each clip start is also recorded on disk and uses a fixed request token, so a
  repeated poll can never start (or charge) a clip twice. If a clip fails, that
  clip's credits are returned; earlier clips stay charged.
- **Hidden in hosted mode:** the BeatAPI key/storage dialog, the GitHub link,
  and AI redo (BeatAPI video-to-video only).
- **Dubbing (proGen Dub).** A third model: the customer's own video (8–50 s;
  MP4, other video types are converted to MP4) dubbed into one of 15 languages.
  No prompt. Flow uploads the video to proGen's private store
  (`/api/flow/reference-video`), and proGen dubs it (`/api/flow/dub`). The
  price shown before Generate is for the longest video ("Up to 990 credits"). The
  customer is charged for the video's actual length (`/api/flow/dub/quote`) and
  never more than the price shown. Customers never see the provider's name.
  Code: `src/lib/progen/progen-dub.ts` and the dub branch of
  `src/core/adapters/progen-adapter.ts`.
- **Look.** Hosted Flow sets `data-progen-flow` on `<html>`, and
  `src/styles/progen-flow-theme.css` applies the proGen theme:
  - deep purple-black with a purple glow behind the canvas;
  - glass node cards with a purple edge glow;
  - light-purple connections with glowing end dots;
  - a purple playhead, rounded tracks and a soft purple waveform on audio clips;
  - buttons in the same gradient as proGen's plan buttons.

  On phones there is no backdrop blur and no hover motion, and reduced motion
  turns animation off. The local open-source build keeps its own look.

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
| `VITE_PROGEN_DUB=0` | build time: hide proGen Dub (no dubbing key on the deployment) |

proGen (engine-preview, `progen_flow_bridge.py`): `PROGEN_FLOW_URL`,
`PROGEN_FLOW_SERVICE_KEY`, from the environment or, on the live API (which can't
gain environment variables), the owner-only file `/owner-auth/progen-flow.env`.
The bridge runs with `GENERATION_MODE=fake` (placeholder renders); with real
generation it stays off unless the owner sets `PROGEN_FLOW_REAL=1`. In the
preview, Flow's `PROGEN_FLOW_MOCK_MEDIA=1` also replaces results with labelled
placeholders.

## Preview build

`progen/preview/` has the Dockerfile, entrypoint and Caddyfile used for the
isolated preview. Build the app with `VITE_PROGEN_FLOW=1 pnpm build`, create the
schema template with `BEATDESIGN_DATA_DIR=<dir> pnpm db:push`, then copy
`.output` and `<dir>/local.db` (as `template.db`) next to the Dockerfile.

## Going live (done 2026-12-10 with release-20261210-flow/cutover.sh --confirm)

Preconditions: the email sign-up release (`release-20261209-signup`) is live, so
proGen already has the inert bridge; a Flow hostname (for example
`flow.ezdevsoft.net`) is added to the existing Cloudflare tunnel; the owner
decides whether Flow opens while proGen generation is still simulated (then
customers get placeholder renders, charged 0) or waits for real generation.

1. Build: in the capped tools container, `VITE_PROGEN_FLOW=1 pnpm build` at the
   released commit, `pnpm db:push` into a fresh folder for `template.db`, then
   `docker build -t progen-flow:<commit> progen/preview` (same Dockerfile).
2. Keys (owner-only files, mode 600, generated inside a container, never printed):
   `/root/progen-password-store/progen-flow.env` for proGen (`PROGEN_FLOW_URL`,
   `PROGEN_FLOW_SERVICE_KEY`) and a Flow env file with the same service key plus
   `PROGEN_FLOW_COOKIE_KEY`.
3. proGen: install the current `progen_flow_bridge.py` (+ `progen_settings.py`
   if the Stripe release isn't live yet) into `full-site`, back up the replaced
   file, `docker restart` the API (no recreate). Check `/flow`: Max/Ultra/Ultra+ get
   the Open button, other plans the upgrade prompt.
4. Flow: `docker run -d --name progen-flow-live --network progen-robotron-test_default
   --memory 700m --memory-swap 1400m -v progen-flow-data:/data --env-file <flow env>
   -e PROGEN_FLOW_PUBLIC_ORIGIN=https://flow.ezdevsoft.net
   -e PROGEN_PUBLIC_ORIGIN=https://gen.ezdevsoft.net
   -e PROGEN_API_ORIGIN=https://gen.ezdevsoft.net progen-flow:<commit>`
   (no `PROGEN_FLOW_MOCK_MEDIA` on live; with simulated generation the bridge
   marks results `simulated` and Flow shows placeholders by itself). For real
   results, set `PROGEN_FLOW_MEDIA_HOSTS` to the R2 host of proGen's signed links.
5. Tunnel: route `flow.ezdevsoft.net` to `http://progen-flow-live:3020`.
6. Smoke test with a real Max or Ultra account and a Pro account: entry ticket,
   upgrade prompt, a 5 s video, a video from an image, a 30 s chain, header
   credits, sign-out.

Rollback: remove the tunnel route and `docker rm -f progen-flow-live` (customer
data stays in the `progen-flow-data` volume); remove
`/root/progen-password-store/progen-flow.env` and restart the API, which turns the
bridge off and brings back proGen's old `/flow` page. Nothing in proGen's
database changes, so no database step is needed.

## Not done yet

- MCP and agent access are not exposed in hosted mode.
- Canvas shows the price and allows one first-frame image for proGen Video, but
  video-from-image was browser-tested in Studio only, not from a Canvas image.
- A failed clip in the middle of a chain keeps the earlier clips' charge (the
  customer sees which clip failed); there's no partial-result download.
