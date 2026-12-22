import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowRightLeft,
  BarChart3,
  Building2,
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Package,
  Shield,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import brasaoCearaImg from './assets/images/brasao_governo_ceara.png';
import brasaoPoliciaPenalImg from './assets/images/brasao_policia_penal_ceara.png';
import { AssetsView } from './components/AssetsView';
import { CommissionPortalView } from './components/CommissionPortalView';
import { CommissionsView } from './components/CommissionsView';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FieldAuditView } from './components/FieldAuditView';
import { ImportExportModal } from './components/ImportExportModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ReportsView } from './components/ReportsView';
import { SectorsView } from './components/SectorsView';
import { ServidoresView } from './components/ServidoresView';
import { Stage2View } from './components/Stage2View';
import {
  api,
  type PublicAuditBootstrapResponse,
  type PublicCommissionBootstrapResponse,
} from './lib/api';
import { auth, signInWithGoogle, signOutUser } from './lib/firebase';
import { ensureUserWorkspace, joinWorkspaceViaLink, seedInitialDemoData } from './lib/workspace';
import {
  ActivityReport,
  AssetClassificationBucket,
  AssetLocationBucket,
  AssetTransfer,
  AuditCheck,
  AuditSession,
  Commission,
  CommissionSchedule,
  Sector,
  Servidor,
  WorkspaceRole,
} from './types';

type NavTab =
  | 'painel'
  | 'patrimonio'
  | 'setores'
  | 'servidores'
  | 'comissoes'
  | 'relatorios_campo'
  | 'etapa2'
  | 'relatorios_consolidado'
  | 'relatorios_local'
  | 'relatorios_comissao'
  | 'relatorios_transferencias'
  | 'relatorios_pendencias';

interface UrlDeepLink {
  workspaceId: string | null;
  commissionId: string | null;
  auditId: string | null;
  sectorId: string | null;
  token: string | null;
  etapa2: boolean;
}

function readUrlParams(): UrlDeepLink {
  const sp = new URLSearchParams(window.location.search);
  return {
    workspaceId: sp.get('w'),
    commissionId: sp.get('comissao'),
    auditId: sp.get('audit'),
    sectorId: sp.get('setor'),
    token: sp.get('token'),
    etapa2: sp.get('etapa2') === '1',
  };
}

function AppMenuIcon() {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span className="w-8 h-8 rounded-lg bg-[#006E3A] text-white flex items-center justify-center shrink-0">
        <Package className="w-4 h-4" />
      </span>
    );
  }
  return (
    <img
      src="/favicon.ico"
      alt="Ícone Inventário SAP"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-8 h-8 rounded-lg shrink-0 object-cover"
    />
  );
}

