import { describe, expect, it } from 'vitest';
import { safeReturnUrl } from './login';

describe('safeReturnUrl', () => {
  it('keeps in-app paths with their query', () => {
    expect(safeReturnUrl('/sales/invoices?q=BLI&from=2026-12-01')).toBe('/sales/invoices?q=BLI&from=2026-12-01');
  });

  it('refuses other hosts and odd values', () => {
    for (const bad of ['//evil.example', '/\\evil.example', 'https://evil.example', 'javascript:alert(1)', '', null, undefined]) {
      expect(safeReturnUrl(bad)).toBe('/dashboard');
    }
  });
});
