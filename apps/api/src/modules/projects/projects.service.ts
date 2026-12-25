import {
  isValidAspectRatioForProjectType,
  type AspectRatio,
  type DashboardSummaryDto,
  type DurationPresetSec,
  type ProjectDto,
  type ProjectHistoryEventDto,
  type ProjectStatus,
  type ProjectType,
  type SupportedLanguage,
  type VisualStylePreset,
} from '@creatiq/shared';
import { env } from '../../config/env.js';
import { query, withTransaction } from '../../db/pool.js';
import { hasCloudinarySchemaColumns } from '../../db/schemaCapabilities.js';
import { buildProjectRootRelativePath } from '../../lib/storage.js';
import { AppError } from '../../middleware/errorHandler.js';
import {
  executeImmediateCleanupWithOutboxFallback,
  insertOutboxCleanupEntries,
  type OutboxEnqueueInput,
} from '../../services/cleanupOutbox.js';

interface ProjectRow {
  id: string;
  user_id: string;
  project_type: ProjectType;
  title: string;
  topic: string;
  context: string;
  duration_preset_sec: DurationPresetSec;
  aspect_ratio: AspectRatio;
  visual_style: VisualStylePreset;
  voice_id: string;
  language: SupportedLanguage;
  status: ProjectStatus;
  created_at: Date | string;
  updated_at: Date | string;
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function mapProjectRowToDto(row: ProjectRow): ProjectDto {
  return {
    id: row.id,
    userId: row.user_id,
    projectType: row.project_type,
    title: row.title,
    topic: row.topic,
    context: row.context,
    durationPresetSec: row.duration_preset_sec,
    aspectRatio: row.aspect_ratio,
    visualStyle: row.visual_style,
    voiceId: row.voice_id,
    language: row.language,
    status: row.status,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export async function getDashboardSummary(userId: string): Promise<DashboardSummaryDto> {
  const [countsRes, recentProjectsRes, recentMediaRes] = await Promise.all([
    query<{
      total_projects: string;
      video_reel_projects: string;
      instagram_image_projects: string;
      total_media_assets: string;
      total_storage_bytes: string;
    }>(
      `
      SELECT
        (SELECT COUNT(*) FROM projects WHERE user_id = $1) AS total_projects,
        (SELECT COUNT(*) FROM projects WHERE user_id = $1 AND project_type = 'video_reel') AS video_reel_projects,
        (SELECT COUNT(*) FROM projects WHERE user_id = $1 AND project_type = 'instagram_image_post') AS instagram_image_projects,
        (SELECT COUNT(*) FROM media_assets WHERE user_id = $1) AS total_media_assets,
        (SELECT COALESCE(SUM(byte_size), 0) FROM media_assets WHERE user_id = $1) AS total_storage_bytes
      `,
      [userId],
    ),
    query<ProjectRow>(
      `
      SELECT id, user_id, project_type, title, topic, context,
             duration_preset_sec, aspect_ratio, visual_style, voice_id,
             language, status, created_at, updated_at
      FROM projects
      WHERE user_id = $1
      ORDER BY updated_at DESC
      LIMIT 6
      `,
      [userId],
    ),
    query<{
      id: string;
      project_id: string | null;
      asset_type: string;
      original_filename: string;
      created_at: Date | string;
    }>(
      `
      SELECT id, project_id, asset_type, original_filename, created_at
      FROM media_assets
      WHERE user_id = $1
      ORDER BY created_at DESC
      LIMIT 6
      `,
      [userId],
    ),
  ]);

  const counts = countsRes.rows[0];
  const recentProjects = recentProjectsRes.rows.map(mapProjectRowToDto);

  const activity = [
    ...recentProjects.map((project) => ({
      id: `project-${project.id}`,
      kind: 'project' as const,
      label: project.title,
      sublabel:
        project.projectType === 'video_reel'
          ? `Video Reel · ${project.aspectRatio} · ${project.durationPresetSec}s`
          : `Instagram Image Post · ${project.aspectRatio}`,
      timestamp: project.updatedAt,
      projectId: project.id,
    })),
    ...recentMediaRes.rows.map((asset) => ({
      id: `media-${asset.id}`,
      kind: 'media' as const,
      label: asset.original_filename || asset.asset_type,
      sublabel: `Uploaded ${asset.asset_type}`,
      timestamp: toIso(asset.created_at),
      projectId: asset.project_id,
    })),
  ]
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 8);

  return {
    counts: {
      totalProjects: Number.parseInt(counts?.total_projects ?? '0', 10),
      videoReelProjects: Number.parseInt(counts?.video_reel_projects ?? '0', 10),
      instagramImageProjects: Number.parseInt(counts?.instagram_image_projects ?? '0', 10),
      totalMediaAssets: Number.parseInt(counts?.total_media_assets ?? '0', 10),
      totalStorageBytes: Number.parseInt(counts?.total_storage_bytes ?? '0', 10),
    },
    recentProjects,
    recentActivity: activity,
  };
}

export async function listUserProjects(userId: string): Promise<ProjectDto[]> {
  const result = await query<ProjectRow>(
    `
    SELECT id, user_id, project_type, title, topic, context,
           duration_preset_sec, aspect_ratio, visual_style, voice_id,
           language, status, created_at, updated_at
    FROM projects
    WHERE user_id = $1
    ORDER BY updated_at DESC
    `,
    [userId],
  );
  return result.rows.map(mapProjectRowToDto);
}

export async function createUserProject(
  userId: string,
  input: {
    projectType: ProjectType;
    title: string;
    topic: string;
    context: string;
    durationPresetSec: DurationPresetSec;
    aspectRatio?: AspectRatio;
    visualStyle: VisualStylePreset;
    voiceId: string;
    language: SupportedLanguage;
  },
): Promise<ProjectDto> {
  const effectiveAspectRatio: AspectRatio =
    input.aspectRatio ?? (input.projectType === 'video_reel' ? '9:16' : '1:1');

  if (!isValidAspectRatioForProjectType(input.projectType, effectiveAspectRatio)) {
    throw new AppError(
      400,
      'INVALID_ASPECT_RATIO',
      `Aspect ratio ${effectiveAspectRatio} is not valid for project type ${input.projectType}`,
    );
  }

  const result = await query<ProjectRow>(
    `
    INSERT INTO projects (
      user_id, project_type, title, topic, context,
      duration_preset_sec, aspect_ratio, visual_style, voice_id, language
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
    RETURNING id, user_id, project_type, title, topic, context,
              duration_preset_sec, aspect_ratio, visual_style, voice_id,
              language, status, created_at, updated_at
    `,
    [
      userId,
      input.projectType,
      input.title,
      input.topic,
      input.context,
      input.durationPresetSec,
      effectiveAspectRatio,
      input.visualStyle,
      input.voiceId,
      input.language,
    ],
  );

  const created = result.rows[0];
  if (!created) {
    throw new Error('Failed to insert project row');
  }
  return mapProjectRowToDto(created);
}

export async function getUserProjectById(
  userId: string,
  projectId: string,
): Promise<ProjectDto> {
  const result = await query<ProjectRow>(
    `
    SELECT id, user_id, project_type, title, topic, context,
           duration_preset_sec, aspect_ratio, visual_style, voice_id,
           language, status, created_at, updated_at
    FROM projects
    WHERE id = $1 AND user_id = $2
    LIMIT 1
    `,
    [projectId, userId],
  );
  const row = result.rows[0];
  if (!row) {
    throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
  }
  return mapProjectRowToDto(row);
}

export async function updateUserProject(
  userId: string,
  projectId: string,
  patch: Partial<{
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
  }>,
): Promise<ProjectDto> {
  const existing = await getUserProjectById(userId, projectId);
  const nextType = patch.projectType ?? existing.projectType;
  const nextRatio = patch.aspectRatio ?? existing.aspectRatio;

  if (!isValidAspectRatioForProjectType(nextType, nextRatio)) {
    throw new AppError(
      400,
      'INVALID_ASPECT_RATIO',
      `Aspect ratio ${nextRatio} is incompatible with project type ${nextType}`,
    );
  }

  const result = await query<ProjectRow>(
    `
    UPDATE projects
    SET project_type = $3,
        title = $4,
        topic = $5,
        context = $6,
        duration_preset_sec = $7,
        aspect_ratio = $8,
        visual_style = $9,
        voice_id = $10,
        language = $11,
        status = $12
    WHERE id = $1 AND user_id = $2
    RETURNING id, user_id, project_type, title, topic, context,
              duration_preset_sec, aspect_ratio, visual_style, voice_id,
              language, status, created_at, updated_at
    `,
    [
      projectId,
      userId,
      nextType,
      patch.title ?? existing.title,
      patch.topic ?? existing.topic,
      patch.context ?? existing.context,
      patch.durationPresetSec ?? existing.durationPresetSec,
      nextRatio,
      patch.visualStyle ?? existing.visualStyle,
      patch.voiceId ?? existing.voiceId,
      patch.language ?? existing.language,
      patch.status ?? existing.status,
    ],
  );

  const created = result.rows[0];
  if (!created) {
    throw new Error('Failed to insert project row');
  }
  return mapProjectRowToDto(created);
}

export async function getUserProjectHistory(
  userId: string,
  projectId: string,
): Promise<ProjectHistoryEventDto[]> {
  const project = await getUserProjectById(userId, projectId);
  const assetsRes = await query<{
    id: string;
    asset_type: string;
    original_filename: string;
    byte_size: string;
    created_at: Date | string;
  }>(
    `
    SELECT id, asset_type, original_filename, byte_size, created_at
    FROM media_assets
    WHERE user_id = $1 AND project_id = $2
    ORDER BY created_at DESC
    `,
    [userId, projectId],
  );

  const events: ProjectHistoryEventDto[] = [
    {
      id: `created-${project.id}`,
      type: 'project_created',
      timestamp: project.createdAt,
      summary: `Created ${project.projectType} project "${project.title}"`,
    },
  ];

  if (project.updatedAt !== project.createdAt) {
    events.push({
      id: `updated-${project.id}`,
      type: 'project_updated',
      timestamp: project.updatedAt,
      summary: `Updated project configuration (${project.aspectRatio}, ${project.visualStyle})`,
    });
  }

  for (const asset of assetsRes.rows) {
    events.push({
      id: `asset-${asset.id}`,
      type: 'media_uploaded',
      timestamp: toIso(asset.created_at),
      summary: `Attached ${asset.asset_type}: ${asset.original_filename || asset.id}`,
      metadata: {
        assetId: asset.id,
        byteSize: Number.parseInt(asset.byte_size, 10),
      },
    });
  }

  return events.sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
  );
}

export async function deleteUserProjectSafely(
  userId: string,
  projectId: string,
): Promise<{ deleted: boolean; cleanupOutboxIds: string[] }> {
  const projectRootRelative = buildProjectRootRelativePath(userId, projectId);
  const hasCloudinaryCols = await hasCloudinarySchemaColumns();

  const outboxItems = await withTransaction(async (client) => {
    const projectRes = await client.query<{ id: string }>(
      `
      SELECT id
      FROM projects
      WHERE id = $1 AND user_id = $2
      FOR UPDATE
      `,
      [projectId, userId],
    );
    if ((projectRes.rowCount ?? 0) === 0) {
      throw new AppError(404, 'PROJECT_NOT_FOUND', 'Project not found');
    }

    const selectCols = hasCloudinaryCols
      ? 'id, storage_path, provider, public_id, resource_type, delivery_type'
      : 'id, storage_path';

    // Pre-cascade capture of all media_assets storage metadata before FK cascade deletes them.
    const assetRows = await client.query<{
      id: string;
      storage_path: string;
      provider?: string | null;
      public_id?: string | null;
      resource_type?: 'image' | 'video' | null;
      delivery_type?: string | null;
    }>(
      `
      SELECT ${selectCols}
      FROM media_assets
      WHERE user_id = $1 AND project_id = $2
      FOR UPDATE
      `,
      [userId, projectId],
    );

    const entries: OutboxEnqueueInput[] = assetRows.rows.map((asset) => {
      const storageDriver: 'local' | 'cloudinary' =
        asset.provider === 'cloudinary' || Boolean(asset.public_id) ? 'cloudinary' : 'local';
      return {
        cleanupScope: 'asset',
        targetUserId: userId,
        targetProjectId: projectId,
        targetAssetId: asset.id,
        relativePath: asset.storage_path,
        storageDriver,
        cloudinaryPublicId: asset.public_id ?? null,
        resourceType: asset.resource_type ?? null,
        deliveryType: asset.delivery_type === 'authenticated' ? 'authenticated' : null,
      };
    });

    entries.push({
      cleanupScope: 'project',
      targetUserId: userId,
      targetProjectId: projectId,
      targetAssetId: null,
      relativePath: projectRootRelative,
      storageDriver: env.STORAGE_DRIVER,
      deliveryType: env.STORAGE_DRIVER === 'cloudinary' ? 'authenticated' : null,
    });

    const createdOutbox = await insertOutboxCleanupEntries(client, entries);

    await client.query(`DELETE FROM projects WHERE id = $1 AND user_id = $2`, [
      projectId,
      userId,
    ]);

    return createdOutbox;
  });

  await executeImmediateCleanupWithOutboxFallback(outboxItems, 'project_delete');

  return {
    deleted: true,
    cleanupOutboxIds: outboxItems.map((item) => item.id),
  };
}
