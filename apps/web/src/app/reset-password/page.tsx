'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import type { OtpChallengeDispatchDto } from '@creatiq/shared';
import { apiRequest } from '@/lib/apiClient';
import { AuthSplitShell } from '@/components/auth/AuthSplitShell';

function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [email, setEmail] = useState(searchParams.get('email') ?? '');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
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
    <AuthSplitShell variant="onboarding" activeTab="reset-password" showTabs>
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-white">Reset password.</h1>
        <p className="mt-1.5 text-sm text-slate-400">
          Enter your reset OTP and new password. All existing sessions will be signed out.
        </p>

        <form onSubmit={(e) => void handleReset(e)} className="mt-6 space-y-4">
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
              Reset OTP Code
            </label>
            <input
              id="otp"
              type="text"
              inputMode="numeric"
              required
              pattern="\d{4,8}"
              value={otp}
              onChange={(e) => setOtp(e.target.value)}
              placeholder="6-digit OTP"
              className="creatiq-input font-mono tracking-[0.25em]"
            />
          </div>

          <div>
            <label
              htmlFor="newPassword"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              New Password
            </label>
            <div className="relative">
              <input
                id="newPassword"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="8+ characters with letters & numbers"
                className="creatiq-input pr-10"
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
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
            {submitting ? 'Resetting Password...' : 'Reset Password'}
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
              ? `Resend in ${cooldownSec}s`
              : resending
                ? 'Sending...'
                : 'Resend reset OTP'}
          </button>
          <Link href="/login" className="text-slate-400 hover:text-white">
            Back to Sign In
          </Link>
        </div>
      </div>
    </AuthSplitShell>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#090B11] text-sm text-slate-400">
          Loading password reset...
        </div>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  );
}
