import { headers } from 'next/headers';
import { jsonLdText } from '@/lib/seo.ts';

/**
 * Structured data block (R9). A JSON-LD script is a data block, not executed, so script-src does not apply to it;
 * it still carries this request's CSP nonce (x-nonce, set by proxy.ts) so every <script> on the page has the same
 * nonce and no browser reports a CSP violation. The body is escaped by jsonLdText (no "<").
 */
export async function JsonLd({ data }: { data: Record<string, unknown> }) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: jsonLdText(data) }} />;
}
