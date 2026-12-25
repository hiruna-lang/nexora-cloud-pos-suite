import { describe, expect, it } from 'vitest';
import { unauthorizedRouteRedirect } from './navigation';

describe('unauthorizedRouteRedirect', () => {
  const navigation = [{ path: '/pos' }, { path: '/inventory' }];

  it('allows routes present in the server-provided navigation', () => {
    expect(unauthorizedRouteRedirect(navigation, '/inventory')).toBeNull();
    expect(unauthorizedRouteRedirect(navigation, '/inventory/')).toBeNull();
  });

  it('redirects unavailable routes to the first permitted route', () => {
    expect(unauthorizedRouteRedirect(navigation, '/settings')).toBe('/pos');
  });

  it('uses the POS route when the session has no permitted routes', () => {
    expect(unauthorizedRouteRedirect([], '/settings')).toBe('/pos');
  });
});
