/**
 * A page of the public site as the laptop serves it, with live data (`/site/`, every tournament). The admin
 * app is served by the same backend, so the address is relative; in development the admin runs on :4200 and
 * the backend on :8080.
 *
 * @param route the site's hash route, e.g. `?t=5` (Live) or `screen?t=5`; empty for the start page
 */
export function siteUrl(route = '', loc: Pick<Location, 'protocol' | 'hostname' | 'port'> = location): string {
  const base = loc.port === '4200' ? `${loc.protocol}//${loc.hostname}:8080` : '';
  return `${base}/site/${route ? '#/' + route : ''}`;
}