function BrandCrest({ src, alt }: { src: string; alt: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span
        className="h-9 w-8 sm:h-11 sm:w-9 rounded-lg bg-[#E8F5ED] border border-[#DCECE2] text-[#004D28] flex items-center justify-center shrink-0"
        title={alt}
      >
        <Shield className="w-4 h-4 sm:w-5 sm:h-5" />
      </span>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      title={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="h-9 sm:h-11 w-auto shrink-0 object-contain select-none"
    />
  );
}

function MainApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [workspaceId, setWorkspaceId] = useState<string>('');
  const [workspaceName, setWorkspaceName] = useState<string>('Inventário SAP');
  const [role, setRole] = useState<WorkspaceRole>('admin');
  const [seededDemo, setSeededDemo] = useState<boolean>(false);
  const [seeding, setSeeding] = useState<boolean>(false);
  const [workspaceLoading, setWorkspaceLoading] = useState<boolean>(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [workspaceRetryTick, setWorkspaceRetryTick] = useState(0);

  const [activeTab, setActiveTab] = useState<NavTab>('painel');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [importModalState, setImportModalState] = useState<{ open: boolean; tab: 'import' | 'export' }>({
    open: false,
    tab: 'import',
  });

  // Field / Commission Portal Override State
  const [portalCommissionId, setPortalCommissionId] = useState<string | null>(null);
  const [stage2CommissionId, setStage2CommissionId] = useState<string | null>(null);
  const [fieldView, setFieldView] = useState<{
    mode: 'audit' | 'sector';
    auditId?: string;
    sectorId?: string;
  } | null>(null);

  // Complete SQL Aggregates & Collections State
  const [totalAssetsCount, setTotalAssetsCount] = useState<number>(0);
  const [assetCountsBySector, setAssetCountsBySector] = useState<Record<string, number>>({});
  const [assetLocationBuckets, setAssetLocationBuckets] = useState<AssetLocationBucket[]>([]);
  const [assetClassificationBuckets, setAssetClassificationBuckets] = useState<AssetClassificationBucket[]>([]);

  const [sectors, setSectors] = useState<Sector[]>([]);
  const [servidores, setServidores] = useState<Servidor[]>([]);
  const [commissions, setCommissions] = useState<Commission[]>([]);
  const [schedules, setSchedules] = useState<CommissionSchedule[]>([]);
  const [activityReports, setActivityReports] = useState<ActivityReport[]>([]);
  const [auditSessions, setAuditSessions] = useState<AuditSession[]>([]);
  const [checksBySession, setChecksBySession] = useState<Record<string, AuditCheck[]>>({});
  const [assetTransfers, setAssetTransfers] = useState<AssetTransfer[]>([]);
  const [checksLoading, setChecksLoading] = useState(false);

  // Public (incognito / unauthenticated) share-link state
  const [publicLinkParams] = useState<UrlDeepLink>(() => readUrlParams());
  const hasPublicLink = Boolean(
    publicLinkParams.workspaceId &&
      publicLinkParams.token &&
      (publicLinkParams.commissionId || publicLinkParams.auditId || publicLinkParams.sectorId),
  );
  const [publicLoading, setPublicLoading] = useState(false);
  const [publicError, setPublicError] = useState<string | null>(null);
  const [publicData, setPublicData] = useState<PublicAuditBootstrapResponse | null>(null);
  const [publicCommissionData, setPublicCommissionData] =
    useState<PublicCommissionBootstrapResponse | null>(null);
  const [publicStage2Data, setPublicStage2Data] =
    useState<PublicCommissionBootstrapResponse | null>(null);
  const [forceLoginScreen, setForceLoginScreen] = useState(false);
  const [publicRetryTick, setPublicRetryTick] = useState(0);

  // 1. Auth Listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (current) => {
      setUser(current);
      setAuthReady(true);
      if (current) {
        setForceLoginScreen(false);
      }
    });
    return unsub;
  }, []);

  // 1b. Load public commission/audit link in incognito / unauthenticated mode
  useEffect(() => {
    if (!authReady || user || !hasPublicLink || forceLoginScreen) {
      return;
    }
    let cancelled = false;
    async function loadPublicLink() {
      if (!publicLinkParams.workspaceId || !publicLinkParams.token) return;
      setPublicLoading(true);
      setPublicError(null);
      try {
        if (publicLinkParams.commissionId && publicLinkParams.etapa2) {
          const st2Res = await api.getPublicStage2Bootstrap({
            workspaceId: publicLinkParams.workspaceId,
            commissionId: publicLinkParams.commissionId,
            token: publicLinkParams.token,
          });
          if (!cancelled) {
            setPublicStage2Data(st2Res);
            setPublicCommissionData(null);
            setPublicData(null);
          }
        } else if (publicLinkParams.commissionId) {
          const commRes = await api.getPublicCommissionBootstrap({
            workspaceId: publicLinkParams.workspaceId,
            commissionId: publicLinkParams.commissionId,
            token: publicLinkParams.token,
          });
          if (!cancelled) {
            setPublicCommissionData(commRes);
            setPublicStage2Data(null);
            setPublicData(null);
          }
        } else {
          const res = await api.getPublicAuditBootstrap({
            workspaceId: publicLinkParams.workspaceId,
            auditId: publicLinkParams.auditId,
            sectorId: publicLinkParams.sectorId,
            token: publicLinkParams.token,
          });
          if (!cancelled) {
            setPublicData(res);
            setPublicCommissionData(null);
            setPublicStage2Data(null);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setPublicError(
            err instanceof Error
              ? err.message
              : 'Não foi possível abrir o link da comissão.',
          );
        }
      } finally {
        if (!cancelled) {
          setPublicLoading(false);
        }
      }
    }
    void loadPublicLink();
    return () => {
      cancelled = true;
    };
  }, [authReady, user, hasPublicLink, forceLoginScreen, publicLinkParams, publicRetryTick]);

  // 2. Workspace Boot & Deep Link Handling
  useEffect(() => {
    if (!authReady || !user) {
      setWorkspaceId('');
      setTotalAssetsCount(0);
      setAssetCountsBySector({});
      setAssetLocationBuckets([]);
      setAssetClassificationBuckets([]);
      setSectors([]);
      setServidores([]);
      setCommissions([]);
      setSchedules([]);
      setActivityReports([]);
      setAuditSessions([]);
      setChecksBySession({});
      setAssetTransfers([]);
      return;
    }
    let cancelled = false;
    const params = readUrlParams();

    async function initWorkspace() {
      if (!user) return;
      setWorkspaceLoading(true);
      setWorkspaceError(null);
      try {
        if (
          params.workspaceId &&
          params.token &&
          (params.commissionId || params.auditId || params.sectorId)
        ) {
          const joined = await joinWorkspaceViaLink({
            workspaceId: params.workspaceId,
            inviteToken: params.token,
            commissionId: params.commissionId,
            auditId: params.auditId,
            sectorId: params.sectorId,
          });
          if (!cancelled) {
            setWorkspaceId(joined.workspaceId);
            setRole(joined.role);
            if (params.commissionId && params.etapa2) {
              setStage2CommissionId(params.commissionId);
              setActiveTab('etapa2');
            } else if (params.commissionId) {
              setPortalCommissionId(params.commissionId);
            } else {
              setFieldView(
                params.auditId
                  ? { mode: 'audit', auditId: params.auditId }
                  : { mode: 'sector', sectorId: params.sectorId || undefined },
              );
            }
          }
        } else {
          const ws = await ensureUserWorkspace();
          if (!cancelled) {
            setWorkspaceId(ws.workspaceId);
            setWorkspaceName(ws.workspaceName);
            setRole(ws.role);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setWorkspaceError(
            err instanceof Error ? err.message : 'Não foi possível carregar sua base de dados.',
          );
        }
      } finally {
        if (!cancelled) setWorkspaceLoading(false);
      }
    }

    void initWorkspace();
    return () => {
      cancelled = true;
    };
  }, [authReady, user, workspaceRetryTick]);

  // 3. Load PostgreSQL Bootstrap Data & Complete Aggregates
  const applyBootstrapData = useCallback((data: Awaited<ReturnType<typeof api.getBootstrap>>) => {
    setWorkspaceName(data.workspace.name);
    setSeededDemo(Boolean(data.workspace.seededDemo));
    setRole(data.role);
    setSectors(data.sectors);
    setServidores(data.servidores);
    setCommissions(data.commissions);
    setSchedules(data.schedules);
    setActivityReports(data.activityReports);
    setAuditSessions(data.auditSessions);
    setTotalAssetsCount(data.totalAssetsCount ?? 0);
    setAssetCountsBySector(data.assetCountsBySector || {});
    setAssetLocationBuckets(data.assetLocationBuckets || []);
    setAssetClassificationBuckets(data.assetClassificationBuckets || []);
    setChecksBySession(data.checksBySession || {});
    setAssetTransfers(data.assetTransfers || []);
  }, []);

  const loadBootstrap = useCallback(
    async (wsId: string) => {
      if (!wsId) return;
      setWorkspaceLoading(true);
      setWorkspaceError(null);
      try {
        const data = await api.getBootstrap(wsId);
        applyBootstrapData(data);
      } catch (err) {
        setWorkspaceError(
          err instanceof Error ? err.message : 'Não foi possível carregar os dados da base patrimonial.',
        );
      } finally {
        setWorkspaceLoading(false);
      }
    },
    [applyBootstrapData],
  );

  const refreshSummary = useCallback(async () => {
    if (!workspaceId) return;
    try {
      const data = await api.getBootstrap(workspaceId);
      applyBootstrapData(data);
    } catch {
      // Background refresh keeps current UI state on transient error
    }
  }, [workspaceId, applyBootstrapData]);

  useEffect(() => {
    if (!authReady || !user || !workspaceId) return;
    void loadBootstrap(workspaceId);
  }, [authReady, user, workspaceId, loadBootstrap]);

  const refreshAuditChecks = useCallback(async () => {
    if (!workspaceId) return;
    if (auditSessions.length === 0) {
      setChecksBySession({});
      return;
    }

    setChecksLoading(true);
    try {
      const entries: Record<string, AuditCheck[]> = {};
      await Promise.all(
        auditSessions.map(async (session) => {
          try {
            entries[session.id] = await api.getAuditChecks(workspaceId, session.id);
          } catch {
            entries[session.id] = [];
          }
        }),
      );
      setChecksBySession(entries);
    } finally {
      setChecksLoading(false);
    }
  }, [workspaceId, auditSessions]);

  const refreshTransfers = useCallback(async () => {
    if (!workspaceId) return;
    const list = await api.getWorkspaceTransfers(workspaceId);
    setAssetTransfers(list);
  }, [workspaceId]);

  const handleLogin = async () => {
    setAuthError(null);
    setSigningIn(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Falha ao entrar com Google.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSeedDemo = async () => {
    if (!user || !workspaceId) return;
    setSeeding(true);
    try {
      await seedInitialDemoData(workspaceId);
      await loadBootstrap(workspaceId);
    } finally {
      setSeeding(false);
    }
  };

  const activeAuditSession = useMemo(
    () => (fieldView?.auditId ? auditSessions.find((a) => a.id === fieldView.auditId) || null : null),
    [fieldView, auditSessions],
  );

  const activeSector = useMemo(
    () => (fieldView?.sectorId ? sectors.find((s) => s.id === fieldView.sectorId) || null : null),
    [fieldView, sectors],
  );

  const activePortalCommission = useMemo(
    () => (portalCommissionId ? commissions.find((c) => c.id === portalCommissionId) || null : null),
    [portalCommissionId, commissions],
  );

  // Loading Screen (authenticated or public link)
  if (
    !authReady ||
    (!user &&
      hasPublicLink &&
      !forceLoginScreen &&
      publicLoading &&
      !publicData &&
      !publicCommissionData &&
      !publicStage2Data &&
      !publicError) ||
    (user && workspaceLoading && (!workspaceId || (sectors.length === 0 && totalAssetsCount === 0 && !workspaceError)))
  ) {
    return (
      <div className="min-h-screen bg-[#F4F9F6] flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 border-2 border-[#006E3A] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-medium text-slate-600">Carregando Inventário SAP...</p>
        </div>
      </div>
    );
  }

  // Public (incognito / unauthenticated) share-link error screen
  if (
    !user &&
    hasPublicLink &&
    !forceLoginScreen &&
    publicError &&
    !publicData &&
    !publicCommissionData &&
    !publicStage2Data
  ) {
    return (
      <div className="min-h-screen bg-[#F4F9F6] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-4">
          <h2 className="text-base font-bold text-slate-900">Link de auditoria indisponível</h2>
          <p className="text-xs text-slate-600 leading-relaxed break-words">{publicError}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setPublicRetryTick((t) => t + 1)}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] cursor-pointer"
            >
              Tentar Novamente
            </button>
            <button
              type="button"
              onClick={() => setForceLoginScreen(true)}
              className="px-4 py-2 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] cursor-pointer"
            >
              Entrar com Google
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Public (incognito / unauthenticated) Stage 2 Validation Link
  if (!user && hasPublicLink && !forceLoginScreen && publicStage2Data && publicLinkParams.token) {
    return (
      <>
        <Stage2View
          workspaceId={publicStage2Data.workspaceId}
          workspaceName={publicStage2Data.workspaceName}
          commissions={[publicStage2Data.commission]}
          initialCommissionId={publicStage2Data.commission.id}
          sectors={publicStage2Data.sectors}
          servidores={publicStage2Data.servidores}
          assetLocationBuckets={publicStage2Data.assetLocationBuckets}
          auditSessions={publicStage2Data.auditSessions}
          checksBySession={publicStage2Data.checksBySession}
          canWrite={true}
          isPublicMode={true}
          publicToken={publicLinkParams.token}
          onSignInRequest={() => setForceLoginScreen(true)}
        />
        <OfflineIndicator />
      </>
    );
  }

  // Public (incognito / unauthenticated) Commission Unique-Link Portal
  if (!user && hasPublicLink && !forceLoginScreen && publicCommissionData && publicLinkParams.token) {
    return (
      <>
        <CommissionPortalView
          workspaceId={publicCommissionData.workspaceId}
          workspaceName={publicCommissionData.workspaceName}
          commission={publicCommissionData.commission}
          sectors={publicCommissionData.sectors}
          servidores={publicCommissionData.servidores}
          assetLocationBuckets={publicCommissionData.assetLocationBuckets}
          auditSessions={publicCommissionData.auditSessions}
          checksBySession={publicCommissionData.checksBySession}
          publicToken={publicLinkParams.token}
          canWrite={true}
          onSignInRequest={() => setForceLoginScreen(true)}
        />
        <OfflineIndicator />
      </>
    );
  }

  // Public (incognito / unauthenticated) Legacy Field Audit View
  if (!user && hasPublicLink && !forceLoginScreen && publicData && publicLinkParams.token) {
    return (
      <>
        <FieldAuditView
          workspaceId={publicData.workspaceId}
          workspaceName={publicData.workspaceName}
          defaultUserName="Auditor"
          mode={publicData.mode}
          auditSession={publicData.session}
          sector={publicData.sector}
          sectors={publicData.sectors}
          commissions={publicData.commissions}
          servidores={publicData.servidores}
          canWrite={false}
          publicToken={publicLinkParams.token}
          initialAssets={publicData.assets}
          initialChecks={publicData.checks}
          initialUntaggedAssets={publicData.untaggedAssets}
          initialTransfers={publicData.transfers || []}
          onSignInRequest={() => setForceLoginScreen(true)}
          onBackToDesktop={() => setForceLoginScreen(true)}
        />
        <OfflineIndicator />
      </>
    );
  }

  // Workspace Initialization Error Screen
  if (user && workspaceError && sectors.length === 0 && totalAssetsCount === 0) {
    return (
      <div className="min-h-screen bg-[#F4F9F6] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-6 shadow-sm space-y-4">
          <h2 className="text-base font-bold text-slate-900">Erro ao acessar a base de dados</h2>
          <p className="text-xs text-slate-600 leading-relaxed break-words">{workspaceError}</p>
          <button
            type="button"
            onClick={() => {
              if (workspaceId) {
                void loadBootstrap(workspaceId);
              } else {
                setWorkspaceRetryTick((t) => t + 1);
              }
            }}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] cursor-pointer"
          >
            Tentar Novamente
          </button>
        </div>
      </div>
    );
  }

  // Sign-In Screen
  if (!user) {
    return (
      <div className="min-h-screen bg-[#F4F9F6] flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-8 shadow-sm space-y-6">
          <div className="space-y-2">
            <h1 className="text-2xl font-bold tracking-tight text-[#004222]">Inventário SAP</h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Gestão patrimonial PWA com cadastro de servidores e setores, planilhas Excel/CSV, comissões e conferência em campo por link único.
            </p>
          </div>

          {authError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {authError}
            </div>
          )}

          <button
            type="button"
            disabled={signingIn}
            onClick={handleLogin}
            className="w-full min-h-[44px] flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-semibold text-white bg-[#006E3A] rounded-xl hover:bg-[#00572E] disabled:opacity-50 transition-colors cursor-pointer"
          >
            {signingIn ? 'Conectando...' : 'Entrar com Conta Google'}
          </button>

          <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs text-slate-500">
            <span>Sincronização segura em nuvem</span>
            <PWAInstallButton />
          </div>
        </div>
        <OfflineIndicator />
      </div>
    );
  }

  // Authenticated Commission Unique-Link Portal
  if (activePortalCommission) {
    return (
      <>
        <CommissionPortalView
          workspaceId={workspaceId}
          workspaceName={workspaceName}
          commission={activePortalCommission}
          sectors={sectors}
          servidores={servidores}
          assetLocationBuckets={assetLocationBuckets}
          auditSessions={auditSessions}
          checksBySession={checksBySession}
          canWrite={role === 'admin' || role === 'comissao'}
          defaultUserName={user.displayName || user.email || ''}
          onSectorUpdated={(updated) => {
            setSectors((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
          }}
          onAuditSessionCreated={(created) => {
            setAuditSessions((prev) => {
              const exists = prev.some((s) => s.id === created.id);
              return exists ? prev.map((s) => (s.id === created.id ? created : s)) : [created, ...prev];
            });
          }}
          onAuditSessionUpdated={(updated) => {
            setAuditSessions((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
          }}
          onCheckSaved={(sessionId, chk) => {
            setChecksBySession((prev) => {
              const existing = prev[sessionId] || [];
              const filtered = existing.filter((c) => c.id !== chk.id && c.assetId !== chk.assetId);
              return { ...prev, [sessionId]: [chk, ...filtered] };
            });
          }}
          onCheckDeleted={(sessionId, assetId) => {
            setChecksBySession((prev) => {
              const existing = prev[sessionId] || [];
              return { ...prev, [sessionId]: existing.filter((c) => c.assetId !== assetId) };
            });
          }}
          onAssetTransferred={(tr) => {
            setAssetTransfers((prev) => [tr, ...prev.filter((item) => item.id !== tr.id)]);
            void refreshSummary();
          }}
          onReportCreated={(created) => {
            setActivityReports((prev) => [created, ...prev]);
          }}
          onBackToDesktop={() => {
            setPortalCommissionId(null);
            void refreshSummary();
            if (window.location.search) {
              window.history.replaceState({}, '', '/');
            }
          }}
        />
        <OfflineIndicator />
      </>
    );
  }

  // Mobile Field Audit / Sector QR View
  if (fieldView) {
    return (
      <>
        <FieldAuditView
          workspaceId={workspaceId}
          defaultUserName={user.displayName || user.email || 'Auditor'}
          mode={fieldView.mode}
          auditSession={activeAuditSession}
          sector={activeSector}
          sectors={sectors}
          commissions={commissions}
          servidores={servidores}
          canWrite={role === 'admin' || role === 'comissao'}
          onAssetUpdated={() => {
            void refreshSummary();
          }}
          onAssetTransferred={(tr) => {
            setAssetTransfers((prev) => [tr, ...prev.filter((item) => item.id !== tr.id)]);
            void refreshSummary();
          }}
          onSectorUpdated={(updated) => {
            setSectors((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
          }}
          onAuditSessionCreated={(created) => {
            setAuditSessions((prev) => [created, ...prev]);
            setFieldView({ mode: 'audit', auditId: created.id });
          }}
          onAuditSessionUpdated={(updated) => {
            setAuditSessions((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
          }}
          onCheckSaved={(sessionId, chk) => {
            setChecksBySession((prev) => {
              const existing = prev[sessionId] || [];
              const filtered = existing.filter((c) => c.id !== chk.id);
              return { ...prev, [sessionId]: [chk, ...filtered] };
            });
          }}
          onCheckDeleted={(sessionId, assetId) => {
            setChecksBySession((prev) => {
              const existing = prev[sessionId] || [];
              return { ...prev, [sessionId]: existing.filter((c) => c.assetId !== assetId) };
            });
          }}
          onReportCreated={(created) => {
            setActivityReports((prev) => [created, ...prev]);
          }}
          onOpenReportsTab={() => {
            setFieldView(null);
            setActiveTab('relatorios_campo');
            if (window.location.search) {
              window.history.replaceState({}, '', '/');
            }
          }}
          onBackToDesktop={() => {
            setFieldView(null);
            if (window.location.search) {
              window.history.replaceState({}, '', '/');
            }
          }}
        />
        <OfflineIndicator />
      </>
    );
  }

  const navGroups: { label: string; items: { id: NavTab; label: string; icon: React.ReactNode }[] }[] = [
    {
      label: 'Gestão da Comissão',
      items: [
        { id: 'comissoes', label: 'Comissões e Link Único', icon: <ClipboardCheck className="w-4 h-4" /> },
        { id: 'relatorios_campo', label: 'Relatórios de Campo', icon: <FileText className="w-4 h-4" /> },
        { id: 'etapa2', label: '2ª Etapa — Validação', icon: <UserCheck className="w-4 h-4" /> },
      ],
    },
    {
      label: 'Cadastros Base',
      items: [
        { id: 'patrimonio', label: 'Patrimônio', icon: <Package className="w-4 h-4" /> },
        { id: 'setores', label: 'Setores', icon: <Building2 className="w-4 h-4" /> },
        { id: 'servidores', label: 'Servidores', icon: <Users className="w-4 h-4" /> },
      ],
    },
    {
      label: 'Relatórios',
      items: [
        { id: 'relatorios_consolidado', label: 'Consolidado', icon: <BarChart3 className="w-4 h-4" /> },
        { id: 'relatorios_local', label: 'Por Local', icon: <MapPin className="w-4 h-4" /> },
        { id: 'relatorios_comissao', label: 'Por Comissão', icon: <FileText className="w-4 h-4" /> },
        { id: 'relatorios_transferencias', label: 'Transferências', icon: <ArrowRightLeft className="w-4 h-4" /> },
        { id: 'relatorios_pendencias', label: 'Pendências', icon: <AlertTriangle className="w-4 h-4" /> },
      ],
    },
  ];

  const tabTitles: Record<NavTab, string> = {
    painel: 'Painel do Gestor',
    patrimonio: 'Cadastro de Patrimônio',
    setores: 'Setores',
    servidores: 'Cadastro de Servidores',
    comissoes: 'Comissões e Link Único',
    relatorios_campo: 'Relatórios de Campo',
    etapa2: '2ª Etapa — Validação da Conferência Anterior',
    relatorios_consolidado: 'Relatório Consolidado',
    relatorios_local: 'Relatório por Local',
    relatorios_comissao: 'Relatório de Atividades da Comissão',
    relatorios_transferencias: 'Relatório de Transferências Patrimoniais',
    relatorios_pendencias: 'Relatório de Pendências do Inventário',
  };

  const renderNavContent = (onSelect?: () => void) => (
    <>
      <button
        type="button"
        onClick={() => {
          setActiveTab('painel');
          onSelect?.();
        }}
        className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
          activeTab === 'painel'
            ? 'bg-[#006E3A] text-white font-semibold'
            : 'text-emerald-50/90 hover:bg-white/10 hover:text-white'
        }`}
      >
        <LayoutDashboard className="w-4 h-4" />
        <span>Painel do Gestor</span>
      </button>

      {navGroups.map((group) => (
        <div key={group.label} className="pt-3">
          <p className="px-3.5 pb-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-200/75">
            {group.label}
          </p>
          <div className="space-y-1">
            {group.items.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    onSelect?.();
                  }}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[#006E3A] text-white font-semibold'
                      : 'text-emerald-50/90 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </>
  );

  return (
    <div className="min-h-screen bg-[#F4F9F6] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-[#004222] text-white border-r border-[#00341A] no-print">
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-white/15 shrink-0">
          <AppMenuIcon />
          <span className="text-lg font-extrabold tracking-tight text-white font-display whitespace-nowrap">
            Inventário SAP
          </span>
        </div>

        <nav className="flex-1 p-4 overflow-y-auto space-y-1">
          {renderNavContent()}
        </nav>

        <div className="p-4 border-t border-white/15 space-y-3 shrink-0">
          <div className="text-xs">
            <p className="font-semibold text-white truncate">{user.displayName || 'Usuário'}</p>
            <p className="text-emerald-200/80 truncate">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={() => signOutUser()}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-white bg-white/10 border border-white/15 rounded-lg hover:bg-white/20 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sair da Conta
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[80vw] bg-[#004222] text-white h-full flex flex-col justify-between p-4 shadow-xl">
            <div className="flex-1 overflow-y-auto">
              <div className="flex items-center justify-between pb-4 border-b border-white/15">
                <div className="flex items-center gap-2.5 min-w-0">
                  <AppMenuIcon />
                  <span className="text-lg font-extrabold text-white font-display whitespace-nowrap">
                    Inventário SAP
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-2 text-emerald-100 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="mt-4 space-y-1">
                {renderNavContent(() => setMobileMenuOpen(false))}
              </nav>
            </div>
            <div className="pt-4 border-t border-white/15 space-y-3 shrink-0">
              <p className="text-xs font-medium text-emerald-100 truncate">{user.email}</p>
              <button
                type="button"
                onClick={() => signOutUser()}
                className="w-full py-2.5 text-xs font-semibold text-white bg-white/10 border border-white/15 rounded-lg hover:bg-white/20 cursor-pointer"
              >
                Sair
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar Contract */}
        <header className="h-16 bg-white border-b border-[#DCECE2] px-4 sm:px-6 flex items-center justify-between gap-3 sm:gap-4 sticky top-0 z-20 no-print">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg cursor-pointer shrink-0"
              aria-label="Abrir menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2.5 sm:gap-4 min-w-0">
              <BrandCrest
                src={brasaoCearaImg}
                alt="Brasão do Governo do Estado do Ceará"
              />
              <h1 className="text-sm sm:text-lg font-bold text-[#004222] truncate">
                {tabTitles[activeTab]}
              </h1>
              <BrandCrest
                src={brasaoPoliciaPenalImg}
                alt="Brasão da Polícia Penal do Estado do Ceará"
              />
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <PWAInstallButton />
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {activeTab === 'painel' && (
            <DashboardView
              commissions={commissions}
              sectors={sectors}
              servidores={servidores}
              assetLocationBuckets={assetLocationBuckets}
              auditSessions={auditSessions}
              checksBySession={checksBySession}
              activityReports={activityReports}
              totalAssetsCount={totalAssetsCount}
              seededDemo={seededDemo}
              seeding={seeding}
              onSeedDemo={handleSeedDemo}
              onOpenImportExport={(tab) => setImportModalState({ open: true, tab })}
              onNavigateToTab={(tab) => setActiveTab(tab)}
              onOpenCommissionPortal={(comm) => setPortalCommissionId(comm.id)}
            />
          )}

          {activeTab === 'patrimonio' && (
            <AssetsView
              workspaceId={workspaceId}
              role={role}
              totalAssetsCount={totalAssetsCount}
              assetCountsBySector={assetCountsBySector}
              assetClassificationBuckets={assetClassificationBuckets}
              onAssetsMutated={refreshSummary}
              sectors={sectors}
              onOpenImportExport={(tab) => setImportModalState({ open: true, tab })}
            />
          )}

          {activeTab === 'setores' && (
            <SectorsView
              workspaceId={workspaceId}
              role={role}
              sectors={sectors}
              assetLocationBuckets={assetLocationBuckets}
              servidores={servidores}
              auditSessions={auditSessions}
              activityReports={activityReports}
              checksBySession={checksBySession}
              checksLoading={checksLoading}
              onRefreshChecks={refreshAuditChecks}
              onOpenSectorMobile={(sector) =>
                setFieldView({ mode: 'sector', sectorId: sector.id })
              }
              onSectorCreated={(created) => setSectors((prev) => [...prev, created])}
              onSectorUpdated={(updated) =>
                setSectors((prev) => prev.map((s) => (s.id === updated.id ? updated : s)))
              }
              onSectorDeleted={(id) => setSectors((prev) => prev.filter((s) => s.id !== id))}
              onLocationMutated={() => void refreshSummary()}
            />
          )}

          {activeTab === 'servidores' && (
            <ServidoresView
              workspaceId={workspaceId}
              role={role}
              servidores={servidores}
              sectors={sectors}
              onServidorCreated={(created) => setServidores((prev) => [...prev, created])}
              onServidoresImported={(created) => setServidores((prev) => [...prev, ...created])}
              onServidorUpdated={(updated) =>
                setServidores((prev) => prev.map((s) => (s.id === updated.id ? updated : s)))
              }
              onServidorDeleted={(id) => setServidores((prev) => prev.filter((s) => s.id !== id))}
            />
          )}

          {(activeTab === 'comissoes' || activeTab === 'relatorios_campo') && (
            <CommissionsView
              workspaceId={workspaceId}
              role={role}
              servidores={servidores}
              sectors={sectors}
              commissions={commissions}
              activityReports={activityReports}
              initialSubTab={activeTab === 'relatorios_campo' ? 'relatorio' : 'comissao'}
              onOpenCommissionPortal={(comm) => setPortalCommissionId(comm.id)}
              onCommissionCreated={(created) => setCommissions((prev) => [created, ...prev])}
              onCommissionUpdated={(updated) =>
                setCommissions((prev) => prev.map((c) => (c.id === updated.id ? updated : c)))
              }
              onCommissionDeleted={(id) => setCommissions((prev) => prev.filter((c) => c.id !== id))}
              onReportDeleted={(id) => setActivityReports((prev) => prev.filter((r) => r.id !== id))}
              onServidorCreated={(created) => setServidores((prev) => [...prev, created])}
            />
          )}

          {activeTab === 'etapa2' && (
            <Stage2View
              workspaceId={workspaceId}
              workspaceName={workspaceName}
              commissions={commissions}
              initialCommissionId={stage2CommissionId}
              sectors={sectors}
              servidores={servidores}
              assetLocationBuckets={assetLocationBuckets}
              auditSessions={auditSessions}
              checksBySession={checksBySession}
              canWrite={role === 'admin' || role === 'comissao'}
              onCommissionUpdated={(updated) =>
                setCommissions((prev) => prev.map((c) => (c.id === updated.id ? updated : c)))
              }
              onCheckSaved={(sessionId, chk) => {
                setChecksBySession((prev) => {
                  const existing = prev[sessionId] || [];
                  const filtered = existing.filter((c) => c.id !== chk.id && c.assetId !== chk.assetId);
                  return { ...prev, [sessionId]: [chk, ...filtered] };
                });
              }}
              onRefreshChecks={refreshAuditChecks}
            />
          )}

          {(activeTab === 'relatorios_consolidado' ||
            activeTab === 'relatorios_local' ||
            activeTab === 'relatorios_comissao' ||
            activeTab === 'relatorios_transferencias' ||
            activeTab === 'relatorios_pendencias') && (
            <ReportsView
              reportMode={
                activeTab === 'relatorios_local'
                  ? 'por_local'
                  : activeTab === 'relatorios_comissao'
                    ? 'comissao_atividades'
                    : activeTab === 'relatorios_transferencias'
                      ? 'transferencias'
                      : activeTab === 'relatorios_pendencias'
                        ? 'pendencias'
                        : 'consolidado'
              }
              workspaceId={workspaceId}
              workspaceName={workspaceName}
              totalAssetsCount={totalAssetsCount}
              assetLocationBuckets={assetLocationBuckets}
              assetClassificationBuckets={assetClassificationBuckets}
              sectors={sectors}
              commissions={commissions}
              activityReports={activityReports}
              auditSessions={auditSessions}
              checksBySession={checksBySession}
              schedules={schedules}
              assetTransfers={assetTransfers}
              checksLoading={checksLoading}
              onRefreshChecks={refreshAuditChecks}
              onRefreshTransfers={refreshTransfers}
            />
          )}
        </main>
      </div>

      <ImportExportModal
        isOpen={importModalState.open}
        onClose={() => setImportModalState({ ...importModalState, open: false })}
        workspaceId={workspaceId}
        totalAssetsCount={totalAssetsCount}
        sectors={sectors}
        initialTab={importModalState.tab}
        onImportSuccess={async () => {
          if (workspaceId) await loadBootstrap(workspaceId);
        }}
      />

      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
