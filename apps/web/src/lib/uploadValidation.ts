import {
  ALLOWED_UPLOAD_MIME_TYPES,
  DEFAULT_MAX_IMAGE_UPLOAD_MB,
  DEFAULT_MAX_VIDEO_AUDIO_UPLOAD_MB,
  isImageMimeType,
} from '@creatiq/shared';

const ALLOWED_SET = new Set<string>(ALLOWED_UPLOAD_MIME_TYPES);

export const UPLOAD_LIMITS_HINT = `Allowed: PNG, JPEG, WebP (up to ${DEFAULT_MAX_IMAGE_UPLOAD_MB} MB) and MP4, MP3, WAV (up to ${DEFAULT_MAX_VIDEO_AUDIO_UPLOAD_MB} MB).`;

export function validateClientUploadSelection(file: File): string | null {
  if (file.size <= 0) {
    return 'Selected file is empty.';
  }

  const normalizedMime = file.type.split(';')[0]?.trim().toLowerCase() ?? '';
  if (normalizedMime && !ALLOWED_SET.has(normalizedMime)) {
    return `Unsupported file type (${normalizedMime}). ${UPLOAD_LIMITS_HINT}`;
  }

  const isImage = normalizedMime
    ? isImageMimeType(normalizedMime)
    : /\.(png|jpe?g|webp)$/i.test(file.name);
  const maxMb = isImage ? DEFAULT_MAX_IMAGE_UPLOAD_MB : DEFAULT_MAX_VIDEO_AUDIO_UPLOAD_MB;
  const maxBytes = maxMb * 1024 * 1024;

  if (file.size > maxBytes) {
    return `${isImage ? 'Image' : 'Video/audio'} file exceeds the ${maxMb} MB upload limit.`;
  }

  return null;
}
