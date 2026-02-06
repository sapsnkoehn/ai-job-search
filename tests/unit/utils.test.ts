/**
 * Unit Tests for Utility Functions
 * Tests for src/utils/index.ts
 */

import { describe, expect, it, vi } from 'vitest';
import {
  exponentialBackoff,
  extractDomain,
  formatCurrency,
  generateId,
  isDefined,
  normalizeWhitespace,
  safeJsonParse,
  sleep,
  stripHtml,
  truncate,
} from '../../src/utils';

describe('Utility Functions', () => {
  // ============================================================================
  // generateId
  // ============================================================================
  describe('generateId', () => {
    it('should generate a unique ID with default length', () => {
      const id = generateId();
      expect(id).toBeDefined();
      expect(typeof id).toBe('string');
      expect(id.length).toBe(21);
    });

    it('should generate ID with custom length', () => {
      const id = generateId(10);
      expect(id.length).toBe(10);
    });

    it('should generate unique IDs on each call', () => {
      const ids = new Set<string>();
      for (let i = 0; i < 100; i++) {
        ids.add(generateId());
      }
      expect(ids.size).toBe(100);
    });
  });

  // ============================================================================
  // sleep
  // ============================================================================
  describe('sleep', () => {
    it('should delay execution for specified duration', async () => {
      const start = Date.now();
      await sleep(50);
      const duration = Date.now() - start;

      // Allow for some timing variance
      expect(duration).toBeGreaterThanOrEqual(45);
      expect(duration).toBeLessThan(100);
    });

    it('should resolve after delay', async () => {
      const result = await sleep(10);
      expect(result).toBeUndefined();
    });
  });

  // ============================================================================
  // safeJsonParse
  // ============================================================================
  describe('safeJsonParse', () => {
    it('should parse valid JSON', () => {
      const json = '{"name": "test", "value": 123}';
      const result = safeJsonParse<{ name: string; value: number }>(json);

      expect(result).toEqual({ name: 'test', value: 123 });
    });

    it('should return null for invalid JSON', () => {
      const invalidJson = '{ invalid json }';
      const result = safeJsonParse(invalidJson);

      expect(result).toBeNull();
    });

    it('should handle empty string', () => {
      const result = safeJsonParse('');
      expect(result).toBeNull();
    });

    it('should parse arrays', () => {
      const json = '[1, 2, 3]';
      const result = safeJsonParse<number[]>(json);

      expect(result).toEqual([1, 2, 3]);
    });

    it('should parse primitives', () => {
      expect(safeJsonParse('"hello"')).toBe('hello');
      expect(safeJsonParse('42')).toBe(42);
      expect(safeJsonParse('true')).toBe(true);
      expect(safeJsonParse('null')).toBeNull();
    });
  });

  // ============================================================================
  // truncate
  // ============================================================================
  describe('truncate', () => {
    it('should not truncate strings shorter than maxLength', () => {
      const result = truncate('hello', 10);
      expect(result).toBe('hello');
    });

    it('should truncate strings longer than maxLength', () => {
      const result = truncate('hello world', 8);
      expect(result).toBe('hello...');
      expect(result.length).toBe(8);
    });

    it('should use custom suffix', () => {
      const result = truncate('hello world', 9, '…');
      expect(result).toBe('hello wo…');
    });

    it('should handle exact length strings', () => {
      const result = truncate('hello', 5);
      expect(result).toBe('hello');
    });

    it('should handle empty strings', () => {
      const result = truncate('', 10);
      expect(result).toBe('');
    });
  });

  // ============================================================================
  // stripHtml
  // ============================================================================
  describe('stripHtml', () => {
    it('should remove HTML tags', () => {
      const html = '<p>Hello <strong>World</strong></p>';
      const result = stripHtml(html);

      expect(result).toBe('Hello World');
    });

    it('should handle nested tags', () => {
      const html = '<div><p><span>Nested</span> content</p></div>';
      const result = stripHtml(html);

      expect(result).toBe('Nested content');
    });

    it('should preserve text outside tags', () => {
      const html = 'Before <b>bold</b> after';
      const result = stripHtml(html);

      expect(result).toBe('Before bold after');
    });

    it('should handle self-closing tags', () => {
      const html = 'Line one<br/>Line two';
      const result = stripHtml(html);

      expect(result).toBe('Line oneLine two');
    });

    it('should handle empty string', () => {
      expect(stripHtml('')).toBe('');
    });

    it('should handle string without HTML', () => {
      expect(stripHtml('plain text')).toBe('plain text');
    });
  });

  // ============================================================================
  // normalizeWhitespace
  // ============================================================================
  describe('normalizeWhitespace', () => {
    it('should collapse multiple spaces', () => {
      const result = normalizeWhitespace('hello    world');
      expect(result).toBe('hello world');
    });

    it('should trim leading and trailing whitespace', () => {
      const result = normalizeWhitespace('  hello world  ');
      expect(result).toBe('hello world');
    });

    it('should normalize tabs and newlines', () => {
      const result = normalizeWhitespace('hello\t\nworld');
      expect(result).toBe('hello world');
    });

    it('should handle multiple whitespace types', () => {
      const result = normalizeWhitespace('  hello  \t  world  \n  ');
      expect(result).toBe('hello world');
    });

    it('should handle empty string', () => {
      expect(normalizeWhitespace('')).toBe('');
    });

    it('should handle whitespace-only string', () => {
      expect(normalizeWhitespace('   \t\n  ')).toBe('');
    });
  });

  // ============================================================================
  // isDefined
  // ============================================================================
  describe('isDefined', () => {
    it('should return true for defined values', () => {
      expect(isDefined('hello')).toBe(true);
      expect(isDefined(0)).toBe(true);
      expect(isDefined(false)).toBe(true);
      expect(isDefined('')).toBe(true);
      expect(isDefined([])).toBe(true);
      expect(isDefined({})).toBe(true);
    });

    it('should return false for null', () => {
      expect(isDefined(null)).toBe(false);
    });

    it('should return false for undefined', () => {
      expect(isDefined(undefined)).toBe(false);
    });

    it('should work as array filter', () => {
      const arr = [1, null, 2, undefined, 3];
      const filtered = arr.filter(isDefined);

      expect(filtered).toEqual([1, 2, 3]);
    });
  });

  // ============================================================================
  // exponentialBackoff
  // ============================================================================
  describe('exponentialBackoff', () => {
    it('should return base delay for attempt 0', () => {
      const delay = exponentialBackoff(0, 1000, 30000);

      // Base delay + up to 10% jitter
      expect(delay).toBeGreaterThanOrEqual(1000);
      expect(delay).toBeLessThan(1100);
    });

    it('should double delay for each attempt', () => {
      // Use fixed random for predictable tests
      const delay1 = exponentialBackoff(1, 1000, 30000);
      const delay2 = exponentialBackoff(2, 1000, 30000);

      // Attempt 1: 2000ms + jitter
      expect(delay1).toBeGreaterThanOrEqual(2000);
      expect(delay1).toBeLessThan(2200);

      // Attempt 2: 4000ms + jitter
      expect(delay2).toBeGreaterThanOrEqual(4000);
      expect(delay2).toBeLessThan(4400);
    });

    it('should cap at maxDelay', () => {
      const delay = exponentialBackoff(10, 1000, 5000);

      // Should be capped at 5000 + jitter
      expect(delay).toBeGreaterThanOrEqual(5000);
      expect(delay).toBeLessThan(5500);
    });

    it('should use default values', () => {
      const delay = exponentialBackoff(0);

      // Default base is 1000
      expect(delay).toBeGreaterThanOrEqual(1000);
      expect(delay).toBeLessThan(1100);
    });
  });

  // ============================================================================
  // formatCurrency
  // ============================================================================
  describe('formatCurrency', () => {
    it('should format USD currency', () => {
      const result = formatCurrency(50000, 'USD');
      expect(result).toBe('$50,000');
    });

    it('should format EUR currency', () => {
      const result = formatCurrency(50000, 'EUR');
      // Note: Intl.NumberFormat with 'en-US' locale uses € symbol
      expect(result).toContain('50,000');
    });

    it('should default to USD', () => {
      const result = formatCurrency(75000);
      expect(result).toBe('$75,000');
    });

    it('should handle large numbers', () => {
      const result = formatCurrency(1000000, 'USD');
      expect(result).toBe('$1,000,000');
    });

    it('should handle small numbers', () => {
      const result = formatCurrency(99, 'USD');
      expect(result).toBe('$99');
    });

    it('should handle zero', () => {
      const result = formatCurrency(0, 'USD');
      expect(result).toBe('$0');
    });
  });

  // ============================================================================
  // extractDomain
  // ============================================================================
  describe('extractDomain', () => {
    it('should extract domain from URL', () => {
      const result = extractDomain('https://www.example.com/path');
      expect(result).toBe('www.example.com');
    });

    it('should handle URLs without www', () => {
      const result = extractDomain('https://example.com/path?query=1');
      expect(result).toBe('example.com');
    });

    it('should handle HTTP URLs', () => {
      const result = extractDomain('http://subdomain.example.com');
      expect(result).toBe('subdomain.example.com');
    });

    it('should return null for invalid URLs', () => {
      const result = extractDomain('not a url');
      expect(result).toBeNull();
    });

    it('should handle URLs with ports', () => {
      const result = extractDomain('https://localhost:3000/api');
      expect(result).toBe('localhost');
    });

    it('should handle empty string', () => {
      const result = extractDomain('');
      expect(result).toBeNull();
    });
  });
});
