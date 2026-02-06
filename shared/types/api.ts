/**
 * Shared API Types
 * Common API response structures used by both frontend and backend
 */

/**
 * Standard API error response structure
 */
export interface ApiErrorResponse {
  error: string;
  message: string;
  statusCode: number;
  details?: {
    issues?: Array<{ path: string; message: string }>;
    [key: string]: unknown;
  };
}

/**
 * Pagination metadata
 */
export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

/**
 * Paginated response wrapper
 */
export interface PaginatedResponse<T> {
  items: T[];
  pagination: PaginationMeta;
}

/**
 * Generic message response
 */
export interface MessageResponse {
  message: string;
}

/**
 * Bulk operation result
 */
export interface BulkOperationResult {
  count: number;
}
