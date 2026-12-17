import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import type { DashboardSummaryDto, MediaAssetDto, ProjectDto } from '@creatiq/shared';
import { apiRequest } from '@/lib/apiClient';

interface WorkspaceState {
  dashboard: DashboardSummaryDto | null;
  projects: ProjectDto[];
  mediaAssets: MediaAssetDto[];
  status: 'idle' | 'loading' | 'ready' | 'error';
  error: string | null;
}

const initialState: WorkspaceState = {
  dashboard: null,
  projects: [],
  mediaAssets: [],
  status: 'idle',
  error: null,
};

export const fetchDashboardSummary = createAsyncThunk(
  'workspace/fetchDashboardSummary',
  async () => apiRequest<DashboardSummaryDto>('/api/v1/dashboard'),
);

export const fetchProjects = createAsyncThunk('workspace/fetchProjects', async () =>
  apiRequest<ProjectDto[]>('/api/v1/projects'),
);

export const fetchMediaAssets = createAsyncThunk(
  'workspace/fetchMediaAssets',
  async (filters: { projectId?: string; assetType?: string } = {}) => {
    const params = new URLSearchParams();
    if (filters.projectId) params.set('projectId', filters.projectId);
    if (filters.assetType) params.set('assetType', filters.assetType);
    const qs = params.toString();
    return apiRequest<MediaAssetDto[]>(`/api/v1/media${qs ? `?${qs}` : ''}`);
  },
);

const workspaceSlice = createSlice({
  name: 'workspace',
  initialState,
  reducers: {
    resetWorkspace(state) {
      state.dashboard = null;
      state.projects = [];
      state.mediaAssets = [];
      state.status = 'idle';
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchDashboardSummary.pending, (state) => {
        state.status = 'loading';
        state.error = null;
      })
      .addCase(fetchDashboardSummary.fulfilled, (state, action) => {
        state.dashboard = action.payload;
        state.status = 'ready';
      })
      .addCase(fetchDashboardSummary.rejected, (state, action) => {
        state.status = 'error';
        state.error = action.error.message ?? 'Failed to load dashboard';
      })
      .addCase(fetchProjects.fulfilled, (state, action) => {
        state.projects = action.payload;
      })
      .addCase(fetchMediaAssets.fulfilled, (state, action) => {
        state.mediaAssets = action.payload;
      });
  },
});

export const { resetWorkspace } = workspaceSlice.actions;
export const workspaceReducer = workspaceSlice.reducer;
