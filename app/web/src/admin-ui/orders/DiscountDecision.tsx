'use client';
import { useState } from 'react';
import { useAuth, useDocumentInfo, useFormFields, useTranslation } from '@payloadcms/ui';
import { langOf, ORDER_R10, pick } from '../copy.ts';

/**
 * R10 (D4) on one order: while the extra discount waits, the OWNER sees «وافق» / «ارفض» (POST /api/orders/:id/discount,
 * which re-checks the role); everyone else sees «مستني موافقة المالك». Shows the SAVED state of the order.
 */
export function DiscountDecision() {
  const { i18n } = useTranslation();
  const lang = langOf(i18n.language);
  const { id } = useDocumentInfo();
  const { user } = useAuth();
  const status = useFormFields(([fields]) => fields?.discountStatus?.initialValue ?? fields?.discountStatus?.value) as string | undefined;
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const [failed, setFailed] = useState(false);
  if (status !== 'pending' || !id) return null;
  const owner = (user as { role?: string } | null)?.role === 'OWNER';
  if (!owner) {
    return (
      <p className="otn-hint otn-discount-pending" role="status" data-testid="discount-pending">
        {pick(ORDER_R10.pending, lang)}
      </p>
    );
  }
  async function decide(decision: 'approve' | 'reject') {
    setBusy(decision);
    setFailed(false);
    const res = await fetch(`/api/orders/${encodeURIComponent(String(id))}/discount`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ decision }),
    }).catch(() => null);
    if (res?.ok) {
      window.location.reload();
      return;
    }
    setBusy(null);
    setFailed(true);
  }
  return (
    <div className="otn-discount-decision" data-testid="discount-decision">
      <p className="otn-hint" role="status">{pick(ORDER_R10.pendingOwner, lang)}</p>
      <div className="otn-discount-decision__actions">
        <button type="button" className="btn btn--style-primary btn--size-medium" onClick={() => decide('approve')} disabled={!!busy} aria-busy={busy === 'approve'} data-testid="discount-approve">
          {busy === 'approve' ? pick(ORDER_R10.deciding, lang) : pick(ORDER_R10.approve, lang)}
        </button>
        <button type="button" className="btn btn--style-secondary btn--size-medium" onClick={() => decide('reject')} disabled={!!busy} aria-busy={busy === 'reject'} data-testid="discount-reject">
          {busy === 'reject' ? pick(ORDER_R10.deciding, lang) : pick(ORDER_R10.reject, lang)}
        </button>
      </div>
      {failed ? <p className="otn-discount-decision__error" role="alert">{pick(ORDER_R10.decideFailed, lang)}</p> : null}
    </div>
  );
}
