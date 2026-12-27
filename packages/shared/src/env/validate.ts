import { z } from 'zod';
import { GEMINI_MODEL_PRICING } from '../schemas/studio.js';

const booleanFromEnv = z
  .union([z.boolean(), z.string()])
  .transform((val) => {
    if (typeof val === 'boolean') return val;
    const normalized = val.trim().toLowerCase();
    return normalized === 'true' || normalized === '1';
  });

const baseBackendSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_NAME: z.string().min(1).default('Creatiq'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  DATABASE_URL_TEST: z.string().optional().default(''),
  DATABASE_SSL: booleanFromEnv.default(false),
  REDIS_URL: z.string().optional().default(''),
  REDIS_HOST: z.string().min(1).default('127.0.0.1'),
  REDIS_PORT: z.coerce.number().int().min(1).max(65535).default(6379),
  REDIS_PASSWORD: z.string().optional().default(''),
  QUEUE_PREFIX: z.string().min(1).default('bull'),
  EMAIL_MOCK_MODE: booleanFromEnv.default(true),
  EMAIL_SERVICE_URL: z.string().optional().default(''),
  EMAIL_SERVICE_API_KEY: z.string().optional().default(''),
  EMAIL_SERVICE_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30000).default(8000),
  STORAGE_ROOT: z.string().min(1).default('./storage'),
  STORAGE_DRIVER: z.enum(['local', 'cloudinary']).default('local'),
  CLOUDINARY_CLOUD_NAME: z.string().optional().default(''),
  CLOUDINARY_API_KEY: z.string().optional().default(''),
  CLOUDINARY_API_SECRET: z.string().optional().default(''),
  CLOUDINARY_FOLDER: z.string().optional().default(''),
  MAX_IMAGE_UPLOAD_MB: z.coerce.number().int().min(1).max(50).default(10),
  MAX_VIDEO_AUDIO_UPLOAD_MB: z.coerce.number().int().min(1).max(500).default(100),
  MAX_USER_STORAGE_MB: z.coerce.number().int().min(10).max(50000).default(500),
  CLOUDINARY_CREDIT_WARN_PCT: z.coerce.number().int().min(1).max(100).default(80),
  ARGON2_MEMORY_KIB: z.coerce.number().int().min(19456).default(19456),
  ARGON2_PASSES: z.coerce.number().int().min(2).default(2),
  ARGON2_PARALLELISM: z.coerce.number().int().min(1).default(1),
  MAX_UPLOAD_MB: z.coerce.number().int().min(1).max(100).default(25),
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_TEXT_MODEL: z
    .string()
    .min(1)
    .default('gemini-3.5-flash-lite')
    .refine((model) => Object.hasOwn(GEMINI_MODEL_PRICING, model), {
      message: 'GEMINI_TEXT_MODEL must have an explicit rate in GEMINI_MODEL_PRICING',
    }),
  GEMINI_IMAGE_MODEL: z.string().min(1).default('gemini-2.5-flash-image'),
  AI_TEXT_PROVIDER: z.enum(['fake', 'gemini']).default('fake'),
  GEMINI_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(25000),
  ELEVENLABS_API_KEY: z.string().optional().default(''),
  MAX_SCENES_PER_VIDEO: z.coerce.number().int().positive().default(12),
  DAILY_JOB_LIMIT: z.coerce.number().int().positive().default(10),
  MAX_SCRIPT_REGENS: z.coerce.number().int().positive().default(3),
  MAX_STORYBOARD_REGENS: z.coerce.number().int().positive().default(3),
  AI_GENERATION_ENABLED: booleanFromEnv.default(true),
  MAX_DAILY_USER_COST_USD: z.coerce.number().positive().default(0.5),
  MAX_DAILY_GLOBAL_COST_USD: z.coerce.number().positive().default(3),
  BUDGET_TIMEZONE: z.string().min(1).default('Asia/Kolkata'),
});

const LOCALHOST_HOSTNAMES = new Set([
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
  '::1',
  '[::1]',
]);

