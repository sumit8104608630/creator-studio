'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { FolderKanban, ImageIcon, LogOut, RefreshCw, Settings } from 'lucide-react';
import type { AppDispatch, RootState } from '@/store';
import { fetchCurrentUser, logoutCurrentUser } from '@/store/slices/authSlice';
import { resetWorkspace } from '@/store/slices/workspaceSlice';
import { BrandLockup } from '@/components/ui/BrandLockup';
import { cn } from '@/lib/utils';

interface AppShellProps {
  title: string;
  subtitle?: string;
  onManualRefresh?: () => void;
  refreshing?: boolean;
  hasUnsavedChanges?: boolean;
  children: ReactNode;
}

const NAV_ITEMS = [
  { href: '/dashboard', label: 'Dashboard', icon: FolderKanban },
  { href: '/library', label: 'Media Library', icon: ImageIcon },
  { href: '/settings', label: 'Settings', icon: Settings },
];

export function AppShell({
  title,
  subtitle,
  onManualRefresh,
  refreshing = false,
  hasUnsavedChanges = false,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const dispatch = useDispatch<AppDispatch>();
  const { user, status } = useSelector((state: RootState) => state.auth);
  const [pendingLeaveHref, setPendingLeaveHref] = useState<string | null>(null);

  useEffect(() => {
    if (status === 'idle') {
      void dispatch(fetchCurrentUser());
    }
  }, [dispatch, status]);

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.replace('/login');
    }
  }, [router, status]);

  const handleLogout = async () => {
    await dispatch(logoutCurrentUser());
    dispatch(resetWorkspace());
    router.replace('/login');
  };

  if (status === 'idle' || status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        Loading workspace session...
      </div>
    );
  }

  if (!user) {
    return null;
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-white/10 bg-[#0E111B]/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-3">
            <BrandLockup href="/dashboard" />
            <nav className="flex flex-wrap items-center gap-1.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={(e) => {
                      if (hasUnsavedChanges) {
                        e.preventDefault();
                        setPendingLeaveHref(item.href);
                      }
                    }}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors',
                      active
                        ? 'bg-primary text-white shadow-[0_0_16px_rgba(124,58,237,0.35)]'
                        : 'text-slate-400 hover:bg-white/5 hover:text-white',
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 sm:gap-3">
            <span className="max-w-full truncate rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-slate-300">
              {user.email}
            </span>
            {onManualRefresh && (
              <button
                type="button"
                onClick={onManualRefresh}
                disabled={refreshing}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#151A28] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-[#1C2234] disabled:opacity-60"
              >
                <RefreshCw className={cn('h-3.5 w-3.5', refreshing && 'animate-spin')} />
                Refresh
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/25 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <div className="mb-6">
          <h1 className="text-2xl font-bold tracking-tight text-white">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-slate-400">{subtitle}</p>}
        </div>
        {children}
      </main>

      {pendingLeaveHref && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="nav-unsaved-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="w-full max-w-md space-y-4 rounded-xl border border-amber-500/40 bg-[#121622] p-5 text-xs text-slate-200 shadow-2xl">
            <h3 id="nav-unsaved-title" className="text-sm font-semibold text-white">
              Leave Page Without Saving?
            </h3>
            <p className="leading-relaxed text-slate-300">
              You have unsaved edits in your Script or Storyboard workspace. Leaving now will discard your unsaved changes.
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingLeaveHref(null)}
                className="creatiq-btn-secondary px-3 py-1.5 text-xs"
              >
                Stay Here
              </button>
              <button
                type="button"
                onClick={() => {
                  const dest = pendingLeaveHref;
                  setPendingLeaveHref(null);
                  router.push(dest);
                }}
                className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700"
              >
                Leave & Discard
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
