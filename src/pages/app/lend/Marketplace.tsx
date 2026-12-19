import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, MapPin, SlidersHorizontal, Store, X } from 'lucide-react';
import { useConfig, useMarketplace, usePurposeLabel } from '../../../lib/queries';
import { daysUntil, money, months, percent } from '../../../lib/format';
import { occupationLabel } from '../../../lib/labels';
import { Button, Card, EmptyState, ErrorState, Input, PageHeader, Select, Skeleton } from '../../../ui';
import { LenderGate } from './LenderGate';
import { OfferBadge } from '../shared';

const initial = { minAmount: '', maxAmount: '', tenure: '', purpose: '', sort: 'newest' };

export default function Marketplace() {
  return (
    <>
      <PageHeader eyebrow="Lend" title="Marketplace" description="Reviewed requests from KYC-verified borrowers. Make an offer at the rate you choose." />
      <LenderGate><MarketplaceBody /></LenderGate>
    </>
  );
}

function MarketplaceBody() {
  const policy = useConfig().data?.policy;
  const purpose = usePurposeLabel();
  const [filters, setFilters] = useState(initial);
  const [page, setPage] = useState(1);
  const { data, isLoading, isFetching, error, refetch } = useMarketplace({ ...filters, page: String(page) });
  const set = (k: keyof typeof initial, v: string) => { setFilters((f) => ({ ...f, [k]: v })); setPage(1); };
  const dirty = JSON.stringify(filters) !== JSON.stringify(initial);

  return (
    <>
      <Card className="mb-5 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1.2fr_1fr_auto] lg:items-end">
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-500" htmlFor="min">Min amount</label>
            <Input id="min" inputMode="numeric" prefix="₹" placeholder={String(policy?.minAmount ?? '')} value={filters.minAmount} onChange={(e) => set('minAmount', e.target.value.replace(/\D/g, ''))} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-500" htmlFor="max">Max amount</label>
            <Input id="max" inputMode="numeric" prefix="₹" placeholder={String(policy?.maxAmount ?? '')} value={filters.maxAmount} onChange={(e) => set('maxAmount', e.target.value.replace(/\D/g, ''))} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-500" htmlFor="tenure">Repayment period</label>
            <Select id="tenure" value={filters.tenure} onChange={(e) => set('tenure', e.target.value)}>
              <option value="">Any period</option>
              {policy?.tenureOptions.map((t) => <option key={t} value={t}>{months(t)}</option>)}
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-500" htmlFor="purpose">Purpose</label>
            <Select id="purpose" value={filters.purpose} onChange={(e) => set('purpose', e.target.value)}>
              <option value="">Any purpose</option>
              {policy?.purposes.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-ink-500" htmlFor="sort">Sort by</label>
            <Select id="sort" value={filters.sort} onChange={(e) => set('sort', e.target.value)}>
              <option value="newest">Newest</option>
              <option value="ending_soon">Ending soon</option>
              <option value="amount_desc">Amount: high to low</option>
              <option value="amount_asc">Amount: low to high</option>
            </Select>
          </div>
          <Button variant="ghost" disabled={!dirty} onClick={() => { setFilters(initial); setPage(1); }} icon={<X className="size-4" />}>Reset</Button>
        </div>
      </Card>

      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-52 rounded-2xl" />)}</div>
      ) : error ? (
        <Card><ErrorState error={error} onRetry={() => refetch()} /></Card>
      ) : data!.listings.length === 0 ? (
        <Card>
          <EmptyState icon={dirty ? <SlidersHorizontal /> : <Store />} title={dirty ? 'No requests match these filters' : 'No open requests right now'}
            description={dirty ? 'Try widening the amount range or choosing a different period.' : 'New requests appear here as soon as our team approves them.'} />
        </Card>
      ) : (
        <>
          <div className={`grid gap-4 md:grid-cols-2 transition-opacity ${isFetching ? 'opacity-60' : ''}`}>
            {data!.listings.map((l) => {
              const left = l.listedUntil ? daysUntil(l.listedUntil) : null;
              return (
                <Link key={l.id} to={`/app/lend/marketplace/${l.id}`} className="group rounded-2xl border border-ink-200/80 bg-surface p-5 shadow-card transition-all hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-pop">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-display text-2xl font-semibold text-ink-900 tnum">{money(l.amountPaise)}</p>
                      <p className="mt-0.5 text-sm text-ink-500">{purpose(l.purpose)} · {months(l.tenureMonths)}</p>
                    </div>
                    {l.myOffer ? <OfferBadge status={l.myOffer.status} /> : left != null && left <= 3 ? <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200">{left <= 0 ? 'Closing today' : `${left}d left`}</span> : null}
                  </div>
                  {l.purposeDetails && <p className="mt-3 line-clamp-2 text-sm text-ink-600">{l.purposeDetails}</p>}
                  <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-ink-100 pt-4 text-xs text-ink-500">
                    <span className="flex items-center gap-1 font-medium text-ink-700"><BadgeCheck className="size-3.5 text-emerald-600" />{l.borrower.name}</span>
                    <span className="flex items-center gap-1"><MapPin className="size-3.5" />{l.borrower.city}</span>
                    <span>{occupationLabel[l.borrower.occupation] ?? l.borrower.occupation}</span>
                    {l.borrower.loansRepaid > 0 && <span className="text-emerald-700">{l.borrower.loansRepaid} repaid</span>}
                  </div>
                  <div className="mt-3 flex items-center justify-between text-xs">
                    <span className="text-ink-500">{l.maxInterestRate != null ? `Accepts up to ${percent(l.maxInterestRate)}` : 'Any rate within cap'}</span>
                    <span className="text-ink-500">{l.pendingOfferCount} offer{l.pendingOfferCount === 1 ? '' : 's'}</span>
                  </div>
                </Link>
              );
            })}
          </div>
          {(page > 1 || data!.hasMore) && (
            <div className="mt-6 flex justify-center gap-2">
              <Button variant="secondary" size="sm" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
              <Button variant="secondary" size="sm" disabled={!data!.hasMore} onClick={() => setPage((p) => p + 1)}>Next</Button>
            </div>
          )}
        </>
      )}
    </>
  );
}
