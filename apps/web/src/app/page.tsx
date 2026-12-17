'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { RefreshCw } from 'lucide-react';
import type { AppDispatch, RootState } from '@/store';
import { fetchSystemHealth } from '@/store/slices/systemSlice';
import { cn } from '@/lib/utils';

export default function HomePage() {
  const dispatch = useDispatch<AppDispatch>();
  const { health, status, error } = useSelector((state: RootState) => state.system);

  useEffect(() => {
    void dispatch(fetchSystemHealth());
  }, [dispatch]);

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-6 py-12">
      <div className="rounded-lg border border-border bg-card p-8 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Phase 2 Authentication & Workspace
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">
              Creatiq — AI Creator Studio
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Isolated multi-user SaaS workspace with Argon2id sessions, live Email OTP
              verification, and project asset management.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void dispatch(fetchSystemHealth())}
            disabled={status === 'loading'}
            className={cn(
              'inline-flex items-center gap-2 rounded-md border border-border bg-background px-3 py-2 text-xs font-medium hover:bg-muted',
              status === 'loading' && 'cursor-not-allowed opacity-70',
            )}
          >
            <RefreshCw className={cn('h-3.5 w-3.5', status === 'loading' && 'animate-spin')} />
            Refresh Health
          </button>
        </div>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/login"
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
          >
            Sign in
          </Link>
          <Link
            href="/register"
            className="rounded-md border border-border bg-background px-4 py-2 text-sm font-medium hover:bg-muted"
          >
            Create Account
          </Link>
          <Link
            href="/dashboard"
            className="rounded-md border border-border bg-background px-4 py-2 text-sm font-medium hover:bg-muted"
          >
            Open Workspace
          </Link>
        </div>

        <div className="mt-8 grid gap-3 sm:grid-cols-3">
          <StatusCard
            label="API Server"
            value={health ? health.status.toUpperCase() : status === 'loading' ? 'CHECKING' : 'OFFLINE'}
            healthy={health?.status === 'ok'}
          />
          <StatusCard
            label="PostgreSQL 18.3"
            value={health?.dependencies.postgres.toUpperCase() ?? 'UNKNOWN'}
            healthy={health?.dependencies.postgres === 'up'}
          />
          <StatusCard
            label="Redis (BullMQ)"
            value={health?.dependencies.redis.toUpperCase() ?? 'UNKNOWN'}
            healthy={health?.dependencies.redis === 'up'}
          />
        </div>

        {error && (
          <p className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}

        {health && (
          <p className="mt-4 text-xs text-muted-foreground">
            Last checked: {health.timestamp} ({health.environment})
          </p>
        )}
      </div>
    </main>
  );
}

function StatusCard({
  label,
  value,
  healthy,
}: {
  label: string;
  value: string;
  healthy: boolean;
}) {
  return (
    <div className="rounded-md border border-border bg-background p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p
        className={cn(
          'mt-1 text-base font-semibold',
          healthy ? 'text-emerald-600' : 'text-amber-600',
        )}
      >
        {value}
      </p>
    </div>
  );
}
