import { useQuery } from '@tanstack/react-query';
import { apiFetch } from './api';

interface Option {
  value: string;
  label: string;
}

/** Products and their variants as choices for a form. */
export function useProductOptions(enabled: boolean): { products: Option[]; variants: Option[] } {
  const query = useQuery({
    queryKey: ['product-options'],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          name: string;
          variants: Array<{ id: string; sku: string; name: string }>;
        }>;
      }>('/products?pageSize=100'),
    enabled,
  });
  const items = query.data?.items ?? [];
  return {
    products: items.map((p) => ({ value: p.id, label: p.name })),
    variants: items.flatMap((p) =>
      p.variants.map((v) => ({ value: v.id, label: `${v.sku} — ${p.name} (${v.name})` })),
    ),
  };
}
