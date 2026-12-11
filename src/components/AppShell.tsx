import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  ArrowLeftRight,
  CalendarCheck,
  ChevronRight,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  QrCode,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
import {PageActionProvider, usePageActionContext} from '../context/PageActionContext';
import {fetchAllRows, supabase} from '../lib/supabase';
import {
  ROLE_LABELS,
  type Desa,
  type EventItem,
  type GenerusClass,
  type Kelompok,
  type ScopeLevel,
} from '../types/database';
import {
  formatEventDateID,
  formatTargetClassesLabel,
  getEventScopeLabel,
  getRegionLookup,
} from '../utils/attendancePermissions';
import {EventsManager} from './EventsManager';
import {GenerusCharts, type GenerusChartStats} from './GenerusCharts';
import {GenerusManager} from './GenerusManager';
import {PWAInstallButton} from './PWAInstallButton';
import {RegionManager} from './RegionManager';
import {ReportsManager} from './ReportsManager';
import {ThemeToggleButton} from './ThemeToggleButton';
import {WhitelistManager} from './WhitelistManager';

type NavKey = 'overview' | 'events' | 'generus' | 'admin' | 'reports';
type AdminSubTab = 'whitelist' | 'regions';

interface NavItem {
  key: NavKey;
  label: string;
  icon: React.ComponentType<{className?: string}>;
}

const VALID_NAV_KEYS = new Set<NavKey>(['overview', 'events', 'generus', 'admin', 'reports']);
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readRouteFromUrl(): {
  tab: NavKey;
  adminSubTab: AdminSubTab;
  eventId: string | null;
} {
  if (typeof window === 'undefined') {
    return {tab: 'overview', adminSubTab: 'whitelist', eventId: null};
  }
  const params = new URLSearchParams(window.location.search);
  const rawMenu = params.get('menu') as NavKey | null;
  const tab: NavKey = rawMenu && VALID_NAV_KEYS.has(rawMenu) ? rawMenu : 'overview';
  const rawSub = params.get('sub');
  const adminSubTab: AdminSubTab = tab === 'admin' && rawSub === 'regions' ? 'regions' : 'whitelist';
  const rawAcara = params.get('acara');
  const eventId =
    tab === 'events' && rawAcara && UUID_REGEX.test(rawAcara) ? rawAcara : null;
  return {tab, adminSubTab, eventId};
}

function buildRouteUrl(tab: NavKey, adminSubTab: AdminSubTab, eventId: string | null): string {
  if (typeof window === 'undefined') return '/';
  const params = new URLSearchParams(window.location.search);
  params.delete('menu');
  params.delete('sub');
  params.delete('acara');
  params.delete('code');

  if (tab !== 'overview') {
    params.set('menu', tab);
    if (tab === 'admin' && adminSubTab === 'regions') {
      params.set('sub', 'regions');
    }
    if (tab === 'events' && eventId) {
      params.set('acara', eventId);
    }
  }

  const query = params.toString();
  return `${window.location.pathname}${query ? `?${query}` : ''}`;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'PG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getTierTextClass(level: ScopeLevel): string {
  if (level === 'daerah') return 'text-emerald-700 dark:text-emerald-400';
  if (level === 'desa') return 'text-sky-700 dark:text-sky-400';
  return 'text-amber-700 dark:text-amber-400';
}

function getTierShortLabel(level: ScopeLevel): string {
  if (level === 'daerah') return 'Tingkat Daerah';
  if (level === 'desa') return 'Tingkat Desa';
  return 'Tingkat Kelompok';
}

