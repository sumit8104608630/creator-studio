import {
  OTP_POLICY,
  type AuthSessionResponseDto,
  type OtpChallengeDispatchDto,
  type OtpPurpose,
} from '@creatiq/shared';
import { env } from '../../config/env.js';
import { withTransaction } from '../../db/pool.js';
import { hashPassword, verifyPassword } from '../../lib/password.js';
import { generateOpaqueToken, sha256Hex } from '../../lib/tokens.js';
import { AppError } from '../../middleware/errorHandler.js';
import {
  dispatchOtpViaEmailService,
  sendNotificationEmailBestEffort,
  verifyOtpViaEmailService,
} from '../../services/emailServiceClient.js';
import {
  consumeOtpChallengeAtomically,
  findActiveOtpChallengeForUpdate,
  findLatestOtpChallengeState,
  findUserByEmail,
  insertUserSession,
  mapUserRowToDto,
  markUserVerified,
  recordDispatchedOtpChallenge,
  releaseOtpAttemptAfterServiceFailure,
  reserveOtpAttempt,
  retireExhaustedOtpChallenge,
  retireStaleOtpChallenges,
  revokeSessionById,
  updateVerifiedUserPasswordAndRevokeSessions,
} from './auth.repository.js';

// Precomputed valid-format Argon2id PHC dummy hash to normalize timing when email is unknown.
const DUMMY_ARGON2ID_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

export interface SessionCredentials {
  sessionToken: string;
  csrfToken: string;
  response: AuthSessionResponseDto;
}

export interface RequestClientMeta {
  userAgent: string | null;
  ipAddress: string | null;
}

function getCooldownRemainingSec(lastSentAt: Date | string): number {
  const sentMs =
    lastSentAt instanceof Date ? lastSentAt.getTime() : new Date(lastSentAt).getTime();
  const elapsedSec = (Date.now() - sentMs) / 1000;
  return Math.max(0, Math.ceil(OTP_POLICY.RESEND_COOLDOWN_SEC - elapsedSec));
}

async function assertCanDispatchOtp(email: string, purpose: OtpPurpose): Promise<void> {
  await withTransaction(async (client) => {
    await retireStaleOtpChallenges(client, email, purpose);
    const active = await findActiveOtpChallengeForUpdate(client, email, purpose);
    if (!active) return;

    const cooldownRemaining = getCooldownRemainingSec(active.last_sent_at);
    if (cooldownRemaining > 0) {
      throw new AppError(
        429,
        'OTP_COOLDOWN_ACTIVE',
        `Please wait ${cooldownRemaining}s before requesting another OTP`,
      );
    }

    if (active.send_count >= OTP_POLICY.MAX_SEND_COUNT) {
      throw new AppError(
        429,
        'OTP_RESEND_LIMIT_REACHED',
        'Maximum OTP send attempts reached for this challenge. Please wait until it expires.',
      );
    }
  });
}

async function reserveAndValidateOtp(email: string, otp: string, purpose: OtpPurpose) {
  const reservation = await withTransaction(async (client) => {
    const reserved = await reserveOtpAttempt(client, email, purpose);
    if (reserved) {
      return { ok: true as const, challenge: reserved };
    }

    const latest = await findLatestOtpChallengeState(client, email, purpose);
    return { ok: false as const, latest };
  });

  if (!reservation.ok) {
    const latest = reservation.latest;
    if (latest?.consumed_at) {
      throw new AppError(
        409,
        'OTP_ALREADY_CONSUMED',
        'This OTP code has already been used. Please log in or request a new OTP.',
      );
    }
    if (latest && latest.verify_attempts >= latest.max_attempts) {
      throw new AppError(
        429,
        'OTP_MAX_ATTEMPTS_EXCEEDED',
        'Maximum OTP verification attempts exceeded. Please request a new OTP.',
      );
    }
    throw new AppError(
      400,
      'OTP_EXPIRED_OR_NOT_FOUND',
      'OTP challenge is missing or has expired. Please request a new OTP.',
    );
  }

  const { challenge } = reservation;

  let verifyOutcome;
  try {
    verifyOutcome = await verifyOtpViaEmailService(email, otp);
  } catch (err) {
    if (err instanceof AppError && err.statusCode === 503) {
      await releaseOtpAttemptAfterServiceFailure(challenge.id).catch(() => undefined);
    }
    throw err;
  }

  if (!verifyOutcome.valid) {
    if (challenge.verify_attempts >= challenge.max_attempts) {
      await retireExhaustedOtpChallenge(challenge.id);
      throw new AppError(
        429,
        'OTP_MAX_ATTEMPTS_EXCEEDED',
        'Incorrect OTP and maximum verification attempts exceeded. Please request a new OTP.',
      );
    }
    throw new AppError(400, 'OTP_INVALID', verifyOutcome.reason);
  }

  return challenge.id;
}

