import type { calculateSaleTotals } from '@nexora/money';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from './api';

export type SaleTotals = ReturnType<typeof calculateSaleTotals>;

/**
 * Asks the server for the exact total of a cart. The browser does not know promotions, customer
 * prices or tax rules, so every checkout screen must show and collect this total, not its own.
 * Pass null while there is nothing to price.
 */
export function useSaleQuote(cart: object | null) {
  const body = cart ? JSON.stringify(cart) : null;
  const query = useQuery({
    queryKey: ['sale-quote', body],
    queryFn: () => apiFetch<SaleTotals>('/sales/quote', { method: 'POST', body: body! }),
    enabled: body !== null,
    staleTime: 0,
    retry: false,
  });
  return {
    totals: body === null ? undefined : query.data,
    ready: body !== null && query.isSuccess && !query.isFetching,
    error: query.error,
    refetch: query.refetch,
  };
}
