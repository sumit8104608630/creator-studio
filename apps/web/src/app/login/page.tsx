'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { useDispatch } from 'react-redux';
import { Eye, EyeOff } from 'lucide-react';
import type { AuthSessionResponseDto } from '@creatiq/shared';
import type { AppDispatch } from '@/store';
import { setAuthenticatedUser } from '@/store/slices/authSlice';
import { ApiClientError, apiRequest } from '@/lib/apiClient';
import { AuthSplitShell } from '@/components/auth/AuthSplitShell';

export default function LoginPage() {
  const router = useRouter();
  const dispatch = useDispatch<AppDispatch>();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const data = await apiRequest<AuthSessionResponseDto>('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      dispatch(setAuthenticatedUser(data.user));
      router.replace('/dashboard');
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'EMAIL_NOT_VERIFIED') {
        setError(
          `${err.message} You can complete OTP verification on the Verify Email page.`,
        );
      } else {
        setError(err instanceof Error ? err.message : 'Unable to sign in');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthSplitShell variant="login">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-white">Welcome back.</h1>
        <p className="mt-1.5 text-sm text-slate-400">
          Sign in to continue creating something extraordinary.
        </p>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-7 space-y-5">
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

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="password" className="block text-xs font-medium text-slate-300">
                Password
              </label>
              <Link
                href="/forgot-password"
                className="text-xs font-medium text-violet-400 hover:text-violet-300"
              >
                Forgot password?
              </Link>
            </div>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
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

          <button type="submit" disabled={submitting} className="creatiq-btn-primary w-full">
            {submitting ? 'Signing In...' : 'Sign In'}
          </button>
        </form>

        <div className="mt-6 flex items-center justify-between border-t border-white/10 pt-5 text-xs text-slate-400">
          <span>New to Creatiq?</span>
          <div className="flex items-center gap-4">
            <Link href="/verify-otp" className="text-slate-300 hover:text-white">
              Verify pending OTP
            </Link>
            <Link href="/register" className="font-medium text-violet-400 hover:text-violet-300">
              Create Account
            </Link>
          </div>
        </div>
      </div>
    </AuthSplitShell>
  );
}
