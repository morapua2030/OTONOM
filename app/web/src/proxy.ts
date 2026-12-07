import { NextResponse, type NextRequest } from 'next/server';
import { contentSecurityPolicy } from './lib/csp.ts';
import { adminPathRequiresSessionCookie, isUnknownLocalePath, legacyRouteRedirect, marketingDecision, publicMarketingOnly } from './lib/deployment.ts';
import { isPrintPath, PRINT_HEADERS } from './lib/print-paths.ts';

function secured(response: NextResponse, policy: string, noindex = false) {
  response.headers.set('Content-Security-Policy', policy);
  if (noindex) response.headers.set('x-robots-tag', 'noindex');
  return response;
}

/**
 * Next 16 request proxy: gives every dynamic response an unpredictable CSP
 * nonce and passes the policy into the renderer so Next/Payload script tags
 * receive the same nonce. Incoming CSP/nonce headers are always overwritten.
 */
export function proxy(request: NextRequest) {
  const nonce = crypto.randomUUID().replaceAll('-', '');
  const policy = contentSecurityPolicy(nonce);

  let noindex = false;
  if (publicMarketingOnly()) {
    const { pathname, search } = request.nextUrl;
    const decision = marketingDecision({ method: request.method, pathname, search, host: request.headers.get('host') });
    if (decision.kind === 'not-found') {
      return secured(new NextResponse('Not Found', { status: 404, headers: { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } }), policy);
    }
    if (decision.kind === 'redirect') {
      const response = NextResponse.redirect(new URL(decision.to), decision.status);
      response.headers.set('cache-control', 'no-store');
      response.headers.set('x-robots-tag', 'noindex');
      return secured(response, policy);
    }
    noindex = decision.noindex;
  }

  // Payload's own "forgot password" page would report a fake success without e-mail: the staff page explains instead.
  if (request.nextUrl.pathname === '/admin/forgot' || request.nextUrl.pathname.startsWith('/admin/forgot/')) {
    const destination = request.nextUrl.clone();
    destination.pathname = '/staff/forgot';
    destination.search = '';
    const response = NextResponse.redirect(destination, 307);
    response.headers.set('cache-control', 'no-store');
    response.headers.set('x-robots-tag', 'noindex');
    return secured(response, policy);
  }

  if (adminPathRequiresSessionCookie(request.nextUrl.pathname, request.cookies.has('payload-token'))) {
    const destination = request.nextUrl.clone();
    destination.pathname = '/staff/login';
    destination.search = '';
    const response = NextResponse.redirect(destination, 307);
    response.headers.set('cache-control', 'private, no-cache, no-store, max-age=0, must-revalidate');
    response.headers.set('x-robots-tag', 'noindex');
    return secured(response, policy);
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('content-security-policy', policy);
  requestHeaders.set('x-nonce', nonce);

  // Legacy routes outside design v3.1 (DR-107): permanent 308 to the nearest page, locale kept, query dropped.
  const legacyTarget = (request.method === 'GET' || request.method === 'HEAD') ? legacyRouteRedirect(request.nextUrl.pathname) : null;
  if (legacyTarget) {
    const destination = request.nextUrl.clone();
    const hashAt = legacyTarget.indexOf('#');
    destination.pathname = hashAt < 0 ? legacyTarget : legacyTarget.slice(0, hashAt);
    destination.search = '';
    destination.hash = hashAt < 0 ? '' : legacyTarget.slice(hashAt);
    return secured(NextResponse.redirect(destination, 308), policy, noindex);
  }

  // An unknown two-letter locale (e.g. /xx, /fr/about) renders the branded Arabic 404 inside the site shell
  // instead of the framework's unbranded page. The status stays 404 (the catch-all route calls notFound()).
  if (isUnknownLocalePath(request.nextUrl.pathname)) {
    const destination = request.nextUrl.clone();
    destination.pathname = `/ar${request.nextUrl.pathname}`;
    return secured(NextResponse.rewrite(destination, { request: { headers: requestHeaders } }), policy, noindex);
  }

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  // R10 (E): the printable price sheets and quotes are staff-only pages with prices: never cached, never indexed
  if (isPrintPath(request.nextUrl.pathname)) for (const [name, value] of Object.entries(PRINT_HEADERS)) response.headers.set(name, value);
  return secured(response, policy, noindex);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
