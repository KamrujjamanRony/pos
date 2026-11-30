import { signal } from '@angular/core';
import { convertToParamMap } from '@angular/router';
import { describe, expect, it } from 'vitest';
import { filtersFromParams, paramsFromFilters, urlParam } from './route-search';

describe('filtersFromParams', () => {
  it('restores the exact range from a full address', () => {
    const params = convertToParamMap({ q: 'shanti', from: '2026-12-01', to: '2026-12-15' });
    expect(filtersFromParams(params, { from: '2026-11-01' })).toEqual({ q: 'shanti', from: '2026-12-01', to: '2026-12-15' });
  });

  it('only widens the range for a document link (no `to`)', () => {
    expect(filtersFromParams(convertToParamMap({ q: 'BLI1', from: '2026-08-02' }), { from: '2026-11-01' }).from).toBe('2026-08-02');
    expect(filtersFromParams(convertToParamMap({ q: 'BLI1', from: '2026-11-30' }), { from: '2026-11-01' }).from).toBeNull();
  });

  it('ignores dates that are not yyyy-mm-dd', () => {
    expect(filtersFromParams(convertToParamMap({ from: 'yesterday', to: '2026-13' }), { from: '2026-11-01' })).toEqual({
      q: null,
      from: null,
      to: null,
    });
  });
});

describe('paramsFromFilters', () => {
  const defaults = { from: '2026-11-01', to: '2026-12-01', extra: { status: 'all' } };

  it('leaves an untouched list with a clean address', () => {
    expect(paramsFromFilters({ q: '  ', from: '2026-11-01', to: '2026-12-01', extra: { status: 'all' } }, defaults)).toEqual({
      q: null,
      from: null,
      to: null,
      status: null,
    });
  });

  it('writes both dates when either moves, plus the search and non-default filters', () => {
    expect(paramsFromFilters({ q: 'BLI26', from: '2026-10-01', to: '2026-12-01', extra: { status: 'due' } }, defaults)).toEqual({
      q: 'BLI26',
      from: '2026-10-01',
      to: '2026-12-01',
      status: 'due',
    });
  });
});

describe('urlParam', () => {
  it('reads back only allowed values', () => {
    const status = signal<'all' | 'due' | 'settled'>('all');
    const param = urlParam('status', status, ['all', 'due', 'settled']);
    param.write('due');
    expect(status()).toBe('due');
    param.write('everything');
    expect(status()).toBe('due');
    expect(param.fallback).toBe('all');
    expect(param.read()).toBe('due');
  });
});
