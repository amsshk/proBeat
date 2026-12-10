/** Small server-rendered pages for proGen Flow's sign-in edge (no scripts). */
import type { FlowExample } from './progen-examples';
import { getProgenFlowConfig } from './flow-config';

/** Only proGen may show Flow, in its /flow frame. */
export const flowFrameAncestors = () => `frame-ancestors ${new URL(getProgenFlowConfig().progenOrigin).origin}`;

const esc = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const STYLE = `
:root{color-scheme:dark}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#1A1A1F;color:#f2f2f5;
font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}main{max-width:34rem;padding:2rem}
.brand{font-weight:700;letter-spacing:-.01em;color:#cfb0ef;margin:0 0 1.5rem}h1{font-size:1.9rem;line-height:1.2;margin:0 0 .8rem}
p{color:#c9c9d1;margin:.6rem 0}.actions{display:flex;gap:.7rem;flex-wrap:wrap;margin-top:1.5rem}
a.button{display:inline-flex;align-items:center;min-height:44px;padding:0 1.2rem;border-radius:999px;font-weight:600;text-decoration:none}
a.primary{background:#cfb0ef;color:#1A1A1F}a.secondary{border:1px solid #ffffff44;color:#f2f2f5}
a:focus-visible{outline:2px solid #fff;outline-offset:3px}
.examples{margin-top:2rem}.examples h2{font-size:.95rem;margin:0 0 .8rem;color:#e9e3ff}
.examples .grid{display:grid;gap:1rem;grid-template-columns:repeat(auto-fill,minmax(14rem,1fr))}
.examples figure{margin:0}.examples .media{position:relative;border-radius:14px;overflow:hidden;background:#000;border:1px solid #ffffff14}
.examples video{display:block;width:100%;max-height:26rem;object-fit:contain}
.examples .tag{position:absolute;top:.6rem;left:.6rem;padding:.15rem .55rem;border-radius:999px;font-size:.7rem;background:#0d0d10c7;color:#e9e3ff;border:1px solid #ffffff24}
.examples figcaption{font-size:.9rem;margin-top:.45rem}.examples figcaption span{display:block;color:#a9a9b3;font-size:.8rem}
main.wide{max-width:52rem}`;

export const EXAMPLES_LABEL = 'Made with proGen Flow';

/** The "Made with proGen Flow" strip (native video controls; no script). */
export function examplesHtml(examples: FlowExample[]): string {
  if (!examples.length) return '';
  const tiles = examples.map((x) => `<figure><div class="media"><video src="${esc(x.video)}"${x.poster ? ` poster="${esc(x.poster)}"` : ''} controls muted playsinline preload="metadata"></video>
<span class="tag">${EXAMPLES_LABEL}</span></div><figcaption>${esc(x.title)}${x.caption ? `<span>${esc(x.caption)}</span>` : ''}</figcaption></figure>`);
  return `<section class="examples" aria-label="${EXAMPLES_LABEL}"><h2>${EXAMPLES_LABEL}</h2><div class="grid">${tiles.join('')}</div></section>`;
}

export function flowPage(status: number, title: string, body: string, mediaOrigin?: string): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><base target="_top"><title>${esc(title)} | proGen Flow</title><style>${STYLE}</style></head>
<body><main${mediaOrigin ? ' class="wide"' : ''}><p class="brand">proGen Flow</p><h1>${esc(title)}</h1>${body}</main></body></html>`;
  return new Response(html, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy': `default-src 'none'; style-src 'unsafe-inline';${mediaOrigin ? ` img-src ${mediaOrigin}; media-src ${mediaOrigin};` : ''} ${flowFrameAncestors()}; base-uri 'self'; form-action 'none'`,
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    },
  });
}

export function upgradePage(progenOrigin: string, planName: string | null, examples: FlowExample[] = []): Response {
  const current = planName ? `You are on <strong>${esc(planName)}</strong>.` : 'You don’t have a plan yet.';
  return flowPage(403, 'Flow is included with Max, Ultra and Ultra+',
    `<p>Plan multi-shot projects on a canvas, generate scenes, and cut them together on a timeline.</p>
<p>${current} Upgrade to Max, Ultra or Ultra+ to open Flow.</p>
<div class="actions"><a class="button primary" href="${esc(progenOrigin)}/account/billing">See plans</a>
<a class="button secondary" href="${esc(progenOrigin)}/home">Back to proGen</a></div>${examplesHtml(examples)}`,
    examples.length ? new URL(progenOrigin).origin : undefined);
}

export function expiredPage(progenOrigin: string): Response {
  return flowPage(403, 'That link has expired',
    `<p>Links into Flow work once and only for two minutes. Open Flow again from proGen.</p>
<div class="actions"><a class="button primary" href="${esc(progenOrigin)}/flow">Open Flow from proGen</a></div>`);
}

export function unavailablePage(progenOrigin: string): Response {
  return flowPage(503, 'Flow can’t reach proGen right now',
    `<p>Nothing was charged. Try again in a moment.</p>
<div class="actions"><a class="button secondary" href="${esc(progenOrigin)}/home">Back to proGen</a></div>`);
}

export function sessionEndedPage(progenOrigin: string): Response {
  return flowPage(401, 'Your Flow session has ended',
    `<p>Open Flow again from proGen to carry on. Your projects are saved.</p>
<div class="actions"><a class="button primary" href="${esc(progenOrigin)}/flow">Open Flow again</a></div>`);
}
