import { Router, type Request } from 'express';
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resendOtpSchema,
  resetPasswordSchema,
  verifyOtpSchema,
  type ApiResponse,
  type AuthSessionResponseDto,
  type OtpChallengeDispatchDto,
  type UserProfileDto,
} from '@creatiq/shared';
import { env } from '../../config/env.js';
import { clearAuthCookies, CSRF_COOKIE_NAME, setAuthCookies } from '../../lib/tokens.js';
import { requireAuth } from '../../middleware/auth.js';
import { requireCsrf, requireOrigin } from '../../middleware/csrf.js';
import { validateBody } from '../../middleware/validate.js';
import {
  loginWithPassword,
  logoutSession,
  registerUserWithOtp,
  requestPasswordResetOtp,
  resendOtpChallenge,
  resetPasswordWithOtp,
  verifyRegistrationOtp,
  type RequestClientMeta,
} from './auth.service.js';

export const authRouter = Router();

function extractClientMeta(req: Request): RequestClientMeta {
  const userAgent = req.get('user-agent') ?? null;
  const ipAddress = req.ip || null;
  return { userAgent, ipAddress };
}

authRouter.post(
  '/register',
  requireOrigin(),
  validateBody(registerSchema),
  async (req, res, next) => {
    try {
      const { email, password } = req.body as { email: string; password: string };
      const data = await registerUserWithOtp(email, password);
      const response: ApiResponse<OtpChallengeDispatchDto> = {
        success: true,
        data,
        error: null,
      };
      res.status(201).json(response);
    } catch (err) {
      next(err);
    }
  },
);

authRouter.post(
  '/verify-otp',
  requireOrigin(),
  validateBody(verifyOtpSchema),
  async (req, res, next) => {
    try {
      const { email, otp } = req.body as { email: string; otp: string };
      const result = await verifyRegistrationOtp(email, otp, extractClientMeta(req));
      setAuthCookies(res, result.sessionToken, result.csrfToken, env.SESSION_TTL_DAYS);

      const response: ApiResponse<AuthSessionResponseDto> = {
        success: true,
        data: result.response,
        error: null,
      };
      res.status(200).json(response);
    } catch (err) {
      next(err);
    }
  },
);

authRouter.post(
  '/resend-otp',
  requireOrigin(),
  validateBody(resendOtpSchema),
  async (req, res, next) => {
    try {
      const { email, purpose } = req.body as {
        email: string;
        purpose: 'register' | 'reset_password';
      };
      const data = await resendOtpChallenge(email, purpose);
      const response: ApiResponse<OtpChallengeDispatchDto> = {
        success: true,
        data,
        error: null,
      };
      res.status(200).json(response);
    } catch (err) {
      next(err);
    }
  },
);

authRouter.post(
  '/login',
  requireOrigin(),
  validateBody(loginSchema),
  async (req, res, next) => {
    try {
      const { email, password } = req.body as { email: string; password: string };
      const result = await loginWithPassword(email, password, extractClientMeta(req));
      setAuthCookies(res, result.sessionToken, result.csrfToken, env.SESSION_TTL_DAYS);

      const response: ApiResponse<AuthSessionResponseDto> = {
        success: true,
        data: result.response,
        error: null,
      };
      res.status(200).json(response);
    } catch (err) {
      next(err);
    }
  },
);

authRouter.post(
  '/logout',
  requireOrigin({ requireHeader: true }),
  requireAuth,
  requireCsrf,
  async (req, res, next) => {
    try {
      if (req.authSession) {
        await logoutSession(req.authSession.id);
      }
      clearAuthCookies(res);
      const response: ApiResponse<{ loggedOut: boolean }> = {
        success: true,
        data: { loggedOut: true },
        error: null,
      };
      res.status(200).json(response);
    } catch (err) {
      next(err);
    }
  },
);

authRouter.post(
  '/forgot-password',
  requireOrigin(),
  validateBody(forgotPasswordSchema),
  async (req, res, next) => {
    try {
      const { email } = req.body as { email: string };
      const data = await requestPasswordResetOtp(email);
      const response: ApiResponse<OtpChallengeDispatchDto> = {
        success: true,
        data,
        error: null,
      };
      res.status(200).json(response);
    } catch (err) {
      next(err);
    }
  },
);

authRouter.post(
  '/reset-password',
  requireOrigin(),
  validateBody(resetPasswordSchema),
  async (req, res, next) => {
    try {
      const { email, otp, newPassword } = req.body as {
        email: string;
        otp: string;
        newPassword: string;
      };
      await resetPasswordWithOtp(email, otp, newPassword);
      clearAuthCookies(res);
      const response: ApiResponse<{ reset: boolean }> = {
        success: true,
        data: { reset: true },
        error: null,
      };
      res.status(200).json(response);
    } catch (err) {
      next(err);
    }
  },
);

authRouter.get('/me', requireAuth, (req, res) => {
  const csrfCookie = req.cookies?.[CSRF_COOKIE_NAME] as string | undefined;
  const response: ApiResponse<{ user: UserProfileDto; csrfToken: string | null }> = {
    success: true,
    data: {
      user: req.authUser!,
      csrfToken: csrfCookie ?? null,
    },
    error: null,
  };
  res.status(200).json(response);
});
