import type { ProductNavItem } from '@nexora/configuration';

export function unauthorizedRouteRedirect(
  navigation: ReadonlyArray<Pick<ProductNavItem, 'path'>>,
  pathname: string,
): string | null {
  const normalizedPath = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (navigation.some((item) => item.path === normalizedPath)) return null;
  return navigation[0]?.path ?? '/pos';
}
