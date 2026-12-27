import { z } from 'zod';
import {
  DURATION_PRESETS,
  GEMINI_TEXT_MODELS,
  MOTION_PRESETS,
  TEXT_PROVIDER_MODES,
  type DurationPresetSec,
  type JobStatus,
  type JobType,
  type MotionPreset,
  type PipelineStageCode,
} from '../constants/presets.js';

export interface ModelPricingRate {
  model: string;
  label: string;
  tierStatus: string;
  inputPerMillionUsd: number;
  outputPerMillionUsd: number;
  freeTierAvailable: boolean;
}

export const GEMINI_MODEL_PRICING: Record<string, ModelPricingRate> = {
  'gemini-3.5-flash-lite': {
    model: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite (Recommended)',
    tierStatus: 'Current GA',
    inputPerMillionUsd: 0.3,
    outputPerMillionUsd: 2.5,
    freeTierAvailable: true,
  },
  'gemini-3.6-flash': {
    model: 'gemini-3.6-flash',
    label: 'Gemini 3.6 Flash',
    tierStatus: 'Current (pricing doubles Jan 1, 2027)',
    inputPerMillionUsd: 0.75,
    outputPerMillionUsd: 3.75,
    freeTierAvailable: true,
  },
  'gemini-3.8-flash': {
    model: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash',
    tierStatus: 'Current (pricing doubles Jan 1, 2027)',
    inputPerMillionUsd: 0.75,
    outputPerMillionUsd: 3.75,
    freeTierAvailable: true,
  },
  'gemini-4-hydrogen': {
    model: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    tierStatus: 'Current High-Capability',
    inputPerMillionUsd: 1.5,
    outputPerMillionUsd: 7.5,
    freeTierAvailable: true,
  },
};

export const MAX_TEXT_STAGE_INPUT_TOKENS = 6_000;
export const MAX_TEXT_STAGE_OUTPUT_TOKENS = 8_192;

export function getModelPricingRate(model: string): ModelPricingRate {
  if (!Object.hasOwn(GEMINI_MODEL_PRICING, model)) {
    throw new Error(
      `Refusing unpriced AI model "${model}": model must exist in GEMINI_MODEL_PRICING`,
    );
  }
  return GEMINI_MODEL_PRICING[model]!;
}

function roundUsdMicros(amount: number): number {
  return Math.round(Math.max(0, amount) * 1_000_000) / 1_000_000;
}

/**
 * Computes actual token spend for a model, where outputTokensIncludingThinking MUST include
 * both visible candidate tokens and Gemini thinking tokens (`thoughtsTokenCount`).
 */
export function calculateActualTextCostUsd(
  model: string,
  inputTokens: number,
  outputTokensIncludingThinking: number,
): number {
  const rate = getModelPricingRate(model);
  const inputCost = (Math.max(0, inputTokens) / 1_000_000) * rate.inputPerMillionUsd;
  const outputCost =
    (Math.max(0, outputTokensIncludingThinking) / 1_000_000) * rate.outputPerMillionUsd;
  return roundUsdMicros(inputCost + outputCost);
}

/**
 * Reserves the worst-case stage cost upfront, bounding maxOutputTokens (candidate + thinking)
 * to MAX_TEXT_STAGE_OUTPUT_TOKENS and refusing any unpriced model.
 */
export function estimateMaxTextStageCostUsd(
  model: string,
  maxInputTokens = MAX_TEXT_STAGE_INPUT_TOKENS,
  maxOutputTokensIncludingThinking = MAX_TEXT_STAGE_OUTPUT_TOKENS,
): number {
  const raw = calculateActualTextCostUsd(
    model,
    maxInputTokens,
    maxOutputTokensIncludingThinking,
  );
  return Math.max(0.005, roundUsdMicros(raw * 1.1));
}

export interface DurationToleranceBounds {
  presetSec: DurationPresetSec;
  minSec: number;
  maxSec: number;
  minWords: number;
  maxWords: number;
}

