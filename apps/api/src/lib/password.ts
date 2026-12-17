import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { env } from '../config/env.js';

interface NodeArgon2Options {
  message: string | Buffer;
  nonce: Buffer;
  parallelism: number;
  tagLength: number;
  memory: number;
  passes: number;
}

type NodeArgon2Fn = (
  algorithm: 'argon2d' | 'argon2i' | 'argon2id',
  options: NodeArgon2Options,
  callback: (err: Error | null, derivedKey: Buffer) => void,
) => void;

const cryptoRecord = crypto as unknown as { argon2?: NodeArgon2Fn };
if (typeof cryptoRecord.argon2 !== 'function') {
  throw new Error(
    'Node.js runtime does not support built-in crypto.argon2 (Node 24+ required)',
  );
}

const argon2Async = promisify(cryptoRecord.argon2);

const SALT_LENGTH_BYTES = 16;
const TAG_LENGTH_BYTES = 32;

function toPhcBase64(buf: Buffer): string {
  return buf.toString('base64').replace(/=+$/g, '');
}

function fromPhcBase64(encoded: string): Buffer {
  return Buffer.from(encoded, 'base64');
}

/**
 * Hash a plaintext password using Argon2id (OWASP baseline parameters configurable via env)
 * and format as a standard PHC string ($argon2id$v=19$m=...,t=...,p=...$<salt>$<hash>).
 */
export async function hashPassword(plainPassword: string): Promise<string> {
  const salt = crypto.randomBytes(SALT_LENGTH_BYTES);
  const memory = env.ARGON2_MEMORY_KIB;
  const passes = env.ARGON2_PASSES;
  const parallelism = env.ARGON2_PARALLELISM;

  const derivedKey = await argon2Async('argon2id', {
    message: Buffer.from(plainPassword, 'utf8'),
    nonce: salt,
    parallelism,
    tagLength: TAG_LENGTH_BYTES,
    memory,
    passes,
  });

  return `$argon2id$v=19$m=${memory},t=${passes},p=${parallelism}$${toPhcBase64(salt)}$${toPhcBase64(derivedKey)}`;
}

/**
 * Constant-time verification of a plaintext password against a stored Argon2id PHC string.
 */
export async function verifyPassword(
  plainPassword: string,
  storedPhcHash: string,
): Promise<boolean> {
  const parts = storedPhcHash.split('$');
  // Expected: ['', 'argon2id', 'v=19', 'm=...,t=...,p=...', '<salt>', '<hash>']
  if (parts.length !== 6 || parts[1] !== 'argon2id' || parts[2] !== 'v=19') {
    return false;
  }

  const paramSegment = parts[3];
  const saltSegment = parts[4];
  const hashSegment = parts[5];
  if (!paramSegment || !saltSegment || !hashSegment) {
    return false;
  }

  const paramEntries = new Map<string, number>();
  for (const segment of paramSegment.split(',')) {
    const [key, rawValue] = segment.split('=');
    if (!key || !rawValue) return false;
    const parsed = Number.parseInt(rawValue, 10);
    if (!Number.isInteger(parsed) || parsed <= 0) return false;
    paramEntries.set(key, parsed);
  }

  const memory = paramEntries.get('m');
  const passes = paramEntries.get('t');
  const parallelism = paramEntries.get('p');
  if (!memory || !passes || !parallelism) {
    return false;
  }

  const salt = fromPhcBase64(saltSegment);
  const expectedTag = fromPhcBase64(hashSegment);
  if (salt.length < 8 || expectedTag.length < 16) {
    return false;
  }

  const derivedKey = await argon2Async('argon2id', {
    message: Buffer.from(plainPassword, 'utf8'),
    nonce: salt,
    parallelism,
    tagLength: expectedTag.length,
    memory,
    passes,
  });

  if (derivedKey.length !== expectedTag.length) {
    return false;
  }

  return crypto.timingSafeEqual(derivedKey, expectedTag);
}
