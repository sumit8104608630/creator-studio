'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { ALLOWED_UPLOAD_MIME_TYPES, type MediaAssetDto } from '@creatiq/shared';
import type { AppDispatch, RootState } from '@/store';
import { fetchMediaAssets, fetchProjects } from '@/store/slices/workspaceSlice';
import { apiRequest } from '@/lib/apiClient';
import { UPLOAD_LIMITS_HINT, validateClientUploadSelection } from '@/lib/uploadValidation';
import { AppShell } from '@/components/workspace/AppShell';

export default function MediaLibraryPage() {
  const dispatch = useDispatch<AppDispatch>();
  const authStatus = useSelector((state: RootState) => state.auth.status);
  const { mediaAssets, projects } = useSelector((state: RootState) => state.workspace);

  const [selectedProjectFilter, setSelectedProjectFilter] = useState('');
  const [uploadProjectId, setUploadProjectId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reloadLibrary = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      await Promise.all([
        dispatch(
          fetchMediaAssets(
            selectedProjectFilter ? { projectId: selectedProjectFilter } : {},
          ),
        ).unwrap(),
        dispatch(fetchProjects()).unwrap(),
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load media library');
    } finally {
      setLoading(false);
    }
  }, [dispatch, selectedProjectFilter]);

  useEffect(() => {
    if (authStatus === 'authenticated') {
      void reloadLibrary();
    }
  }, [authStatus, reloadLibrary]);

  const handleUpload = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return;
    const clientValidationError = validateClientUploadSelection(file);
    if (clientValidationError) {
      setError(clientValidationError);
      return;
    }

    setUploading(true);
    setError(null);

    try {
      const formData = new FormData();
      formData.append('file', file);
      if (uploadProjectId) {
        formData.append('projectId', uploadProjectId);
      }
      formData.append('assetType', 'user_upload');

      await apiRequest<MediaAssetDto>('/api/v1/media/upload', {
        method: 'POST',
        body: formData,
      });
      setFile(null);
      await reloadLibrary();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (assetId: string) => {
    setError(null);
    try {
      await apiRequest<{ deleted: boolean }>(`/api/v1/media/${assetId}`, {
        method: 'DELETE',
      });
      await reloadLibrary();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove asset');
    }
  };

  return (
    <AppShell
      title="Media Library"
      subtitle="Upload, preview, download, and manage your isolated media assets."
      onManualRefresh={() => void reloadLibrary()}
      refreshing={loading}
    >
      <div className="rounded-xl border border-white/10 bg-[#121622] p-6">
        <h2 className="text-base font-semibold text-white">Upload Media Asset</h2>
        <p className="mt-1 text-xs text-slate-400">{UPLOAD_LIMITS_HINT}</p>
        <form
          onSubmit={(e) => void handleUpload(e)}
          className="mt-4 flex flex-wrap items-center gap-3"
        >
          <input
            type="file"
            accept={ALLOWED_UPLOAD_MIME_TYPES.join(',')}
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="w-full max-w-full text-xs text-slate-300 file:mr-3 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-white hover:file:bg-white/15 sm:w-auto"
          />
          <select
            value={uploadProjectId}
            onChange={(e) => setUploadProjectId(e.target.value)}
            className="w-full max-w-full rounded-lg border border-white/10 bg-[#191F2E] px-3 py-1.5 text-xs text-white sm:w-auto"
          >
            <option value="">Unassigned (Personal Library)</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={!file || uploading}
            className="creatiq-btn-primary px-4 py-1.5 text-xs"
          >
            {uploading ? 'Uploading...' : 'Upload'}
          </button>
        </form>
      </div>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <h2 className="text-base font-semibold text-white">Your Assets ({mediaAssets.length})</h2>
        <select
          value={selectedProjectFilter}
          onChange={(e) => setSelectedProjectFilter(e.target.value)}
          className="w-full max-w-full rounded-lg border border-white/10 bg-[#121622] px-3 py-1.5 text-xs text-white sm:w-auto"
        >
          <option value="">All Projects & Library</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              Project: {p.title}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <p className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
          {error}
        </p>
      )}

      {mediaAssets.length === 0 ? (
        <div className="mt-4 rounded-xl border border-white/10 bg-[#121622] p-8 text-center text-sm text-slate-400">
          No media assets stored yet.
        </div>
      ) : (
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {mediaAssets.map((asset) => (
            <div
              key={asset.id}
              className="flex flex-col justify-between rounded-xl border border-white/10 bg-[#121622] p-4"
            >
              <div>
                {asset.mimeType.startsWith('image/') ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={asset.streamUrl}
                    alt={asset.originalFilename || asset.id}
                    className="mb-3 h-40 w-full rounded-lg object-cover"
                  />
                ) : asset.mimeType.startsWith('video/') ? (
                  <video
                    src={asset.streamUrl}
                    controls
                    className="mb-3 h-40 w-full rounded-lg bg-black object-contain"
                  />
                ) : (
                  <audio src={asset.streamUrl} controls className="mb-3 w-full" />
                )}

                <p className="truncate text-sm font-medium text-white">
                  {asset.originalFilename || asset.id}
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  {asset.mimeType} · {(asset.byteSize / 1024).toFixed(1)} KB
                </p>
                {asset.projectId && (
                  <p className="mt-1 text-xs text-slate-400">
                    Project:{' '}
                    <Link
                      href={`/projects/${asset.projectId}`}
                      className="text-violet-400 hover:text-violet-300"
                    >
                      {asset.projectTitle || asset.projectId}
                    </Link>
                  </p>
                )}
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3 text-xs">
                <a
                  href={asset.downloadUrl}
                  download={asset.originalFilename || undefined}
                  className="text-violet-400 hover:text-violet-300"
                >
                  Download
                </a>
                <button
                  type="button"
                  onClick={() => void handleDelete(asset.id)}
                  className="text-red-400 hover:text-red-300"
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </AppShell>
  );
}
