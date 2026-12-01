import { publicProjects } from '@/lib/portfolio-public.ts';
import { SITE_URL } from '@/lib/server.ts';
import { projectsIndexed, PUBLIC_STATIC_PATHS } from '@/lib/public-routes.ts';
import { loadSiteContent } from '@/lib/site-content.ts';

export const dynamic = 'force-dynamic';

/** Built from PUBLISHED content only, with reciprocal hreflang alternates. */
export async function GET() {
  const casePaths = (await publicProjects('ar')).map((project) => `/projects/${project.slug}`);
  // the privacy page is listed only once the OWNER approved its text in the admin
  const privacy = (await loadSiteContent()).privacy.approved ? ['/legal/privacy'] : [];
  // R9 (A4): /projects is listed only once a case study is published (it is noindex until then)
  const projects = projectsIndexed(casePaths.length) ? ['/projects'] : [];
  const paths = [...PUBLIC_STATIC_PATHS, ...privacy, ...projects, ...casePaths];
  const url = (l: string, p: string) => `${SITE_URL}/${l}${p}`;
  const body = paths
    .map((p) => `<url><loc>${url('ar', p)}</loc><xhtml:link rel="alternate" hreflang="ar" href="${url('ar', p)}"/><xhtml:link rel="alternate" hreflang="en" href="${url('en', p)}"/><xhtml:link rel="alternate" hreflang="x-default" href="${url('ar', p)}"/></url>`)
    .join('');
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">${body}</urlset>`, {
    headers: { 'content-type': 'application/xml', 'cache-control': 'no-store' },
  });
}
