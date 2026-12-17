'use client';

import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useSelector } from 'react-redux';
import {
  ALLOWED_UPLOAD_MIME_TYPES,
  CURATED_ELEVENLABS_VOICES,
  DURATION_PRESETS,
  IMAGE_POST_ASPECT_RATIOS,
  PROJECT_STATUSES,
  PROJECT_TYPES,
  VIDEO_ASPECT_RATIOS,
  VISUAL_STYLE_PRESETS,
  type AspectRatio,
  type DurationPresetSec,
  type MediaAssetDto,
  type ProjectDto,
  type ProjectHistoryEventDto,
  type ProjectStatus,
  type ProjectType,
  type VisualStylePreset,
} from '@creatiq/shared';
import type { RootState } from '@/store';
import { apiRequest } from '@/lib/apiClient';
import { AppShell } from '@/components/workspace/AppShell';

export default function ProjectDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const projectId = params.id;
  const authStatus = useSelector((state: RootState) => state.auth.status);

  const [project, setProject] = useState<ProjectDto | null>(null);
  const [assets, setAssets] = useState<MediaAssetDto[]>([]);
  const [history, setHistory] = useState<ProjectHistoryEventDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [deletingProject, setDeletingProject] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [proj, media, hist] = await Promise.all([
        apiRequest<ProjectDto>(`/api/v1/projects/${projectId}`),
        apiRequest<MediaAssetDto[]>(`/api/v1/media?projectId=${encodeURIComponent(projectId)}`),
        apiRequest<ProjectHistoryEventDto[]>(`/api/v1/projects/${projectId}/history`),
      ]);
      setProject(proj);
      setAssets(media);
      setHistory(hist);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load project workspace');
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (authStatus === 'authenticated') {
      void loadWorkspace();
    }
  }, [authStatus, loadWorkspace]);

  const handleSaveProject = async (e: FormEvent) => {
    e.preventDefault();
    if (!project) return;
    setSaving(true);
    setError(null);
    setNotice(null);

    try {
      const updated = await apiRequest<ProjectDto>(`/api/v1/projects/${project.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          projectType: project.projectType,
          title: project.title,
          topic: project.topic,
          context: project.context,
          durationPresetSec: project.durationPresetSec,
          aspectRatio: project.aspectRatio,
          visualStyle: project.visualStyle,
          voiceId: project.voiceId,
          status: project.status,
        }),
      });
      setProject(updated);
      setNotice('Project settings saved.');
      const hist = await apiRequest<ProjectHistoryEventDto[]>(
        `/api/v1/projects/${project.id}/history`,
      );
      setHistory(hist);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update project');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadAsset = async (e: FormEvent) => {
    e.preventDefault();
    if (!project || !selectedFile) return;

    setUploading(true);
    setError(null);
    setNotice(null);

    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('projectId', project.id);
      formData.append('assetType', 'user_upload');

      await apiRequest<MediaAssetDto>('/api/v1/media/upload', {
        method: 'POST',
        body: formData,
      });
      setSelectedFile(null);
      setNotice('Media file uploaded to project workspace.');
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteAsset = async (assetId: string) => {
    setError(null);
    try {
      await apiRequest<{ deleted: boolean }>(`/api/v1/media/${assetId}`, {
        method: 'DELETE',
      });
      setNotice('Media asset removed.');
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete media asset');
    }
  };

  const handleDeleteProject = async () => {
    if (!project) return;
    setDeletingProject(true);
    setError(null);
    try {
      await apiRequest<{ deleted: boolean }>(`/api/v1/projects/${project.id}`, {
        method: 'DELETE',
      });
      router.replace('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete project');
      setDeletingProject(false);
    }
  };

  const allowedRatios =
    project?.projectType === 'instagram_image_post'
      ? IMAGE_POST_ASPECT_RATIOS
      : VIDEO_ASPECT_RATIOS;

  return (
    <AppShell
      title={project ? project.title : 'Project Workspace'}
      subtitle={
        project
          ? `${project.projectType === 'video_reel' ? 'Video Reel' : 'Instagram Image Post'} · ${project.aspectRatio} · ${project.status}`
          : 'Inspect project configuration, media assets, and activity history.'
      }
      onManualRefresh={() => void loadWorkspace()}
      refreshing={loading}
    >
      {error && (
        <p className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </p>
      )}
      {notice && (
        <p className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
          {notice}
        </p>
      )}

      {loading && !project ? (
        <p className="text-sm text-muted-foreground">Loading project workspace...</p>
      ) : project ? (
        <div className="grid gap-8 lg:grid-cols-5">
          <section className="space-y-6 lg:col-span-3">
            <form
              onSubmit={(e) => void handleSaveProject(e)}
              className="rounded-lg border border-border bg-card p-6"
            >
              <h2 className="text-base font-semibold">Project Configuration</h2>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="title" className="block text-xs font-medium">
                    Title
                  </label>
                  <input
                    id="title"
                    type="text"
                    required
                    value={project.title}
                    onChange={(e) => setProject({ ...project, title: e.target.value })}
                    className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label htmlFor="projectType" className="block text-xs font-medium">
                    Project type
                  </label>
                  <select
                    id="projectType"
                    value={project.projectType}
                    onChange={(e) => {
                      const nextType = e.target.value as ProjectType;
                      const validRatios =
                        nextType === 'video_reel'
                          ? VIDEO_ASPECT_RATIOS
                          : IMAGE_POST_ASPECT_RATIOS;
                      const nextRatio = (validRatios as readonly string[]).includes(
                        project.aspectRatio,
                      )
                        ? project.aspectRatio
                        : validRatios[0];
                      setProject({
                        ...project,
                        projectType: nextType,
                        aspectRatio: nextRatio,
                      });
                    }}
                    className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                  >
                    {PROJECT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t === 'video_reel' ? 'Video Reel' : 'Instagram Image Post'}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="aspectRatio" className="block text-xs font-medium">
                    Aspect ratio
                  </label>
                  <select
                    id="aspectRatio"
                    value={project.aspectRatio}
                    onChange={(e) =>
                      setProject({ ...project, aspectRatio: e.target.value as AspectRatio })
                    }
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
                    value={project.visualStyle}
                    onChange={(e) =>
                      setProject({
                        ...project,
                        visualStyle: e.target.value as VisualStylePreset,
                      })
                    }
                    className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                  >
                    {VISUAL_STYLE_PRESETS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                {project.projectType === 'video_reel' && (
                  <>
                    <div>
                      <label htmlFor="duration" className="block text-xs font-medium">
                        Duration preset
                      </label>
                      <select
                        id="duration"
                        value={project.durationPresetSec}
                        onChange={(e) =>
                          setProject({
                            ...project,
                            durationPresetSec: Number(e.target.value) as DurationPresetSec,
                          })
                        }
                        className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                      >
                        {DURATION_PRESETS.map((sec) => (
                          <option key={sec} value={sec}>
                            {sec}s
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label htmlFor="voiceId" className="block text-xs font-medium">
                        Voice
                      </label>
                      <select
                        id="voiceId"
                        value={project.voiceId}
                        onChange={(e) => setProject({ ...project, voiceId: e.target.value })}
                        className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                      >
                        {CURATED_ELEVENLABS_VOICES.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}

                <div>
                  <label htmlFor="status" className="block text-xs font-medium">
                    Status
                  </label>
                  <select
                    id="status"
                    value={project.status}
                    onChange={(e) =>
                      setProject({ ...project, status: e.target.value as ProjectStatus })
                    }
                    className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                  >
                    {PROJECT_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="mt-4">
                <label htmlFor="topic" className="block text-xs font-medium">
                  Topic
                </label>
                <input
                  id="topic"
                  type="text"
                  value={project.topic}
                  onChange={(e) => setProject({ ...project, topic: e.target.value })}
                  className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                />
              </div>

              <div className="mt-4">
                <label htmlFor="context" className="block text-xs font-medium">
                  Context
                </label>
                <textarea
                  id="context"
                  rows={3}
                  value={project.context}
                  onChange={(e) => setProject({ ...project, context: e.target.value })}
                  className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                />
              </div>

              <div className="mt-5 flex items-center justify-between gap-4">
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60"
                >
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>

                {!confirmDelete ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="rounded-md border border-red-200 px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50"
                  >
                    Delete Project
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={deletingProject}
                      onClick={() => void handleDeleteProject()}
                      className="rounded-md bg-red-600 px-3 py-2 text-xs font-medium text-white disabled:opacity-60"
                    >
                      {deletingProject ? 'Deleting...' : 'Confirm Delete'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="rounded-md border border-border px-3 py-2 text-xs"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </form>

            <div className="rounded-lg border border-border bg-card p-6">
              <h2 className="text-base font-semibold">Project Media Assets</h2>
              <form
                onSubmit={(e) => void handleUploadAsset(e)}
                className="mt-3 flex flex-wrap items-center gap-3"
              >
                <input
                  type="file"
                  accept={ALLOWED_UPLOAD_MIME_TYPES.join(',')}
                  onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                  className="text-xs"
                />
                <button
                  type="submit"
                  disabled={!selectedFile || uploading}
                  className="rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-60"
                >
                  {uploading ? 'Uploading...' : 'Upload to Project'}
                </button>
              </form>

              {assets.length === 0 ? (
                <p className="mt-4 text-xs text-muted-foreground">
                  No media files attached to this project yet.
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {assets.map((asset) => (
                    <div
                      key={asset.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-background p-3 text-xs"
                    >
                      <div>
                        <p className="font-medium">{asset.originalFilename || asset.id}</p>
                        <p className="text-muted-foreground">
                          {asset.mimeType} · {(asset.byteSize / 1024).toFixed(1)} KB
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <a
                          href={asset.streamUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-primary hover:underline"
                        >
                          Preview
                        </a>
                        <a href={asset.downloadUrl} className="text-primary hover:underline">
                          Download
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleDeleteAsset(asset.id)}
                          className="text-red-600 hover:underline"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          <section className="space-y-6 lg:col-span-2">
            <div className="rounded-lg border border-border bg-card p-6">
              <h2 className="text-base font-semibold">Generation Pipeline Status</h2>
              <p className="mt-2 text-xs text-muted-foreground">
                Phase 2 establishes authenticated project storage and media isolation. Script
                generation, storyboard approval, AI visual/voice generation, and Remotion rendering
                will activate in Phases 3–6.
              </p>
            </div>

            <div className="rounded-lg border border-border bg-card p-6">
              <h2 className="text-base font-semibold">Project History</h2>
              {history.length === 0 ? (
                <p className="mt-3 text-xs text-muted-foreground">No history events recorded.</p>
              ) : (
                <ul className="mt-3 space-y-3 text-xs">
                  {history.map((event) => (
                    <li key={event.id} className="border-l-2 border-border pl-3">
                      <p className="font-medium">{event.summary}</p>
                      <p className="text-muted-foreground">
                        {new Date(event.timestamp).toLocaleString()}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        </div>
      ) : null}
    </AppShell>
  );
}
