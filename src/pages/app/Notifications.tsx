import { useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { Bell, CheckCheck } from 'lucide-react';
import { api } from '../../lib/api';
import { useAction, useNotifications } from '../../lib/queries';
import { relative } from '../../lib/format';
import { Button, Card, EmptyState, ErrorState, PageHeader, PageSkeleton } from '../../ui';

export default function Notifications() {
  const { data, isLoading, error, refetch } = useNotifications();
  const navigate = useNavigate();
  const readAll = useAction(() => api.post('/notifications/read-all'), { invalidate: [['notifications']] });
  const open = async (id: string, link: string | null, read: boolean) => {
    if (!read) api.post(`/notifications/${id}/read`).then(() => refetch());
    if (link) navigate(link);
  };
  if (isLoading) return <PageSkeleton />;
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  return (
    <>
      <PageHeader title="Notifications" description="Updates on your requests, offers, payments and account."
        actions={data!.unreadCount > 0 && <Button variant="secondary" size="sm" icon={<CheckCheck className="size-4" />} loading={readAll.isPending} onClick={() => readAll.mutate(undefined)}>Mark all as read</Button>} />
      <Card>
        {data!.notifications.length === 0 ? (
          <EmptyState icon={<Bell />} title="You’re all caught up" description="We’ll let you know when something needs your attention." />
        ) : (
          <ul className="divide-y divide-ink-100">
            {data!.notifications.map((n) => (
              <li key={n.id}>
                <button onClick={() => open(n.id, n.link, n.read)} className={clsx('flex w-full gap-4 px-5 py-4 text-left hover:bg-ink-25 sm:px-6', !n.read && 'bg-brand-50/30')}>
                  <span className={clsx('mt-1.5 size-2 shrink-0 rounded-full', n.read ? 'bg-transparent' : 'bg-brand-600')} aria-label={n.read ? undefined : 'Unread'} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className={clsx('text-sm', n.read ? 'text-ink-700' : 'font-semibold text-ink-900')}>{n.title}</span>
                      <span className="shrink-0 text-xs text-ink-400">{relative(n.createdAt)}</span>
                    </span>
                    <span className="mt-0.5 block text-sm text-ink-500">{n.body}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
