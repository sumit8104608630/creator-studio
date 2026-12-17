'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import type { OtpChallengeDispatchDto } from '@creatiq/shared';
import { apiRequest } from '@/lib/apiClient';
import { AuthSplitShell } from '@/components/auth/AuthSplitShell';

export default function ForgotPasswordPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const data = await apiRequest<OtpChallengeDispatchDto>(
        '/api/v1/auth/forgot-password',
        {
          method: 'POST',
          body: JSON.stringify({ email }),
        },
      );
      router.push(`/reset-password?email=${encodeURIComponent(data.email)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send password reset OTP');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthSplitShell variant="onboarding" activeTab="reset-password" showTabs>
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-white">Forgot password.</h1>
        <p className="mt-1.5 text-sm text-slate-400">
          Enter your verified email address to receive a password reset OTP.
        </p>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-4">
          <div>
            <label htmlFor="email" className="mb-1.5 block text-xs font-medium text-slate-300">
              Email Address
            </label>
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="creator@creatiq.studio"
              className="creatiq-input"
            />
          </div>

          {error && (
            <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
              {error}
            </p>
          )}

          <button type="submit" disabled={submitting} className="creatiq-btn-primary w-full">
            {submitting ? 'Sending Reset OTP...' : 'Send Reset OTP'}
          </button>
        </form>

        <div className="mt-6 flex items-center justify-between border-t border-white/10 pt-5 text-xs">
          <Link href="/login" className="text-slate-400 hover:text-white">
            Back to Sign In
          </Link>
          <Link href="/reset-password" className="font-medium text-violet-400 hover:text-violet-300">
            Already have a reset OTP?
          </Link>
        </div>
      </div>
    </AuthSplitShell>
  );
}
