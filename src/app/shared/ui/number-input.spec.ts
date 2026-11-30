import { describe, expect, it } from 'vitest';
import { cleanNumber, parseNumber } from './number-input';

describe('cleanNumber', () => {
  it('keeps digits and one decimal point', () => {
    expect(cleanNumber('1a2.3.4')).toBe('12.34');
  });

  it('drops the decimal point for whole numbers', () => {
    expect(cleanNumber('12.5', { integer: true })).toBe('125');
  });

  it('keeps a leading minus only where negatives are allowed', () => {
    expect(cleanNumber('-40')).toBe('40');
    expect(cleanNumber('-40', { negative: true })).toBe('-40');
  });
});

describe('parseNumber', () => {
  it('reads an empty or partial field as zero', () => {
    expect(parseNumber('')).toBe(0);
    expect(parseNumber('-')).toBe(0);
    expect(parseNumber('.')).toBe(0);
  });

  it('reads a number', () => {
    expect(parseNumber('12.5')).toBe(12.5);
  });
});
