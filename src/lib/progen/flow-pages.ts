/** Small server-rendered pages for proGen Flow's sign-in edge (no scripts). */
const esc = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const STYLE = `
:root{color-scheme:dark}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#1A1A1F;color:#f2f2f5;
font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}main{max-width:34rem;padding:2rem}
.brand{font-weight:700;letter-spacing:-.01em;color:#cfb0ef;margin:0 0 1.5rem}h1{font-size:1.9rem;line-height:1.2;margin:0 0 .8rem}
p{color:#c9c9d1;margin:.6rem 0}.actions{display:flex;gap:.7rem;flex-wrap:wrap;margin-top:1.5rem}
a.button{display:inline-flex;align-items:center;min-height:44px;padding:0 1.2rem;border-radius:999px;font-weight:600;text-decoration:none}
a.primary{background:#cfb0ef;color:#1A1A1F}a.secondary{border:1px solid #ffffff44;color:#f2f2f5}
a:focus-visible{outline:2px solid #fff;outline-offset:3px}`;

export function flowPage(status: number, title: string, body: string): Response {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${esc(title)} | proGen Flow</title><style>${STYLE}</style></head>
<body><main><p class="brand">proGen Flow</p><h1>${esc(title)}</h1>${body}</main></body></html>`;
  return new Response(html, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    },
  });
}

export function upgradePage(progenOrigin: string, planName: string | null): Response {
  const current = planName ? `You are on <strong>${esc(planName)}</strong>.` : 'You don’t have a plan yet.';
  return flowPage(403, 'Flow is included with Max, Ultra and Ultra+',
    `<p>Plan multi-shot projects on a canvas, generate scenes, and cut them together on a timeline.</p>
<p>${current} Upgrade to Max, Ultra or Ultra+ to open Flow.</p>
<div class="actions"><a class="button primary" href="${esc(progenOrigin)}/account/billing">See plans</a>
<a class="button secondary" href="${esc(progenOrigin)}/home">Back to proGen</a></div>`);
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
