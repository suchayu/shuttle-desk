import { siteUrl } from './site-url';

describe('siteUrl', () => {
  const served = { protocol: 'http:', hostname: 'localhost', port: '8080' };
  const dev = { protocol: 'http:', hostname: 'localhost', port: '4200' };

  it('is relative to the laptop when the backend serves the admin app', () => {
    expect(siteUrl('', served)).toBe('/site/');
    expect(siteUrl('?t=5', served)).toBe('/site/#/?t=5');
    expect(siteUrl('screen?t=5', served)).toBe('/site/#/screen?t=5');
  });

  it('points at the backend on :8080 from the admin dev server', () => {
    expect(siteUrl('?t=5', dev)).toBe('http://localhost:8080/site/#/?t=5');
  });
});
