import { z } from 'zod';
import {
  ALL_ASPECT_RATIOS,
  DURATION_PRESETS,
  IMAGE_POST_ASPECT_RATIOS,
  PROJECT_STATUSES,
  PROJECT_TYPES,
  SUPPORTED_LANGUAGES,
  VIDEO_ASPECT_RATIOS,
  VISUAL_STYLE_PRESETS,
  type AspectRatio,
  type DurationPresetSec,
  type ProjectStatus,
  type ProjectType,
  type SupportedLanguage,
  type VisualStylePreset,
} from '../constants/presets.js';

export const uuidParamSchema = z.string().uuid('Invalid identifier');

const durationPresetSchema = z
  .number()
  .int()
  .refine(
    (val): val is DurationPresetSec =>
      (DURATION_PRESETS as readonly number[]).includes(val),
    { message: 'Duration preset must be one of 15, 30, 60, or 90 seconds' },
  );

export function isValidAspectRatioForProjectType(
  projectType: ProjectType,
  aspectRatio: AspectRatio,
): boolean {
  if (projectType === 'video_reel') {
    return (VIDEO_ASPECT_RATIOS as readonly string[]).includes(aspectRatio);
  }
  return (IMAGE_POST_ASPECT_RATIOS as readonly string[]).includes(aspectRatio);
}

export const createProjectSchema = z
  .object({
    projectType: z.enum(PROJECT_TYPES).default('video_reel'),
    title: z.string().trim().min(1, 'Project title is required').max(200),
    topic: z.string().trim().max(500).default(''),
    context: z.string().trim().max(5000).default(''),
    durationPresetSec: durationPresetSchema.default(30),
    aspectRatio: z.enum(ALL_ASPECT_RATIOS).optional(),
    visualStyle: z.enum(VISUAL_STYLE_PRESETS).default('cinematic'),
    voiceId: z.string().trim().min(1).max(64).default('rachel'),
    language: z.enum(SUPPORTED_LANGUAGES).default('en'),
  })
  .superRefine((data, ctx) => {
    const effectiveRatio: AspectRatio =
      data.aspectRatio ?? (data.projectType === 'video_reel' ? '9:16' : '1:1');
    if (!isValidAspectRatioForProjectType(data.projectType, effectiveRatio)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['aspectRatio'],
        message:
          data.projectType === 'video_reel'
            ? 'Video reel aspect ratio must be 9:16, 1:1, or 16:9'
            : 'Instagram image post aspect ratio must be 1:1 or 4:5',
      });
    }
  });

export const updateProjectSchema = z
  .object({
    projectType: z.enum(PROJECT_TYPES).optional(),
    title: z.string().trim().min(1, 'Project title cannot be empty').max(200).optional(),
    topic: z.string().trim().max(500).optional(),
    context: z.string().trim().max(5000).optional(),
    durationPresetSec: durationPresetSchema.optional(),
    aspectRatio: z.enum(ALL_ASPECT_RATIOS).optional(),
    visualStyle: z.enum(VISUAL_STYLE_PRESETS).optional(),
    voiceId: z.string().trim().min(1).max(64).optional(),
    language: z.enum(SUPPORTED_LANGUAGES).optional(),
    status: z.enum(PROJECT_STATUSES).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update a project',
  });

export interface ProjectDto {
  id: string;
  userId: string;
  projectType: ProjectType;
  title: string;
  topic: string;
  context: string;
  durationPresetSec: DurationPresetSec;
  aspectRatio: AspectRatio;
  visualStyle: VisualStylePreset;
  voiceId: string;
  language: SupportedLanguage;
  status: ProjectStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectHistoryEventDto {
  id: string;
  type: 'project_created' | 'project_updated' | 'media_uploaded';
  timestamp: string;
  summary: string;
  metadata?: Record<string, unknown>;
}

export interface DashboardSummaryDto {
  counts: {
    totalProjects: number;
    videoReelProjects: number;
    instagramImageProjects: number;
    totalMediaAssets: number;
    totalStorageBytes: number;
  };
  recentProjects: ProjectDto[];
  recentActivity: Array<{
    id: string;
    kind: 'project' | 'media';
    label: string;
    sublabel: string;
    timestamp: string;
    projectId: string | null;
  }>;
}
