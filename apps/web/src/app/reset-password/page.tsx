'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type FormEvent } from 'react';
import type { OtpChallengeDispatchDto } from '@creatiq/shared';
import { apiRequest } from '@/lib/apiClient';

function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [email, setEmail] = useState(searchParams.get('email') ?? '');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [cooldownSec, setCooldownSec] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = setTimeout(() => setCooldownSec((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldownSec]);

  const handleReset = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setMessage(null);

    try {
      await apiRequest<{ reset: boolean }>('/api/v1/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ email, otp, newPassword }),
      });
      setMessage('Password updated and previous sessions revoked. Redirecting to login...');
      setTimeout(() => router.replace('/login'), 1200);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    setResending(true);
    setError(null);
    setMessage(null);
    try {
      const data = await apiRequest<OtpChallengeDispatchDto>('/api/v1/auth/resend-otp', {
        method: 'POST',
        body: JSON.stringify({ email, purpose: 'reset_password' }),
      });
      setCooldownSec(data.cooldownSec);
      setMessage('If the account is verified, a reset OTP has been sent.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resend reset OTP');
    } finally {
      setResending(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <div className="rounded-lg border border-border bg-card p-8 shadow-sm">
        <h1 className="text-2xl font-bold tracking-tight">Reset password</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Enter your reset OTP and choose a new password. All existing sessions will be revoked.
        </p>

        <form onSubmit={(e) => void handleReset(e)} className="mt-6 space-y-4">
          <div>
            <label htmlFor="email" className="block text-xs font-medium text-foreground">
              Email address
            </label>
            <input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="otp" className="block text-xs font-medium text-foreground">
              OTP code
            </label>
            <input
              id="otp"
              type="text"
              inputMode="numeric"
              required
              pattern="\d{4,8}"
              value={otp}
              onChange={(e) => setOtp(e.target.value)}
              className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm tracking-widest"
            />
          </div>

          <div>
            <label
              htmlFor="newPassword"
              className="block text-xs font-medium text-foreground"
            >
              New password
            </label>
            <input
              id="newPassword"
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
            />
          </div>

          {error && (
            <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </p>
          )}

          {message && (
            <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
              {message}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60"
          >
            {submitting ? 'Resetting password...' : 'Reset Password'}
          </button>
        </form>

        <div className="mt-4 flex items-center justify-between border-t border-border pt-4 text-xs">
          <button
            type="button"
            disabled={resending || cooldownSec > 0 || !email.trim()}
            onClick={() => void handleResend()}
            className="text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-50"
          >
            {cooldownSec > 0
              ? `Resend in ${cooldownSec}s`
              : resending
                ? 'Sending...'
                : 'Resend reset OTP'}
          </button>
          <Link href="/login" className="text-muted-foreground hover:underline">
            Back to Sign in
          </Link>
        </div>
      </div>
    </main>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
          Loading password reset...
        </div>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  );
}