function enforceProductionSafety(
  data: z.infer<typeof baseBackendSchema>,
  ctx: z.RefinementCtx,
) {
  if (data.NODE_ENV === 'production' && data.STORAGE_DRIVER === 'local') {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['STORAGE_DRIVER'],
      message: 'STORAGE_DRIVER=local cannot be used when NODE_ENV=production',
    });
  }

  if (data.STORAGE_DRIVER === 'cloudinary') {
    if (!data.CLOUDINARY_CLOUD_NAME.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CLOUDINARY_CLOUD_NAME'],
        message: 'CLOUDINARY_CLOUD_NAME is required when STORAGE_DRIVER=cloudinary',
      });
    }
    if (!data.CLOUDINARY_API_KEY.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CLOUDINARY_API_KEY'],
        message: 'CLOUDINARY_API_KEY is required when STORAGE_DRIVER=cloudinary',
      });
    }
    if (!data.CLOUDINARY_API_SECRET.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CLOUDINARY_API_SECRET'],
        message: 'CLOUDINARY_API_SECRET is required when STORAGE_DRIVER=cloudinary',
      });
    }
    if (!data.CLOUDINARY_FOLDER.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['CLOUDINARY_FOLDER'],
        message: 'CLOUDINARY_FOLDER is required when STORAGE_DRIVER=cloudinary',
      });
    }
  }

  if (data.NODE_ENV === 'production' && data.EMAIL_MOCK_MODE) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['EMAIL_MOCK_MODE'],
      message: 'EMAIL_MOCK_MODE cannot be enabled when NODE_ENV=production',
    });
  }

  if (data.NODE_ENV === 'production') {
    if (!data.EMAIL_SERVICE_URL) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['EMAIL_SERVICE_URL'],
        message: 'EMAIL_SERVICE_URL is required when NODE_ENV=production',
      });
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(data.EMAIL_SERVICE_URL);
    } catch {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['EMAIL_SERVICE_URL'],
        message: 'EMAIL_SERVICE_URL must be a valid URL when NODE_ENV=production',
      });
      return;
    }

    if (parsedUrl.protocol !== 'https:') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['EMAIL_SERVICE_URL'],
        message: 'EMAIL_SERVICE_URL must use https:// when NODE_ENV=production',
      });
    }

    const hostname = parsedUrl.hostname.toLowerCase();
    if (LOCALHOST_HOSTNAMES.has(hostname) || hostname.endsWith('.localhost')) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['EMAIL_SERVICE_URL'],
        message: 'EMAIL_SERVICE_URL cannot point to localhost when NODE_ENV=production',
      });
    }
  }
}

export const apiEnvSchema = baseBackendSchema
  .extend({
    API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    WEB_URL: z.string().url().default('http://localhost:3000'),
    SESSION_SECRET: z.string().min(16).default('dev-session-secret-change-me-123456'),
    SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
    COOKIE_SECURE: booleanFromEnv.default(false),
  })
  .superRefine((data, ctx) => {
    enforceProductionSafety(data, ctx);
    if (
      data.NODE_ENV === 'production' &&
      data.SESSION_SECRET.includes('change-me')
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['SESSION_SECRET'],
        message: 'Production SESSION_SECRET must not use default placeholder',
      });
    }
  });

export const workerEnvSchema = baseBackendSchema
  .extend({
    WORKER_RENDER_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(1),
  })
  .superRefine(enforceProductionSafety);

export type ApiEnv = z.infer<typeof apiEnvSchema>;
export type WorkerEnv = z.infer<typeof workerEnvSchema>;

export function parseApiEnv(raw: NodeJS.ProcessEnv): ApiEnv {
  return apiEnvSchema.parse(raw);
}

export function parseWorkerEnv(raw: NodeJS.ProcessEnv): WorkerEnv {
  return workerEnvSchema.parse(raw);
}

export function resolvePostgresSsl(
  databaseUrl: string,
  databaseSsl: boolean,
): false | { rejectUnauthorized: boolean } {
  const requiresSsl =
    databaseSsl ||
    databaseUrl.includes('sslmode=require') ||
    databaseUrl.includes('.render.com');
  return requiresSsl ? { rejectUnauthorized: false } : false;
}
