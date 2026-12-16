export interface ApiErrorPayload {
  code: string;
  message: string;
  details?: unknown;
}

export interface ApiResponse<T> {
  success: boolean;
  data: T | null;
  error: ApiErrorPayload | null;
}

export type DependencyState = 'up' | 'down' | 'not_configured';

export interface HealthCheckData {
  service: string;
  status: 'ok' | 'degraded';
  environment: string;
  timestamp: string;
  dependencies: {
    postgres: DependencyState;
    redis: DependencyState;
  };
}