export async function registerUserWithOtp(
  email: string,
  plainPassword: string,
): Promise<OtpChallengeDispatchDto> {
  const existingUser = await findUserByEmail(email);
  if (existingUser?.is_verified) {
    throw new AppError(409, 'EMAIL_ALREADY_EXISTS', 'An account with this email already exists');
  }

  await assertCanDispatchOtp(email, 'register');

  const passwordHash = await hashPassword(plainPassword);
  await dispatchOtpViaEmailService(email);

  const challenge = await withTransaction(async (client) => {
    const upserted = await client.query<{ id: string }>(
      `
      INSERT INTO users (email, password_hash, is_verified)
      VALUES ($1, $2, FALSE)
      ON CONFLICT ((LOWER(email)))
      DO UPDATE SET
        password_hash = EXCLUDED.password_hash
      WHERE users.is_verified = FALSE
      RETURNING id
      `,
      [email, passwordHash],
    );

    if ((upserted.rowCount ?? 0) === 0) {
      throw new AppError(409, 'EMAIL_ALREADY_EXISTS', 'An account with this email already exists');
    }

    return recordDispatchedOtpChallenge(client, email, 'register', OTP_POLICY.TTL_MINUTES);
  });

  const expiresAt =
    challenge.expires_at instanceof Date
      ? challenge.expires_at.toISOString()
      : new Date(challenge.expires_at).toISOString();

  return {
    email,
    purpose: 'register',
    expiresAt,
    cooldownSec: OTP_POLICY.RESEND_COOLDOWN_SEC,
  };
}

export async function verifyRegistrationOtp(
  email: string,
  otp: string,
  clientMeta: RequestClientMeta,
): Promise<SessionCredentials> {
  const userBefore = await findUserByEmail(email);
  if (!userBefore) {
    throw new AppError(404, 'USER_NOT_FOUND', 'No pending registration found for this email');
  }
  if (userBefore.is_verified) {
    throw new AppError(409, 'EMAIL_ALREADY_VERIFIED', 'This account is already verified');
  }

  const challengeId = await reserveAndValidateOtp(email, otp, 'register');

  const sessionToken = generateOpaqueToken(32);
  const csrfToken = generateOpaqueToken(32);
  const tokenHash = sha256Hex(sessionToken);
  const csrfTokenHash = sha256Hex(csrfToken);

  const verifiedUser = await withTransaction(async (client) => {
    const consumed = await consumeOtpChallengeAtomically(client, challengeId);
    if (!consumed) {
      throw new AppError(
        409,
        'OTP_ALREADY_CONSUMED',
        'This OTP challenge has already been consumed',
      );
    }

    const updated = await markUserVerified(client, email);
    if (!updated) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Registration user record no longer exists');
    }

    await insertUserSession(client, {
      userId: updated.id,
      tokenHash,
      csrfTokenHash,
      userAgent: clientMeta.userAgent,
      ipAddress: clientMeta.ipAddress,
      ttlDays: env.SESSION_TTL_DAYS,
    });

    return updated;
  });

  void sendNotificationEmailBestEffort({
    to: verifiedUser.email,
    subject: 'Welcome to Creatiq — Account Verified',
    text: 'Your Creatiq account is verified and ready. You can now create Video Reel and Instagram Image Post projects.',
  });

  return {
    sessionToken,
    csrfToken,
    response: {
      user: mapUserRowToDto(verifiedUser),
      csrfToken,
    },
  };
}

