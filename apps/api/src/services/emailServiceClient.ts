import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { AppError } from '../middleware/errorHandler.js';

interface SendOtpResponse {
  success: boolean;
  message?: string;
  expiresIn?: string | number;
}

interface VerifyOtpResponse {
  success: boolean;
  message?: string;
}

interface SendEmailPayload {
  to: string | string[];
  subject: string;
  text?: string;
  html?: string;
}

function resolveServiceBaseUrl(): string {
  if (env.NODE_ENV === 'production' && env.EMAIL_MOCK_MODE) {
    throw new AppError(
      500,
      'EMAIL_CONFIG_ERROR',
      'EMAIL_MOCK_MODE cannot be enabled in production',
    );
  }

  const base = env.EMAIL_SERVICE_URL.trim().replace(/\/+$/, '');
  if (!base) {
    throw new AppError(
      503,
      'EMAIL_SERVICE_UNCONFIGURED',
      'EMAIL_SERVICE_URL is not configured',
    );
  }
  return base;
}

function buildHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (env.EMAIL_SERVICE_API_KEY) {
    headers['x-api-key'] = env.EMAIL_SERVICE_API_KEY;
  }
  return headers;
}

async function callEmailEndpoint<T>(path: string, body: unknown): Promise<{
  status: number;
  data: T | null;
}> {
  const baseUrl = resolveServiceBaseUrl();
  try {
    const response = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: buildHeaders(),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(env.EMAIL_SERVICE_TIMEOUT_MS),
    });

    const data = (await response.json().catch(() => null)) as T | null;
    return { status: response.status, data };
  } catch (err) {
    logger.error('Email microservice request failed', {
      path,
      error: err instanceof Error ? err.message : String(err),
    });
    throw new AppError(
      503,
      'EMAIL_SERVICE_UNAVAILABLE',
      'Email OTP service is temporarily unavailable. Please try again shortly.',
    );
  }
}

export async function dispatchOtpViaEmailService(email: string): Promise<void> {
  if (env.EMAIL_MOCK_MODE) {
    throw new AppError(
      500,
      'EMAIL_MOCK_BLOCKED',
      'EMAIL_MOCK_MODE is disabled for Phase 2 live OTP integration',
    );
  }

  const { status, data } = await callEmailEndpoint<SendOtpResponse>('/api/send-otp', {
    email,
  });

  if (status >= 500) {
    throw new AppError(
      503,
      'EMAIL_SERVICE_UNAVAILABLE',
      'Email OTP service returned an upstream error. Please try again.',
    );
  }

  if (status < 200 || status >= 300 || !data?.success) {
    throw new AppError(
      status === 429 ? 429 : 502,
      status === 429 ? 'EMAIL_RATE_LIMITED' : 'OTP_DISPATCH_FAILED',
      data?.message || 'Unable to send OTP verification email',
    );
  }
}

export type OtpVerificationOutcome =
  | { valid: true }
  | { valid: false; reason: string };

export async function verifyOtpViaEmailService(
  email: string,
  otp: string,
): Promise<OtpVerificationOutcome> {
  if (env.EMAIL_MOCK_MODE) {
    throw new AppError(
      500,
      'EMAIL_MOCK_BLOCKED',
      'EMAIL_MOCK_MODE is disabled for Phase 2 live OTP integration',
    );
  }

  const { status, data } = await callEmailEndpoint<VerifyOtpResponse>('/api/verify-otp', {
    email,
    otp,
  });

  if (status >= 500) {
    throw new AppError(
      503,
      'EMAIL_SERVICE_UNAVAILABLE',
      'Email OTP verification service is temporarily unavailable.',
    );
  }

  if (status >= 200 && status < 300 && data?.success) {
    return { valid: true };
  }

  return {
    valid: false,
    reason: data?.message || 'Invalid or expired OTP code',
  };
}

export async function sendNotificationEmailBestEffort(
  payload: SendEmailPayload,
): Promise<void> {
  if (env.EMAIL_MOCK_MODE || !env.EMAIL_SERVICE_URL.trim()) {
    return;
  }

  try {
    const { status, data } = await callEmailEndpoint<{ success?: boolean; message?: string }>(
      '/api/send-email',
      payload,
    );
    if (status < 200 || status >= 300 || !data?.success) {
      logger.warn('Notification email rejected by microservice', {
        status,
        message: data?.message,
      });
    }
  } catch (err) {
    logger.warn('Best-effort notification email failed', {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}
