'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import type { AppDispatch, RootState } from '@/store';
import { clearAuthSession } from '@/store/slices/authSlice';
import { resetWorkspace } from '@/store/slices/workspaceSlice';
import { apiRequest } from '@/lib/apiClient';
import { AppShell } from '@/components/workspace/AppShell';

export default function SettingsPage() {
  const router = useRouter();
  const dispatch = useDispatch<AppDispatch>();
  const user = useSelector((state: RootState) => state.auth.user);

  const [password, setPassword] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDeleteAccount = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (confirmText.trim().toUpperCase() !== 'DELETE') {
      setError('Type DELETE to confirm permanent account removal.');
      return;
    }

    setDeleting(true);
    try {
      await apiRequest<{ deleted: boolean }>('/api/v1/account', {
        method: 'DELETE',
        body: JSON.stringify({ password }),
      });
      dispatch(clearAuthSession());
      dispatch(resetWorkspace());
      router.replace('/login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete account');
      setDeleting(false);
    }
  };

  return (
    <AppShell
      title="Account Settings"
      subtitle="Manage your verified account profile and permanent account deletion."
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="min-w-0 rounded-xl border border-white/10 bg-[#121622] p-6">
          <h2 className="text-base font-semibold text-white">Profile</h2>
          {user && (
            <dl className="mt-4 space-y-3 text-xs">
              <div>
                <dt className="text-slate-400">Account ID</dt>
                <dd className="mt-0.5 break-all font-mono text-slate-200">{user.id}</dd>
              </div>
              <div>
                <dt className="text-slate-400">Normalized Email</dt>
                <dd className="mt-0.5 break-all font-medium text-white">{user.email}</dd>
              </div>
              <div>
                <dt className="text-slate-400">Verification Status</dt>
                <dd className="mt-0.5 text-emerald-400">
                  {user.isVerified ? 'Verified via Email OTP' : 'Pending verification'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-400">Created At</dt>
                <dd className="mt-0.5 text-slate-200">
                  {new Date(user.createdAt).toLocaleString()}
                </dd>
              </div>
            </dl>
          )}
        </section>

        <section className="min-w-0 rounded-xl border border-red-500/30 bg-[#121622] p-6">
          <h2 className="text-base font-semibold text-red-400">Delete Account</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            Deleting your account immediately revokes all sessions, cascades deletion across all
            projects and media records, and schedules durable cleanup of local stored media files.
          </p>

          <form onSubmit={(e) => void handleDeleteAccount(e)} className="mt-4 space-y-3.5">
            <div>
              <label htmlFor="password" className="mb-1 block text-xs font-medium text-slate-300">
                Confirm your current password
              </label>
              <input
                id="password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="creatiq-input"
              />
            </div>

            <div>
              <label
                htmlFor="confirmText"
                className="mb-1 block text-xs font-medium text-slate-300"
              >
                Type DELETE to confirm
              </label>
              <input
                id="confirmText"
                type="text"
                required
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder="DELETE"
                className="creatiq-input"
              />
            </div>

            {error && (
              <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={deleting}
              className="rounded-lg bg-red-600 px-4 py-2 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-60"
            >
              {deleting ? 'Deleting account...' : 'Permanently Delete Account'}
            </button>
          </form>
        </section>
      </div>
    </AppShell>
  );
}
