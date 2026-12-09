import handler from '@tanstack/react-start/server-entry';
import { isTrustedWorkspaceHost } from './lib/trusted-workspace-host';

import { getWwwRedirectLocation } from './lib/canonical-url';
import { normalizeProjectAssetMediaRequest } from './lib/project-asset-media-request';
import { paraglideMiddleware } from './paraglide/server.js';
import { getProgenFlowConfig, isProgenFlow } from './lib/progen/flow-config';
import { gateFlowRequest } from './lib/progen/flow-gate';
import { runAsFlowUser } from './lib/progen/flow-user';

/**
 * Hosted proGen Flow sits behind a TLS proxy that is its only entry point, so the
 * request is re-addressed to the public origin: same-origin checks then compare
 * like with like, and the Host header cannot pick another authority.
 */
function toPublicOrigin(req: Request): Request {
  const { publicOrigin } = getProgenFlowConfig();
  const url = new URL(req.url);
  const headers = new Headers(req.headers);
  headers.set('host', new URL(publicOrigin).host);
  return new Request(`${publicOrigin}${url.pathname}${url.search}`, {
    method: req.method,
    headers,
    body: req.method === 'GET' || req.method === 'HEAD' ? undefined : req.body,
    signal: req.signal,
    // @ts-expect-error Node's fetch needs duplex for streamed request bodies.
    duplex: 'half',
  });
}

const serveWorkspace = (req: Request) => {
  const routedRequest = normalizeProjectAssetMediaRequest(req);
  return paraglideMiddleware(routedRequest, () => handler.fetch(routedRequest));
};

// Custom server entry — wraps every request in Paraglide's middleware so
// getLocale() resolves per-request (AsyncLocalStorage) during SSR.
export default {
  async fetch(incoming: Request): Promise<Response> {
    if (isProgenFlow()) {
      const req = toPublicOrigin(incoming);
      const gate = await gateFlowRequest(req);
      if ('response' in gate) return gate.response;
      return runAsFlowUser({ userId: gate.userId }, () => serveWorkspace(req));
    }
    const req = incoming;
    if (!isTrustedWorkspaceHost(req)) return new Response('Untrusted workspace host.', {status:403});
    const redirectLocation = getWwwRedirectLocation(req.url);
    if (redirectLocation) {
      return new Response(null, {
        status: 301,
        headers: {
          Location: redirectLocation,
        },
      });
    }

    return serveWorkspace(req);
  },
};
