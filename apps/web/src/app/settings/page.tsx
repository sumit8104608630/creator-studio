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
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-lg border border-border bg-card p-6">
          <h2 className="text-base font-semibold">Profile</h2>
          {user && (
            <dl className="mt-4 space-y-2 text-xs">
              <div>
                <dt className="text-muted-foreground">Account ID</dt>
                <dd className="font-mono">{user.id}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Normalized Email</dt>
                <dd className="font-medium">{user.email}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Verification Status</dt>
                <dd>{user.isVerified ? 'Verified via Email OTP' : 'Pending verification'}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Created At</dt>
                <dd>{new Date(user.createdAt).toLocaleString()}</dd>
              </div>
            </dl>
          )}
        </section>

        <section className="rounded-lg border border-red-200 bg-card p-6">
          <h2 className="text-base font-semibold text-red-700">Delete Account</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Deleting your account immediately revokes all sessions, cascades deletion across all
            projects and media records, and schedules durable cleanup of local stored media files.
          </p>

          <form onSubmit={(e) => void handleDeleteAccount(e)} className="mt-4 space-y-3">
            <div>
              <label htmlFor="password" className="block text-xs font-medium">
                Confirm your current password
              </label>
              <input
                id="password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="confirmText" className="block text-xs font-medium">
                Type DELETE to confirm
              </label>
              <input
                id="confirmText"
                type="text"
                required
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder="DELETE"
                className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              />
            </div>

            {error && (
              <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={deleting}
              className="rounded-md bg-red-600 px-4 py-2 text-xs font-medium text-white disabled:opacity-60"
            >
              {deleting ? 'Deleting account...' : 'Permanently Delete Account'}
            </button>
          </form>
        </section>
      </div>
    </AppShell>
  );
}
