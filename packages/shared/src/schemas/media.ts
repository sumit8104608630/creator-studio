import { z } from 'zod';
import {
  ALLOWED_UPLOAD_MIME_TYPES,
  MEDIA_ASSET_TYPES,
  type MediaAssetType,
} from '../constants/presets.js';

export const mediaAssetQuerySchema = z.object({
  projectId: z.string().uuid().optional(),
  assetType: z.enum(MEDIA_ASSET_TYPES).optional(),
});

export const uploadMediaMetaSchema = z.object({
  projectId: z.string().uuid().optional(),
  assetType: z.enum(MEDIA_ASSET_TYPES).default('user_upload'),
});

export const ALLOWED_UPLOAD_MIME_SET: ReadonlySet<string> = new Set(
  ALLOWED_UPLOAD_MIME_TYPES,
);

export interface MediaAssetDto {
  id: string;
  userId: string;
  projectId: string | null;
  projectTitle: string | null;
  assetType: MediaAssetType;
  originalFilename: string;
  mimeType: string;
  byteSize: number;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  provider: string | null;
  model: string | null;
  resourceType: 'image' | 'video' | null;
  deliveryType: string | null;
  format: string | null;
  duration: number | null;
  streamUrl: string;
  downloadUrl: string;
  createdAt: string;
}