const AppShellContent: React.FC = () => {
  const {
    profile,
    rawProfile,
    activeRoleMode,
    hasExtraPamongRole,
    switchingRole,
    switchRoleMode,
    errorMessage,
    desaName,
    kelompokName,
    signOut,
  } = useAuth();
  const pageActionCtx = usePageActionContext();
  const mainScrollRef = useRef<HTMLElement | null>(null);

  const [initialRoute] = useState(readRouteFromUrl);
  const [activeTab, setActiveTab] = useState<NavKey>(initialRoute.tab);
  const [adminSubTab, setAdminSubTab] = useState<AdminSubTab>(initialRoute.adminSubTab);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(initialRoute.eventId);
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );

  const [stats, setStats] = useState<GenerusChartStats | null>(null);
  const [desas, setDesas] = useState<Desa[]>([]);
  const [kelompoks, setKelompoks] = useState<Kelompok[]>([]);
  const [openEvents, setOpenEvents] = useState<EventItem[]>([]);
  const [dashboardError, setDashboardError] = useState<string | null>(null);

  const navigateTo = useCallback(
    (
      nextTab: NavKey,
      nextAdminSub: AdminSubTab = adminSubTab,
      nextEventId: string | null = null,
      replace = false,
    ) => {
      const normalizedSub: AdminSubTab = nextTab === 'admin' ? nextAdminSub : 'whitelist';
      const normalizedEventId = nextTab === 'events' ? nextEventId : null;
      setActiveTab(nextTab);
      setAdminSubTab(normalizedSub);
      setSelectedEventId(normalizedEventId);
      if (typeof window !== 'undefined') {
        const nextUrl = buildRouteUrl(nextTab, normalizedSub, normalizedEventId);
        const currentUrl = `${window.location.pathname}${window.location.search}`;
        if (nextUrl !== currentUrl) {
          if (replace) {
            window.history.replaceState(null, '', nextUrl);
          } else {
            window.history.pushState(null, '', nextUrl);
          }
        }
      }
    },
    [adminSubTab],
  );

  useEffect(() => {
    const handlePopState = () => {
      const route = readRouteFromUrl();
      setActiveTab(route.tab);
      setAdminSubTab(route.adminSubTab);
      setSelectedEventId(route.eventId);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.location.search.includes('code=')) {
      const nextUrl = buildRouteUrl(activeTab, adminSubTab, selectedEventId);
      window.history.replaceState(null, '', nextUrl);
    }
  }, [activeTab, adminSubTab, selectedEventId]);

  useEffect(() => {
    pageActionCtx?.setScrollRoot(mainScrollRef.current);
  }, [pageActionCtx]);

  useEffect(() => {
    mainScrollRef.current?.scrollTo({top: 0});
  }, [activeTab, adminSubTab, selectedEventId]);

  useEffect(() => {
    if (!supabase || !profile || activeTab !== 'overview') return;
    let active = true;

    async function fetchDashboard() {
      if (!supabase) return;
      const client = supabase;
      const [desaRes, kelRes, genRes, evRes] = await Promise.all([
        client.from('desas').select('*').order('name'),
        client.from('kelompoks').select('*').order('name'),
        fetchAllRows<{
          id: string;
          gender: 'L' | 'P';
          class_level?: GenerusClass;
          is_active: boolean;
        }>((from, to) =>
          client
            .from('generus')
            .select('id, gender, class_level, is_active')
            .order('id', {ascending: true})
            .range(from, to),
        ),
        client
          .from('events')
          .select('*')
          .eq('status', 'open')
          .order('event_date', {ascending: false})
          .order('created_at', {ascending: false}),
      ]);
      if (!active) return;

      if (desaRes.error || kelRes.error || genRes.error || evRes.error) {
        setDashboardError(
          desaRes.error?.message ??
            kelRes.error?.message ??
            genRes.error?.message ??
            evRes.error?.message ??
            'Gagal memuat ringkasan dashboard.',
        );
        return;
      }

      setDashboardError(null);
      setDesas((desaRes.data ?? []) as Desa[]);
      setKelompoks((kelRes.data ?? []) as Kelompok[]);

      const genRows = (genRes.data ?? []) as {
        id: string;
        gender: 'L' | 'P';
        class_level?: GenerusClass;
        is_active: boolean;
      }[];
      const activeGen = genRows.filter((g) => g.is_active !== false);

      const nextStats: GenerusChartStats = {
        generusTotal: activeGen.length,
        generusPutra: 0,
        generusPutri: 0,
        praRemajaPutra: 0,
        praRemajaPutri: 0,
        remajaPutra: 0,
        remajaPutri: 0,
        mudaMudiPutra: 0,
        mudaMudiPutri: 0,
      };

      for (const g of activeGen) {
        const cls = g.class_level ?? 'muda_mudi';
        const isL = g.gender === 'L';
        if (isL) nextStats.generusPutra += 1;
        else nextStats.generusPutri += 1;

        if (cls === 'pra_remaja') {
          if (isL) nextStats.praRemajaPutra += 1;
          else nextStats.praRemajaPutri += 1;
        } else if (cls === 'remaja') {
          if (isL) nextStats.remajaPutra += 1;
          else nextStats.remajaPutri += 1;
        } else {
          if (isL) nextStats.mudaMudiPutra += 1;
          else nextStats.mudaMudiPutri += 1;
        }
      }

      setStats(nextStats);
      setOpenEvents((evRes.data ?? []) as EventItem[]);
    }

    void fetchDashboard();
    return () => {
      active = false;
    };
  }, [profile, activeTab]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && sidebarOpen && window.innerWidth < 768) {
        setSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sidebarOpen]);

  if (!profile) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center px-4 text-sm text-slate-500 dark:text-slate-400">
        Memuat profil pengguna...
      </div>
    );
  }

  const isPamong = profile.role === 'pamong';
  const canManageUsersOrRegions =
    profile.role === 'super_admin' ||
    profile.role === 'admin_daerah' ||
    profile.role === 'admin_desa';

  const navItems: NavItem[] = [
    {
      key: 'overview',
      label: 'Beranda',
      icon: LayoutDashboard,
    },
    {
      key: 'events',
      label: isPamong ? 'Scan & Monitor' : 'Acara & Absen',
      icon: QrCode,
    },
    ...(!isPamong
      ? [
          {
            key: 'generus' as NavKey,
            label: 'Generus & QR',
            icon: Users,
          },
          {
            key: 'reports' as NavKey,
            label: 'Rekap & PDF',
            icon: FileText,
          },
        ]
      : []),
    ...(canManageUsersOrRegions
      ? [
          {
            key: 'admin' as NavKey,
            label: 'Pengurus & Wilayah',
            icon: ShieldCheck,
          },
        ]
      : []),
  ];

  const {scopePrimaryLine, scopeSecondaryLine} = (() => {
    if (profile.role === 'super_admin') {
      return {
        scopePrimaryLine: 'Semua Wilayah',
        scopeSecondaryLine: 'Daerah Karanganyar Barat',
      };
    }
    if (profile.scope_level === 'daerah') {
      return {
        scopePrimaryLine: 'Daerah Karanganyar Barat',
        scopeSecondaryLine: null,
      };
    }
    if (profile.scope_level === 'desa') {
      return {
        scopePrimaryLine: `Desa ${desaName ?? '-'}`,
        scopeSecondaryLine: 'Daerah Karanganyar Barat',
      };
    }
    return {
      scopePrimaryLine: `Kelompok ${kelompokName ?? '-'}`,
      scopeSecondaryLine: `Desa ${desaName ?? '-'}`,
    };
  })();

  const {desaMap, kelompokMap} = getRegionLookup(desas, kelompoks);
  const activeNav = navItems.find((item) => item.key === activeTab) ?? navItems[0];
  const pamongScopeLabel =
    rawProfile?.extra_pamong_scope === 'daerah' ? 'Pamong Daerah' : 'Pamong Desa';
  const primaryShortLabel =
    rawProfile?.role === 'admin_kelompok'
      ? 'Admin Kel.'
      : rawProfile?.role === 'admin_desa'
        ? 'Admin Desa'
        : 'Admin';
  const userInitials = getInitials(profile.full_name);

  const compactRoleLine = (() => {
    if (profile.role === 'super_admin') return 'Super Admin';
    if (profile.scope_level === 'daerah') return ROLE_LABELS[profile.role];
    if (profile.scope_level === 'desa') return `${ROLE_LABELS[profile.role]} — ${desaName ?? '-'}`;
    return `${primaryShortLabel} — ${kelompokName ?? '-'}`;
  })();

  useEffect(() => {
    const valid = navItems.some((item) => item.key === activeTab);
    if (!valid) {
      navigateTo('overview', 'whitelist', null, true);
    }
  }, [activeTab, navItems, navigateTo]);

  const openEventFromDashboard = (eventId: string) => {
    navigateTo('events', 'whitelist', eventId);
  };

  const handleSelectNav = (key: NavKey) => {
    navigateTo(key, key === 'admin' ? adminSubTab : 'whitelist', null);
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setSidebarOpen(false);
    }
  };

  const handleSwitchRole = async (mode: 'primary' | 'pamong') => {
    await switchRoleMode(mode);
  };

  const classRows = stats
    ? [
        {
          label: 'Pra-Remaja',
          putra: stats.praRemajaPutra,
          putri: stats.praRemajaPutri,
          total: stats.praRemajaPutra + stats.praRemajaPutri,
        },
        {
          label: 'Remaja',
          putra: stats.remajaPutra,
          putri: stats.remajaPutri,
          total: stats.remajaPutra + stats.remajaPutri,
        },
        {
          label: 'Muda-Mudi',
          putra: stats.mudaMudiPutra,
          putri: stats.mudaMudiPutri,
          total: stats.mudaMudiPutra + stats.mudaMudiPutri,
        },
      ]
    : [];

  const pageAction = pageActionCtx?.action ?? null;
  const showFloatingAction = Boolean(pageAction && pageActionCtx?.isTriggerHidden);

  return (
    <div className="flex h-screen supports-[height:100dvh]:h-dvh w-full overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 print:h-auto print:overflow-visible">
      {/* Single Unified Push Sidebar (Viewport-Locked) */}
      <aside
        aria-label="Navigasi samping"
        aria-hidden={!sidebarOpen}
        className={`h-full shrink-0 overflow-hidden bg-white dark:bg-slate-900 transition-[width] duration-200 ease-out print:hidden ${
          sidebarOpen
            ? 'w-64 border-r border-slate-200 dark:border-slate-800'
            : 'w-0 border-r-0'
        }`}
      >
        <div
          className={`flex h-full w-64 flex-col ${
            sidebarOpen ? '' : 'pointer-events-none'
          }`}
        >
          {/* Brand */}
          <div className="flex h-14 shrink-0 items-center gap-3 border-b border-slate-200 dark:border-slate-800 px-4">
            <img
              src="/assets/aistudio/LOGO_PPG_bf66d937.png"
              alt="Logo PPG Karanganyar Barat"
              className="h-8 w-8 object-contain shrink-0"
            />
            <span className="text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
              Presensi Generus
            </span>
          </div>

          {/* Navigation */}
          <nav className="flex-1 space-y-1 px-3 py-4 overflow-y-auto" aria-label="Menu utama">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = item.key === activeTab;
              return (
                <button
                  key={item.key}
                  type="button"
                  tabIndex={sidebarOpen ? undefined : -1}
                  onClick={() => handleSelectNav(item.key)}
                  className={`flex w-full min-h-[42px] items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    isActive
                      ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      isActive
                        ? 'text-emerald-800 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Compact Account, Role Switcher & Sidebar Credit */}
          <div className="shrink-0 border-t border-slate-200 dark:border-slate-800 px-3.5 py-3 space-y-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                aria-hidden="true"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-900 dark:bg-emerald-700 text-[11px] font-bold tracking-tight text-white"
              >
                {userInitials}
              </div>
              <div
                className="min-w-0 flex-1"
                title={`${profile.full_name} (${profile.email}) — ${ROLE_LABELS[profile.role]}`}
              >
                <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {profile.full_name}
                </p>
                <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                  {compactRoleLine}
                </p>
              </div>
              <button
                type="button"
                tabIndex={sidebarOpen ? undefined : -1}
                onClick={signOut}
                title="Keluar dari akun"
                aria-label="Keluar dari akun"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/70 hover:text-red-800 dark:hover:text-red-300 transition-colors cursor-pointer"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {hasExtraPamongRole && (
              <div className="space-y-1">
                <p className="flex items-center gap-1.5 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  <ArrowLeftRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>Ganti Peran</span>
                </p>
                <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5">
                  <button
                    type="button"
                    tabIndex={sidebarOpen ? undefined : -1}
                    disabled={switchingRole}
                    onClick={() => void handleSwitchRole('primary')}
                    className={`min-h-[30px] rounded-md px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap truncate cursor-pointer ${
                      activeRoleMode === 'primary'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {primaryShortLabel}
                  </button>
                  <button
                    type="button"
                    tabIndex={sidebarOpen ? undefined : -1}
                    disabled={switchingRole}
                    onClick={() => void handleSwitchRole('pamong')}
                    className={`min-h-[30px] rounded-md px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap truncate cursor-pointer ${
                      activeRoleMode === 'pamong'
                        ? 'bg-emerald-800 dark:bg-emerald-700 text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {pamongScopeLabel}
                  </button>
                </div>
              </div>
            )}

            <p className="border-t border-slate-100 dark:border-slate-800 pt-2 text-[11px] text-slate-400 dark:text-slate-500">
              Crafted by{' '}
              <a
                href="https://github.com/RainDevCraft"
                target="_blank"
                rel="noopener noreferrer"
                tabIndex={sidebarOpen ? undefined : -1}
                className="font-medium text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 underline underline-offset-2"
              >
                RainDevCraft
              </a>
            </p>
          </div>
        </div>
      </aside>

      {/* Main Content Container (pushed smoothly when sidebar opens; viewport locked) */}
      <div className="relative flex-1 flex h-full flex-col min-w-full md:min-w-0 overflow-hidden print:h-auto print:overflow-visible print:min-w-0">
        {/* Top Bar (Locked at top) */}
        <header className="shrink-0 z-30 flex h-14 items-center justify-between gap-2.5 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 px-4 backdrop-blur-sm sm:px-6 print:hidden">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((prev) => !prev)}
              aria-expanded={sidebarOpen}
              aria-label={sidebarOpen ? 'Tutup menu samping' : 'Buka menu samping'}
              className="inline-flex h-10 w-10 -ml-1.5 items-center justify-center rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0 transition-colors"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <h1 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate sm:text-base">
              {activeNav.label}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Mobile Opsi 2: Compact primary action button in header when top button is scrolled past */}
            {showFloatingAction && pageAction && (
              <button
                type="button"
                onClick={pageAction.onClick}
                className="md:hidden inline-flex h-9 items-center gap-1 rounded-lg bg-emerald-800 dark:bg-emerald-700 px-2.5 text-xs font-semibold text-white hover:bg-emerald-900 dark:hover:bg-emerald-600 whitespace-nowrap cursor-pointer shadow-xs"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{pageAction.shortLabel}</span>
              </button>
            )}
            <PWAInstallButton variant="header" />
            <ThemeToggleButton compact />
          </div>
        </header>

        <main
          ref={mainScrollRef}
          className="flex-1 overflow-y-auto px-4 py-5 pb-20 sm:px-6 sm:py-7 sm:pb-24 print:overflow-visible print:p-0"
          onClick={() => {
            if (sidebarOpen && typeof window !== 'undefined' && window.innerWidth < 768) {
              setSidebarOpen(false);
            }
          }}
        >
          <div className="mx-auto w-full max-w-6xl">
            {errorMessage && (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-4 py-3 text-xs text-red-800 dark:text-red-300 print:hidden"
              >
                {errorMessage}
              </div>
            )}

            {activeTab === 'overview' && (
              <div className="space-y-5">
                {/* Generus Summary Header */}
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-xl">
                        Ringkasan Data Generus
                      </h2>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {profile.role === 'super_admin'
                          ? 'Seluruh Wilayah Daerah Karanganyar Barat'
                          : scopeSecondaryLine
                            ? `${scopePrimaryLine}, ${scopeSecondaryLine}`
                            : scopePrimaryLine}
                      </p>
                    </div>

                  <button
                    type="button"
                    onClick={() => navigateTo('events', 'whitelist', null)}
                    className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-emerald-800 dark:bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-900 dark:hover:bg-emerald-600 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <QrCode className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{isPamong ? 'Buka Scan & Monitor' : 'Kelola Acara & Absen'}</span>
                  </button>
                </div>

                {dashboardError && (
                  <div
                    role="alert"
                    className="mt-4 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/50 px-3.5 py-2.5 text-xs text-red-800 dark:text-red-300"
                  >
                    Gagal memuat ringkasan: <span className="font-mono">{dashboardError}</span>
                  </div>
                )}

                {/* Overall Totals */}
                <div className="mt-5 grid grid-cols-3 gap-2 sm:gap-4 border-t border-slate-100 dark:border-slate-800 pt-5 text-center">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Generus Aktif</p>
                    <p className="mt-0.5 text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                      {stats ? stats.generusTotal : '...'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Putra (L)</p>
                    <p className="mt-0.5 text-2xl font-bold text-emerald-800 dark:text-emerald-400 tabular-nums">
                      {stats ? stats.generusPutra : '...'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Putri (P)</p>
                    <p className="mt-0.5 text-2xl font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                      {stats ? stats.generusPutri : '...'}
                    </p>
                  </div>
                </div>

                {/* Per-Class Breakdown Table */}
                <div className="mt-5 border-t border-slate-100 dark:border-slate-800 pt-4">
                  <h3 className="mb-2.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Rincian per Kelas
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs sm:text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                          <th className="py-2 pr-3 font-medium">Jenjang Kelas</th>
                          <th className="px-2 sm:px-3 py-2 text-center font-medium">Putra (L)</th>
                          <th className="px-2 sm:px-3 py-2 text-center font-medium">Putri (P)</th>
                          <th className="px-2 sm:px-3 py-2 text-center font-medium">Jumlah</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                        {stats ? (
                          classRows.map((row) => (
                            <tr
                              key={row.label}
                              className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40"
                            >
                              <td className="py-2.5 pr-3 font-medium text-slate-800 dark:text-slate-200">
                                {row.label}
                              </td>
                              <td className="px-2 sm:px-3 py-2.5 text-center font-semibold text-emerald-800 dark:text-emerald-400">
                                {row.putra}
                              </td>
                              <td className="px-2 sm:px-3 py-2.5 text-center font-semibold text-amber-700 dark:text-amber-400">
                                {row.putri}
                              </td>
                              <td className="px-2 sm:px-3 py-2.5 text-center font-bold text-slate-900 dark:text-slate-100">
                                {row.total}
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td
                              colSpan={4}
                              className="py-3 text-xs text-slate-400 dark:text-slate-500"
                            >
                              Memuat rincian per kelas...
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>

              {/* Active Open Events (1-click entry) */}
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 px-5 py-4">
                  <div className="flex items-center gap-2.5">
                    <CalendarCheck
                      className="h-4 w-4 text-emerald-800 dark:text-emerald-400 shrink-0"
                      aria-hidden="true"
                    />
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      Acara Sedang Berlangsung ({openEvents.length})
                    </h3>
                  </div>
                  {!isPamong && (
                    <button
                      type="button"
                      onClick={() => navigateTo('events', 'whitelist', null)}
                      className="text-xs font-semibold text-emerald-800 dark:text-emerald-400 hover:text-emerald-950 dark:hover:text-emerald-300 cursor-pointer"
                    >
                      Lihat Semua →
                    </button>
                  )}
                </div>

                {openEvents.length === 0 ? (
                  <div className="p-6 text-center sm:text-left">
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                      Belum ada acara pengajian yang sedang dibuka.
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {isPamong
                        ? 'Acara aktif yang dibuka oleh Admin Daerah/Desa akan tampil langsung di sini.'
                        : 'Masuk ke menu Acara & Absen untuk membuka acara pengajian baru.'}
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {openEvents.map((ev) => (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={() => openEventFromDashboard(ev.id)}
                        className="flex w-full flex-col gap-2.5 px-4 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5 sm:py-4"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-x-2">
                              <span className={`font-semibold ${getTierTextClass(ev.level)}`}>
                                {getTierShortLabel(ev.level)}
                              </span>
                              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                                /
                              </span>
                              <span className="font-medium text-emerald-700 dark:text-emerald-400">
                                Berlangsung
                              </span>
                            </div>
                            <ChevronRight
                              className="h-4 w-4 shrink-0 text-slate-400 sm:hidden"
                              aria-hidden="true"
                            />
                          </div>
                          <p className="mt-1 text-[15px] sm:text-base font-semibold text-slate-900 dark:text-slate-100 leading-snug break-words sm:truncate">
                            {ev.title}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                            <span className="font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                              {formatEventDateID(ev.event_date)}
                            </span>
                            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                              /
                            </span>
                            <span>{getEventScopeLabel(ev, desaMap, kelompokMap)}</span>
                            <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                              /
                            </span>
                            <span>{formatTargetClassesLabel(ev.target_classes)}</span>
                          </div>
                        </div>

                        <div className="hidden sm:inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/60 px-3 py-1.5 text-xs font-semibold text-emerald-900 dark:text-emerald-300 shrink-0">
                          <span>{isPamong ? 'Scan / Monitor' : 'Buka Acara'}</span>
                          <ChevronRight className="h-4 w-4" aria-hidden="true" />
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </section>

              {/* Gender Ratios per Class */}
              <GenerusCharts stats={stats} />
            </div>
          )}

          {activeTab === 'events' && (
            <EventsManager
              selectedEventId={selectedEventId}
              onSelectEvent={(eventId, options) =>
                navigateTo('events', 'whitelist', eventId, options?.replace ?? false)
              }
            />
          )}

          {activeTab === 'generus' && <GenerusManager />}

          {activeTab === 'admin' && canManageUsersOrRegions && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-1 rounded-lg bg-slate-200/70 dark:bg-slate-800 p-1 sm:inline-grid sm:grid-cols-2 sm:w-auto">
                <button
                  type="button"
                  onClick={() => navigateTo('admin', 'whitelist', null)}
                  className={`min-h-[40px] rounded-md px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap truncate cursor-pointer ${
                    adminSubTab === 'whitelist'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  Akun Pengurus
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('admin', 'regions', null)}
                  className={`min-h-[40px] rounded-md px-4 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap truncate cursor-pointer ${
                    adminSubTab === 'regions'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  Wilayah &amp; Kelompok
                </button>
              </div>

              {adminSubTab === 'whitelist' ? <WhitelistManager /> : <RegionManager />}
            </div>
          )}

            {activeTab === 'reports' && <ReportsManager />}
          </div>
        </main>

        {/* Desktop Opsi 1: Smart Floating Action Button when top primary button scrolls out of view */}
        {showFloatingAction && pageAction && (
          <button
            type="button"
            onClick={pageAction.onClick}
            className="hidden md:inline-flex absolute bottom-6 right-7 z-30 min-h-[46px] items-center gap-2 rounded-full bg-emerald-800 dark:bg-emerald-700 px-5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-emerald-950/25 dark:shadow-black/50 hover:bg-emerald-900 dark:hover:bg-emerald-600 transition-transform active:scale-95 cursor-pointer whitespace-nowrap print:hidden"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{pageAction.label}</span>
          </button>
        )}
      </div>
    </div>
  );
};

export const AppShell: React.FC = () => {
  return (
    <PageActionProvider>
      <AppShellContent />
    </PageActionProvider>
  );
};
