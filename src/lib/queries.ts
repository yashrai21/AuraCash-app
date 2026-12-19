import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { api, ApiError } from './api';
import type {
  AgreementSummary, BorrowerOffer, CashExchange, CashPoint, CashRequest, OpenCashRequest, Installment, LenderOffer, Listing, Me, Notification, Agreement, PublicConfig, Transaction,
} from './types';
import { useToast } from '../ui/toast';

export const useConfig = () =>
  useQuery({ queryKey: ['config'], queryFn: () => api.get<PublicConfig>('/config'), staleTime: 5 * 60_000 });

export function usePurposeLabel() {
  const { data } = useConfig();
  return (value: string) => data?.policy.purposes.find((p) => p.value === value)?.label ?? value;
}

export const useMe = () =>
  useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return (await api.get<{ user: Me }>('/me')).user;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 30_000,
    // Pick up admin decisions (KYC verified, admin granted) without a manual reload.
    refetchOnWindowFocus: true,
    refetchInterval: (q) => (q.state.data?.kycStatus === 'pending' ? 20_000 : false),
  });

export const useBorrowerDashboard = () =>
  useQuery({ queryKey: ['dashboard', 'borrower'], queryFn: () => api.get<any>('/dashboard/borrower') });
export const useLenderDashboard = () =>
  useQuery({ queryKey: ['dashboard', 'lender'], queryFn: () => api.get<any>('/dashboard/lender') });

export const useCashDashboard = () =>
  useQuery({ queryKey: ['dashboard', 'cash'], queryFn: () => api.get<any>('/dashboard/cash') });

export const useMyCashPoint = () =>
  useQuery({ queryKey: ['cash', 'my-point'], queryFn: async () => (await api.get<{ point: CashPoint | null }>('/cash/my-point')).point });

export const useCashPoints = (params: Record<string, string>, enabled = true) => {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '')).toString();
  return useQuery({
    queryKey: ['cash', 'points', qs],
    queryFn: async () => (await api.get<{ points: CashPoint[] }>(`/cash/points?${qs}`)).points,
    placeholderData: (prev) => prev,
    enabled,
  });
};

export const useOpenCashRequests = (enabled = true) =>
  useQuery({
    queryKey: ['cash', 'open-requests'],
    queryFn: () => api.get<{ requests: OpenCashRequest[]; reason: 'not_giver' | 'no_point' | 'paused' | null }>('/cash/open-requests'),
    enabled,
    refetchInterval: 30_000,
  });

export const useCashExchanges = (role: 'customer' | 'giver') =>
  useQuery({
    queryKey: ['cash', 'exchanges', role],
    queryFn: async () => (await api.get<{ exchanges: CashExchange[] }>(`/cash/exchanges?role=${role}`)).exchanges,
  });

export const useCashExchange = (id: string) =>
  useQuery({
    queryKey: ['cash', 'exchanges', 'item', id],
    queryFn: async () => (await api.get<{ exchange: CashExchange }>(`/cash/exchanges/${id}`)).exchange,
    enabled: !!id,
    // Both people are usually standing together; keep the other side's confirmations fresh.
    refetchInterval: (q) => (['requested', 'accepted'].includes(q.state.data?.status ?? '') ? 10_000 : false),
  });

export const useMyRequests = () =>
  useQuery({ queryKey: ['requests'], queryFn: async () => (await api.get<{ requests: CashRequest[] }>('/requests')).requests });

export const useRequest = (id: string) =>
  useQuery({
    queryKey: ['requests', id],
    queryFn: () => api.get<{ request: CashRequest; offers: BorrowerOffer[]; agreement: Agreement | null }>(`/requests/${id}`),
    enabled: !!id,
  });

export const useMarketplace = (params: Record<string, string>) => {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '')).toString();
  return useQuery({
    queryKey: ['marketplace', qs],
    queryFn: () => api.get<{ listings: Listing[]; hasMore: boolean; page: number }>(`/lender/marketplace?${qs}`),
    placeholderData: (prev) => prev,
  });
};

export const useListing = (id: string) =>
  useQuery({ queryKey: ['marketplace', 'item', id], queryFn: async () => (await api.get<{ listing: Listing }>(`/lender/marketplace/${id}`)).listing });

export const useMyOffers = () =>
  useQuery({ queryKey: ['offers'], queryFn: async () => (await api.get<{ offers: LenderOffer[] }>('/lender/offers')).offers });

export const useAgreements = (role?: 'borrower' | 'lender') =>
  useQuery({
    queryKey: ['agreements', role ?? 'all'],
    queryFn: async () => (await api.get<{ agreements: AgreementSummary[] }>(`/agreements${role ? `?role=${role}` : ''}`)).agreements,
  });

export interface AgreementDetail {
  agreement: Agreement;
  role: 'borrower' | 'lender';
  request: CashRequest;
  counterparty: { name: string; phone: string | null; email: string | null; payoutAccount: { holder: string; accountNumber: string; ifsc: string } | null };
  installments: Installment[];
  projectedSchedule: { seq: number; principalPaise: number; interestPaise: number; amountPaise: number }[] | null;
  transactions: Transaction[];
}
export const useAgreement = (id: string) =>
  useQuery({ queryKey: ['agreements', 'item', id], queryFn: () => api.get<AgreementDetail>(`/agreements/${id}`) });

export const useTransactions = (role?: string) =>
  useQuery({
    queryKey: ['transactions', role ?? 'all'],
    queryFn: async () => (await api.get<{ transactions: Transaction[] }>(`/transactions${role ? `?role=${role}` : ''}`)).transactions,
  });

export const useNotifications = () =>
  useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.get<{ notifications: Notification[]; unreadCount: number }>('/notifications'),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

/**
 * A mutation that shows a toast on success/failure and refreshes the data it touches.
 * Field-level validation errors are left to the form via `error.fields`.
 */
export function useAction<TVars, TResult = unknown>(
  fn: (vars: TVars) => Promise<TResult>,
  opts: { success?: string | ((r: TResult) => string); invalidate?: QueryKey[]; onSuccess?: (r: TResult) => void; silentFieldErrors?: boolean } = {},
) {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: fn,
    onSuccess: async (r) => {
      if (opts.success) toast('success', typeof opts.success === 'function' ? opts.success(r) : opts.success);
      await Promise.all(
        [...(opts.invalidate ?? []), ['dashboard'], ['notifications']].map((k) => qc.invalidateQueries({ queryKey: k })),
      );
      opts.onSuccess?.(r);
    },
    onError: (e) => {
      if (opts.silentFieldErrors && e instanceof ApiError && Object.keys(e.fields).length) return;
      toast('error', e instanceof Error ? e.message : 'Something went wrong.');
    },
  });
}
