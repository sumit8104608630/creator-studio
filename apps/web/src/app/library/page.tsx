'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { ALLOWED_UPLOAD_MIME_TYPES, type MediaAssetDto } from '@creatiq/shared';
import type { AppDispatch, RootState } from '@/store';
import { fetchMediaAssets, fetchProjects } from '@/store/slices/workspaceSlice';
import { apiRequest } from '@/lib/apiClient';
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
      <div className="rounded-lg border border-border bg-card p-6">
        <h2 className="text-base font-semibold">Upload Media Asset</h2>
        <form
          onSubmit={(e) => void handleUpload(e)}
          className="mt-4 flex flex-wrap items-center gap-3"
        >
          <input
            type="file"
            accept={ALLOWED_UPLOAD_MIME_TYPES.join(',')}
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="text-xs"
          />
          <select
            value={uploadProjectId}
            onChange={(e) => setUploadProjectId(e.target.value)}
            className="rounded-md border border-border bg-background px-3 py-1.5 text-xs"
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
            className="rounded-md bg-primary px-4 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-60"
          >
            {uploading ? 'Uploading...' : 'Upload'}
          </button>
        </form>
      </div>

      <div className="mt-6 flex items-center justify-between gap-4">
        <h2 className="text-base font-semibold">Your Assets ({mediaAssets.length})</h2>
        <select
          value={selectedProjectFilter}
          onChange={(e) => setSelectedProjectFilter(e.target.value)}
          className="rounded-md border border-border bg-card px-3 py-1.5 text-xs"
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
        <p className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </p>
      )}

      {mediaAssets.length === 0 ? (
        <div className="mt-4 rounded-lg border border-border bg-card p-8 text-center text-sm text-muted-foreground">
          No media assets stored yet.
        </div>
      ) : (
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {mediaAssets.map((asset) => (
            <div
              key={asset.id}
              className="flex flex-col justify-between rounded-lg border border-border bg-card p-4"
            >
              <div>
                {asset.mimeType.startsWith('image/') ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={asset.streamUrl}
                    alt={asset.originalFilename || asset.id}
                    className="mb-3 h-40 w-full rounded object-cover"
                  />
                ) : asset.mimeType.startsWith('video/') ? (
                  <video
                    src={asset.streamUrl}
                    controls
                    className="mb-3 h-40 w-full rounded bg-black object-contain"
                  />
                ) : (
                  <audio src={asset.streamUrl} controls className="mb-3 w-full" />
                )}

                <p className="truncate text-sm font-medium">
                  {asset.originalFilename || asset.id}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {asset.mimeType} · {(asset.byteSize / 1024).toFixed(1)} KB
                </p>
                {asset.projectId && (
                  <p className="mt-1 text-xs">
                    Project:{' '}
                    <Link
                      href={`/projects/${asset.projectId}`}
                      className="text-primary hover:underline"
                    >
                      {asset.projectTitle || asset.projectId}
                    </Link>
                  </p>
                )}
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-border pt-3 text-xs">
                <a href={asset.downloadUrl} className="text-primary hover:underline">
                  Download
                </a>
                <button
                  type="button"
                  onClick={() => void handleDelete(asset.id)}
                  className="text-red-600 hover:underline"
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
