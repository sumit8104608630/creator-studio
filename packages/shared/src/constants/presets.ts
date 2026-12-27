export const PROJECT_TYPES = ['video_reel', 'instagram_image_post'] as const;
export type ProjectType = (typeof PROJECT_TYPES)[number];

export const PROJECT_STATUSES = ['draft', 'active', 'completed'] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const DURATION_PRESETS = [15, 30, 60, 90] as const;
export type DurationPresetSec = (typeof DURATION_PRESETS)[number];

export const VIDEO_ASPECT_RATIOS = ['9:16', '1:1', '16:9'] as const;
export type VideoAspectRatio = (typeof VIDEO_ASPECT_RATIOS)[number];

export const IMAGE_POST_ASPECT_RATIOS = ['1:1', '4:5'] as const;
export type ImagePostAspectRatio = (typeof IMAGE_POST_ASPECT_RATIOS)[number];

export const ALL_ASPECT_RATIOS = ['9:16', '1:1', '16:9', '4:5'] as const;
export type AspectRatio = (typeof ALL_ASPECT_RATIOS)[number];

export const MEDIA_ASSET_TYPES = [
  'scene_image',
  'scene_audio',
  'social_bg',
  'social_composed',
  'rendered_video',
  'user_upload',
] as const;
export type MediaAssetType = (typeof MEDIA_ASSET_TYPES)[number];

export const ALLOWED_UPLOAD_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'video/mp4',
  'audio/mpeg',
  'audio/wav',
] as const;
export type AllowedUploadMimeType = (typeof ALLOWED_UPLOAD_MIME_TYPES)[number];

export const DEFAULT_MAX_IMAGE_UPLOAD_MB = 10;
export const DEFAULT_MAX_VIDEO_AUDIO_UPLOAD_MB = 100;
export const DEFAULT_MAX_USER_STORAGE_MB = 500;

export const CLOUDINARY_RESOURCE_TYPES = ['image', 'video'] as const;
export type CloudinaryResourceType = (typeof CLOUDINARY_RESOURCE_TYPES)[number];

export const CLOUDINARY_DELIVERY_TYPES = ['authenticated'] as const;
export type CloudinaryDeliveryType = (typeof CLOUDINARY_DELIVERY_TYPES)[number];

export function isImageMimeType(mimeType: string): boolean {
  return mimeType === 'image/png' || mimeType === 'image/jpeg' || mimeType === 'image/webp';
}

export function cloudinaryResourceTypeForMime(mimeType: string): CloudinaryResourceType {
  return isImageMimeType(mimeType) ? 'image' : 'video';
}

export const OTP_PURPOSES = ['register', 'reset_password'] as const;
export type OtpPurpose = (typeof OTP_PURPOSES)[number];

export const OTP_POLICY = {
  TTL_MINUTES: 15,
  RESEND_COOLDOWN_SEC: 60,
  MAX_SEND_COUNT: 5,
  MAX_VERIFY_ATTEMPTS: 5,
} as const;

export const VISUAL_STYLE_PRESETS = [
  'cinematic',
  'photorealistic',
  'minimalist',
  'illustration',
  'editorial',
] as const;
export type VisualStylePreset = (typeof VISUAL_STYLE_PRESETS)[number];

export const SUPPORTED_LANGUAGES = ['en'] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export const MOTION_PRESETS = [
  'zoom_in',
  'zoom_out',
  'pan_left',
  'pan_right',
  'static',
] as const;
export type MotionPreset = (typeof MOTION_PRESETS)[number];

export const TEXT_PROVIDER_MODES = ['fake', 'gemini'] as const;
export type TextProviderMode = (typeof TEXT_PROVIDER_MODES)[number];

export const GEMINI_TEXT_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.6-flash',
  'gemini-3.8-flash',
  'gemini-4-hydrogen',
] as const;
export type GeminiTextModelId = (typeof GEMINI_TEXT_MODELS)[number];

export const PIPELINE_STAGES = [
  'P1',
  'P2',
  'P3',
  'P4',
  'P5',
  'P6',
  'P8',
  'P9',
  'P10',
  'P11',
] as const;
export type PipelineStageCode = (typeof PIPELINE_STAGES)[number];

export const JOB_TYPES = [
  'video_generation',
  'social_post_generation',
  'fake_test',
] as const;
export type JobType = (typeof JOB_TYPES)[number];

export const JOB_STATUSES = [
  'PENDING',
  'VALIDATING',
  'PROMPTING',
  'AWAITING_SCRIPT_APPROVAL',
  'STORYBOARDING',
  'AWAITING_STORYBOARD_APPROVAL',
  'GENERATING_VISUALS',
  'GENERATING_AUDIO',
  'RENDERING',
  'QUALITY_CHECK',
  'COMPLETED',
  'FAILED',
  'UNKNOWN',
  'CANCELLED',
] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const SYSTEM_QUEUES = {
  HEALTH: 'system-health',
  VIDEO_PIPELINE: 'video-pipeline',
  SOCIAL_RENDER: 'social-render',
  CLEANUP: 'storage-cleanup',
  FAKE_TEST: 'fake-test',
} as const;

export interface CuratedVoiceOption {
  id: string;
  label: string;
  description: string;
}

/**
 * Curated ElevenLabs voice placeholders for MVP (V13 basic selection).
 * Actual provider voice IDs will be verified and wired in Phase 3/5.
 */
export const CURATED_ELEVENLABS_VOICES: readonly CuratedVoiceOption[] = [
  { id: 'rachel', label: 'Rachel', description: 'Warm, clear narration' },
  { id: 'adam', label: 'Adam', description: 'Deep, confident explainer' },
  { id: 'bella', label: 'Bella', description: 'Energetic social storyteller' },
  { id: 'josh', label: 'Josh', description: 'Conversational modern creator' },
] as const;
