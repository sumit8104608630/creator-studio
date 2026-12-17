'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { RefreshCw } from 'lucide-react';
import type { AppDispatch, RootState } from '@/store';
import { fetchSystemHealth } from '@/store/slices/systemSlice';
import { BrandLockup } from '@/components/ui/BrandLockup';
import { cn } from '@/lib/utils';

export default function HomePage() {
  const dispatch = useDispatch<AppDispatch>();
  const { health, status, error } = useSelector((state: RootState) => state.system);

  useEffect(() => {
    void dispatch(fetchSystemHealth());
  }, [dispatch]);

  return (
    <main className="bg-creatiq-showcase flex min-h-screen flex-col justify-center px-6 py-12">
      <div className="mx-auto w-full max-w-3xl rounded-2xl border border-white/10 bg-[#121622]/95 p-8 shadow-2xl">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <BrandLockup href="/" />
            <h1 className="mt-5 text-3xl font-bold tracking-tight text-white">
              Your Ideas. Your Creative Universe.
            </h1>
            <p className="mt-2 max-w-xl text-sm text-slate-400">
              Isolated multi-user SaaS workspace with Argon2id sessions, live Email OTP
              verification, and project media storage.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void dispatch(fetchSystemHealth())}
            disabled={status === 'loading'}
            className="creatiq-btn-secondary px-3 py-2 text-xs"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', status === 'loading' && 'animate-spin')} />
            Refresh Health
          </button>
        </div>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/login" className="creatiq-btn-primary">
            Sign in
          </Link>
          <Link href="/register" className="creatiq-btn-secondary">
            Create Account
          </Link>
          <Link href="/dashboard" className="creatiq-btn-secondary">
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
          <p className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
            {error}
          </p>
        )}

        {health && (
          <p className="mt-4 text-xs text-slate-500">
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
    <div className="rounded-xl border border-white/10 bg-[#191F2E] p-4">
      <p className="text-xs font-medium text-slate-400">{label}</p>
      <p
        className={cn(
          'mt-1 text-base font-semibold',
          healthy ? 'text-emerald-400' : 'text-amber-400',
        )}
      >
        {value}
      </p>
    </div>
  );
}
