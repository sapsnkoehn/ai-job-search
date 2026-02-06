import { useAuthStore } from '@/stores/auth';
import type { ApiErrorResponse } from '@/types';

const BASE_URL = import.meta.env.VITE_API_URL || '/api';
const REQUEST_TIMEOUT = 30000; // 30 seconds

interface RequestOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  timeout?: number;
}

/**
 * Zod validation error from @hono/zod-validator
 * Format: { success: false, error: { issues: [...], name: "ZodError" } }
 */
interface ZodValidationError {
  success: false;
  error: {
    issues: Array<{ path: (string | number)[]; message: string; code: string }>;
    name: 'ZodError';
  };
}

/**
 * Check if response is a Zod validation error
 */
function isZodValidationError(data: unknown): data is ZodValidationError {
  return (
    typeof data === 'object' &&
    data !== null &&
    'success' in data &&
    data.success === false &&
    'error' in data &&
    typeof (data as ZodValidationError).error === 'object' &&
    (data as ZodValidationError).error?.name === 'ZodError'
  );
}

/**
 * Custom error class that preserves API error details
 */
export class ApiError extends Error {
  public statusCode: number;
  public errorType: string;
  public details?: ApiErrorResponse['details'];

  constructor(response: ApiErrorResponse) {
    // Build a descriptive error message
    let message = response.message;

    // If there are validation issues, append them to the message
    if (response.details?.issues && response.details.issues.length > 0) {
      const issueMessages = response.details.issues
        .map((i: { message: string }) => i.message)
        .join('; ');
      message = `${message}: ${issueMessages}`;
    }

    super(message);
    this.name = 'ApiError';
    this.statusCode = response.statusCode;
    this.errorType = response.error;
    this.details = response.details;
  }

  /**
   * Create ApiError from Zod validation error response
   */
  static fromZodError(data: ZodValidationError, statusCode: number): ApiError {
    const issues = data.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    }));

    const issueMessages = issues.map((i) => i.message).join('; ');

    return new ApiError({
      error: 'Validation Error',
      message: issueMessages || 'Validation failed',
      statusCode,
      details: { issues },
    });
  }
}

class ApiClient {
  private baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  private getAuthHeader(): Record<string, string> {
    const authStore = useAuthStore();
    if (authStore.token) {
      return { Authorization: `Bearer ${authStore.token}` };
    }
    return {};
  }

  private async request<T>(endpoint: string, options: RequestOptions = {}): Promise<T> {
    const url = `${this.baseUrl}${endpoint}`;
    const timeout = options.timeout || REQUEST_TIMEOUT;

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...this.getAuthHeader(),
      ...options.headers,
    };

    const config: RequestInit = {
      method: options.method || 'GET',
      headers,
      credentials: 'include',
    };

    if (options.body) {
      config.body = JSON.stringify(options.body);
    }

    // Create abort controller for timeout
    const controller = new AbortController();
    config.signal = controller.signal;

    const timeoutId = setTimeout(() => controller.abort(), timeout);

    try {
      const response = await fetch(url, config);

      clearTimeout(timeoutId);

      // Handle non-JSON responses
      const contentType = response.headers.get('content-type');
      if (!contentType?.includes('application/json')) {
        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`);
        }
        return {} as T;
      }

      const data = await response.json();

      if (!response.ok) {
        // Handle Zod validation errors from @hono/zod-validator
        // Format: { success: false, error: { issues: [...], name: "ZodError" } }
        if (isZodValidationError(data)) {
          throw ApiError.fromZodError(data, response.status);
        }

        // Backend returns structured error responses
        // Format: { error: "Error Type", message: "...", statusCode: XXX, details?: {...} }
        if (data.error && data.message) {
          throw new ApiError(data as ApiErrorResponse);
        }

        // Fallback for unexpected error formats
        throw new Error(data.message || data.error || `HTTP error! status: ${response.status}`);
      }

      return data as T;
    } catch (err) {
      clearTimeout(timeoutId);
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('Request timeout - please try again');
      }
      throw err;
    }
  }

  async get<T>(endpoint: string, headers?: Record<string, string>): Promise<T> {
    return this.request<T>(endpoint, { method: 'GET', headers });
  }

  async post<T>(endpoint: string, body: unknown, headers?: Record<string, string>): Promise<T> {
    return this.request<T>(endpoint, { method: 'POST', body, headers });
  }

  async put<T>(endpoint: string, body: unknown, headers?: Record<string, string>): Promise<T> {
    return this.request<T>(endpoint, { method: 'PUT', body, headers });
  }

  async patch<T>(endpoint: string, body: unknown, headers?: Record<string, string>): Promise<T> {
    return this.request<T>(endpoint, { method: 'PATCH', body, headers });
  }

  async delete<T>(
    endpoint: string,
    options?: { headers?: Record<string, string>; body?: unknown }
  ): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'DELETE',
      headers: options?.headers,
      body: options?.body,
    });
  }
}

export const apiClient = new ApiClient(BASE_URL);
