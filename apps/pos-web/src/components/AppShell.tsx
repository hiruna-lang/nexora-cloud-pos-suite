import * as React from 'react';
import {
  Banknote,
  BarChart3,
  BookOpen,
  Boxes,
  CalendarClock,
  Car,
  ChefHat,
  ClipboardList,
  Coffee,
  Croissant,
  LogOut,
  Package,
  Pill,
  Printer,
  Receipt,
  Repeat,
  Scissors,
  Settings,
  ShieldCheck,
  Shirt,
  ShoppingBasket,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Stethoscope,
  Tag,
  TrendingUp,
  Truck,
  Upload,
  Users,
  UtensilsCrossed,
  Wallet,
  Warehouse,
  WifiOff,
  Wrench,
} from 'lucide-react';
import { NavLink, Outlet } from 'react-router-dom';
import { Badge, Button } from '@nexora/ui';
import { useSession } from '../context/SessionContext';
import { t, translateNavLabel, type SupportedLocale } from '../lib/i18n';

const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  ShoppingCart,
  Wallet,
  Receipt,
  Package,
  Warehouse,
  Truck,
  Users,
  BarChart3,
  Settings,
  UtensilsCrossed,
  ChefHat,
  ClipboardList,
  CalendarClock,
  TrendingUp,
  Printer,
  Banknote,
  ShieldCheck,
  Tag,
  Upload,
  Shirt,
  Repeat,
  ShoppingBasket,
  Boxes,
  Smartphone,
  Wrench,
  Car,
  BookOpen,
  Sparkles,
  Croissant,
  Coffee,
  Scissors,
  Pill,
  Stethoscope,
  WifiOff,
};

const NAVIGATION_GROUPS = ['OPERATIONS', 'CATALOGUE', 'FINANCE', 'ADMIN'] as const;

function getStoredLocale(): SupportedLocale {
  if (typeof window === 'undefined') return 'en-LK';
  try {
    const storedLocale = window.localStorage.getItem('nexora.locale');
    return storedLocale === 'si-LK' || storedLocale === 'ta-LK' ? storedLocale : 'en-LK';
  } catch (error) {
    console.warn('Unable to read saved display language preference.', error);
    return 'en-LK';
  }
}

export function AppShell(): React.JSX.Element {
  const { session, branches, activeBranch, setActiveBranchId, logout } = useSession();
  const [locale, setLocale] = React.useState<SupportedLocale>(getStoredLocale);
  const [isOnline, setIsOnline] = React.useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  React.useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  React.useEffect(() => {
    try {
      window.localStorage.setItem('nexora.locale', locale);
    } catch (error) {
      console.warn('Unable to save display language preference.', error);
    }
  }, [locale]);

  if (!session) return <></>;

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-slate-100 md:flex-row">
      {/* Compact Dark Charcoal Enterprise Navigation */}
      <aside className="flex w-full shrink-0 flex-col bg-slate-900 text-slate-200 md:h-screen md:w-56 md:border-r md:border-slate-800">
        <div className="px-3.5 py-2.5 border-b border-slate-800 md:py-3">
          <div className="text-xs font-bold tracking-wider text-white uppercase">
            {session.tenant.businessName}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            {session.tenant.productName} • {session.tenant.currencyCode}
          </div>
        </div>

        <nav
          className="flex max-w-full flex-row overflow-x-auto px-2 py-2 md:flex-1 md:flex-col md:overflow-x-visible md:overflow-y-auto"
          aria-label="Main navigation"
        >
          {NAVIGATION_GROUPS.map((group) => {
            const items = session.navigation.filter((item) => item.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group} className="shrink-0 md:shrink">
                <h2 className="hidden px-2 pb-1 pt-3 text-[10px] font-semibold tracking-wider text-slate-500 md:block">
                  {group}
                </h2>
                <div className="flex flex-row gap-1 md:flex-col">
                  {items.map((item) => {
                    const Icon = ICONS[item.icon] ?? Package;
                    return (
                      <NavLink
                        key={item.id}
                        to={item.path}
                        className={({ isActive }) =>
                          `flex shrink-0 items-center gap-2.5 rounded px-2.5 py-2 text-xs font-medium md:shrink ${
                            isActive
                              ? 'bg-blue-700 text-white'
                              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                          }`
                        }
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        <span className="truncate">
                          {translateNavLabel(locale, item.id, item.label)}
                        </span>
                      </NavLink>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="flex items-center justify-between gap-3 border-t border-slate-800 px-3 py-2 text-xs md:hidden">
          <div className="min-w-0">
            <div className="truncate font-medium text-white">{session.user.fullName}</div>
            <div className="truncate text-[11px] text-slate-400">
              {session.user.roles.join(', ')}
            </div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0 text-slate-200 hover:bg-slate-800 hover:text-white"
            onClick={() => void logout()}
          >
            <LogOut className="h-3.5 w-3.5" />
            {t(locale, 'signOut')}
          </Button>
        </div>

        <div className="hidden border-t border-slate-800 p-3 text-xs md:block">
          <div className="font-medium text-white truncate">{session.user.fullName}</div>
          <div className="text-[11px] text-slate-400 truncate">
            {session.user.roles.join(', ')}
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="mt-2 w-full justify-start text-slate-300 hover:bg-slate-800 hover:text-white"
            onClick={() => void logout()}
          >
            <LogOut className="h-3.5 w-3.5" />
            {t(locale, 'signOut')}
          </Button>
        </div>
      </aside>

      {/* Primary Operational Workspace */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <header className="h-12 shrink-0 bg-white border-b border-slate-200 px-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {branches.length > 0 ? (
              <select
                aria-label="Active branch"
                className="h-8 rounded border border-slate-300 bg-white px-2 text-xs font-medium text-slate-800"
                value={activeBranch?.id ?? ''}
                onChange={(e) => setActiveBranchId(e.target.value)}
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} — {b.name}
                  </option>
                ))}
              </select>
            ) : null}

            {session.tenant.isDemo ? (
              <Badge tone="warning">{t(locale, 'demoBanner')}</Badge>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <select
              aria-label="Display language"
              className="h-8 rounded border border-slate-300 bg-white px-2 text-xs font-medium text-slate-800"
              value={locale}
              onChange={(e) => setLocale(e.target.value as SupportedLocale)}
            >
              <option value="en-LK">English</option>
              <option value="si-LK">සිංහල</option>
              <option value="ta-LK">தமிழ்</option>
            </select>
            {!isOnline ? (
              <Badge tone="danger">{t(locale, 'offlineBanner')}</Badge>
            ) : (
              <Badge tone="success">{t(locale, 'networkAvailable')}</Badge>
            )}
          </div>
        </header>

        <main className="flex-1 overflow-auto p-4">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
