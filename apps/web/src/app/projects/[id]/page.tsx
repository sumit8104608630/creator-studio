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
import { UPLOAD_LIMITS_HINT, validateClientUploadSelection } from '@/lib/uploadValidation';
import { AppShell } from '@/components/workspace/AppShell';
import { ScriptStoryboardStudio } from '@/components/studio/ScriptStoryboardStudio';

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
  const [hasUnsavedStudioChanges, setHasUnsavedStudioChanges] = useState(false);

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

    const clientValidationError = validateClientUploadSelection(selectedFile);
    if (clientValidationError) {
      setError(clientValidationError);
      setNotice(null);
      return;
    }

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
      hasUnsavedChanges={hasUnsavedStudioChanges}
    >
      {error && (
        <p className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
          {error}
        </p>
      )}
      {notice && (
        <p className="mb-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-300">
          {notice}
        </p>
      )}

      {loading && !project ? (
        <p className="text-sm text-slate-400">Loading project workspace...</p>
      ) : project ? (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-5">
          <section className="min-w-0 space-y-6 lg:col-span-3">
            {project.projectType === 'video_reel' && (
              <ScriptStoryboardStudio
                projectId={project.id}
                durationPresetSec={project.durationPresetSec}
                onRefreshParent={loadWorkspace}
                onDirtyChange={setHasUnsavedStudioChanges}
              />
            )}

            <form
              onSubmit={(e) => void handleSaveProject(e)}
              className="rounded-xl border border-white/10 bg-[#121622] p-6"
            >
              <h2 className="text-base font-semibold text-white">Project Configuration</h2>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="title" className="mb-1 block text-xs font-medium text-slate-300">
                    Title
                  </label>
                  <input
                    id="title"
                    type="text"
                    required
                    value={project.title}
                    onChange={(e) => setProject({ ...project, title: e.target.value })}
                    className="creatiq-input"
                  />
                </div>

                <div>
                  <label
                    htmlFor="projectType"
                    className="mb-1 block text-xs font-medium text-slate-300"
                  >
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
                    className="creatiq-input"
                  >
                    {PROJECT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t === 'video_reel' ? 'Video Reel' : 'Instagram Image Post'}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="aspectRatio"
                    className="mb-1 block text-xs font-medium text-slate-300"
                  >
                    Aspect ratio
                  </label>
                  <select
                    id="aspectRatio"
                    value={project.aspectRatio}
                    onChange={(e) =>
                      setProject({ ...project, aspectRatio: e.target.value as AspectRatio })
                    }
                    className="creatiq-input"
                  >
                    {allowedRatios.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="visualStyle"
                    className="mb-1 block text-xs font-medium text-slate-300"
                  >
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
                    className="creatiq-input"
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
                      <label
                        htmlFor="duration"
                        className="mb-1 block text-xs font-medium text-slate-300"
                      >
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
                        className="creatiq-input"
                      >
                        {DURATION_PRESETS.map((sec) => (
                          <option key={sec} value={sec}>
                            {sec}s
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="voiceId"
                        className="mb-1 block text-xs font-medium text-slate-300"
                      >
                        Voice
                      </label>
                      <select
                        id="voiceId"
                        value={project.voiceId}
                        onChange={(e) => setProject({ ...project, voiceId: e.target.value })}
                        className="creatiq-input"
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
                  <label htmlFor="status" className="mb-1 block text-xs font-medium text-slate-300">
                    Status
                  </label>
                  <select
                    id="status"
                    value={project.status}
                    onChange={(e) =>
                      setProject({ ...project, status: e.target.value as ProjectStatus })
                    }
                    className="creatiq-input"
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
                <label htmlFor="topic" className="mb-1 block text-xs font-medium text-slate-300">
                  Topic
                </label>
                <input
                  id="topic"
                  type="text"
                  value={project.topic}
                  onChange={(e) => setProject({ ...project, topic: e.target.value })}
                  className="creatiq-input"
                />
              </div>

              <div className="mt-4">
                <label htmlFor="context" className="mb-1 block text-xs font-medium text-slate-300">
                  Context
                </label>
                <textarea
                  id="context"
                  rows={3}
                  value={project.context}
                  onChange={(e) => setProject({ ...project, context: e.target.value })}
                  className="creatiq-input"
                />
              </div>

              <div className="mt-5 flex items-center justify-between gap-4">
                <button type="submit" disabled={saving} className="creatiq-btn-primary">
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>

                {!confirmDelete ? (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-300 hover:bg-red-500/20"
                  >
                    Delete Project
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={deletingProject}
                      onClick={() => void handleDeleteProject()}
                      className="rounded-lg bg-red-600 px-3 py-2 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-60"
                    >
                      {deletingProject ? 'Deleting...' : 'Confirm Delete'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="creatiq-btn-secondary px-3 py-2 text-xs"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </form>

            <div className="rounded-xl border border-white/10 bg-[#121622] p-6">
              <h2 className="text-base font-semibold text-white">Project Media Assets</h2>
              <p className="mt-1 text-xs text-slate-400">{UPLOAD_LIMITS_HINT}</p>
              <form
                onSubmit={(e) => void handleUploadAsset(e)}
                className="mt-3 flex flex-wrap items-center gap-3"
              >
                <input
                  type="file"
                  accept={ALLOWED_UPLOAD_MIME_TYPES.join(',')}
                  onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                  className="w-full max-w-full text-xs text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-white hover:file:bg-white/15 sm:w-auto"
                />
                <button
                  type="submit"
                  disabled={!selectedFile || uploading}
                  className="creatiq-btn-primary px-3 py-1.5 text-xs"
                >
                  {uploading ? 'Uploading...' : 'Upload to Project'}
                </button>
              </form>

              {assets.length === 0 ? (
                <p className="mt-4 text-xs text-slate-400">
                  No media files attached to this project yet.
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {assets.map((asset) => (
                    <div
                      key={asset.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#191F2E] p-3 text-xs"
                    >
                      <div>
                        <p className="font-medium text-white">
                          {asset.originalFilename || asset.id}
                        </p>
                        <p className="text-slate-400">
                          {asset.mimeType} · {(asset.byteSize / 1024).toFixed(1)} KB
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <a
                          href={asset.streamUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-violet-400 hover:text-violet-300"
                        >
                          Preview
                        </a>
                        <a
                          href={asset.downloadUrl}
                          download={asset.originalFilename || undefined}
                          className="text-violet-400 hover:text-violet-300"
                        >
                          Download
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleDeleteAsset(asset.id)}
                          className="text-red-400 hover:text-red-300"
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

          <section className="min-w-0 space-y-6 lg:col-span-2">
            <div className="rounded-xl border border-violet-500/25 bg-[#121622] p-6">
              <h2 className="text-base font-semibold text-white">Generation Pipeline Status</h2>
              <p className="mt-2 text-xs leading-relaxed text-slate-400">
                {project.projectType === 'video_reel'
                  ? 'Phase 3B active: Gemini Brief Enhancement, Script, and Animated-Stills Storyboard approval gates are enabled. Visuals, ElevenLabs voiceover, and Remotion video rendering will activate in Phase 4+.'
                  : 'Instagram Image Post pipeline is queued for Phase 4. Project media assets and workspace settings are active.'}
              </p>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#121622] p-6">
              <h2 className="text-base font-semibold text-white">Project History</h2>
              {history.length === 0 ? (
                <p className="mt-3 text-xs text-slate-400">No history events recorded.</p>
              ) : (
                <ul className="mt-3 space-y-3 text-xs">
                  {history.map((event) => (
                    <li key={event.id} className="border-l-2 border-violet-500/40 pl-3">
                      <p className="font-medium text-slate-200">{event.summary}</p>
                      <p className="text-slate-500">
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
