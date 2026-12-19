import { useState } from 'react';
import { Check, X } from 'lucide-react';
import { api } from '../../lib/api';
import { useAction } from '../../lib/queries';
import type { Transaction } from '../../lib/types';
import { money } from '../../lib/format';
import { Button, Field, Modal, Textarea } from '../../ui';

/** Confirm / dispute controls for a payment awaiting the viewer's confirmation. */
export function TxActions({ tx, size = 'sm' }: { tx: Transaction; size?: 'sm' | 'md' }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const inv = [['transactions'], ['agreements'], ['requests']];
  const confirm = useAction(() => api.post(`/transactions/${tx.id}/confirm`), {
    success: tx.type === 'disbursement' ? 'Receipt confirmed — your loan is now active' : 'Repayment confirmed', invalidate: inv,
  });
  const reject = useAction(() => api.post(`/transactions/${tx.id}/reject`, { reason }), {
    success: 'Marked as not received', invalidate: inv, onSuccess: () => { setOpen(false); setReason(''); },
  });
  return (
    <>
      <div className="flex gap-2">
        <Button size={size} icon={<Check className="size-4" />} loading={confirm.isPending} onClick={() => confirm.mutate(undefined)}>Confirm received</Button>
        <Button size={size} variant="ghost" icon={<X className="size-4" />} onClick={() => setOpen(true)}>Not received</Button>
      </div>
      <Modal open={open} onClose={() => setOpen(false)} size="sm" title="Mark payment as not received?"
        description={`${money(tx.amountPaise)} · ref ${tx.externalRef}. ${tx.counterpartyName} will be notified and can record it again.`}
        footer={<>
          <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button variant="danger" disabled={reason.trim().length < 5} loading={reject.isPending} onClick={() => reject.mutate(undefined)}>Mark not received</Button>
        </>}>
        <Field label="What went wrong?" htmlFor="reason" hint="Shared with the payer.">
          <Textarea id="reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. No credit in my account with this UTR after 24 hours." />
        </Field>
      </Modal>
    </>
  );
}
