import { describe, it, expect } from 'vitest';
import { extractTextFromContent } from '../../../src/agents/utils.js';

describe('extractTextFromContent', () => {
  it('should return string as-is', () => {
    expect(extractTextFromContent('hello world')).toBe('hello world');
  });

  it('should join array of strings', () => {
    expect(extractTextFromContent(['hello', ' ', 'world'])).toBe('hello world');
  });

  it('should extract text from array of objects', () => {
    expect(extractTextFromContent([{ text: 'hello' }, { text: ' world' }])).toBe('hello world');
  });

  it('should handle mixed array of strings and objects', () => {
    expect(extractTextFromContent(['hello', { text: ' world' }])).toBe('hello world');
  });

  it('should handle objects without text field gracefully', () => {
    expect(extractTextFromContent([{ text: 'hello' }, { type: 'image' } as any])).toBe('hello');
  });

  it('should return empty string for null', () => {
    expect(extractTextFromContent(null)).toBe('');
  });

  it('should return empty string for undefined', () => {
    expect(extractTextFromContent(undefined)).toBe('');
  });

  it('should stringify numbers', () => {
    expect(extractTextFromContent(42)).toBe('42');
  });
});
