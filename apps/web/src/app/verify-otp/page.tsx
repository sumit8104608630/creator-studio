'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type FormEvent } from 'react';
import { useDispatch } from 'react-redux';
import type { AuthSessionResponseDto, OtpChallengeDispatchDto } from '@creatiq/shared';
import type { AppDispatch } from '@/store';
import { setAuthenticatedUser } from '@/store/slices/authSlice';
import { apiRequest } from '@/lib/apiClient';
import { AuthSplitShell } from '@/components/auth/AuthSplitShell';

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
    <AuthSplitShell variant="onboarding" activeTab="verify-otp" showTabs>
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-white">Verify your email.</h1>
        <p className="mt-1.5 text-sm text-slate-400">
          Enter the one-time verification code delivered to your email inbox.
        </p>

        <form onSubmit={(e) => void handleVerify(e)} className="mt-6 space-y-4">
          <div>
            <label htmlFor="email" className="mb-1.5 block text-xs font-medium text-slate-300">
              Email Address
            </label>
            <input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="creator@creatiq.studio"
              className="creatiq-input"
            />
          </div>

          <div>
            <label htmlFor="otp" className="mb-1.5 block text-xs font-medium text-slate-300">
              Verification OTP Code
            </label>
            <input
              id="otp"
              type="text"
              inputMode="numeric"
              required
              pattern="\d{4,8}"
              value={otp}
              onChange={(e) => setOtp(e.target.value)}
              placeholder="Enter 6-digit code"
              className="creatiq-input font-mono tracking-[0.25em]"
            />
          </div>

          {error && (
            <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
              {error}
            </p>
          )}

          {message && (
            <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-300">
              {message}
            </p>
          )}

          <button type="submit" disabled={submitting} className="creatiq-btn-primary w-full">
            {submitting ? 'Verifying...' : 'Verify & Open Workspace'}
          </button>
        </form>

        <div className="mt-6 flex items-center justify-between border-t border-white/10 pt-5 text-xs">
          <button
            type="button"
            disabled={resending || cooldownSec > 0 || !email.trim()}
            onClick={() => void handleResend()}
            className="font-medium text-violet-400 hover:text-violet-300 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {cooldownSec > 0
              ? `Resend OTP in ${cooldownSec}s`
              : resending
                ? 'Sending...'
                : 'Resend OTP'}
          </button>
          <Link href="/login" className="text-slate-400 hover:text-white">
            Back to Sign In
          </Link>
        </div>
      </div>
    </AuthSplitShell>
  );
}

export default function VerifyOtpPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#090B11] text-sm text-slate-400">
          Loading OTP verification...
        </div>
      }
    >
      <VerifyOtpForm />
    </Suspense>
  );
}