export function getDurationToleranceBounds(presetSec: DurationPresetSec): DurationToleranceBounds {
  const minSec = Math.max(15, Math.round(presetSec * 0.85));
  const maxSec =
    presetSec === 15 ? 18 : Math.min(90, Math.round(presetSec * 1.15));
  return {
    presetSec,
    minSec,
    maxSec,
    minWords: Math.max(12, Math.round(minSec * 1.0)),
    maxWords: Math.round(maxSec * 4.0),
  };
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function validateScriptFitsDuration(
  estimatedDurationSec: number,
  fullNarration: string,
  presetSec: DurationPresetSec,
): { ok: true; wordCount: number } | { ok: false; message: string } {
  const bounds = getDurationToleranceBounds(presetSec);
  const wordCount = countWords(fullNarration);
  if (estimatedDurationSec < bounds.minSec || estimatedDurationSec > bounds.maxSec) {
    return {
      ok: false,
      message: `Script estimated duration (${estimatedDurationSec}s) must fit ${presetSec}s preset bounds (${bounds.minSec}s–${bounds.maxSec}s).`,
    };
  }
  if (wordCount < bounds.minWords || wordCount > bounds.maxWords) {
    return {
      ok: false,
      message: `Script narration (${wordCount} words) does not fit ${presetSec}s preset pace (${bounds.minWords}–${bounds.maxWords} words).`,
    };
  }
  return { ok: true, wordCount };
}

export function validateStoryboardFitsDuration(
  scenes: ReadonlyArray<{ estimatedDurationSec: number }>,
  presetSec: DurationPresetSec,
): { ok: true; totalDurationSec: number } | { ok: false; message: string } {
  const bounds = getDurationToleranceBounds(presetSec);
  const totalDurationSec = scenes.reduce((sum, s) => sum + s.estimatedDurationSec, 0);
  if (totalDurationSec < bounds.minSec || totalDurationSec > bounds.maxSec) {
    return {
      ok: false,
      message: `Storyboard total duration (${totalDurationSec}s) must fit ${presetSec}s preset bounds (${bounds.minSec}s–${bounds.maxSec}s).`,
    };
  }
  return { ok: true, totalDurationSec };
}

export const enhancedBriefSchema = z.object({
  refinedTopic: z.string().trim().min(5).max(300),
  targetAudience: z.string().trim().min(3).max(200),
  coreAngle: z.string().trim().min(5).max(300),
  visualTone: z.string().trim().min(3).max(200),
  callToAction: z.string().trim().min(3).max(200),
  keyPoints: z.array(z.string().trim().min(2).max(200)).min(2).max(6),
});
export type EnhancedBriefDto = z.infer<typeof enhancedBriefSchema>;

export const generatedScriptOutputSchema = z.object({
  title: z.string().trim().min(3).max(200),
  hook: z.string().trim().min(5).max(600),
  body: z.string().trim().min(10).max(4000),
  cta: z.string().trim().min(3).max(500),
  fullNarration: z.string().trim().min(10).max(5000),
  estimatedDurationSec: z.number().int().min(15).max(90),
});
export type GeneratedScriptOutput = z.infer<typeof generatedScriptOutputSchema>;

export const storyboardSceneInputSchema = z.object({
  sceneOrder: z.number().int().min(1).max(12),
  narrationText: z.string().trim().min(3).max(1500),
  visualPrompt: z.string().trim().min(5).max(1500),
  motionPreset: z.enum(MOTION_PRESETS),
  estimatedDurationSec: z.number().int().min(1).max(90),
});

export const generatedStoryboardOutputSchema = z.object({
  scenes: z.array(storyboardSceneInputSchema).min(1).max(12),
});
export type GeneratedStoryboardOutput = z.infer<typeof generatedStoryboardOutputSchema>;

export const editScriptSchema = z.object({
  title: z.string().trim().min(1).max(200),
  hook: z.string().trim().min(1).max(600),
  body: z.string().trim().min(1).max(4000),
  cta: z.string().trim().min(1).max(500),
  fullNarration: z.string().trim().min(1).max(5000),
  estimatedDurationSec: z.coerce.number().int().min(15).max(90),
});
export type EditScriptInput = z.infer<typeof editScriptSchema>;

export const editStoryboardSchema = z.object({
  scenes: z.array(storyboardSceneInputSchema).min(1).max(12),
});
export type EditStoryboardInput = z.infer<typeof editStoryboardSchema>;

export const approveScriptSchema = z.object({
  generateStoryboardNow: z.boolean().default(false),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
});

export const retryUnknownJobSchema = z.object({
  confirmMayChargeAgain: z.literal(true, {
    errorMap: () => ({
      message: 'You must confirm that retrying an UNKNOWN stage may result in an additional charge',
    }),
  }),
});

export const generateStudioRequestSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
});

