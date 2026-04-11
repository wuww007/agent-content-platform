export class AppError extends Error {
  constructor(
    message: string,
    public code: string,
    public statusCode: number = 500
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export class ValidationError extends AppError {
  constructor(message: string) {
    super(message, 'VALIDATION_ERROR', 400);
    this.name = 'ValidationError';
  }
}

export class NotFoundError extends AppError {
  constructor(resource: string) {
    super(`${resource} not found`, 'NOT_FOUND', 404);
    this.name = 'NotFoundError';
  }
}

export class DatabaseError extends AppError {
  constructor(message: string) {
    super(message, 'DATABASE_ERROR', 500);
    this.name = 'DatabaseError';
  }
}

export class AIServiceError extends AppError {
  constructor(message: string) {
    super(message, 'AI_SERVICE_ERROR', 503);
    this.name = 'AIServiceError';
  }
}

export class SearchError extends AppError {
  constructor(message: string) {
    super(message, 'SEARCH_ERROR', 503);
    this.name = 'SearchError';
  }
}
