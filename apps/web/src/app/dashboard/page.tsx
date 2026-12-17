'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
  CURATED_ELEVENLABS_VOICES,
  DURATION_PRESETS,
  IMAGE_POST_ASPECT_RATIOS,
  PROJECT_TYPES,
  VIDEO_ASPECT_RATIOS,
  VISUAL_STYLE_PRESETS,
  type AspectRatio,
  type DurationPresetSec,
  type ProjectDto,
  type ProjectType,
  type VisualStylePreset,
} from '@creatiq/shared';
import type { AppDispatch, RootState } from '@/store';
import { fetchDashboardSummary } from '@/store/slices/workspaceSlice';
import { apiRequest } from '@/lib/apiClient';
import { AppShell } from '@/components/workspace/AppShell';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function DashboardPage() {
  const router = useRouter();
  const dispatch = useDispatch<AppDispatch>();
  const { dashboard, status, error } = useSelector((state: RootState) => state.workspace);
  const authStatus = useSelector((state: RootState) => state.auth.status);

  const [projectType, setProjectType] = useState<ProjectType>('video_reel');
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState('');
  const [context, setContext] = useState('');
  const [durationPresetSec, setDurationPresetSec] = useState<DurationPresetSec>(30);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('9:16');
  const [visualStyle, setVisualStyle] = useState<VisualStylePreset>('cinematic');
  const [voiceId, setVoiceId] = useState<string>(CURATED_ELEVENLABS_VOICES[0]?.id ?? 'rachel');

  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  useEffect(() => {
    if (authStatus === 'authenticated') {
      void dispatch(fetchDashboardSummary());
    }
  }, [authStatus, dispatch]);

  const allowedRatios =
    projectType === 'video_reel' ? VIDEO_ASPECT_RATIOS : IMAGE_POST_ASPECT_RATIOS;

  const handleProjectTypeChange = (nextType: ProjectType) => {
    setProjectType(nextType);
    const validForNext =
      nextType === 'video_reel' ? VIDEO_ASPECT_RATIOS : IMAGE_POST_ASPECT_RATIOS;
    if (!(validForNext as readonly string[]).includes(aspectRatio)) {
      setAspectRatio(validForNext[0]);
    }
  };

  const handleCreateProject = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setCreateError(null);

    try {
      const created = await apiRequest<ProjectDto>('/api/v1/projects', {
        method: 'POST',
        body: JSON.stringify({
          projectType,
          title,
          topic,
          context,
          durationPresetSec,
          aspectRatio,
          visualStyle,
          voiceId,
          language: 'en',
        }),
      });
      await dispatch(fetchDashboardSummary());
      router.push(`/projects/${created.id}`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Unable to create project');
    } finally {
      setCreating(false);
    }
  };

  return (
    <AppShell
      title="Creator Workspace"
      subtitle="Create Video Reel or Instagram Image Post projects and review workspace activity."
      onManualRefresh={() => void dispatch(fetchDashboardSummary())}
      refreshing={status === 'loading'}
    >
      <div className="grid gap-4 sm:grid-cols-4">
        <MetricCard label="Total Projects" value={String(dashboard?.counts.totalProjects ?? 0)} />
        <MetricCard
          label="Video Reels"
          value={String(dashboard?.counts.videoReelProjects ?? 0)}
        />
        <MetricCard
          label="Instagram Image Posts"
          value={String(dashboard?.counts.instagramImageProjects ?? 0)}
        />
        <MetricCard
          label="Stored Media"
          value={`${dashboard?.counts.totalMediaAssets ?? 0} (${formatBytes(dashboard?.counts.totalStorageBytes ?? 0)})`}
        />
      </div>

      {error && (
        <p className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </p>
      )}

      <div className="mt-8 grid gap-8 lg:grid-cols-5">
        <section className="rounded-lg border border-border bg-card p-6 lg:col-span-2">
          <h2 className="text-base font-semibold">New Project</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Choose format and workspace defaults. AI generation activates in Phase 3+.
          </p>

          <form onSubmit={(e) => void handleCreateProject(e)} className="mt-4 space-y-3">
            <div>
              <label htmlFor="projectType" className="block text-xs font-medium">
                Project type
              </label>
              <select
                id="projectType"
                value={projectType}
                onChange={(e) => handleProjectTypeChange(e.target.value as ProjectType)}
                className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              >
                {PROJECT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t === 'video_reel' ? 'Video Reel (MP4)' : 'Instagram Image Post'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="title" className="block text-xs font-medium">
                Title
              </label>
              <input
                id="title"
                type="text"
                required
                maxLength={200}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Product launch teaser"
                className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="topic" className="block text-xs font-medium">
                Topic / Brief
              </label>
              <input
                id="topic"
                type="text"
                maxLength={500}
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="3 quick morning productivity habits"
                className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="aspectRatio" className="block text-xs font-medium">
                  Aspect ratio
                </label>
                <select
                  id="aspectRatio"
                  value={aspectRatio}
                  onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
                  className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                >
                  {allowedRatios.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="visualStyle" className="block text-xs font-medium">
                  Visual style
                </label>
                <select
                  id="visualStyle"
                  value={visualStyle}
                  onChange={(e) => setVisualStyle(e.target.value as VisualStylePreset)}
                  className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                >
                  {VISUAL_STYLE_PRESETS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {projectType === 'video_reel' && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="duration" className="block text-xs font-medium">
                    Duration
                  </label>
                  <select
                    id="duration"
                    value={durationPresetSec}
                    onChange={(e) =>
                      setDurationPresetSec(Number(e.target.value) as DurationPresetSec)
                    }
                    className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                  >
                    {DURATION_PRESETS.map((sec) => (
                      <option key={sec} value={sec}>
                        {sec} seconds
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="voiceId" className="block text-xs font-medium">
                    Narration voice
                  </label>
                  <select
                    id="voiceId"
                    value={voiceId}
                    onChange={(e) => setVoiceId(e.target.value)}
                    className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                  >
                    {CURATED_ELEVENLABS_VOICES.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            <div>
              <label htmlFor="context" className="block text-xs font-medium">
                Creative notes (optional)
              </label>
              <textarea
                id="context"
                rows={2}
                maxLength={5000}
                value={context}
                onChange={(e) => setContext(e.target.value)}
                className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              />
            </div>

            {createError && (
              <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {createError}
              </p>
            )}

            <button
              type="submit"
              disabled={creating}
              className="w-full rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60"
            >
              {creating ? 'Creating project...' : 'Create Project'}
            </button>
          </form>
        </section>

        <section className="space-y-6 lg:col-span-3">
          <div className="rounded-lg border border-border bg-card p-6">
            <h2 className="text-base font-semibold">Recent Projects</h2>
            {!dashboard || dashboard.recentProjects.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">
                No projects yet. Use the form to create your first Video Reel or Instagram Image
                Post.
              </p>
            ) : (
              <div className="mt-4 space-y-3">
                {dashboard.recentProjects.map((project) => (
                  <Link
                    key={project.id}
                    href={`/projects/${project.id}`}
                    className="block rounded-md border border-border bg-background p-4 transition-colors hover:border-primary"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{project.title}</span>
                      <span className="rounded bg-muted px-2 py-0.5 text-[11px] font-medium">
                        {project.projectType === 'video_reel' ? 'Video Reel' : 'Image Post'} ·{' '}
                        {project.aspectRatio}
                      </span>
                    </div>
                    {project.topic && (
                      <p className="mt-1 text-xs text-muted-foreground">{project.topic}</p>
                    )}
                    <p className="mt-2 text-[11px] text-muted-foreground">
                      Style: {project.visualStyle} · Updated{' '}
                      {new Date(project.updatedAt).toLocaleString()}
                    </p>
                  </Link>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-lg border border-border bg-card p-6">
            <h2 className="text-base font-semibold">Recent Activity</h2>
            {!dashboard || dashboard.recentActivity.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">No recent workspace events.</p>
            ) : (
              <ul className="mt-3 divide-y divide-border text-xs">
                {dashboard.recentActivity.map((item) => (
                  <li key={item.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <p className="font-medium">{item.label}</p>
                      <p className="text-muted-foreground">{item.sublabel}</p>
                    </div>
                    <span className="text-muted-foreground">
                      {new Date(item.timestamp).toLocaleDateString()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </AppShell>
  );
}

function MetricCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-xl font-bold">{value}</p>
    </div>
  );
}
