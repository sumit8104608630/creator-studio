import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import type { ApiResponse, HealthCheckData } from '@creatiq/shared';

interface SystemState {
  health: HealthCheckData | null;
  status: 'idle' | 'loading' | 'succeeded' | 'failed';
  error: string | null;
}

const initialState: SystemState = {
  health: null,
  status: 'idle',
  error: null,
};

export const fetchSystemHealth = createAsyncThunk<HealthCheckData>(
  'system/fetchHealth',
  async (_, { rejectWithValue }) => {
    try {
      const response = await fetch('/api/v1/health', {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
      });
      const payload = (await response.json()) as ApiResponse<HealthCheckData>;
      if (!payload.data) {
        return rejectWithValue(payload.error?.message ?? 'Health check returned no data');
      }
      return payload.data;
    } catch (err) {
      return rejectWithValue(
        err instanceof Error ? err.message : 'Unable to reach API health endpoint',
      );
    }
  },
);

const systemSlice = createSlice({
  name: 'system',
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(fetchSystemHealth.pending, (state) => {
        state.status = 'loading';
        state.error = null;
      })
      .addCase(fetchSystemHealth.fulfilled, (state, action) => {
        state.status = 'succeeded';
        state.health = action.payload;
      })
      .addCase(fetchSystemHealth.rejected, (state, action) => {
        state.status = 'failed';
        state.error =
          typeof action.payload === 'string'
            ? action.payload
            : action.error.message ?? 'Health check failed';
      });
  },
});

export const systemReducer = systemSlice.reducer;
