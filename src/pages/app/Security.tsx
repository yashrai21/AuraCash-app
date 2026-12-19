import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Laptop, LogOut, Smartphone } from 'lucide-react';
import { api } from '../../lib/api';
import { useAction } from '../../lib/queries';
import { dateTime, relative } from '../../lib/format';
import { Badge, Button, Card, CardHeader, ErrorState, PageHeader, PageSkeleton } from '../../ui';

interface Session { id: string; ip: string | null; userAgent: string | null; createdAt: string; lastSeenAt: string; current: boolean }

function describe(ua: string | null) {
  if (!ua) return { name: 'Unknown device', mobile: false };
  const mobile = /Mobile|Android|iPhone/i.test(ua);
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) && !/iPhone|iPad/.test(ua) ? 'macOS' : /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Linux/.test(ua) ? 'Linux' : '';
  return { name: `${browser}${os ? ` on ${os}` : ''}`, mobile };
}

export default function Security() {
  const q = useQuery({ queryKey: ['sessions'], queryFn: async () => (await api.get<{ sessions: Session[] }>('/auth/sessions')).sessions });
  const qc = useQueryClient();
  const navigate = useNavigate();
  const revoke = useAction((id: string) => api.del(`/auth/sessions/${id}`), { success: 'Device signed out', invalidate: [['sessions']] });
  const all = useAction(() => api.post('/auth/logout-all'), { success: 'Signed out everywhere', onSuccess: () => { qc.clear(); navigate('/login', { replace: true }); } });
  if (q.isLoading) return <PageSkeleton />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return (
    <>
      <PageHeader title="Security" description="Devices currently signed in to your account."
        actions={<Button variant="danger" icon={<LogOut className="size-4" />} loading={all.isPending} onClick={() => all.mutate(undefined)}>Sign out everywhere</Button>} />
      <Card className="max-w-3xl">
        <CardHeader title="Active sessions" description="Sessions expire automatically after inactivity. If you don’t recognise a device, sign it out and review your contact details." />
        <ul className="divide-y divide-ink-100 border-t border-ink-100">
          {q.data!.map((s) => {
            const d = describe(s.userAgent);
            return (
              <li key={s.id} className="flex items-center gap-4 px-5 py-4 sm:px-6">
                <span className="flex size-10 items-center justify-center rounded-xl bg-ink-50 text-ink-500 ring-1 ring-ink-200">{d.mobile ? <Smartphone className="size-[18px]" /> : <Laptop className="size-[18px]" />}</span>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-sm font-medium text-ink-900">{d.name}{s.current && <Badge tone="success">This device</Badge>}</p>
                  <p className="text-xs text-ink-500">{s.ip ?? 'Unknown IP'} · active {relative(s.lastSeenAt)} · signed in {dateTime(s.createdAt)}</p>
                </div>
                {!s.current && <Button size="sm" variant="ghost" loading={revoke.isPending && revoke.variables === s.id} onClick={() => revoke.mutate(s.id)}>Sign out</Button>}
              </li>
            );
          })}
        </ul>
      </Card>
    </>
  );
}
