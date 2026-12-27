import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('Linux: chữ nói Linux và LibreOffice, Windows thì nói tên từng app', async () => {
  const names = async () => {
    vi.resetModules();
    const { SYSTEM_NAME, OFFICE_NAME } = await import('./system');
    return [SYSTEM_NAME, ...Object.values(OFFICE_NAME)];
  };
  expect(await names()).toEqual(['Windows', 'Word', 'Excel', 'PowerPoint']);
  vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko)' });
  expect(await names()).toEqual(['Linux', 'LibreOffice', 'LibreOffice', 'LibreOffice']);
});