export const textProviderConfigSchema = z.object({
  provider: z.enum(TEXT_PROVIDER_MODES),
  model: z.enum(GEMINI_TEXT_MODELS),
  durationPresetSec: z.union([
    z.literal(DURATION_PRESETS[0]),
    z.literal(DURATION_PRESETS[1]),
    z.literal(DURATION_PRESETS[2]),
    z.literal(DURATION_PRESETS[3]),
  ]),
});

export type VersionSource = 'ai' | 'user_edit';

export interface ScriptDto {
  id: string;
  userId: string;
  projectId: string;
  jobId: string | null;
  parentScriptId: string | null;
  version: number;
  title: string;
  hook: string;
  body: string;
  cta: string;
  fullNarration: string;
  estimatedDurationSec: number;
  wordCount: number;
  enhancedBrief: EnhancedBriefDto | null;
  source: VersionSource;
  isApproved: boolean;
  approvedAt: string | null;
  supersededAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StoryboardSceneDto {
  id: string;
  userId: string;
  projectId: string;
  storyboardId: string;
  sceneOrder: number;
  narrationText: string;
  visualPrompt: string;
  motionPreset: MotionPreset;
  estimatedDurationSec: number;
  createdAt: string;
  updatedAt: string;
}

export interface StoryboardDto {
  id: string;
  userId: string;
  projectId: string;
  scriptId: string;
  jobId: string | null;
  parentStoryboardId: string | null;
  version: number;
  totalDurationSec: number;
  sceneCount: number;
  source: VersionSource;
  isApproved: boolean;
  isOutdated: boolean;
  outdatedReason: string | null;
  approvedAt: string | null;
  supersededAt: string | null;
  createdAt: string;
  updatedAt: string;
  scenes: StoryboardSceneDto[];
}

export interface StudioJobSummaryDto {
  id: string;
  jobType: JobType;
  currentStage: PipelineStageCode;
  status: JobStatus;
  enqueueStatus: 'pending' | 'enqueued' | 'failed';
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StudioRegenLimitsDto {
  scriptGenerationsUsed: number;
  scriptGenerationsMax: number;
  storyboardGenerationsUsed: number;
  storyboardGenerationsMax: number;
}

export interface StudioBudgetStatusDto {
  aiGenerationEnabled: boolean;
  textProvider: 'fake' | 'gemini';
  textModel: string;
  timezone: string;
  usageDateIst: string;
  nextResetAt: string;
  userCapUsd: number;
  userSpentUsd: number;
  userRemainingUsd: number;
  globalCapUsd: number;
  globalSpentUsd: number;
  globalRemainingUsd: number;
}

export interface ProjectStudioStateDto {
  projectId: string;
  scripts: ScriptDto[];
  storyboards: StoryboardDto[];
  latestEnhancedBrief: EnhancedBriefDto | null;
  latestJob: StudioJobSummaryDto | null;
  regenerationLimits: StudioRegenLimitsDto;
  budget: StudioBudgetStatusDto;
  durationBounds: DurationToleranceBounds;
}
