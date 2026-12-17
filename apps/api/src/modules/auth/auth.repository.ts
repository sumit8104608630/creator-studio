import type { PoolClient } from 'pg';
import type { OtpPurpose, UserProfileDto } from '@creatiq/shared';
import { query } from '../../db/pool.js';

export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  is_verified: boolean;
  verified_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface OtpChallengeRow {
  id: string;
  email: string;
  purpose: OtpPurpose;
  send_count: number;
  last_sent_at: Date | string;
  verify_attempts: number;
  max_attempts: number;
  expires_at: Date | string;
  consumed_at: Date | string | null;
  retired_at: Date | string | null;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function mapUserRowToDto(row: UserRow): UserProfileDto {
  return {
    id: row.id,
    email: row.email,
    isVerified: row.is_verified,
    verifiedAt: row.verified_at ? toIso(row.verified_at) : null,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export async function findUserByEmail(
  email: string,
  client?: PoolClient,
): Promise<UserRow | null> {
  const runner = client ? client.query.bind(client) : query;
  const result = await runner<UserRow>(
    `
    SELECT id, email, password_hash, is_verified, verified_at, created_at, updated_at
    FROM users
    WHERE LOWER(email) = LOWER($1)
    LIMIT 1
    `,
    [email],
  );
  return result.rows[0] ?? null;
}

export async function findUserById(userId: string): Promise<UserRow | null> {
  const result = await query<UserRow>(
    `
    SELECT id, email, password_hash, is_verified, verified_at, created_at, updated_at
    FROM users
    WHERE id = $1
    LIMIT 1
    `,
    [userId],
  );
  return result.rows[0] ?? null;
}

export async function upsertUnverifiedUser(
  client: PoolClient,
  email: string,
  passwordHash: string,
): Promise<UserRow | null> {
  const result = await client.query<UserRow>(
    `
    INSERT INTO users (email, password_hash, is_verified)
    VALUES ($1, $2, FALSE)
    ON CONFLICT ((LOWER(email)))
    DO UPDATE SET
      password_hash = EXCLUDED.password_hash
    WHERE users.is_verified = FALSE
    RETURNING id, email, password_hash, is_verified, verified_at, created_at, updated_at
    `,
    [email, passwordHash],
  );
  return result.rows[0] ?? null;
}

export async function markUserVerified(
  client: PoolClient,
  email: string,
): Promise<UserRow | null> {
  const result = await client.query<UserRow>(
    `
    UPDATE users
    SET is_verified = TRUE,
        verified_at = COALESCE(verified_at, NOW())
    WHERE LOWER(email) = LOWER($1)
    RETURNING id, email, password_hash, is_verified, verified_at, created_at, updated_at
    `,
    [email],
  );
  return result.rows[0] ?? null;
}

export async function updateVerifiedUserPasswordAndRevokeSessions(
  client: PoolClient,
  email: string,
  newPasswordHash: string,
): Promise<UserRow | null> {
  const userResult = await client.query<UserRow>(
    `
    UPDATE users
    SET password_hash = $2
    WHERE LOWER(email) = LOWER($1)
      AND is_verified = TRUE
    RETURNING id, email, password_hash, is_verified, verified_at, created_at, updated_at
    `,
    [email, newPasswordHash],
  );
  const user = userResult.rows[0] ?? null;
  if (!user) return null;

  await client.query(
    `
    UPDATE user_sessions
    SET revoked_at = NOW()
    WHERE user_id = $1
      AND revoked_at IS NULL
    `,
    [user.id],
  );

  return user;
}

export async function retireStaleOtpChallenges(
  client: PoolClient,
  email: string,
  purpose: OtpPurpose,
): Promise<void> {
  await client.query(
    `
    UPDATE auth_otp_challenges
    SET retired_at = NOW()
    WHERE LOWER(email) = LOWER($1)
      AND purpose = $2
      AND consumed_at IS NULL
      AND retired_at IS NULL
      AND (expires_at <= NOW() OR verify_attempts >= max_attempts)
    `,
    [email, purpose],
  );
}

export async function findActiveOtpChallengeForUpdate(
  client: PoolClient,
  email: string,
  purpose: OtpPurpose,
): Promise<OtpChallengeRow | null> {
  const result = await client.query<OtpChallengeRow>(
    `
    SELECT id, email, purpose, send_count, last_sent_at, verify_attempts, max_attempts,
           expires_at, consumed_at, retired_at
    FROM auth_otp_challenges
    WHERE LOWER(email) = LOWER($1)
      AND purpose = $2
      AND consumed_at IS NULL
      AND retired_at IS NULL
    LIMIT 1
    FOR UPDATE
    `,
    [email, purpose],
  );
  return result.rows[0] ?? null;
}

export async function recordDispatchedOtpChallenge(
  client: PoolClient,
  email: string,
  purpose: OtpPurpose,
  ttlMinutes: number,
): Promise<OtpChallengeRow> {
  await retireStaleOtpChallenges(client, email, purpose);

  const existing = await findActiveOtpChallengeForUpdate(client, email, purpose);
  if (existing) {
    if (existing.send_count >= 5) {
      // Defensive retirement if somehow exhausted; caller checks limits beforehand.
      await client.query(
        `UPDATE auth_otp_challenges SET retired_at = NOW() WHERE id = $1`,
        [existing.id],
      );
    } else {
      const updated = await client.query<OtpChallengeRow>(
        `
        UPDATE auth_otp_challenges
        SET send_count = send_count + 1,
            last_sent_at = NOW(),
            verify_attempts = 0,
            expires_at = NOW() + ($2::text || ' minutes')::interval
        WHERE id = $1
        RETURNING id, email, purpose, send_count, last_sent_at, verify_attempts, max_attempts,
                  expires_at, consumed_at, retired_at
        `,
        [existing.id, ttlMinutes],
      );
      const row = updated.rows[0];
      if (!row) {
        throw new Error('Failed to update OTP challenge record');
      }
      return row;
    }
  }

  const inserted = await client.query<OtpChallengeRow>(
    `
    INSERT INTO auth_otp_challenges (email, purpose, expires_at)
    VALUES ($1, $2, NOW() + ($3::text || ' minutes')::interval)
    RETURNING id, email, purpose, send_count, last_sent_at, verify_attempts, max_attempts,
              expires_at, consumed_at, retired_at
    `,
    [email, purpose, ttlMinutes],
  );
  const row = inserted.rows[0];
  if (!row) {
    throw new Error('Failed to insert OTP challenge record');
  }
  return row;
}

export async function reserveOtpAttempt(
  client: PoolClient,
  email: string,
  purpose: OtpPurpose,
): Promise<OtpChallengeRow | null> {
  await retireStaleOtpChallenges(client, email, purpose);

  const result = await client.query<OtpChallengeRow>(
    `
    UPDATE auth_otp_challenges
    SET verify_attempts = verify_attempts + 1
    WHERE LOWER(email) = LOWER($1)
      AND purpose = $2
      AND consumed_at IS NULL
      AND retired_at IS NULL
      AND expires_at > NOW()
      AND verify_attempts < max_attempts
    RETURNING id, email, purpose, send_count, last_sent_at, verify_attempts, max_attempts,
              expires_at, consumed_at, retired_at
    `,
    [email, purpose],
  );
  return result.rows[0] ?? null;
}

export async function findLatestOtpChallengeState(
  client: PoolClient,
  email: string,
  purpose: OtpPurpose,
): Promise<OtpChallengeRow | null> {
  const result = await client.query<OtpChallengeRow>(
    `
    SELECT id, email, purpose, send_count, last_sent_at, verify_attempts, max_attempts,
           expires_at, consumed_at, retired_at
    FROM auth_otp_challenges
    WHERE LOWER(email) = LOWER($1)
      AND purpose = $2
    ORDER BY created_at DESC
    LIMIT 1
    `,
    [email, purpose],
  );
  return result.rows[0] ?? null;
}

export async function releaseOtpAttemptAfterServiceFailure(
  challengeId: string,
): Promise<void> {
  await query(
    `
    UPDATE auth_otp_challenges
    SET verify_attempts = GREATEST(verify_attempts - 1, 0)
    WHERE id = $1
      AND consumed_at IS NULL
      AND retired_at IS NULL
    `,
    [challengeId],
  );
}

export async function retireExhaustedOtpChallenge(challengeId: string): Promise<void> {
  await query(
    `
    UPDATE auth_otp_challenges
    SET retired_at = NOW()
    WHERE id = $1
      AND consumed_at IS NULL
      AND retired_at IS NULL
      AND verify_attempts >= max_attempts
    `,
    [challengeId],
  );
}

export async function consumeOtpChallengeAtomically(
  client: PoolClient,
  challengeId: string,
): Promise<boolean> {
  const result = await client.query<{ id: string }>(
    `
    UPDATE auth_otp_challenges
    SET consumed_at = NOW()
    WHERE id = $1
      AND consumed_at IS NULL
      AND retired_at IS NULL
      AND expires_at > NOW()
    RETURNING id
    `,
    [challengeId],
  );
  return (result.rowCount ?? 0) === 1;
}

export async function insertUserSession(
  client: PoolClient,
  params: {
    userId: string;
    tokenHash: string;
    csrfTokenHash: string;
    userAgent: string | null;
    ipAddress: string | null;
    ttlDays: number;
  },
): Promise<void> {
  await client.query(
    `
    INSERT INTO user_sessions (
      user_id, token_hash, csrf_token_hash, user_agent, ip_address, expires_at
    )
    VALUES (
      $1, $2, $3, $4, $5, NOW() + ($6::text || ' days')::interval
    )
    `,
    [
      params.userId,
      params.tokenHash,
      params.csrfTokenHash,
      params.userAgent,
      params.ipAddress,
      params.ttlDays,
    ],
  );
}

export async function revokeSessionById(sessionId: string): Promise<void> {
  await query(
    `
    UPDATE user_sessions
    SET revoked_at = NOW()
    WHERE id = $1
      AND revoked_at IS NULL
    `,
    [sessionId],
  );
}
