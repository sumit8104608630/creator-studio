import { v2 as cloudinary } from 'cloudinary';
import { env } from '../config/env.js';
import { logger } from './logger.js';

let lastCheckedAtMs = 0;
const CHECK_INTERVAL_MS = 5 * 60 * 1000;

interface CloudinaryUsagePayload {
  credits?: {
    usage?: number;
    limit?: number;
    used_percent?: number;
  };
}

/**
 * Queries Cloudinary Admin usage metrics periodically when CLOUDINARY driver is active
 * and emits a warning log when monthly credit consumption reaches CLOUDINARY_CREDIT_WARN_PCT (default 80%).
 */
export async function checkCloudinaryCreditUsageWarning(force = false): Promise<{
  checked: boolean;
  usedPercent: number | null;
  warningTriggered: boolean;
}> {
  if (env.STORAGE_DRIVER !== 'cloudinary') {
    return { checked: false, usedPercent: null, warningTriggered: false };
  }

  const now = Date.now();
  if (!force && now - lastCheckedAtMs < CHECK_INTERVAL_MS) {
    return { checked: false, usedPercent: null, warningTriggered: false };
  }
  lastCheckedAtMs = now;

  try {
    cloudinary.config({
      cloud_name: env.CLOUDINARY_CLOUD_NAME,
      api_key: env.CLOUDINARY_API_KEY,
      api_secret: env.CLOUDINARY_API_SECRET,
      secure: true,
    });

    const usage = (await cloudinary.api.usage()) as CloudinaryUsagePayload;
    const usedPercent =
      typeof usage.credits?.used_percent === 'number' ? usage.credits.used_percent : null;
    const warningTriggered =
      usedPercent !== null && usedPercent >= env.CLOUDINARY_CREDIT_WARN_PCT;

    if (warningTriggered) {
      logger.warn('Cloudinary monthly credit usage reached warning threshold', {
        usedPercent,
        warnThresholdPct: env.CLOUDINARY_CREDIT_WARN_PCT,
        creditsUsed: usage.credits?.usage ?? null,
        creditsLimit: usage.credits?.limit ?? null,
      });
    }

    return {
      checked: true,
      usedPercent,
      warningTriggered,
    };
  } catch (err) {
    logger.warn('Unable to fetch Cloudinary monthly credit usage', {
      error: err instanceof Error ? err.message : String(err),
    });
    return { checked: false, usedPercent: null, warningTriggered: false };
  }
}
