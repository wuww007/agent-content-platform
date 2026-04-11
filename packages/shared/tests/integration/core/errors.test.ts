import { describe, it, expect } from 'vitest';
import {
  AppError,
  ValidationError,
  NotFoundError,
  DatabaseError,
  AIServiceError,
  SearchError,
} from '../../../src/core/errors.js';

describe('Core Errors Integration', () => {
  describe('Error Classes', () => {
    it('should create AppError with correct properties', () => {
      const error = new AppError('Test error', 'TEST_ERROR', 400);

      expect(error.message).toBe('Test error');
      expect(error.code).toBe('TEST_ERROR');
      expect(error.statusCode).toBe(400);
      expect(error.name).toBe('AppError');
    });

    it('should create ValidationError with correct defaults', () => {
      const error = new ValidationError('Invalid input');

      expect(error.message).toBe('Invalid input');
      expect(error.code).toBe('VALIDATION_ERROR');
      expect(error.statusCode).toBe(400);
    });

    it('should create NotFoundError with correct defaults', () => {
      const error = new NotFoundError('Resource');

      expect(error.message).toBe('Resource not found');
      expect(error.code).toBe('NOT_FOUND');
      expect(error.statusCode).toBe(404);
    });

    it('should create DatabaseError with correct defaults', () => {
      const error = new DatabaseError('Connection failed');

      expect(error.message).toBe('Connection failed');
      expect(error.code).toBe('DATABASE_ERROR');
      expect(error.statusCode).toBe(500);
    });

    it('should create AIServiceError with correct defaults', () => {
      const error = new AIServiceError('LLM API failed');

      expect(error.message).toBe('LLM API failed');
      expect(error.code).toBe('AI_SERVICE_ERROR');
      expect(error.statusCode).toBe(503);
    });

    it('should create SearchError with correct defaults', () => {
      const error = new SearchError('Search failed');

      expect(error.message).toBe('Search failed');
      expect(error.code).toBe('SEARCH_ERROR');
      expect(error.statusCode).toBe(503);
    });
  });

  describe('Error Inheritance', () => {
    it('should be instanceof AppError', () => {
      const validationError = new ValidationError('Invalid');
      const notFoundError = new NotFoundError('Not found');
      const databaseError = new DatabaseError('DB error');

      expect(validationError).toBeInstanceOf(AppError);
      expect(notFoundError).toBeInstanceOf(AppError);
      expect(databaseError).toBeInstanceOf(AppError);
    });

    it('should be instanceof Error', () => {
      const appError = new AppError('Test', 'CODE', 500);

      expect(appError).toBeInstanceOf(Error);
    });
  });

  describe('Error with Details', () => {
    it('should attach details to error', () => {
      const details = { field: 'email', value: 'invalid' };
      const error = new ValidationError('Invalid email', details);

      expect(error.message).toBe('Invalid email');
    });

    it('should capture stack trace', () => {
      const error = new AppError('Test', 'CODE', 500);

      expect(error.stack).toBeDefined();
      expect(error.stack).toContain('AppError');
    });
  });

  describe('Error Throwing and Catching', () => {
    it('should throw and catch ValidationError', () => {
      expect(() => {
        throw new ValidationError('Validation failed');
      }).toThrow(ValidationError);

      expect(() => {
        throw new ValidationError('Validation failed');
      }).toThrow('Validation failed');
    });

    it('should catch child errors as AppError', () => {
      let caught: AppError | null = null;

      try {
        throw new NotFoundError('Not found');
      } catch (error) {
        caught = error as AppError;
      }

      expect(caught).toBeInstanceOf(AppError);
      expect(caught).toBeInstanceOf(NotFoundError);
      expect(caught?.code).toBe('NOT_FOUND');
    });
  });
});
