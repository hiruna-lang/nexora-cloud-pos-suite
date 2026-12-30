import * as React from 'react';
import type { ProductNavItem } from '@nexora/configuration';
import type { AuthenticatedUser, FeatureModuleCode, ProductEditionCode } from '@nexora/types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch, ApiError, consumeAdminLaunchOnce } from '../lib/api';

export interface SessionBootstrap {
  user: AuthenticatedUser;
  tenant: {
    tenantId: string;
    subdomain: string;
    businessName: string;
    environment: 'PRODUCTION' | 'DEMO' | 'HEALTHCARE';
    productEditionCode: ProductEditionCode;
    productName: string;
    enabledModules: FeatureModuleCode[];
    currencyCode: string;
    timezone: string;
    isDemo: boolean;
    terminology: {
      itemSingular: string;
      itemPlural: string;
      customerSingular: string;
      saleActionLabel: string;
    };
  };
  navigation: ProductNavItem[];
}

export interface BranchInfo {
  paymentMethods: import('@nexora/types').PaymentMethod[];
  paymentVersion: number;
  id: string;
  code: string;
  name: string;
  warehouses: Array<{ id: string; code: string; name: string; isDefault: boolean }>;
  terminals: Array<{ id: string; code: string; name: string }>;
}

interface SessionContextValue {
  session: SessionBootstrap | null;
  branches: BranchInfo[];
  activeBranch: BranchInfo | null;
  activeWarehouseId: string | null;
  activeTerminalId: string | null;
  setActiveBranchId: (id: string) => void;
  isLoading: boolean;
  networkOffline: boolean;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const SessionContext = React.createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const queryClient = useQueryClient();
  const [selectedBranchId, setSelectedBranchId] = React.useState<string | null>(null);
  const [launchPending, setLaunchPending] = React.useState<boolean>(() =>
    Boolean(consumeAdminLaunchOnce()),
  );

  React.useEffect(() => {
    const promise = consumeAdminLaunchOnce();
    if (!promise) {
      setLaunchPending(false);
      return;
    }
    let active = true;
    void promise.finally(() => {
      if (active) {
        setLaunchPending(false);
        void queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
      }
    });
    return () => {
      active = false;
    };
  }, [queryClient]);

  const sessionQuery = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: () => apiFetch<SessionBootstrap>('/auth/me'),
    retry: false,
    enabled: !launchPending,
  });

  const branchesQuery = useQuery({
    queryKey: ['branches'],
    queryFn: () => apiFetch<{ branches: BranchInfo[] }>('/branches'),
    enabled: Boolean(sessionQuery.data),
  });

  const branches = branchesQuery.data?.branches ?? [];
  const activeBranch =
    branches.find((b) => b.id === selectedBranchId) ?? branches[0] ?? null;
  const activeWarehouseId =
    activeBranch?.warehouses.find((w) => w.isDefault)?.id ??
    activeBranch?.warehouses[0]?.id ??
    null;
  const activeTerminalId = activeBranch?.terminals[0]?.id ?? null;

  const networkOffline =
    sessionQuery.error instanceof ApiError && sessionQuery.error.code === 'NETWORK_UNREACHABLE';

  const logout = React.useCallback(async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } finally {
      queryClient.clear();
      await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
    }
  }, [queryClient]);

  const refreshSession = React.useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
  }, [queryClient]);

  return (
    <SessionContext.Provider
      value={{
        session: sessionQuery.data ?? null,
        branches,
        activeBranch,
        activeWarehouseId,
        activeTerminalId,
        setActiveBranchId: setSelectedBranchId,
        isLoading: launchPending || sessionQuery.isLoading,
        networkOffline,
        logout,
        refreshSession,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession(): SessionContextValue {
  const ctx = React.useContext(SessionContext);
  if (!ctx) throw new Error('useSession must be used inside SessionProvider');
  return ctx;
}
