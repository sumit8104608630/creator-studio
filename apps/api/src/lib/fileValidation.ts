import fs from 'node:fs/promises';
import {
  ALLOWED_UPLOAD_MIME_TYPES,
  cloudinaryResourceTypeForMime,
  isImageMimeType,
  type AllowedUploadMimeType,
  type CloudinaryResourceType,
} from '@creatiq/shared';
import { AppError } from '../middleware/errorHandler.js';

const ALLOWED_SET = new Set<string>(ALLOWED_UPLOAD_MIME_TYPES);

const MIME_ALIAS_MAP: Record<string, AllowedUploadMimeType> = {
  'audio/mp3': 'audio/mpeg',
  'audio/x-mpeg': 'audio/mpeg',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/vnd.wave': 'audio/wav',
  'image/jpg': 'image/jpeg',
};

export function normalizeDeclaredMimeType(mimeType: string | undefined): string {
  const normalized = (mimeType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  return MIME_ALIAS_MAP[normalized] ?? normalized;
}

export async function readMagicHeaderBytes(filePath: string, maxBytes = 32): Promise<Buffer> {
  const handle = await fs.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(maxBytes);
    const { bytesRead } = await handle.read(buffer, 0, maxBytes, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

export function detectMagicMimeType(header: Buffer): AllowedUploadMimeType | null {
  if (header.length >= 8) {
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      header[0] === 0x89 &&
      header[1] === 0x50 &&
      header[2] === 0x4e &&
      header[3] === 0x47 &&
      header[4] === 0x0d &&
      header[5] === 0x0a &&
      header[6] === 0x1a &&
      header[7] === 0x0a
    ) {
      return 'image/png';
    }
  }

  if (header.length >= 3) {
    // JPEG: FF D8 FF
    if (header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
      return 'image/jpeg';
    }
  }

  if (header.length >= 12) {
    const riff = header.subarray(0, 4).toString('ascii');
    const fourCc = header.subarray(8, 12).toString('ascii');
    if (riff === 'RIFF' && fourCc === 'WEBP') {
      return 'image/webp';
    }
    if (riff === 'RIFF' && fourCc === 'WAVE') {
      return 'audio/wav';
    }
  }

  if (header.length >= 8) {
    // MP4 / ISO BMFF: offset 4..8 == 'ftyp'
    const boxType = header.subarray(4, 8).toString('ascii');
    if (boxType === 'ftyp') {
      return 'video/mp4';
    }
  }

  if (header.length >= 3) {
    // MP3 with ID3v2 header
    if (header.subarray(0, 3).toString('ascii') === 'ID3') {
      return 'audio/mpeg';
    }
  }

  if (header.length >= 2) {
    // Raw MP3 MPEG audio frame sync: 11111111 111xxxxx (and layer != 00)
    const byte0 = header[0]!;
    const byte1 = header[1]!;
    if (byte0 === 0xff && (byte1 & 0xe0) === 0xe0 && (byte1 & 0x06) !== 0x00) {
      return 'audio/mpeg';
    }
  }

  return null;
}

export interface ValidatedUploadFile {
  detectedMimeType: AllowedUploadMimeType;
  resourceType: CloudinaryResourceType;
  byteSize: number;
  format: string;
}

const MIME_TO_FORMAT: Record<AllowedUploadMimeType, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
};

export async function validateUploadedTempFile(params: {
  filePath: string;
  declaredMimeType?: string;
  byteSize: number;
  maxImageUploadMb: number;
  maxVideoAudioUploadMb: number;
}): Promise<ValidatedUploadFile> {
  if (!Number.isFinite(params.byteSize) || params.byteSize <= 0) {
    throw new AppError(400, 'EMPTY_FILE', 'Uploaded file is empty');
  }

  const header = await readMagicHeaderBytes(params.filePath, 32);
  const detectedMimeType = detectMagicMimeType(header);
  if (!detectedMimeType) {
    throw new AppError(
      400,
      'INVALID_FILE_SIGNATURE',
      'File signature is invalid or unsupported. Allowed types: PNG, JPEG, WebP, MP4, MP3, WAV.',
    );
  }

  const normalizedDeclared = normalizeDeclaredMimeType(params.declaredMimeType);
  if (
    normalizedDeclared &&
    normalizedDeclared !== 'application/octet-stream' &&
    (!ALLOWED_SET.has(normalizedDeclared) || normalizedDeclared !== detectedMimeType)
  ) {
    throw new AppError(
      400,
      'INVALID_FILE_TYPE',
      `File type mismatch: declared ${normalizedDeclared}, detected ${detectedMimeType}`,
    );
  }

  const isImg = isImageMimeType(detectedMimeType);
  const limitMb = isImg ? params.maxImageUploadMb : params.maxVideoAudioUploadMb;
  const maxBytes = limitMb * 1024 * 1024;
  if (params.byteSize > maxBytes) {
    throw new AppError(
      413,
      'FILE_TOO_LARGE',
      `${isImg ? 'Image' : 'Video/audio'} upload exceeds maximum allowed size of ${limitMb} MB`,
    );
  }

  return {
    detectedMimeType,
    resourceType: cloudinaryResourceTypeForMime(detectedMimeType),
    byteSize: params.byteSize,
    format: MIME_TO_FORMAT[detectedMimeType],
  };
}
