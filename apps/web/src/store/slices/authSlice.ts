import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import type { UserProfileDto } from '@creatiq/shared';
import { ApiClientError, apiRequest } from '@/lib/apiClient';

interface AuthState {
  user: UserProfileDto | null;
  status: 'idle' | 'loading' | 'authenticated' | 'unauthenticated';
  error: string | null;
}

const initialState: AuthState = {
  user: null,
  status: 'idle',
  error: null,
};

export const fetchCurrentUser = createAsyncThunk(
  'auth/fetchCurrentUser',
  async (_, { rejectWithValue }) => {
    try {
      const data = await apiRequest<{ user: UserProfileDto; csrfToken: string | null }>(
        '/api/v1/auth/me',
      );
      return data.user;
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        return rejectWithValue('UNAUTHENTICATED');
      }
      return rejectWithValue(err instanceof Error ? err.message : 'Unable to load session');
    }
  },
);

export const logoutCurrentUser = createAsyncThunk('auth/logout', async () => {
  await apiRequest<{ loggedOut: boolean }>('/api/v1/auth/logout', { method: 'POST' });
});

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    setAuthenticatedUser(state, action: { payload: UserProfileDto }) {
      state.user = action.payload;
      state.status = 'authenticated';
      state.error = null;
    },
    clearAuthSession(state) {
      state.user = null;
      state.status = 'unauthenticated';
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchCurrentUser.pending, (state) => {
        state.status = 'loading';
        state.error = null;
      })
      .addCase(fetchCurrentUser.fulfilled, (state, action) => {
        state.user = action.payload;
        state.status = 'authenticated';
      })
      .addCase(fetchCurrentUser.rejected, (state, action) => {
        state.user = null;
        state.status = 'unauthenticated';
        state.error = action.payload === 'UNAUTHENTICATED' ? null : String(action.payload ?? '');
      })
      .addCase(logoutCurrentUser.fulfilled, (state) => {
        state.user = null;
        state.status = 'unauthenticated';
        state.error = null;
      });
  },
});

export const { setAuthenticatedUser, clearAuthSession } = authSlice.actions;
export const authReducer = authSlice.reducer;
