'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type FormEvent } from 'react';
import { useDispatch } from 'react-redux';
import type { AuthSessionResponseDto, OtpChallengeDispatchDto } from '@creatiq/shared';
import type { AppDispatch } from '@/store';
import { setAuthenticatedUser } from '@/store/slices/authSlice';
import { apiRequest } from '@/lib/apiClient';

function VerifyOtpForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const dispatch = useDispatch<AppDispatch>();

  const [email, setEmail] = useState(searchParams.get('email') ?? '');
  const [otp, setOtp] = useState('');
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

  const handleVerify = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setMessage(null);

    try {
      const data = await apiRequest<AuthSessionResponseDto>('/api/v1/auth/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ email, otp }),
      });
      dispatch(setAuthenticatedUser(data.user));
      router.replace('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP verification failed');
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
        body: JSON.stringify({ email, purpose: 'register' }),
      });
      setCooldownSec(data.cooldownSec);
      setMessage(`A fresh OTP was sent to ${data.email}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not resend OTP');
    } finally {
      setResending(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <div className="rounded-lg border border-border bg-card p-8 shadow-sm">
        <h1 className="text-2xl font-bold tracking-tight">Verify your email</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Enter the one-time verification code delivered to your email inbox.
        </p>

        <form onSubmit={(e) => void handleVerify(e)} className="mt-6 space-y-4">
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
              placeholder="6-digit code"
              className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm tracking-widest"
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
            {submitting ? 'Verifying...' : 'Verify & Open Workspace'}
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
              ? `Resend OTP in ${cooldownSec}s`
              : resending
                ? 'Sending...'
                : 'Resend OTP'}
          </button>
          <Link href="/login" className="text-muted-foreground hover:underline">
            Back to Sign in
          </Link>
        </div>
      </div>
    </main>
  );
}

export default function VerifyOtpPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center text-sm text-muted-foreground">
          Loading OTP verification...
        </div>
      }
    >
      <VerifyOtpForm />
    </Suspense>
  );
}