export async function resendOtpChallenge(
  email: string,
  purpose: OtpPurpose,
): Promise<OtpChallengeDispatchDto> {
  const existingUser = await findUserByEmail(email);

  if (purpose === 'register') {
    if (!existingUser) {
      throw new AppError(404, 'USER_NOT_FOUND', 'No pending registration found for this email');
    }
    if (existingUser.is_verified) {
      throw new AppError(409, 'EMAIL_ALREADY_VERIFIED', 'This account is already verified');
    }
  } else {
    if (!existingUser || !existingUser.is_verified) {
      // Do not enumerate whether an email has an account on password reset resend.
      return {
        email,
        purpose,
        expiresAt: new Date(Date.now() + OTP_POLICY.TTL_MINUTES * 60_000).toISOString(),
        cooldownSec: OTP_POLICY.RESEND_COOLDOWN_SEC,
      };
    }
  }

  await assertCanDispatchOtp(email, purpose);
  await dispatchOtpViaEmailService(email);

  const challenge = await withTransaction((client) =>
    recordDispatchedOtpChallenge(client, email, purpose, OTP_POLICY.TTL_MINUTES),
  );

  const expiresAt =
    challenge.expires_at instanceof Date
      ? challenge.expires_at.toISOString()
      : new Date(challenge.expires_at).toISOString();

  return {
    email,
    purpose,
    expiresAt,
    cooldownSec: OTP_POLICY.RESEND_COOLDOWN_SEC,
  };
}

export async function loginWithPassword(
  email: string,
  plainPassword: string,
  clientMeta: RequestClientMeta,
): Promise<SessionCredentials> {
  const user = await findUserByEmail(email);
  const passwordValid = await verifyPassword(
    plainPassword,
    user ? user.password_hash : DUMMY_ARGON2ID_HASH,
  );

  if (!user || !passwordValid) {
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  if (!user.is_verified) {
    throw new AppError(
      403,
      'EMAIL_NOT_VERIFIED',
      'Please verify your email address with the OTP sent during registration before logging in.',
    );
  }

  const sessionToken = generateOpaqueToken(32);
  const csrfToken = generateOpaqueToken(32);

  await withTransaction(async (client) => {
    await insertUserSession(client, {
      userId: user.id,
      tokenHash: sha256Hex(sessionToken),
      csrfTokenHash: sha256Hex(csrfToken),
      userAgent: clientMeta.userAgent,
      ipAddress: clientMeta.ipAddress,
      ttlDays: env.SESSION_TTL_DAYS,
    });
  });

  return {
    sessionToken,
    csrfToken,
    response: {
      user: mapUserRowToDto(user),
      csrfToken,
    },
  };
}

export async function logoutSession(sessionId: string): Promise<void> {
  await revokeSessionById(sessionId);
}

export async function requestPasswordResetOtp(
  email: string,
): Promise<OtpChallengeDispatchDto> {
  const user = await findUserByEmail(email);
  if (!user || !user.is_verified) {
    return {
      email,
      purpose: 'reset_password',
      expiresAt: new Date(Date.now() + OTP_POLICY.TTL_MINUTES * 60_000).toISOString(),
      cooldownSec: OTP_POLICY.RESEND_COOLDOWN_SEC,
    };
  }

  await assertCanDispatchOtp(email, 'reset_password');
  await dispatchOtpViaEmailService(email);

  const challenge = await withTransaction((client) =>
    recordDispatchedOtpChallenge(client, email, 'reset_password', OTP_POLICY.TTL_MINUTES),
  );

  const expiresAt =
    challenge.expires_at instanceof Date
      ? challenge.expires_at.toISOString()
      : new Date(challenge.expires_at).toISOString();

  return {
    email,
    purpose: 'reset_password',
    expiresAt,
    cooldownSec: OTP_POLICY.RESEND_COOLDOWN_SEC,
  };
}

export async function resetPasswordWithOtp(
  email: string,
  otp: string,
  newPassword: string,
): Promise<void> {
  const userBefore = await findUserByEmail(email);
  if (!userBefore || !userBefore.is_verified) {
    throw new AppError(400, 'OTP_EXPIRED_OR_NOT_FOUND', 'Invalid password reset request');
  }

  const challengeId = await reserveAndValidateOtp(email, otp, 'reset_password');
  const newPasswordHash = await hashPassword(newPassword);

  await withTransaction(async (client) => {
    const consumed = await consumeOtpChallengeAtomically(client, challengeId);
    if (!consumed) {
      throw new AppError(
        409,
        'OTP_ALREADY_CONSUMED',
        'This OTP challenge has already been used',
      );
    }

    const updated = await updateVerifiedUserPasswordAndRevokeSessions(
      client,
      email,
      newPasswordHash,
    );
    if (!updated) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Verified user account no longer exists');
    }
  });

  void sendNotificationEmailBestEffort({
    to: userBefore.email,
    subject: 'Creatiq — Password Reset Completed',
    text: 'Your Creatiq password was reset and all previous active sessions have been signed out.',
  });
}
