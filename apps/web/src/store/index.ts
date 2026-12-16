import { configureStore } from '@reduxjs/toolkit';
import { systemReducer } from './slices/systemSlice';

export function makeStore() {
  return configureStore({
    reducer: {
      system: systemReducer,
    },
  });
}

export type AppStore = ReturnType<typeof makeStore>;
export type RootState = ReturnType<AppStore['getState']>;
export type AppDispatch = AppStore['dispatch'];
