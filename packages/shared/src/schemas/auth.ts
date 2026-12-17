import { z } from 'zod';
import { OTP_PURPOSES, type OtpPurpose } from '../constants/presets.js';

export const normalizedEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Valid email address is required')
  .max(254, 'Email is too long');

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password cannot exceed 128 characters')
  .regex(/[A-Za-z]/, 'Password must contain at least one letter')
  .regex(/[0-9]/, 'Password must contain at least one number');

export const otpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{4,8}$/, 'OTP code must be 4 to 8 digits');

export const registerSchema = z.object({
  email: normalizedEmailSchema,
  password: passwordSchema,
});

export const verifyOtpSchema = z.object({
  email: normalizedEmailSchema,
  otp: otpCodeSchema,
});

export const resendOtpSchema = z.object({
  email: normalizedEmailSchema,
  purpose: z.enum(OTP_PURPOSES).default('register'),
});

export const loginSchema = z.object({
  email: normalizedEmailSchema,
  password: z.string().min(1, 'Password is required').max(128),
});

export const forgotPasswordSchema = z.object({
  email: normalizedEmailSchema,
});

export const resetPasswordSchema = z.object({
  email: normalizedEmailSchema,
  otp: otpCodeSchema,
  newPassword: passwordSchema,
});

export const deleteAccountSchema = z.object({
  password: z.string().min(1, 'Password confirmation is required').max(128),
});

export interface UserProfileDto {
  id: string;
  email: string;
  isVerified: boolean;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthSessionResponseDto {
  user: UserProfileDto;
  csrfToken: string;
}

export interface OtpChallengeDispatchDto {
  email: string;
  purpose: OtpPurpose;
  expiresAt: string;
  cooldownSec: number;
}
