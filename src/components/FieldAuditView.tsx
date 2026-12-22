import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Link2,
  Loader2,
  LogIn,
  MapPin,
  MessageSquare,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Tag,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  ActivityReport,
  Asset,
  AssetTransfer,
  AuditCheck,
  AuditOutcome,
  AuditSession,
  Commission,
  ESTADOS_BEM,
  EstadoBem,
  formatDateBR,
  LIMITS,
  normalizeServidorNome,
  Sector,
  Servidor,
  STATUS_BEM,
  StatusBem,
  toDateObj,
  UntaggedAsset,
} from '../types';

type AuditFilterKey = 'todos' | 'conferido' | 'nao_conferido' | 'pendente';
type FieldAuditTab = 'conferencia' | 'sem_tombo' | 'transferencias' | 'relatorio';

interface FieldAuditViewProps {
  workspaceId: string;
  workspaceName?: string;
  defaultUserName: string;
  mode: 'audit' | 'sector';
  auditSession?: AuditSession | null;
  sector?: Sector | null;
  sectors?: Sector[];
  commissions?: Commission[];
  servidores: Servidor[];
  canWrite?: boolean;
  publicToken?: string;
  initialAssets?: Asset[];
  initialChecks?: AuditCheck[];
  initialUntaggedAssets?: UntaggedAsset[];
  initialTransfers?: AssetTransfer[];
  onSignInRequest?: () => void;
  onBackToDesktop: () => void;
  onBackToPortal?: () => void;
  onAssetUpdated?: (updated: Asset) => void;
  onAssetTransferred?: (transfer: AssetTransfer, updatedAsset: Asset) => void;
  onSectorUpdated?: (updated: Sector) => void;
  onAuditSessionCreated?: (created: AuditSession) => void;
  onAuditSessionUpdated?: (updated: AuditSession) => void;
  onCheckSaved?: (sessionId: string, check: AuditCheck) => void;
  onCheckDeleted?: (sessionId: string, assetId: string) => void;
  onReportCreated?: (created: ActivityReport) => void;
  onOpenReportsTab?: () => void;
}

interface DraftOverrides {
  local?: string;
  estado?: EstadoBem;
  status?: StatusBem;
  observacao?: string;
}

interface LocationPickerProps {
  value: string;
  options: string[];
  disabled?: boolean;
  placeholder?: string;
  onSelect: (loc: string, isNew?: boolean) => void;
  saving?: boolean;
  compact?: boolean;
}

const LocationPicker: React.FC<LocationPickerProps> = ({
  value,
  options,
  disabled,
  placeholder = 'Local no setor...',
  onSelect,
  saving,
  compact,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value);
  const [activeIdx, setActiveIdx] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    setQuery(value);
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        const trimmed = query.trim().replace(/\s+/g, ' ');
        if (trimmed !== value) {
          onSelect(trimmed, trimmed.length > 0 && !options.some((o) => o.toLowerCase() === trimmed.toLowerCase()));
        }
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open, query, value, options, onSelect]);

  const normalizedQuery = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!normalizedQuery) return options;
    return options.filter((opt) => opt.toLowerCase().includes(normalizedQuery));
  }, [options, normalizedQuery]);

  const exactExists =
    normalizedQuery.length > 0 &&
    options.some((opt) => opt.toLowerCase() === normalizedQuery);

  const showCreateOption = Boolean(query.trim()) && !exactExists;
  const totalNavigable = (showCreateOption ? 1 : 0) + filtered.length;

  useEffect(() => {
    setActiveIdx(totalNavigable > 0 && open ? 0 : -1);
  }, [normalizedQuery, open, totalNavigable]);

  useEffect(() => {
    if (open && activeIdx >= 0) {
      optionRefs.current[activeIdx]?.scrollIntoView({ block: 'nearest' });
    }
  }, [open, activeIdx]);

  const commit = (chosen: string, isNew?: boolean) => {
    const clean = chosen.trim().replace(/\s+/g, ' ');
    setQuery(clean);
    setOpen(false);
    setActiveIdx(-1);
    onSelect(clean, isNew);
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative">
        <MapPin className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          role="combobox"
          aria-expanded={open && !disabled}
          aria-autocomplete="list"
          disabled={disabled}
          value={query}
          maxLength={LIMITS.LOCALIZACAO_MAX}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              if (!open) {
                setOpen(true);
                setActiveIdx(totalNavigable > 0 ? 0 : -1);
                return;
              }
              if (totalNavigable === 0) return;
              setActiveIdx((prev) => (prev + 1) % totalNavigable);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              if (!open) {
                setOpen(true);
                setActiveIdx(totalNavigable > 0 ? totalNavigable - 1 : -1);
                return;
              }
              if (totalNavigable === 0) return;
              setActiveIdx((prev) => (prev <= 0 ? totalNavigable - 1 : prev - 1));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              if (open && activeIdx >= 0 && activeIdx < totalNavigable) {
                if (showCreateOption && activeIdx === 0) {
                  commit(query, true);
                  return;
                }
                const optIdx = showCreateOption ? activeIdx - 1 : activeIdx;
                if (filtered[optIdx] !== undefined) {
                  commit(filtered[optIdx], false);
                  return;
                }
              }
              commit(query, Boolean(query.trim()) && !exactExists);
            } else if (e.key === 'Escape') {
              setQuery(value);
              setOpen(false);
              setActiveIdx(-1);
            }
          }}
          placeholder={placeholder}
          className={`w-full pl-8 pr-7 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#006E3A] disabled:bg-slate-50 disabled:text-slate-500 ${
            compact ? 'min-h-[36px] py-1.5' : 'min-h-[42px] py-2 text-sm sm:text-xs'
          }`}
        />
        {saving ? (
          <Loader2 className="w-3.5 h-3.5 text-[#006E3A] animate-spin absolute right-2 top-1/2 -translate-y-1/2" />
        ) : (
          query &&
          !disabled && (
            <button
              type="button"
              onClick={() => commit('', false)}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              aria-label="Limpar local"
            >
              <X className="w-3 h-3" />
            </button>
          )
        )}
      </div>

      {open && !disabled && (
        <div
          role="listbox"
          className="absolute left-0 right-0 mt-1 z-40 max-h-52 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg py-1"
        >
          {showCreateOption && (
            <button
              ref={(el) => {
                optionRefs.current[0] = el;
              }}
              type="button"
              role="option"
              aria-selected={activeIdx === 0}
              onMouseEnter={() => setActiveIdx(0)}
              onMouseDown={(e) => {
                e.preventDefault();
                commit(query, true);
              }}
              className={`w-full flex items-center gap-1.5 px-3 py-2 text-left text-xs font-semibold text-[#004D28] cursor-pointer ${
                activeIdx === 0 ? 'bg-[#D8EFE1]' : 'bg-[#E8F5ED] hover:bg-[#D8EFE1]'
              }`}
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Usar e salvar &ldquo;{query.trim()}&rdquo;</span>
            </button>
          )}

          {filtered.length === 0 ? (
            !query.trim() ? (
              <p className="px-3 py-2 text-[11px] text-slate-500">
                Digite um local (ex: Sala do Diretor) para cadastrar.
              </p>
            ) : null
          ) : (
            filtered.map((opt, idx) => {
              const navIdx = showCreateOption ? idx + 1 : idx;
              const isActive = activeIdx === navIdx;
              const isSelected = opt.toLowerCase() === value.toLowerCase();
              return (
                <button
                  key={opt}
                  ref={(el) => {
                    optionRefs.current[navIdx] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={isActive || isSelected}
                  onMouseEnter={() => setActiveIdx(navIdx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    commit(opt, false);
                  }}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs cursor-pointer ${
                    isActive
                      ? 'bg-[#D8EFE1] font-semibold text-[#004222]'
                      : isSelected
                        ? 'font-semibold text-[#004D28] bg-[#E8F5ED]/60'
                        : 'text-slate-700 hover:bg-[#F3F9F5]'
                  }`}
                >
                  <span className="truncate">{opt}</span>
                  {isSelected && (
                    <Check className="w-3.5 h-3.5 text-[#006E3A] shrink-0" />
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};

export const FieldAuditView: React.FC<FieldAuditViewProps> = ({
  workspaceId,
  workspaceName,
  defaultUserName,
  mode,
  auditSession: initialAuditSession,
  sector: sectorProp,
  sectors = [],
  commissions = [],
  servidores,
  canWrite = true,
  publicToken,
  initialAssets,
  initialChecks,
  initialUntaggedAssets,
  initialTransfers,
  onSignInRequest,
  onBackToDesktop,
  onBackToPortal,
  onAssetUpdated,
  onAssetTransferred,
  onSectorUpdated,
  onAuditSessionCreated,
  onAuditSessionUpdated,
  onCheckSaved,
  onCheckDeleted,
  onReportCreated,
  onOpenReportsTab,
}) => {
  const isPublicMode = Boolean(publicToken);
  const [activeSession, setActiveSession] = useState<AuditSession | null>(
    initialAuditSession || null,
  );
  const effectiveMode: 'audit' | 'sector' = activeSession ? 'audit' : mode;
  const [activeTab, setActiveTab] = useState<FieldAuditTab>('conferencia');

  useEffect(() => {
    setActiveSession(initialAuditSession || null);
  }, [initialAuditSession]);

  const targetSectorId =
    effectiveMode === 'audit'
      ? activeSession?.setorId || sectorProp?.id || ''
      : sectorProp?.id || '';
  const targetSectorName =
    effectiveMode === 'audit'
      ? activeSession?.setorNome || sectorProp?.nome || ''
      : sectorProp?.nome || '';

  const resolvedSector = useMemo(() => {
    if (sectorProp) return sectorProp;
    if (!sectors.length) return null;
    if (targetSectorId) {
      const byId = sectors.find((s) => s.id === targetSectorId);
      if (byId) return byId;
    }
    if (targetSectorName) {
      const lower = targetSectorName.toLowerCase();
      return sectors.find((s) => s.nome.toLowerCase() === lower) || null;
    }
    return null;
  }, [sectorProp, sectors, targetSectorId, targetSectorName]);

  const [savedLocations, setSavedLocations] = useState<string[]>([]);
  const [activeWorkLocation, setActiveWorkLocation] = useState('');
  const [savingNewLocation, setSavingNewLocation] = useState(false);

  const [loadedAssets, setLoadedAssets] = useState<Asset[]>(initialAssets || []);
  const [loadingAssets, setLoadingAssets] = useState(!initialAssets);
  const [checksMap, setChecksMap] = useState<Map<string, AuditCheck>>(() => {
    const m = new Map<string, AuditCheck>();
    (initialChecks || []).forEach((chk) => m.set(chk.assetId || chk.id, chk));
    return m;
  });
  const [untaggedItems, setUntaggedItems] = useState<UntaggedAsset[]>(
    initialUntaggedAssets || [],
  );
  const [sessionTransfers, setSessionTransfers] = useState<AssetTransfer[]>(
    initialTransfers || [],
  );
  const [crossSectorMatches, setCrossSectorMatches] = useState<Asset[]>([]);
  const [crossSectorLoading, setCrossSectorLoading] = useState(false);
  const [transferNotes, setTransferNotes] = useState<Record<string, string>>({});
  const [transferringAssetId, setTransferringAssetId] = useState<string | null>(null);
  const [confirmTransferCandidate, setConfirmTransferCandidate] = useState<Asset | null>(null);
  const [lastTransferReceipt, setLastTransferReceipt] = useState<AssetTransfer | null>(null);
  const [printingTransfer, setPrintingTransfer] = useState<AssetTransfer | null>(null);

  const [drafts, setDrafts] = useState<Record<string, DraftOverrides>>({});
  const [expandedObsIds, setExpandedObsIds] = useState<Set<string>>(new Set());

  const [search, setSearch] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState<AuditFilterKey>('todos');
  const [localFilter, setLocalFilter] = useState<string>('todos');
  const [visibleLimit, setVisibleLimit] = useState(80);
  const [highlightedAssetId, setHighlightedAssetId] = useState<string | null>(null);

  const [auditorName, setAuditorName] = useState(
    normalizeServidorNome(
      initialAuditSession?.responsavelEquipe || defaultUserName || 'Membro da Comissão',
    ),
  );
  const [teamEditorOpen, setTeamEditorOpen] = useState(false);
  const [newIntegranteInput, setNewIntegranteInput] = useState('');
  const [savingTeam, setSavingTeam] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [startingConference, setStartingConference] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [locationAlert, setLocationAlert] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const locationContainerRef = useRef<HTMLDivElement>(null);

  // Untagged asset ("Sem Tombo") form & cross-reference modal state
  const [untaggedDesc, setUntaggedDesc] = useState('');
  const [untaggedLocal, setUntaggedLocal] = useState('');
  const [untaggedEstado, setUntaggedEstado] = useState<EstadoBem>('bom');
  const [untaggedStatus, setUntaggedStatus] = useState<StatusBem>('em uso');
  const [untaggedObs, setUntaggedObs] = useState('');
  const [savingUntagged, setSavingUntagged] = useState(false);
  const [deletingUntaggedId, setDeletingUntaggedId] = useState<string | null>(null);
  const [linkingItem, setLinkingItem] = useState<UntaggedAsset | null>(null);
  const [linkSearch, setLinkSearch] = useState('');
  const [linkingAssetId, setLinkingAssetId] = useState<string | null>(null);

  // Activity Report tab state (auto-populated except Parecer Conclusivo, which is manual)
  const [repCommId, setRepCommId] = useState(
    initialAuditSession?.commissionId ||
      commissions.find((c) => c.status === 'ativa')?.id ||
      commissions[0]?.id ||
      '',
  );
  const [repData, setRepData] = useState(new Date().toISOString().slice(0, 10));
  const [repResp, setRepResp] = useState('');
  const [repAtividade, setRepAtividade] = useState('');
  const [repPendencias, setRepPendencias] = useState('');
  const [repParecer, setRepParecer] = useState('');
  const [closeSessionAfter, setCloseSessionAfter] = useState(false);
  const [savingReport, setSavingReport] = useState(false);
  const [reportSuccess, setReportSuccess] = useState(false);

  const rowRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    if (initialAssets) {
      setLoadedAssets(initialAssets);
      setLoadingAssets(false);
    }
  }, [initialAssets]);

  useEffect(() => {
    if (initialChecks) {
      const m = new Map<string, AuditCheck>();
      initialChecks.forEach((chk) => m.set(chk.assetId || chk.id, chk));
      setChecksMap(m);
    }
  }, [initialChecks]);

  useEffect(() => {
    if (initialUntaggedAssets) {
      setUntaggedItems(initialUntaggedAssets);
    }
  }, [initialUntaggedAssets]);

  useEffect(() => {
    if (initialTransfers) {
      setSessionTransfers(initialTransfers);
    }
  }, [initialTransfers]);

  const selectedRepCommission = useMemo(
    () => commissions.find((c) => c.id === (repCommId || commissions[0]?.id)) || null,
    [commissions, repCommId],
  );

  const repCommissionMembers = useMemo(() => {
    if (!selectedRepCommission) return [];
    const seen = new Set<string>();
    const list: string[] = [];
    const add = (raw?: string) => {
      const clean = normalizeServidorNome(raw || '');
      if (!clean) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      list.push(clean);
    };
    add(selectedRepCommission.presidenteNome);
    (selectedRepCommission.membrosNomes || []).forEach(add);
    return list;
  }, [selectedRepCommission]);

  useEffect(() => {
    if (repCommissionMembers.length === 0) {
      if (!repResp) {
        setRepResp(normalizeServidorNome(auditorName || defaultUserName || 'Relator'));
      }
      return;
    }
    const stillValid = repCommissionMembers.some(
      (m) => m.toLowerCase() === repResp.trim().toLowerCase(),
    );
    if (!stillValid) {
      const auditorMatch = repCommissionMembers.find(
        (m) => m.toLowerCase() === auditorName.trim().toLowerCase(),
      );
      setRepResp(auditorMatch || repCommissionMembers[0]);
    }
  }, [repCommissionMembers, repResp, auditorName, defaultUserName]);

  // Sync saved locations from sector + distinct asset locations
  useEffect(() => {
    const merged = new Map<string, string>();
    const addLoc = (raw?: string) => {
      const clean = (raw || '').trim().replace(/\s+/g, ' ');
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!merged.has(key)) merged.set(key, clean);
    };
    (resolvedSector?.subSetores || []).forEach(addLoc);
    addLoc(resolvedSector?.localizacaoPadrao);
    loadedAssets.forEach((a) => addLoc(a.localizacaoFisica));
    checksMap.forEach((c) => addLoc(c.localizacaoEncontrada));
    setSavedLocations(Array.from(merged.values()).sort((a, b) => a.localeCompare(b, 'pt-BR')));
  }, [resolvedSector, loadedAssets, checksMap]);

  const showTempFeedback = useCallback((msg: string) => {
    setFeedbackMsg(msg);
    window.setTimeout(() => {
      setFeedbackMsg((curr) => (curr === msg ? null : curr));
    }, 3000);
  }, []);

  const loadScopedAssets = useCallback(async () => {
    if (!workspaceId || isPublicMode) return;
    setLoadingAssets(true);
    try {
      const isAllSectors = !targetSectorName || targetSectorName === 'Todos os Setores';
      const res = await api.queryAssets(workspaceId, {
        setor: isAllSectors ? undefined : targetSectorName,
        setorId: isAllSectors ? undefined : targetSectorId || undefined,
        limit: 100000,
        offset: 0,
      });
      setLoadedAssets(res.items);
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Erro ao carregar bens do setor.',
      );
    } finally {
      setLoadingAssets(false);
    }
  }, [workspaceId, isPublicMode, targetSectorId, targetSectorName]);

  useEffect(() => {
    void loadScopedAssets();
  }, [loadScopedAssets]);

  const loadChecks = useCallback(async () => {
    if (!activeSession?.id || !workspaceId) return;
    try {
      const checks = publicToken
        ? await api.publicGetAuditChecks(workspaceId, activeSession.id, publicToken)
        : await api.getAuditChecks(workspaceId, activeSession.id);
      const next = new Map<string, AuditCheck>();
      checks.forEach((chk) => next.set(chk.assetId || chk.id, chk));
      setChecksMap(next);
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Erro ao carregar conferências.',
      );
    }
  }, [workspaceId, activeSession?.id, publicToken]);

  const loadUntagged = useCallback(async () => {
    if (!activeSession?.id || !workspaceId) return;
    try {
      const items = publicToken
        ? await api.publicGetUntaggedAssets(workspaceId, activeSession.id, publicToken)
        : await api.getUntaggedAssets(workspaceId, activeSession.id);
      setUntaggedItems(items);
    } catch {
      // Non-blocking refresh
    }
  }, [workspaceId, activeSession?.id, publicToken]);

  const loadSessionTransfers = useCallback(async () => {
    if (!activeSession?.id || !workspaceId) return;
    try {
      const items = publicToken
        ? await api.publicGetSessionTransfers(workspaceId, activeSession.id, publicToken)
        : await api.getSessionTransfers(workspaceId, activeSession.id);
      setSessionTransfers(items);
    } catch {
      // Non-blocking refresh
    }
  }, [workspaceId, activeSession?.id, publicToken]);

  useEffect(() => {
    if (!activeSession?.id) return;
    void loadChecks();
    void loadUntagged();
    void loadSessionTransfers();
    const timer = window.setInterval(() => {
      void loadChecks();
      void loadUntagged();
      void loadSessionTransfers();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [activeSession?.id, loadChecks, loadUntagged, loadSessionTransfers]);

  const scopedAssets = useMemo(() => {
    return loadedAssets.filter((a) => {
      if (!targetSectorName || targetSectorName === 'Todos os Setores') return true;
      if (targetSectorId && a.setorId === targetSectorId) return true;
      return a.setor.toLowerCase() === targetSectorName.toLowerCase();
    });
  }, [loadedAssets, targetSectorId, targetSectorName]);

  const uniqueAssetLocations = useMemo(() => {
    const map = new Map<string, string>();
    scopedAssets.forEach((a) => {
      const check = checksMap.get(a.id);
      const loc = (check?.localizacaoEncontrada || a.localizacaoFisica || '').trim();
      if (!loc) return;
      const key = loc.toLowerCase();
      if (!map.has(key)) map.set(key, loc);
    });
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [scopedAssets, checksMap]);

  const teamCandidateNames = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    const add = (raw?: string) => {
      const clean = normalizeServidorNome(raw || '');
      if (!clean) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      list.push(clean);
    };
    add(activeSession?.responsavelEquipe);
    (activeSession?.integrantesNomes || []).forEach(add);
    if (activeSession?.commissionId) {
      const comm = commissions.find((c) => c.id === activeSession.commissionId);
      if (comm) {
        add(comm.presidenteNome);
        (comm.membrosNomes || []).forEach(add);
      }
    }
    servidores.forEach((s) => add(s.nome));
    return list;
  }, [activeSession, commissions, servidores]);

  const filteredAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedAssets.filter((a) => {
      const check = checksMap.get(a.id);
      const loc = (check?.localizacaoEncontrada || a.localizacaoFisica || '').trim();
      if (effectiveMode === 'audit' && outcomeFilter !== 'todos') {
        const outcome: AuditOutcome = check?.resultado || 'pendente';
        if (outcomeFilter === 'conferido') {
          if (outcome !== 'conferido' && outcome !== 'conferido_manual') return false;
        } else if (outcomeFilter === 'nao_conferido') {
          if (outcome !== 'nao_localizado' && outcome !== 'divergencia') return false;
        } else if (outcomeFilter === 'pendente') {
          if (outcome !== 'pendente') return false;
        }
      }
      // Ao digitar um tombo ou termo de pesquisa, buscar em TODO o setor (ignorando filtro de local)
      if (!q) {
        if (localFilter === '__sem_local__') {
          if (loc) return false;
        } else if (localFilter !== 'todos') {
          if (loc.toLowerCase() !== localFilter.toLowerCase()) return false;
        }
      }
      if (!q) return true;
      return (
        a.tombo.toLowerCase().includes(q) ||
        a.descricao.toLowerCase().includes(q) ||
        loc.toLowerCase().includes(q)
      );
    });
  }, [scopedAssets, search, effectiveMode, outcomeFilter, localFilter, checksMap]);

  useEffect(() => {
    setVisibleLimit(80);
  }, [search, outcomeFilter, localFilter]);

  const visibleAssets = useMemo(
    () => filteredAssets.slice(0, visibleLimit),
    [filteredAssets, visibleLimit],
  );

  const stats = useMemo(() => {
    let conferidos = 0;
    let conferidosManual = 0;
    let divergencias = 0;
    let naoLocalizados = 0;
    let validadosEtapa2 = 0;
    scopedAssets.forEach((a) => {
      const c = checksMap.get(a.id);
      if (c?.resultado === 'conferido') conferidos += 1;
      else if (c?.resultado === 'conferido_manual') conferidosManual += 1;
      else if (c?.resultado === 'divergencia') divergencias += 1;
      else if (c?.resultado === 'nao_localizado') naoLocalizados += 1;
      if (c && c.resultado !== 'pendente' && c.validadoEtapa2) validadosEtapa2 += 1;
    });
    const pendentes = Math.max(
      0,
      scopedAssets.length - conferidos - conferidosManual - divergencias - naoLocalizados,
    );
    const totalConferidos = conferidos + conferidosManual;
    const totalNaoConferidos = naoLocalizados + divergencias;
    const untaggedPendentes = untaggedItems.filter((i) => i.status === 'pendente').length;
    const untaggedVinculados = untaggedItems.filter((i) => i.status === 'vinculado').length;
    return {
      total: scopedAssets.length,
      conferidos,
      conferidosManual,
      totalConferidos,
      divergencias,
      naoLocalizados,
      totalNaoConferidos,
      pendentes,
      validadosEtapa2,
      untaggedPendentes,
      untaggedVinculados,
    };
  }, [scopedAssets, checksMap, untaggedItems]);

  const sessionTransfersByAssetId = useMemo(() => {
    const map = new Map<string, AssetTransfer>();
    sessionTransfers.forEach((tr) => {
      if (!map.has(tr.assetId)) {
        map.set(tr.assetId, tr);
      }
    });
    return map;
  }, [sessionTransfers]);

  const linkableAssets = useMemo(() => {
    const q = linkSearch.trim().toLowerCase();
    const candidates = scopedAssets.filter((a) => {
      const outcome = checksMap.get(a.id)?.resultado || 'pendente';
      return outcome === 'nao_localizado' || outcome === 'pendente';
    });
    const sorted = [...candidates].sort((a, b) => {
      const oa = checksMap.get(a.id)?.resultado === 'nao_localizado' ? 0 : 1;
      const ob = checksMap.get(b.id)?.resultado === 'nao_localizado' ? 0 : 1;
      if (oa !== ob) return oa - ob;
      return a.tombo.localeCompare(b.tombo, 'pt-BR');
    });
    if (!q) return sorted.slice(0, 80);
    return sorted
      .filter(
        (a) =>
          a.tombo.toLowerCase().includes(q) ||
          a.descricao.toLowerCase().includes(q) ||
          (a.localizacaoFisica || '').toLowerCase().includes(q),
      )
      .slice(0, 80);
  }, [scopedAssets, checksMap, linkSearch]);

  const isClosed = effectiveMode === 'audit' && activeSession?.status === 'encerrada';

  const persistNewLocationToSector = useCallback(
    async (loc: string) => {
      const clean = loc.trim().replace(/\s+/g, ' ');
      if (!clean) return;
      if (!savedLocations.some((l) => l.toLowerCase() === clean.toLowerCase())) {
        setSavedLocations((prev) =>
          [...prev, clean].sort((a, b) => a.localeCompare(b, 'pt-BR')),
        );
      }
      if (!resolvedSector?.id) return;
      setSavingNewLocation(true);
      try {
        const updatedSector = publicToken
          ? await api.publicAddSectorLocation(
              workspaceId,
              resolvedSector.id,
              publicToken,
              clean,
              activeSession?.id,
            )
          : await api.addSectorLocation(workspaceId, resolvedSector.id, clean);
        onSectorUpdated?.(updatedSector);
      } catch {
        // Non-blocking: location will still be stored on the asset check itself
      } finally {
        setSavingNewLocation(false);
      }
    },
    [resolvedSector?.id, savedLocations, workspaceId, publicToken, activeSession?.id, onSectorUpdated],
  );

  const startConferenceFromSector = async () => {
    if (!targetSectorName || !canWrite) return;
    setStartingConference(true);
    setActionError(null);
    try {
      const activeComm =
        commissions.find((c) => c.status === 'ativa') || commissions[0] || null;
      const created = await api.createAuditSession(workspaceId, {
        titulo: `Conferência — ${targetSectorName}`.slice(0, 160),
        commissionId: activeComm?.id || '',
        commissionNome: activeComm?.nome || '',
        setorId: resolvedSector?.id || targetSectorId || '',
        setorNome: targetSectorName,
        responsavelEquipe: normalizeServidorNome(auditorName || defaultUserName || 'Comissão'),
      });
      setActiveSession(created);
      onAuditSessionCreated?.(created);
      showTempFeedback('Conferência iniciada! Marque os bens conforme localizar.');
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Erro ao iniciar conferência in loco.',
      );
    } finally {
      setStartingConference(false);
    }
  };

  const handleUpdateSessionMembers = async (nextMembers: string[]) => {
    if (!activeSession || isPublicMode || !canWrite || isClosed) return;
    setSavingTeam(true);
    setActionError(null);
    try {
      const updated = await api.updateAuditSession(workspaceId, activeSession.id, {
        integrantesNomes: nextMembers,
      });
      setActiveSession(updated);
      onAuditSessionUpdated?.(updated);
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Erro ao atualizar integrantes da equipe.',
      );
    } finally {
      setSavingTeam(false);
    }
  };

  const handleAddSessionMember = (rawName: string) => {
    if (!activeSession) return;
    const clean = normalizeServidorNome(rawName);
    if (!clean) return;
    if (clean.toLowerCase() === (activeSession.responsavelEquipe || '').trim().toLowerCase()) {
      setNewIntegranteInput('');
      return;
    }
    const current = Array.isArray(activeSession.integrantesNomes)
      ? activeSession.integrantesNomes
      : [];
    if (current.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      setNewIntegranteInput('');
      return;
    }
    setNewIntegranteInput('');
    void handleUpdateSessionMembers([...current, clean]);
  };

  const handleRemoveSessionMember = (nameToRemove: string) => {
    if (!activeSession) return;
    const current = Array.isArray(activeSession.integrantesNomes)
      ? activeSession.integrantesNomes
      : [];
    void handleUpdateSessionMembers(
      current.filter((x) => x.toLowerCase() !== nameToRemove.toLowerCase()),
    );
  };

  const getItemValues = (asset: Asset) => {
    const check = checksMap.get(asset.id);
    const draft = drafts[asset.id];
    const resultado: AuditOutcome = check?.resultado || 'pendente';
    const local =
      draft?.local !== undefined
        ? draft.local
        : check?.localizacaoEncontrada || asset.localizacaoFisica || '';
    const estado: EstadoBem = draft?.estado ?? check?.estadoBem ?? asset.estadoBem;
    const status: StatusBem = draft?.status ?? check?.statusBem ?? asset.statusBem;
    const observacao =
      draft?.observacao !== undefined ? draft.observacao : check?.observacao || '';
    return { check, resultado, local, estado, status, observacao };
  };

  const saveCheck = async (
    asset: Asset,
    resultado: AuditOutcome,
    overrides?: DraftOverrides,
  ) => {
    if (!activeSession || isClosed) return;
    const current = getItemValues(asset);
    const finalLocalRaw =
      overrides?.local !== undefined
        ? overrides.local
        : current.local || (resultado !== 'nao_localizado' ? activeWorkLocation : '');
    const finalLocal = finalLocalRaw.trim().replace(/\s+/g, ' ').slice(0, LIMITS.LOCALIZACAO_MAX);
    const finalEstado = overrides?.estado ?? current.estado;
    const finalStatus = overrides?.status ?? current.status;
    const finalObs = (overrides?.observacao ?? current.observacao).trim().slice(0, LIMITS.OBSERVACAO_MAX);

    setSavingId(asset.id);
    setActionError(null);
    try {
      const payload = {
        localizacaoEncontrada: finalLocal,
        estadoBem: finalEstado,
        statusBem: finalStatus,
        resultado,
        conferidoPor: normalizeServidorNome(auditorName || defaultUserName || 'Auditor').slice(
          0,
          LIMITS.NAME_MAX,
        ),
        observacao: finalObs,
      };
      const { check, updatedAsset, updatedSector } = publicToken
        ? await api.publicUpsertAuditCheck(
            workspaceId,
            activeSession.id,
            asset.id,
            publicToken,
            payload,
          )
        : await api.upsertAuditCheck(workspaceId, activeSession.id, asset.id, payload);
      setChecksMap((prev) => {
        const next = new Map(prev);
        next.set(asset.id, check);
        return next;
      });
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[asset.id];
        return next;
      });
      if (updatedAsset) {
        setLoadedAssets((prev) =>
          prev.map((a) => (a.id === updatedAsset.id ? updatedAsset : a)),
        );
        onAssetUpdated?.(updatedAsset);
      }
      if (updatedSector) {
        onSectorUpdated?.(updatedSector);
      } else if (
        finalLocal &&
        !savedLocations.some((l) => l.toLowerCase() === finalLocal.toLowerCase())
      ) {
        setSavedLocations((prev) =>
          [...prev, finalLocal].sort((a, b) => a.localeCompare(b, 'pt-BR')),
        );
      }
      onCheckSaved?.(activeSession.id, check);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Erro ao salvar conferência.');
    } finally {
      setSavingId(null);
    }
  };

  const clearCheck = async (asset: Asset) => {
    if (!activeSession || isClosed) return;
    setSavingId(asset.id);
    setActionError(null);
    try {
      if (publicToken) {
        await api.publicDeleteAuditCheck(workspaceId, activeSession.id, asset.id, publicToken);
      } else {
        await api.deleteAuditCheck(workspaceId, activeSession.id, asset.id);
      }
      setChecksMap((prev) => {
        const next = new Map(prev);
        next.delete(asset.id);
        return next;
      });
      onCheckDeleted?.(activeSession.id, asset.id);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Erro ao desmarcar item.');
    } finally {
      setSavingId(null);
    }
  };

  const requireWorkLocation = (): boolean => {
    if (activeWorkLocation.trim()) return true;
    const msg =
      'Selecione um local existente ou crie uma nova sublocalização (sala/subsetor) antes de iniciar a auditoria.';
    setLocationAlert(msg);
    setActionError(msg);
    locationContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return false;
  };

  const handleCreateUntagged = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeSession || isClosed) return;
    const desc = untaggedDesc.trim();
    if (!desc) {
      setActionError('Descreva o bem sem tombo encontrado.');
      return;
    }
    const chosenLoc = (untaggedLocal || activeWorkLocation).trim().slice(0, LIMITS.LOCALIZACAO_MAX);
    if (!chosenLoc) {
      setActionError(
        'Selecione ou crie a sublocalização (local/sala) onde o bem sem tombo foi encontrado.',
      );
      return;
    }
    setSavingUntagged(true);
    setActionError(null);
    try {
      const payload = {
        descricao: desc.slice(0, LIMITS.DESC_MAX),
        localizacaoFisica: chosenLoc,
        estadoBem: untaggedEstado,
        statusBem: untaggedStatus,
        observacao: untaggedObs.trim().slice(0, LIMITS.OBSERVACAO_MAX),
        conferidoPor: normalizeServidorNome(auditorName || defaultUserName || 'Auditor').slice(
          0,
          LIMITS.NAME_MAX,
        ),
      };
      const res = publicToken
        ? await api.publicCreateUntaggedAsset(workspaceId, activeSession.id, publicToken, payload)
        : await api.createUntaggedAsset(workspaceId, activeSession.id, payload);
      setUntaggedItems((prev) => [res.item, ...prev]);
      if (res.updatedSector) onSectorUpdated?.(res.updatedSector);
      setUntaggedDesc('');
      setUntaggedObs('');
      showTempFeedback('Bem sem tombo cadastrado para posterior cruzamento.');
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Erro ao cadastrar bem sem tombo.',
      );
    } finally {
      setSavingUntagged(false);
    }
  };

  const handleDeleteUntagged = async (id: string) => {
    if (!activeSession || isClosed) return;
    setDeletingUntaggedId(id);
    setActionError(null);
    try {
      if (publicToken) {
        await api.publicDeleteUntaggedAsset(workspaceId, activeSession.id, id, publicToken);
      } else {
        await api.deleteUntaggedAsset(workspaceId, activeSession.id, id);
      }
      setUntaggedItems((prev) => prev.filter((item) => item.id !== id));
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Erro ao remover registro sem tombo.',
      );
    } finally {
      setDeletingUntaggedId(null);
    }
  };

  const handleLinkUntagged = async (targetAsset: Asset) => {
    if (!activeSession || !linkingItem || isClosed) return;
    setLinkingAssetId(targetAsset.id);
    setActionError(null);
    try {
      const obsText = linkingItem.observacao
        ? `${linkingItem.observacao} | Vinculado a bem sem tombo: ${linkingItem.descricao}`
        : `Vinculado a bem sem tombo: ${linkingItem.descricao}`;
      const payload = {
        assetId: targetAsset.id,
        conferidoPor: normalizeServidorNome(auditorName || defaultUserName || 'Auditor').slice(
          0,
          LIMITS.NAME_MAX,
        ),
        observacao: obsText.slice(0, LIMITS.OBSERVACAO_MAX),
      };
      const res = publicToken
        ? await api.publicLinkUntaggedAsset(
            workspaceId,
            activeSession.id,
            linkingItem.id,
            publicToken,
            payload,
          )
        : await api.linkUntaggedAsset(workspaceId, activeSession.id, linkingItem.id, payload);

      setUntaggedItems((prev) =>
        prev.map((i) => (i.id === res.item.id ? res.item : i)),
      );
      setChecksMap((prev) => {
        const next = new Map(prev);
        next.set(targetAsset.id, res.check);
        return next;
      });
      setLoadedAssets((prev) =>
        prev.map((a) => (a.id === res.updatedAsset.id ? res.updatedAsset : a)),
      );
      onAssetUpdated?.(res.updatedAsset);
      if (res.updatedSector) onSectorUpdated?.(res.updatedSector);
      onCheckSaved?.(activeSession.id, res.check);
      setLinkingItem(null);
      setLinkSearch('');
      showTempFeedback(
        `Bem sem tombo vinculado ao tombo ${targetAsset.tombo} e marcado como conferido (tombo manual).`,
      );
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Erro ao vincular bem sem tombo.',
      );
    } finally {
      setLinkingAssetId(null);
    }
  };

  const handleToggleOutcome = (asset: Asset, clicked: AuditOutcome) => {
    if (!activeSession || isClosed) return;
    if (!requireWorkLocation()) return;
    const { resultado } = getItemValues(asset);
    if (resultado === clicked) {
      void clearCheck(asset);
      return;
    }
    if (clicked === 'conferido_manual') {
      setExpandedObsIds((prev) => {
        const next = new Set(prev);
        next.add(asset.id);
        return next;
      });
    }
    void saveCheck(asset, clicked);
  };

  const handleFieldChange = (
    asset: Asset,
    patch: DraftOverrides,
    persistIfNewLocation?: boolean,
  ) => {
    if (persistIfNewLocation && patch.local) {
      void persistNewLocationToSector(patch.local);
    }
    setDrafts((prev) => ({
      ...prev,
      [asset.id]: {
        ...(prev[asset.id] || {}),
        ...patch,
      },
    }));
    const current = getItemValues(asset);
    if (current.check && activeSession && !isClosed) {
      void saveCheck(asset, current.resultado, patch);
    }
  };

  const hasExactTomboInSector = useMemo(() => {
    const norm = search.trim().toLowerCase().replace(/\s+/g, '');
    if (!norm) return false;
    return scopedAssets.some(
      (a) => a.tombo.trim().toLowerCase().replace(/\s+/g, '') === norm,
    );
  }, [scopedAssets, search]);

  const runCrossSectorLookup = useCallback(
    async (rawQuery: string) => {
      const clean = rawQuery.trim();
      const norm = clean.toLowerCase().replace(/\s+/g, '');
      if (
        !workspaceId ||
        !activeSession?.id ||
        effectiveMode !== 'audit' ||
        norm.length < 2 ||
        !targetSectorName ||
        targetSectorName === 'Todos os Setores'
      ) {
        setCrossSectorMatches([]);
        return;
      }

      setCrossSectorLoading(true);
      try {
        const items = publicToken
          ? await api.publicLookupAssetCrossSector(
              workspaceId,
              activeSession.id,
              publicToken,
              clean,
            )
          : await api.lookupAssetCrossSector(workspaceId, {
              query: clean,
              excludeSectorId: targetSectorId || undefined,
              excludeSectorName: targetSectorName,
            });
        setCrossSectorMatches(items);
      } catch {
        setCrossSectorMatches([]);
      } finally {
        setCrossSectorLoading(false);
      }
    },
    [workspaceId, activeSession?.id, effectiveMode, targetSectorId, targetSectorName, publicToken],
  );

  useEffect(() => {
    const clean = search.trim();
    const norm = clean.toLowerCase().replace(/\s+/g, '');
    if (
      !activeSession?.id ||
      effectiveMode !== 'audit' ||
      norm.length < 2 ||
      hasExactTomboInSector ||
      !targetSectorName ||
      targetSectorName === 'Todos os Setores'
    ) {
      setCrossSectorMatches([]);
      setCrossSectorLoading(false);
      return;
    }

    const timer = window.setTimeout(() => {
      void runCrossSectorLookup(clean);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [search, activeSession?.id, effectiveMode, hasExactTomboInSector, targetSectorName, runCrossSectorLookup]);

  const handleConfirmCrossSectorTransfer = async (candidate: Asset) => {
    if (!activeSession || isClosed) return;
    if (!requireWorkLocation()) return;

    const chosenLocal = activeWorkLocation.trim().slice(0, LIMITS.LOCALIZACAO_MAX);
    const chosenObs = (transferNotes[candidate.id] || '').trim().slice(0, 260);
    const chosenAuditor = normalizeServidorNome(auditorName || defaultUserName || 'Auditor').slice(
      0,
      LIMITS.NAME_MAX,
    );

    setTransferringAssetId(candidate.id);
    setActionError(null);
    try {
      const payload = {
        assetId: candidate.id,
        localDestino: chosenLocal,
        estadoBem: candidate.estadoBem,
        statusBem: candidate.statusBem,
        conferidoPor: chosenAuditor,
        observacao: chosenObs,
      };
      const res = publicToken
        ? await api.publicConfirmCrossSectorTransfer(
            workspaceId,
            activeSession.id,
            publicToken,
            payload,
          )
        : await api.confirmCrossSectorTransfer(workspaceId, activeSession.id, payload);

      setLoadedAssets((prev) => {
        const exists = prev.some((a) => a.id === res.updatedAsset.id);
        return exists
          ? prev.map((a) => (a.id === res.updatedAsset.id ? res.updatedAsset : a))
          : [res.updatedAsset, ...prev];
      });
      setChecksMap((prev) => {
        const next = new Map(prev);
        next.set(res.updatedAsset.id, res.check);
        return next;
      });
      if (res.updatedSector) {
        onSectorUpdated?.(res.updatedSector);
      } else if (
        chosenLocal &&
        !savedLocations.some((l) => l.toLowerCase() === chosenLocal.toLowerCase())
      ) {
        setSavedLocations((prev) =>
          [...prev, chosenLocal].sort((a, b) => a.localeCompare(b, 'pt-BR')),
        );
      }
      setSessionTransfers((prev) => [res.transfer, ...prev]);
      onCheckSaved?.(activeSession.id, res.check);
      onAssetUpdated?.(res.updatedAsset);
      onAssetTransferred?.(res.transfer, res.updatedAsset);

      setCrossSectorMatches((prev) => prev.filter((item) => item.id !== candidate.id));
      setLastTransferReceipt(res.transfer);
      setHighlightedAssetId(res.updatedAsset.id);
      setSearch('');
      showTempFeedback(
        `Tombo ${res.transfer.tombo} transferido de "${res.transfer.setorOrigemNome}" para "${res.transfer.setorDestinoNome}" (${res.transfer.localDestino}) e marcado como conferido.`,
      );
      window.setTimeout(() => {
        setHighlightedAssetId((curr) => (curr === res.updatedAsset.id ? null : curr));
      }, 3000);
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Erro ao confirmar transferência do bem.',
      );
    } finally {
      setTransferringAssetId(null);
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    const raw = search.trim().toLowerCase().replace(/\s+/g, '');
    if (!raw) return;
    const exact = scopedAssets.find(
      (a) => a.tombo.trim().toLowerCase().replace(/\s+/g, '') === raw,
    );
    if (exact) {
      setHighlightedAssetId(exact.id);
      const el = rowRefs.current[exact.id];
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      window.setTimeout(() => {
        setHighlightedAssetId((curr) => (curr === exact.id ? null : curr));
      }, 2500);
    } else if (activeSession && effectiveMode === 'audit' && raw.length >= 2) {
      void runCrossSectorLookup(search.trim());
    }
  };

  const populateReportDraftFromAudit = useCallback(
    (preserveParecer = true) => {
      const manualList: string[] = [];
      const missingList: string[] = [];
      const divergenceList: string[] = [];
      const locationsUsed = new Set<string>();

      scopedAssets.forEach((a) => {
        const c = checksMap.get(a.id);
        if (!c) return;
        if (c.localizacaoEncontrada) locationsUsed.add(c.localizacaoEncontrada);
        if (c.resultado === 'conferido_manual') {
          const obs = c.observacao ? ` (${c.observacao})` : '';
          manualList.push(`${a.tombo}${obs}`);
        } else if (c.resultado === 'nao_localizado') {
          missingList.push(`${a.tombo} - ${a.descricao.slice(0, 45)}`);
        } else if (c.resultado === 'divergencia') {
          divergenceList.push(`${a.tombo} - ${a.descricao.slice(0, 45)}`);
        }
      });

      const pendingUntagged = untaggedItems.filter((i) => i.status === 'pendente');
      const locText =
        locationsUsed.size > 0
          ? ` Locais percorridos: ${Array.from(locationsUsed).slice(0, 8).join(', ')}.`
          : '';

      const summary = `Conferência patrimonial in loco realizada no setor ${targetSectorName || 'geral'}: ${stats.conferidos} conferido(s), ${stats.conferidosManual} com tombo manual, ${stats.naoLocalizados} não localizado(s)${
        stats.divergencias > 0 ? `, ${stats.divergencias} com divergência` : ''
      }${
        stats.pendentes > 0 ? ` e ${stats.pendentes} ainda não inventariado(s)` : ''
      }${
        sessionTransfers.length > 0
          ? `, com ${sessionTransfers.length} transferência(s) de bem(ns) de outro(s) setor(es)`
          : ''
      } de um total de ${stats.total} bem(ns).${locText}`.slice(0, 500);

      const pendLines: string[] = [];
      if (sessionTransfers.length > 0) {
        pendLines.push(
          `Transferências confirmadas (${sessionTransfers.length}): ${sessionTransfers
            .map((t) => `${t.tombo} (${t.setorOrigemNome} -> ${t.setorDestinoNome}/${t.localDestino})`)
            .join('; ')}`,
        );
      }
      if (manualList.length > 0) {
        pendLines.push(`Tombo manual (${manualList.length}): ${manualList.join('; ')}`);
      }
      if (missingList.length > 0) {
        pendLines.push(`Não localizados (${missingList.length}): ${missingList.join('; ')}`);
      }
      if (divergenceList.length > 0) {
        pendLines.push(`Divergências (${divergenceList.length}): ${divergenceList.join('; ')}`);
      }
      if (pendingUntagged.length > 0) {
        pendLines.push(
          `Bens sem tombo pendentes de cruzamento (${pendingUntagged.length}): ${pendingUntagged
            .map((u) => `${u.descricao.slice(0, 40)}${u.localizacaoFisica ? ` (${u.localizacaoFisica})` : ''}`)
            .join('; ')}`,
        );
      }

      setRepCommId((prev) =>
        prev ||
        activeSession?.commissionId ||
        commissions.find((c) => c.status === 'ativa')?.id ||
        commissions[0]?.id ||
        '',
      );
      setRepData((prev) => prev || new Date().toISOString().slice(0, 10));
      setRepAtividade(summary);
      setRepPendencias(pendLines.join('\n').slice(0, LIMITS.REPORT_TEXT_MAX));
      if (!preserveParecer) {
        setRepParecer('');
      }
      setReportSuccess(false);
    },
    [
      scopedAssets,
      checksMap,
      untaggedItems,
      sessionTransfers,
      targetSectorName,
      stats,
      activeSession?.commissionId,
      commissions,
    ],
  );

  // Auto-populate report fields whenever opening the Relatório tab (keeping Parecer Conclusivo manual)
  useEffect(() => {
    if (activeTab === 'relatorio' && effectiveMode === 'audit') {
      populateReportDraftFromAudit(true);
    }
  }, [activeTab, effectiveMode, populateReportDraftFromAudit]);

  const handleSubmitConsolidatedReport = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetComm = commissions.find((c) => c.id === repCommId) || commissions[0];
    if (!targetComm) {
      setActionError('Cadastre ao menos uma comissão antes de gerar o relatório.');
      return;
    }
    if (!repParecer.trim()) {
      setActionError('Preencha manualmente o Parecer Conclusivo antes de enviar.');
      return;
    }

    setSavingReport(true);
    setActionError(null);
    try {
      const payload = {
        commissionId: targetComm.id,
        commissionNome: targetComm.nome.slice(0, 160),
        dataRelatorio: repData.slice(0, 20),
        setorNome: (targetSectorName || 'Setor Auditado').slice(0, LIMITS.NAME_MAX),
        responsavelNome: normalizeServidorNome(repResp || auditorName || defaultUserName || 'Relator').slice(
          0,
          LIMITS.NAME_MAX,
        ),
        atividadeExecutada: repAtividade.trim().slice(0, 500),
        bensConferidos: stats.conferidos,
        bensConferidosManual: stats.conferidosManual,
        bensNaoLocalizados: stats.naoLocalizados,
        auditSessionId: activeSession?.id || '',
        pendencias: repPendencias.trim().slice(0, LIMITS.REPORT_TEXT_MAX),
        parecer: repParecer.trim().slice(0, LIMITS.REPORT_TEXT_MAX),
      };
      const created =
        publicToken && activeSession
          ? await api.publicCreateReport(workspaceId, activeSession.id, publicToken, payload)
          : await api.createReport(workspaceId, payload);
      onReportCreated?.(created);

      if (
        !isPublicMode &&
        canWrite &&
        closeSessionAfter &&
        activeSession &&
        activeSession.status !== 'encerrada'
      ) {
        const updatedSession = await api.updateAuditSessionStatus(
          workspaceId,
          activeSession.id,
          'encerrada',
        );
        setActiveSession(updatedSession);
        onAuditSessionUpdated?.(updatedSession);
      }

      setReportSuccess(true);
      showTempFeedback('Relatório de atividades registrado com sucesso.');
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Erro ao enviar relatório consolidado.',
      );
    } finally {
      setSavingReport(false);
    }
  };

  const headerTitle = targetSectorName || activeSession?.titulo || 'Conferência in loco';
  const totalChecked = stats.conferidos + stats.conferidosManual + stats.divergencias;

  const toggleObs = (assetId: string) => {
    setExpandedObsIds((prev) => {
      const next = new Set(prev);
      if (next.has(assetId)) next.delete(assetId);
      else next.add(assetId);
      return next;
    });
  };

  return (
    <div className="min-h-screen bg-[#F4F9F6] pb-28 print:bg-white print:pb-0">
      {/* Sticky Top Header */}
      <header className={`sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-[#C3E3CF] px-3 sm:px-5 flex items-center justify-between gap-2 no-print`}>
        {onBackToPortal ? (
          <button
            type="button"
            onClick={onBackToPortal}
            className="min-h-[38px] px-2.5 inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] hover:bg-[#D8EFE1] transition-colors cursor-pointer shrink-0"
            title="Voltar para escolha de setor"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Trocar Setor</span>
          </button>
        ) : isPublicMode ? (
          <button
            type="button"
            onClick={onSignInRequest}
            className="min-h-[38px] px-2.5 inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] hover:bg-[#D8EFE1] transition-colors cursor-pointer shrink-0"
            title="Entrar com Conta Google"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Entrar</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onBackToDesktop}
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            aria-label="Voltar"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
        )}

        <div className="min-w-0 flex-1 text-center">
          <h1 className="text-sm font-bold text-[#004222] truncate">{headerTitle}</h1>
          <p className="text-[11px] text-slate-500 truncate">
            {resolvedSector?.codigo ? `${resolvedSector.codigo} · ` : ''}
            {workspaceName && isPublicMode ? `${workspaceName} · ` : ''}
            {effectiveMode === 'audit'
              ? isClosed
                ? 'Conferência encerrada'
                : isPublicMode
                  ? 'Auditoria in loco ativa'
                  : 'Conferência in loco ativa'
              : `${stats.total} bens listados`}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onBackToPortal && isPublicMode && onSignInRequest && (
            <button
              type="button"
              onClick={onSignInRequest}
              className="min-h-[34px] px-2 inline-flex items-center gap-1 rounded-lg text-xs font-semibold text-slate-700 border border-slate-200 hover:bg-slate-50 cursor-pointer"
              title="Entrar com Conta Google"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Entrar</span>
            </button>
          )}
          <div className="font-mono-tabular text-xs font-bold text-[#006E3A] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg px-2.5 py-1">
            {effectiveMode === 'audit'
              ? `${totalChecked + stats.naoLocalizados}/${stats.total}`
              : stats.total}
          </div>
        </div>
      </header>

      <main className={`max-w-7xl mx-auto p-3 sm:p-5 space-y-4 ${printingTransfer ? 'no-print' : ''}`}>
        {actionError && (
          <div className="flex items-start justify-between gap-2 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{actionError}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="text-red-600 hover:text-red-900 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {feedbackMsg && (
          <div className="flex items-center gap-2 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-900">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{feedbackMsg}</span>
          </div>
        )}

        {/* Mode Tabs inside Audit In Loco */}
        {effectiveMode === 'audit' && (
          <div className="flex flex-wrap items-center gap-2 border-b border-[#C3E3CF] pb-2">
            <button
              type="button"
              onClick={() => setActiveTab('conferencia')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                activeTab === 'conferencia'
                  ? 'bg-[#006E3A] text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-[#E8F5ED] hover:text-[#004222]'
              }`}
            >
              <ClipboardCheck className="w-4 h-4" />
              1ª Etapa — Conferência ({stats.total})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('sem_tombo')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                activeTab === 'sem_tombo'
                  ? 'bg-[#006E3A] text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-[#E8F5ED] hover:text-[#004222]'
              }`}
            >
              <Tag className="w-4 h-4" />
              Sem Tombo ({stats.untaggedPendentes} pendente{stats.untaggedPendentes === 1 ? '' : 's'})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('transferencias')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                activeTab === 'transferencias'
                  ? 'bg-[#006E3A] text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-[#E8F5ED] hover:text-[#004222]'
              }`}
            >
              <ArrowRightLeft className="w-4 h-4" />
              Transferências ({sessionTransfers.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('relatorio')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                activeTab === 'relatorio'
                  ? 'bg-[#006E3A] text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-[#E8F5ED] hover:text-[#004222]'
              }`}
            >
              <FileText className="w-4 h-4" />
              Relatório de Atividades
            </button>
          </div>
        )}

        {/* Callout to enable conference mode if opened in read-only sector view */}
        {effectiveMode === 'sector' && canWrite && !isPublicMode && (
          <div className="bg-white border border-[#C3E3CF] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-[#004222]">
                Deseja conferir os bens deste setor in loco?
              </p>
              <p className="text-xs text-slate-600 mt-0.5">
                Ative a conferência para marcar cada tombo, informar o local e consolidar o relatório de atividades.
              </p>
            </div>
            <button
              type="button"
              disabled={startingConference}
              onClick={() => void startConferenceFromSector()}
              className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              <ClipboardCheck className="w-4 h-4" />
              {startingConference ? 'Iniciando...' : 'Iniciar Conferência in loco'}
            </button>
          </div>
        )}

        {(effectiveMode !== 'audit' || activeTab === 'conferencia') && (
        <>

        {/* Top Control Panel (Auditor, Active Room/Location, Counters) */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
          {effectiveMode === 'audit' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1">
                  <UserCheck className="w-3.5 h-3.5 text-[#006E3A]" />
                  Responsável pela Conferência
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    disabled={isClosed}
                    value={auditorName}
                    onChange={(e) => setAuditorName(e.target.value)}
                    onBlur={() => setAuditorName((p) => normalizeServidorNome(p))}
                    placeholder="Nome do membro da comissão"
                    className="flex-1 min-h-[42px] px-3 py-2 text-sm sm:text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                  {teamCandidateNames.length > 0 && (
                    <select
                      value=""
                      disabled={isClosed}
                      onChange={(e) => {
                        if (e.target.value) setAuditorName(normalizeServidorNome(e.target.value));
                      }}
                      className="min-h-[42px] px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-700 max-w-[160px]"
                    >
                      <option value="">Equipe / Servidores...</option>
                      {teamCandidateNames.map((nome) => (
                        <option key={nome} value={nome}>
                          {nome}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] text-[#004D28]">
                    {Array.isArray(activeSession?.integrantesNomes) &&
                    activeSession.integrantesNomes.length > 0 ? (
                      <span>
                        <strong>Equipe adicional:</strong> {activeSession.integrantesNomes.join(', ')}
                      </span>
                    ) : (
                      <span className="text-slate-500">
                        Conferência individual ou com integrantes adicionais
                      </span>
                    )}
                  </div>
                  {!isPublicMode && canWrite && !isClosed && activeSession && (
                    <button
                      type="button"
                      onClick={() => setTeamEditorOpen((p) => !p)}
                      className="text-[11px] font-semibold text-[#006E3A] hover:underline cursor-pointer"
                    >
                      {teamEditorOpen ? 'Fechar equipe' : '+ Incluir / gerenciar integrantes'}
                    </button>
                  )}
                </div>

                {teamEditorOpen && !isPublicMode && canWrite && !isClosed && activeSession && (
                  <div className="mt-2 p-2.5 rounded-lg bg-[#F4F9F6] border border-[#DCECE2] space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {(activeSession.integrantesNomes || []).map((nome) => (
                        <span
                          key={nome}
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-white text-[#004D28] border border-[#C3E3CF] rounded-md"
                        >
                          {nome}
                          <button
                            type="button"
                            disabled={savingTeam}
                            onClick={() => handleRemoveSessionMember(nome)}
                            className="hover:text-red-700 cursor-pointer disabled:opacity-50"
                            title="Remover integrante"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        list="inline-team-candidates"
                        disabled={savingTeam}
                        value={newIntegranteInput}
                        onChange={(e) => setNewIntegranteInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddSessionMember(newIntegranteInput);
                          }
                        }}
                        placeholder="Adicionar outro integrante..."
                        className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                      />
                      <datalist id="inline-team-candidates">
                        {teamCandidateNames
                          .filter(
                            (n) =>
                              n.toLowerCase() !==
                                (activeSession.responsavelEquipe || '').trim().toLowerCase() &&
                              !(activeSession.integrantesNomes || []).some(
                                (x) => x.toLowerCase() === n.toLowerCase(),
                              ),
                          )
                          .map((nome) => (
                            <option key={nome} value={nome} />
                          ))}
                      </datalist>
                      <button
                        type="button"
                        disabled={savingTeam || !newIntegranteInput.trim()}
                        onClick={() => handleAddSessionMember(newIntegranteInput)}
                        className="px-2.5 py-1.5 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] disabled:opacity-50 cursor-pointer"
                      >
                        Incluir
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div
                ref={locationContainerRef}
                className={`rounded-lg transition-all ${
                  locationAlert
                    ? 'p-2.5 -m-2.5 bg-red-50/70 ring-2 ring-red-300'
                    : !activeWorkLocation.trim()
                      ? 'p-2.5 -m-2.5 bg-amber-50/60 ring-1 ring-amber-300'
                      : ''
                }`}
              >
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 mb-1">
                  <MapPin className="w-3.5 h-3.5 text-[#006E3A]" />
                  Sublocalização / Local de Conferência *
                </label>
                <LocationPicker
                  value={activeWorkLocation}
                  options={savedLocations}
                  disabled={isClosed}
                  saving={savingNewLocation}
                  placeholder="Selecione ou digite um novo local (ex: Sala do Diretor)"
                  onSelect={(loc, isNew) => {
                    setActiveWorkLocation(loc);
                    if (loc.trim()) {
                      setLocationAlert(null);
                      setActionError((curr) =>
                        curr && curr.includes('sublocalização') ? null : curr,
                      );
                    }
                    if (isNew && loc) {
                      void persistNewLocationToSector(loc);
                      showTempFeedback(`Local "${loc}" criado e salvo para este setor.`);
                    }
                  }}
                />
                {locationAlert ? (
                  <p className="mt-1.5 text-[11px] font-semibold text-red-700 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    {locationAlert}
                  </p>
                ) : !activeWorkLocation.trim() ? (
                  <p className="mt-1.5 text-[11px] font-medium text-amber-800">
                    Obrigatório: escolha um local cadastrado ou digite o nome e pressione Enter para criar antes de iniciar a conferência.
                  </p>
                ) : (
                  <p className="mt-1 text-[11px] text-[#006E3A] font-medium">
                    Sublocalização ativa: {activeWorkLocation}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Live Summary & Status Filter Bar */}
          {effectiveMode === 'audit' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={() => setOutcomeFilter('todos')}
                  className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                    outcomeFilter === 'todos'
                      ? 'bg-[#E8F5ED] border-[#006E3A] text-[#004222]'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span className="block font-mono-tabular text-lg font-bold leading-tight">
                    {stats.total}
                  </span>
                  <span className="text-[11px] font-medium">Todos</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setOutcomeFilter(outcomeFilter === 'conferido' ? 'todos' : 'conferido')
                  }
                  className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                    outcomeFilter === 'conferido'
                      ? 'bg-emerald-50 border-emerald-500 text-emerald-900'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span className="block font-mono-tabular text-lg font-bold leading-tight text-emerald-700">
                    {stats.totalConferidos}
                  </span>
                  <span className="text-[11px] font-medium">
                    Conferido (inclui manual: {stats.conferidosManual})
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setOutcomeFilter(
                      outcomeFilter === 'nao_conferido' ? 'todos' : 'nao_conferido',
                    )
                  }
                  className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                    outcomeFilter === 'nao_conferido'
                      ? 'bg-red-50 border-red-500 text-red-900'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span className="block font-mono-tabular text-lg font-bold leading-tight text-red-700">
                    {stats.totalNaoConferidos}
                  </span>
                  <span className="text-[11px] font-medium">Não conferido</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setOutcomeFilter(outcomeFilter === 'pendente' ? 'todos' : 'pendente')
                  }
                  className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                    outcomeFilter === 'pendente'
                      ? 'bg-slate-200 border-slate-500 text-slate-900'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span className="block font-mono-tabular text-lg font-bold leading-tight text-slate-800">
                    {stats.pendentes}
                  </span>
                  <span className="text-[11px] font-medium">Ainda não inventariado</span>
                </button>
              </div>

              <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-2">
                    <label htmlFor="audit-status-filter" className="font-semibold text-slate-700">
                      Situação:
                    </label>
                    <select
                      id="audit-status-filter"
                      value={outcomeFilter}
                      onChange={(e) => setOutcomeFilter(e.target.value as AuditFilterKey)}
                      className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                    >
                      <option value="todos">Todos ({stats.total})</option>
                      <option value="conferido">
                        Conferido (inclui tombo manual) ({stats.totalConferidos})
                      </option>
                      <option value="nao_conferido">
                        Não conferido ({stats.totalNaoConferidos})
                      </option>
                      <option value="pendente">
                        Ainda não inventariado ({stats.pendentes})
                      </option>
                    </select>
                  </div>

                  <div className="flex items-center gap-2">
                    <label htmlFor="audit-local-filter" className="font-semibold text-slate-700">
                      Local:
                    </label>
                    <select
                      id="audit-local-filter"
                      value={localFilter}
                      onChange={(e) => setLocalFilter(e.target.value)}
                      className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A] max-w-[240px]"
                    >
                      <option value="todos">Todos os locais</option>
                      <option value="__sem_local__">Sem local informado</option>
                      {uniqueAssetLocations.map((loc) => (
                        <option key={loc} value={loc}>
                          {loc}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <span className="font-mono-tabular font-semibold text-[#006E3A]">
                  Progresso:{' '}
                  {stats.total > 0
                    ? `${Math.round(((stats.totalConferidos + stats.totalNaoConferidos) / stats.total) * 100)}%`
                    : '0%'}
                </span>
              </div>
            </div>
          )}

          {/* Fast Tombo Lookup Bar */}
          <div className="space-y-1.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder="Buscar tombo em todo o setor (Enter para localizar), descrição ou local..."
                className="w-full min-h-[44px] pl-10 pr-9 py-2 text-sm bg-slate-50/70 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:border-[#006E3A]"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="Limpar busca"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            {search.trim() && localFilter !== 'todos' && (
              <p className="text-[11px] font-medium text-[#006E3A]">
                Pesquisa ativa em todo o setor — o filtro por local foi temporariamente ignorado para localizar o tombo em qualquer sala.
              </p>
            )}
          </div>
        </div>

        {/* Confirmed Transfer Banner with Direct Specific Report Access */}
        {lastTransferReceipt && (
          <div className="rounded-xl border-2 border-[#006E3A] bg-[#E8F5ED] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold bg-[#006E3A] text-white rounded">
                  <ArrowRightLeft className="w-3 h-3" />
                  Transferência Registrada
                </span>
                <span className="font-mono-tabular text-xs font-bold text-[#004222]">
                  Tombo {lastTransferReceipt.tombo}
                </span>
              </div>
              <p className="text-xs text-slate-800">
                <strong>{lastTransferReceipt.descricao}</strong> — transferido de{' '}
                <strong>{lastTransferReceipt.setorOrigemNome}</strong>
                {lastTransferReceipt.localOrigem ? ` (${lastTransferReceipt.localOrigem})` : ''} para{' '}
                <strong>{lastTransferReceipt.setorDestinoNome}</strong> ({lastTransferReceipt.localDestino}).
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setPrintingTransfer(lastTransferReceipt)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Relatório da Transferência
              </button>
              <button
                type="button"
                onClick={() => setLastTransferReceipt(null)}
                className="p-1.5 text-slate-500 hover:text-slate-800 cursor-pointer"
                aria-label="Fechar aviso"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Cross-Sector Lookup Results (Highlighted in RED when found in another sector) */}
        {effectiveMode === 'audit' &&
          search.trim().length >= 2 &&
          !hasExactTomboInSector &&
          (crossSectorLoading || crossSectorMatches.length > 0) && (
            <div className="rounded-xl border-2 border-red-500 bg-red-50/90 p-4 space-y-3 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <div className="p-2 rounded-lg bg-red-600 text-white shrink-0">
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-red-900">
                      {crossSectorLoading
                        ? 'Verificando tombo em outros setores do banco de dados...'
                        : `Tombo não pertence ao setor ${targetSectorName} — localizado em outro setor (${crossSectorMatches.length})`}
                    </h3>
                    <p className="text-xs text-red-800 mt-0.5">
                      Confira cuidadosamente as especificações abaixo. Ao confirmar o tombo, o item será transferido para{' '}
                      <strong>{targetSectorName}</strong>
                      {activeWorkLocation ? ` (${activeWorkLocation})` : ''} e marcado como conferido.
                    </p>
                  </div>
                </div>
                {crossSectorLoading && (
                  <Loader2 className="w-4 h-4 text-red-700 animate-spin shrink-0 mt-1" />
                )}
              </div>

              {crossSectorMatches.length > 0 && (
                <div className="space-y-3">
                  {crossSectorMatches.map((candidate) => {
                    const isTransferring = transferringAssetId === candidate.id;
                    return (
                      <div
                        key={candidate.id}
                        className="rounded-xl border-2 border-red-400 bg-white p-4 space-y-3"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 border-b border-red-100 pb-3">
                          <div className="space-y-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide bg-red-600 text-white rounded">
                                Encontrado em Outro Setor
                              </span>
                              <span className="font-mono-tabular text-sm font-extrabold text-red-900">
                                Tombo: {candidate.tombo}
                              </span>
                            </div>
                            <p className="text-sm font-bold text-slate-900 leading-snug">
                              {candidate.descricao}
                            </p>
                          </div>
                          <div className="text-xs bg-red-50 border border-red-200 rounded-lg px-3 py-2 shrink-0">
                            <span className="block text-[10px] font-bold uppercase text-red-700">
                              Cadastro Atual (Origem)
                            </span>
                            <span className="font-bold text-red-950 block">{candidate.setor}</span>
                            <span className="text-red-800 block">
                              {candidate.localizacaoFisica || 'Sem localização cadastrada'}
                            </span>
                          </div>
                        </div>

                        {/* Full Specifications Check */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                          <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
                            <span className="block text-[10px] font-semibold uppercase text-slate-500">
                              Estado / Conservação
                            </span>
                            <span className="font-semibold capitalize text-slate-900">
                              {candidate.estadoBem}
                            </span>
                          </div>
                          <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
                            <span className="block text-[10px] font-semibold uppercase text-slate-500">
                              Status de Uso
                            </span>
                            <span className="font-semibold capitalize text-slate-900">
                              {candidate.statusBem}
                            </span>
                          </div>
                          <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
                            <span className="block text-[10px] font-semibold uppercase text-slate-500">
                              Situação Patrimonial
                            </span>
                            <span className="font-semibold text-slate-900">
                              {candidate.status || 'Tombado'}
                            </span>
                          </div>
                          <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
                            <span className="block text-[10px] font-semibold uppercase text-slate-500">
                              Data Tombamento
                            </span>
                            <span className="font-semibold font-mono-tabular text-slate-900">
                              {candidate.dataTombamento ? formatDateBR(candidate.dataTombamento) : '—'}
                            </span>
                          </div>
                          {(candidate.placa || candidate.chassi) && (
                            <div className="p-2 rounded-lg bg-slate-50 border border-slate-200 col-span-2">
                              <span className="block text-[10px] font-semibold uppercase text-slate-500">
                                Placa / Chassi
                              </span>
                              <span className="font-semibold font-mono-tabular text-slate-900">
                                {[candidate.placa, candidate.chassi].filter(Boolean).join(' · ')}
                              </span>
                            </div>
                          )}
                          {(candidate.numeroNotaFiscal || candidate.notaEmpenho) && (
                            <div className="p-2 rounded-lg bg-slate-50 border border-slate-200 col-span-2">
                              <span className="block text-[10px] font-semibold uppercase text-slate-500">
                                Nota Fiscal / Empenho
                              </span>
                              <span className="font-semibold font-mono-tabular text-slate-900">
                                {[candidate.numeroNotaFiscal, candidate.notaEmpenho]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            </div>
                          )}
                        </div>

                        {/* Transfer Route Preview & Action */}
                        <div className="flex flex-col md:flex-row md:items-center gap-2.5 pt-2 border-t border-red-100">
                          <div className="flex-1 flex flex-col sm:flex-row sm:items-center gap-2">
                            <div className="inline-flex items-center gap-1.5 text-xs text-red-900 bg-red-50 border border-red-200 rounded-lg px-2.5 py-2 shrink-0">
                              <span className="font-semibold truncate max-w-[140px]">
                                {candidate.setor}
                              </span>
                              <ArrowRight className="w-3.5 h-3.5 text-red-700 shrink-0" />
                              <span className="font-bold text-[#004222] truncate max-w-[180px]">
                                {targetSectorName}
                                {activeWorkLocation ? ` (${activeWorkLocation})` : ' (selecione local)'}
                              </span>
                            </div>
                            <input
                              type="text"
                              disabled={isClosed || isTransferring}
                              value={transferNotes[candidate.id] || ''}
                              maxLength={240}
                              onChange={(e) =>
                                setTransferNotes((prev) => ({
                                  ...prev,
                                  [candidate.id]: e.target.value,
                                }))
                              }
                              placeholder="Observação da transferência (opcional)..."
                              className="flex-1 min-h-[38px] px-3 py-1.5 text-xs bg-white border border-red-200 rounded-lg focus:outline-none focus:border-red-500"
                            />
                          </div>

                          {!isClosed && (
                            <button
                              type="button"
                              disabled={isTransferring}
                              onClick={() => {
                                if (!requireWorkLocation()) return;
                                setConfirmTransferCandidate(candidate);
                              }}
                              className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 text-xs font-bold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 whitespace-nowrap cursor-pointer shrink-0"
                            >
                              {isTransferring ? (
                                <>
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                  Transferindo...
                                </>
                              ) : (
                                <>
                                  <ArrowRightLeft className="w-4 h-4" />
                                  Confirmar Tombo e Transferir
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

        {/* Asset List */}
        {loadingAssets ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
            <Loader2 className="w-6 h-6 text-[#006E3A] animate-spin mx-auto" />
            <p className="text-sm font-semibold text-slate-900">Carregando bens do setor...</p>
          </div>
        ) : filteredAssets.length === 0 ? (
          crossSectorMatches.length === 0 && !crossSectorLoading ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
              <p className="text-sm font-semibold text-slate-900">
                Nenhum bem encontrado neste setor nem nos demais setores
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Verifique o número de tombo digitado, o filtro aplicado ou registre na aba &ldquo;Sem Tombo&rdquo;.
              </p>
            </div>
          ) : null
        ) : (
          <>
            {/* DESKTOP TABLE (>= md) */}
            <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-visible">
              <div className="overflow-x-auto overflow-y-visible">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-[#EBF5EF] border-b border-[#C3E3CF] text-[#004222] font-semibold">
                    <tr>
                      <th className="px-3.5 py-3 w-[23%]">Tombo / Descrição</th>
                      {effectiveMode === 'audit' && (
                        <th className="px-3 py-3 w-[24%]">Situação na Conferência</th>
                      )}
                      <th className="px-3 py-3 w-[22%]">Local no Setor</th>
                      <th className="px-3 py-3 w-[12%]">Estado</th>
                      <th className="px-3 py-3 w-[13%]">Status</th>
                      {effectiveMode === 'audit' && (
                        <th className="px-3 py-3 text-center w-[6%]">Obs.</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleAssets.map((asset) => {
                      const { resultado, local, estado, status, observacao } = getItemValues(asset);
                      const isSaving = savingId === asset.id;
                      const isHighlighted = highlightedAssetId === asset.id;
                      const obsOpen =
                        expandedObsIds.has(asset.id) || resultado === 'conferido_manual';

                      const rowBg = isHighlighted
                        ? 'bg-emerald-100/70'
                        : resultado === 'conferido'
                          ? 'bg-emerald-50/45'
                          : resultado === 'conferido_manual'
                            ? 'bg-amber-50/50'
                            : resultado === 'nao_localizado'
                              ? 'bg-red-50/45'
                              : 'odd:bg-white even:bg-[#F7FBF8]';

                      return (
                        <React.Fragment key={asset.id}>
                          <tr
                            ref={(el) => {
                              rowRefs.current[asset.id] = el;
                            }}
                            className={`${rowBg} hover:bg-[#EDF7F1] transition-colors align-top`}
                          >
                            <td className="px-3.5 py-3">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono-tabular font-bold text-sm text-[#004222]">
                                  {asset.tombo}
                                </span>
                                {isSaving && (
                                  <Loader2 className="w-3.5 h-3.5 text-[#006E3A] animate-spin" />
                                )}
                                {sessionTransfersByAssetId.has(asset.id) && (
                                  <span
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold bg-red-50 text-red-800 border border-red-200 rounded"
                                    title={`Transferido de ${sessionTransfersByAssetId.get(asset.id)?.setorOrigemNome}`}
                                  >
                                    <ArrowRightLeft className="w-2.5 h-2.5" />
                                    Transferido de {sessionTransfersByAssetId.get(asset.id)?.setorOrigemNome}
                                  </span>
                                )}
                              </div>
                              <p className="text-slate-700 mt-0.5 leading-snug line-clamp-2">
                                {asset.descricao}
                              </p>
                            </td>

                            {effectiveMode === 'audit' && (
                              <td className="px-3 py-2.5">
                                <div className="flex flex-col gap-1.5">
                                  <label className="inline-flex items-center gap-2 text-xs text-emerald-900 font-medium cursor-pointer select-none">
                                    <input
                                      type="checkbox"
                                      disabled={isClosed || isSaving}
                                      checked={resultado === 'conferido'}
                                      onChange={() => handleToggleOutcome(asset, 'conferido')}
                                      className="w-4 h-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 cursor-pointer"
                                    />
                                    <span>Conferido</span>
                                  </label>

                                  <label className="inline-flex items-center gap-2 text-xs text-amber-900 font-medium cursor-pointer select-none">
                                    <input
                                      type="checkbox"
                                      disabled={isClosed || isSaving}
                                      checked={resultado === 'conferido_manual'}
                                      onChange={() =>
                                        handleToggleOutcome(asset, 'conferido_manual')
                                      }
                                      className="w-4 h-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500 cursor-pointer"
                                    />
                                    <span>Conferido (tombo manual)</span>
                                  </label>

                                  <label className="inline-flex items-center gap-2 text-xs text-red-900 font-medium cursor-pointer select-none">
                                    <input
                                      type="checkbox"
                                      disabled={isClosed || isSaving}
                                      checked={resultado === 'nao_localizado'}
                                      onChange={() => handleToggleOutcome(asset, 'nao_localizado')}
                                      className="w-4 h-4 rounded border-slate-300 text-red-600 focus:ring-red-500 cursor-pointer"
                                    />
                                    <span>Não localizado</span>
                                  </label>
                                </div>
                              </td>
                            )}

                            <td className="px-3 py-2.5">
                              {effectiveMode === 'audit' ? (
                                <LocationPicker
                                  compact
                                  value={local}
                                  options={savedLocations}
                                  disabled={isClosed}
                                  onSelect={(loc, isNew) =>
                                    handleFieldChange(asset, { local: loc }, Boolean(isNew))
                                  }
                                />
                              ) : (
                                <span className="inline-flex items-center gap-1 text-slate-600">
                                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                                  {local || 'Sem localização'}
                                </span>
                              )}
                            </td>

                            <td className="px-3 py-2.5">
                              {effectiveMode === 'audit' ? (
                                <select
                                  disabled={isClosed || isSaving}
                                  value={estado}
                                  onChange={(e) =>
                                    handleFieldChange(asset, {
                                      estado: e.target.value as EstadoBem,
                                    })
                                  }
                                  className="w-full min-h-[36px] px-2 py-1 text-xs capitalize border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#006E3A]"
                                >
                                  {ESTADOS_BEM.map((est) => (
                                    <option key={est} value={est}>
                                      {est}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span className="capitalize text-slate-700">{estado}</span>
                              )}
                            </td>

                            <td className="px-3 py-2.5">
                              {effectiveMode === 'audit' ? (
                                <select
                                  disabled={isClosed || isSaving}
                                  value={status}
                                  onChange={(e) =>
                                    handleFieldChange(asset, {
                                      status: e.target.value as StatusBem,
                                    })
                                  }
                                  className="w-full min-h-[36px] px-2 py-1 text-xs capitalize border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#006E3A]"
                                >
                                  {STATUS_BEM.map((sb) => (
                                    <option key={sb} value={sb}>
                                      {sb}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span className="capitalize text-slate-700">{status}</span>
                              )}
                            </td>

                            {effectiveMode === 'audit' && (
                              <td className="px-3 py-2.5 text-center">
                                <button
                                  type="button"
                                  onClick={() => toggleObs(asset.id)}
                                  className={`p-2 rounded-lg transition-colors cursor-pointer ${
                                    observacao || obsOpen
                                      ? 'text-[#006E3A] bg-[#E8F5ED]'
                                      : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                                  }`}
                                  title="Observação / tombo equivalente"
                                >
                                  <MessageSquare className="w-4 h-4" />
                                </button>
                              </td>
                            )}
                          </tr>

                          {effectiveMode === 'audit' && obsOpen && (
                            <tr className={rowBg}>
                              <td colSpan={6} className="px-4 pb-3 pt-0">
                                <div className="flex items-center gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2">
                                  <input
                                    type="text"
                                    disabled={isClosed}
                                    value={observacao}
                                    maxLength={LIMITS.OBSERVACAO_MAX}
                                    onChange={(e) =>
                                      setDrafts((prev) => ({
                                        ...prev,
                                        [asset.id]: {
                                          ...(prev[asset.id] || {}),
                                          observacao: e.target.value,
                                        },
                                      }))
                                    }
                                    placeholder={
                                      resultado === 'conferido_manual'
                                        ? 'Descreva o bem sem tombo / justificativa do tombo manual...'
                                        : 'Observação de campo (avaria, plaqueta ilegível, transferência...)'
                                    }
                                    className="flex-1 text-xs focus:outline-none"
                                  />
                                  {!isClosed && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (!requireWorkLocation()) return;
                                        void saveCheck(
                                          asset,
                                          resultado === 'pendente' ? 'conferido' : resultado,
                                          { observacao },
                                        );
                                      }}
                                      className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#006E3A] rounded-md hover:bg-[#00572E] cursor-pointer"
                                    >
                                      Salvar obs.
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* MOBILE CARDS (< md) */}
            <div className="md:hidden space-y-3">
              {visibleAssets.map((asset) => {
                const { resultado, local, estado, status, observacao } = getItemValues(asset);
                const isSaving = savingId === asset.id;
                const isHighlighted = highlightedAssetId === asset.id;
                const obsOpen =
                  expandedObsIds.has(asset.id) || resultado === 'conferido_manual';

                const cardBorder = isHighlighted
                  ? 'border-[#006E3A] ring-2 ring-[#006E3A]/30 bg-emerald-50/40'
                  : resultado === 'conferido'
                    ? 'border-emerald-300 bg-emerald-50/35'
                    : resultado === 'conferido_manual'
                      ? 'border-amber-300 bg-amber-50/40'
                      : resultado === 'nao_localizado'
                        ? 'border-red-300 bg-red-50/35'
                        : 'border-slate-200 bg-white';

                return (
                  <div
                    key={asset.id}
                    ref={(el) => {
                      rowRefs.current[asset.id] = el;
                    }}
                    className={`border rounded-xl p-3.5 space-y-3 transition-colors ${cardBorder}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono-tabular font-bold text-sm text-[#004222]">
                            {asset.tombo}
                          </span>
                          {isSaving && (
                            <Loader2 className="w-3.5 h-3.5 text-[#006E3A] animate-spin" />
                          )}
                          {sessionTransfersByAssetId.has(asset.id) && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold bg-red-50 text-red-800 border border-red-200 rounded">
                              <ArrowRightLeft className="w-2.5 h-2.5" />
                              Transferido de {sessionTransfersByAssetId.get(asset.id)?.setorOrigemNome}
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-medium text-slate-900 mt-0.5 leading-snug">
                          {asset.descricao}
                        </p>
                      </div>
                      {effectiveMode === 'audit' && (
                        <button
                          type="button"
                          onClick={() => toggleObs(asset.id)}
                          className={`min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border cursor-pointer ${
                            observacao || obsOpen
                              ? 'text-[#006E3A] border-[#C3E3CF] bg-[#E8F5ED]'
                              : 'text-slate-400 border-slate-200 bg-white'
                          }`}
                          aria-label="Observação"
                        >
                          <MessageSquare className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    {effectiveMode === 'audit' && (
                      <div className="grid grid-cols-1 gap-1.5">
                        <label
                          className={`min-h-[42px] flex items-center gap-2.5 px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer select-none ${
                            resultado === 'conferido'
                              ? 'bg-emerald-100/80 border-emerald-400 text-emerald-950'
                              : 'bg-white border-slate-200 text-slate-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={isClosed || isSaving}
                            checked={resultado === 'conferido'}
                            onChange={() => handleToggleOutcome(asset, 'conferido')}
                            className="w-4 h-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                          />
                          <span>Conferido</span>
                        </label>

                        <label
                          className={`min-h-[42px] flex items-center gap-2.5 px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer select-none ${
                            resultado === 'conferido_manual'
                              ? 'bg-amber-100/80 border-amber-400 text-amber-950'
                              : 'bg-white border-slate-200 text-slate-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={isClosed || isSaving}
                            checked={resultado === 'conferido_manual'}
                            onChange={() => handleToggleOutcome(asset, 'conferido_manual')}
                            className="w-4 h-4 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                          />
                          <span>Conferido (tombo manual)</span>
                        </label>

                        <label
                          className={`min-h-[42px] flex items-center gap-2.5 px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer select-none ${
                            resultado === 'nao_localizado'
                              ? 'bg-red-100/80 border-red-400 text-red-950'
                              : 'bg-white border-slate-200 text-slate-700'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={isClosed || isSaving}
                            checked={resultado === 'nao_localizado'}
                            onChange={() => handleToggleOutcome(asset, 'nao_localizado')}
                            className="w-4 h-4 rounded border-slate-300 text-red-600 focus:ring-red-500"
                          />
                          <span>Não localizado</span>
                        </label>
                      </div>
                    )}

                    <div className="space-y-2.5 pt-1">
                      <div>
                        <span className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Local dentro do setor
                        </span>
                        {effectiveMode === 'audit' ? (
                          <LocationPicker
                            value={local}
                            options={savedLocations}
                            disabled={isClosed}
                            onSelect={(loc, isNew) =>
                              handleFieldChange(asset, { local: loc }, Boolean(isNew))
                            }
                          />
                        ) : (
                          <p className="text-xs text-slate-700 inline-flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-slate-400" />
                            {local || 'Sem localização'}
                          </p>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <span className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Estado
                          </span>
                          {effectiveMode === 'audit' ? (
                            <select
                              disabled={isClosed || isSaving}
                              value={estado}
                              onChange={(e) =>
                                handleFieldChange(asset, {
                                  estado: e.target.value as EstadoBem,
                                })
                              }
                              className="w-full min-h-[42px] px-2.5 py-2 text-xs capitalize border border-slate-200 rounded-lg bg-white"
                            >
                              {ESTADOS_BEM.map((est) => (
                                <option key={est} value={est}>
                                  {est}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <p className="text-xs capitalize text-slate-700">{estado}</p>
                          )}
                        </div>

                        <div>
                          <span className="block text-[11px] font-semibold text-slate-600 mb-1">
                            Status
                          </span>
                          {effectiveMode === 'audit' ? (
                            <select
                              disabled={isClosed || isSaving}
                              value={status}
                              onChange={(e) =>
                                handleFieldChange(asset, {
                                  status: e.target.value as StatusBem,
                                })
                              }
                              className="w-full min-h-[42px] px-2.5 py-2 text-xs capitalize border border-slate-200 rounded-lg bg-white"
                            >
                              {STATUS_BEM.map((sb) => (
                                <option key={sb} value={sb}>
                                  {sb}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <p className="text-xs capitalize text-slate-700">{status}</p>
                          )}
                        </div>
                      </div>

                      {effectiveMode === 'audit' && obsOpen && (
                        <div className="flex items-center gap-2 pt-1">
                          <input
                            type="text"
                            disabled={isClosed}
                            value={observacao}
                            maxLength={LIMITS.OBSERVACAO_MAX}
                            onChange={(e) =>
                              setDrafts((prev) => ({
                                ...prev,
                                [asset.id]: {
                                  ...(prev[asset.id] || {}),
                                  observacao: e.target.value,
                                },
                              }))
                            }
                            placeholder={
                              resultado === 'conferido_manual'
                                ? 'Observação do tombo manual...'
                                : 'Observação de campo...'
                            }
                            className="flex-1 min-h-[40px] px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                          />
                          {!isClosed && (
                            <button
                              type="button"
                              onClick={() => {
                                if (!requireWorkLocation()) return;
                                void saveCheck(
                                  asset,
                                  resultado === 'pendente' ? 'conferido' : resultado,
                                  { observacao },
                                );
                              }}
                              className="min-h-[40px] px-3 text-xs font-semibold text-white bg-[#006E3A] rounded-lg cursor-pointer"
                            >
                              Salvar
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {filteredAssets.length > visibleLimit && (
              <div className="text-center pt-2">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + 80)}
                  className="px-5 py-2.5 text-xs font-semibold text-[#004D28] bg-white border border-[#C3E3CF] rounded-lg hover:bg-[#E8F5ED] cursor-pointer"
                >
                  Mostrar mais bens ({filteredAssets.length - visibleLimit} restantes)
                </button>
              </div>
            )}
          </>
        )}
        </>
        )}

        {/* TAB 2: Bens Sem Tombo (para cruzamento posterior) */}
        {effectiveMode === 'audit' && activeTab === 'sem_tombo' && (
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
            <form
              onSubmit={handleCreateUntagged}
              className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-4 h-fit"
            >
              <div className="border-b border-slate-100 pb-3">
                <h2 className="text-sm font-bold text-[#004222] flex items-center gap-2">
                  <Tag className="w-4 h-4 text-[#006E3A]" />
                  Cadastrar Bem Sem Tombo
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Registre bens encontrados sem etiqueta para cruzar depois com itens não localizados ou ainda não inventariados.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Descrição do Bem *
                </label>
                <textarea
                  required
                  rows={2}
                  disabled={isClosed}
                  maxLength={LIMITS.DESC_MAX}
                  value={untaggedDesc}
                  onChange={(e) => setUntaggedDesc(e.target.value)}
                  placeholder="Ex: Cadeira giratória preta, espaldar médio, braços reguláveis..."
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A] disabled:bg-slate-50"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Local / Sala encontrada
                </label>
                <LocationPicker
                  value={untaggedLocal}
                  options={savedLocations}
                  disabled={isClosed}
                  placeholder={activeWorkLocation || 'Ex: Sala da Administração'}
                  onSelect={(loc, isNew) => {
                    setUntaggedLocal(loc);
                    if (isNew && loc) void persistNewLocationToSector(loc);
                  }}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Estado</label>
                  <select
                    disabled={isClosed}
                    value={untaggedEstado}
                    onChange={(e) => setUntaggedEstado(e.target.value as EstadoBem)}
                    className="w-full px-2.5 py-2 text-xs capitalize bg-white border border-slate-200 rounded-lg"
                  >
                    {ESTADOS_BEM.map((est) => (
                      <option key={est} value={est}>
                        {est}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
                  <select
                    disabled={isClosed}
                    value={untaggedStatus}
                    onChange={(e) => setUntaggedStatus(e.target.value as StatusBem)}
                    className="w-full px-2.5 py-2 text-xs capitalize bg-white border border-slate-200 rounded-lg"
                  >
                    {STATUS_BEM.map((sb) => (
                      <option key={sb} value={sb}>
                        {sb}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Observação
                </label>
                <input
                  type="text"
                  disabled={isClosed}
                  maxLength={LIMITS.OBSERVACAO_MAX}
                  value={untaggedObs}
                  onChange={(e) => setUntaggedObs(e.target.value)}
                  placeholder="Ex: Etiqueta ausente, próximo à janela..."
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A] disabled:bg-slate-50"
                />
              </div>

              {!isClosed && (
                <button
                  type="submit"
                  disabled={savingUntagged}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] disabled:opacity-50 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  {savingUntagged ? 'Salvando...' : 'Registrar Bem Sem Tombo'}
                </button>
              )}
            </form>

            <div className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-sm font-bold text-[#004222]">
                    Bens Sem Tombo Registrados ({untaggedItems.length})
                  </h2>
                  <p className="text-xs text-slate-500">
                    {stats.untaggedPendentes} pendente(s) · {stats.untaggedVinculados} vinculado(s)
                  </p>
                </div>
              </div>

              {untaggedItems.length === 0 ? (
                <div className="py-10 text-center space-y-1">
                  <p className="text-sm font-semibold text-slate-800">
                    Nenhum bem sem tombo cadastrado nesta sessão
                  </p>
                  <p className="text-xs text-slate-500">
                    Use o formulário ao lado para registrar itens encontrados sem plaqueta.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {untaggedItems.map((item) => {
                    const isLinked = item.status === 'vinculado';
                    return (
                      <div
                        key={item.id}
                        className={`p-3.5 rounded-xl border space-y-2.5 ${
                          isLinked
                            ? 'bg-emerald-50/50 border-emerald-200'
                            : 'bg-amber-50/40 border-amber-200'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold rounded-md ${
                                  isLinked
                                    ? 'bg-emerald-100 text-emerald-900'
                                    : 'bg-amber-100 text-amber-900'
                                }`}
                              >
                                {isLinked
                                  ? `Vinculado ao tombo ${item.linkedTombo || ''}`
                                  : 'Pendente de cruzamento'}
                              </span>
                              <span className="text-[11px] capitalize text-slate-600">
                                {item.estadoBem} · {item.statusBem}
                              </span>
                            </div>
                            <p className="text-sm font-semibold text-slate-900">
                              {item.descricao}
                            </p>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                              {item.localizacaoFisica && (
                                <span className="inline-flex items-center gap-1">
                                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                                  {item.localizacaoFisica}
                                </span>
                              )}
                              <span>Registrado por: {item.conferidoPor}</span>
                            </div>
                            {item.observacao && (
                              <p className="text-xs text-slate-600 italic">{item.observacao}</p>
                            )}
                          </div>

                          {!isClosed && !isLinked && (
                            <button
                              type="button"
                              disabled={deletingUntaggedId === item.id}
                              onClick={() => void handleDeleteUntagged(item.id)}
                              className="p-2 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded-lg transition-colors cursor-pointer shrink-0"
                              title="Remover registro"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>

                        {!isClosed && !isLinked && (
                          <div className="pt-2 border-t border-amber-200/70">
                            <button
                              type="button"
                              onClick={() => {
                                setLinkingItem(item);
                                setLinkSearch('');
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] cursor-pointer"
                            >
                              <Link2 className="w-3.5 h-3.5" />
                              Cruzar e Vincular a Bem Não Localizado
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB: Transferências de Bens Entre Setores */}
        {effectiveMode === 'audit' && activeTab === 'transferencias' && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-base font-bold text-[#004222] flex items-center gap-2">
                  <ArrowRightLeft className="w-4 h-4 text-[#006E3A]" />
                  Relatório de Transferências — {targetSectorName}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Bens originalmente alocados em outros setores que foram localizados e transferidos durante esta conferência in loco.
                </p>
              </div>
              {sessionTransfers.length > 0 && (
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] cursor-pointer shrink-0 no-print"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Imprimir Relatório da Sessão
                </button>
              )}
            </div>

            {sessionTransfers.length === 0 ? (
              <div className="py-10 text-center space-y-1.5">
                <ArrowRightLeft className="w-7 h-7 text-slate-300 mx-auto" />
                <p className="text-sm font-semibold text-slate-800">
                  Nenhuma transferência registrada nesta conferência
                </p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Na aba 1ª Etapa — Conferência, digite um número de tombo. Se o item pertencer a outro setor do banco de dados, ele será destacado em vermelho para confirmação e transferência.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-[#EBF5EF] border-b border-[#C3E3CF] text-[#004222] font-semibold">
                    <tr>
                      <th className="px-3 py-2.5">Tombo / Bem</th>
                      <th className="px-3 py-2.5">Setor / Local de Origem</th>
                      <th className="px-3 py-2.5">Setor / Local de Destino</th>
                      <th className="px-3 py-2.5">Responsável / Data</th>
                      <th className="px-3 py-2.5">Observação</th>
                      <th className="px-3 py-2.5 text-right no-print">Guia</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sessionTransfers.map((tr) => {
                      const dt = toDateObj(tr.transferredAt);
                      return (
                        <tr key={tr.id} className="align-top">
                          <td className="px-3 py-2.5">
                            <span className="font-mono-tabular font-bold text-[#004222] block">
                              {tr.tombo}
                            </span>
                            <span className="text-slate-800 font-medium line-clamp-2">
                              {tr.descricao}
                            </span>
                            <span className="text-[11px] capitalize text-slate-500 block mt-0.5">
                              {tr.estadoBem} · {tr.statusBem}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="font-semibold text-red-800 block">
                              {tr.setorOrigemNome}
                            </span>
                            <span className="text-slate-500 block">
                              {tr.localOrigem || 'Sem local'}
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="font-semibold text-[#006E3A] block">
                              {tr.setorDestinoNome}
                            </span>
                            <span className="text-slate-600 block">{tr.localDestino}</span>
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="font-medium text-slate-800 block">
                              {tr.conferidoPor}
                            </span>
                            <span className="text-[11px] font-mono-tabular text-slate-500 block">
                              {dt ? dt.toLocaleString('pt-BR') : '—'}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-slate-600 max-w-[200px]">
                            {tr.observacao || '—'}
                          </td>
                          <td className="px-3 py-2.5 text-right no-print">
                            <button
                              type="button"
                              onClick={() => setPrintingTransfer(tr)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] cursor-pointer whitespace-nowrap"
                            >
                              <Printer className="w-3 h-3" />
                              Imprimir Guia
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: Formulário de Relatório de Atividades (auto-preenchido; Parecer Conclusivo manual) */}
        {effectiveMode === 'audit' && activeTab === 'relatorio' && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5 max-w-4xl mx-auto">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-base font-bold text-[#004222]">
                  Formulário de Relatório de Atividades
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Os dados quantitativos e pendências são preenchidos automaticamente com a auditoria de <strong>{targetSectorName}</strong>. O parecer conclusivo deve ser preenchido manualmente.
                </p>
              </div>
              <button
                type="button"
                onClick={() => populateReportDraftFromAudit(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Atualizar dados da auditoria
              </button>
            </div>

            {reportSuccess ? (
              <div className="py-8 text-center space-y-4">
                <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-slate-900">
                    Relatório de atividades registrado!
                  </h3>
                  <p className="text-xs text-slate-600">
                    Os dados consolidados de <strong>{targetSectorName}</strong> já foram gravados no histórico de relatórios da comissão.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setReportSuccess(false);
                      setActiveTab('conferencia');
                    }}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                  >
                    Voltar à Conferência
                  </button>
                  {onBackToPortal && (
                    <button
                      type="button"
                      onClick={onBackToPortal}
                      className="px-4 py-2 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] cursor-pointer"
                    >
                      Escolher Outro Setor
                    </button>
                  )}
                  {!isPublicMode && onOpenReportsTab && (
                    <button
                      type="button"
                      onClick={() => onOpenReportsTab()}
                      className="px-4 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] cursor-pointer"
                    >
                      Ver Histórico de Relatórios
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmitConsolidatedReport} className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
                  <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200">
                    <span className="block font-mono-tabular text-lg font-bold text-emerald-800">
                      {stats.conferidos}
                    </span>
                    <span className="text-[11px] text-emerald-900">Conferidos</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200">
                    <span className="block font-mono-tabular text-lg font-bold text-amber-800">
                      {stats.conferidosManual}
                    </span>
                    <span className="text-[11px] text-amber-900">Tombo manual</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-red-50 border border-red-200">
                    <span className="block font-mono-tabular text-lg font-bold text-red-800">
                      {stats.naoLocalizados}
                    </span>
                    <span className="text-[11px] text-red-900">Não localizados</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                    <span className="block font-mono-tabular text-lg font-bold text-slate-800">
                      {stats.pendentes}
                    </span>
                    <span className="text-[11px] text-slate-600">Não inventariados</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-amber-50/70 border border-amber-200 col-span-2 sm:col-span-1">
                    <span className="block font-mono-tabular text-lg font-bold text-amber-900">
                      {stats.untaggedPendentes}
                    </span>
                    <span className="text-[11px] text-amber-900">Sem tombo pend.</span>
                  </div>
                </div>

                {commissions.length === 0 ? (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
                    Cadastre ao menos uma Comissão em &ldquo;Comissões e Auditoria&rdquo; antes de enviar este relatório.
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Comissão *
                        </label>
                        <select
                          required
                          value={repCommId}
                          onChange={(e) => setRepCommId(e.target.value)}
                          className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                        >
                          {commissions.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.nome}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Data do Relatório *
                        </label>
                        <input
                          type="date"
                          required
                          value={repData}
                          onChange={(e) => setRepData(e.target.value)}
                          className="w-full px-3 py-2 text-xs font-mono-tabular border border-slate-200 rounded-lg"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Setor Auditado
                        </label>
                        <input
                          type="text"
                          readOnly
                          value={targetSectorName || 'Setor Auditado'}
                          className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-700"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Membro Responsável *
                        </label>
                        {repCommissionMembers.length > 0 ? (
                          <select
                            required
                            value={repResp}
                            onChange={(e) => setRepResp(e.target.value)}
                            className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                          >
                            {repCommissionMembers.map((m) => (
                              <option key={m} value={m}>
                                {m}
                                {selectedRepCommission?.presidenteNome &&
                                normalizeServidorNome(selectedRepCommission.presidenteNome).toLowerCase() ===
                                  m.toLowerCase()
                                  ? ' (Presidente)'
                                  : ''}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            required
                            maxLength={LIMITS.NAME_MAX}
                            value={repResp}
                            onChange={(e) => setRepResp(e.target.value)}
                            className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                          />
                        )}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Atividade Executada (preenchimento automático) *
                      </label>
                      <textarea
                        required
                        rows={3}
                        maxLength={500}
                        value={repAtividade}
                        onChange={(e) => setRepAtividade(e.target.value)}
                        className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Pendências, Não Localizados e Bens Sem Tombo (preenchimento automático)
                      </label>
                      <textarea
                        rows={4}
                        maxLength={LIMITS.REPORT_TEXT_MAX}
                        value={repPendencias}
                        onChange={(e) => setRepPendencias(e.target.value)}
                        className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#004222] mb-1">
                        Parecer Conclusivo (preenchimento manual) *
                      </label>
                      <textarea
                        required
                        rows={4}
                        maxLength={LIMITS.REPORT_TEXT_MAX}
                        value={repParecer}
                        onChange={(e) => setRepParecer(e.target.value)}
                        placeholder="Redija manualmente o parecer conclusivo, observações finais e recomendações da comissão..."
                        className="w-full px-3 py-2 text-xs border border-[#006E3A]/50 rounded-lg bg-[#F9FCFA] focus:outline-none focus:border-[#006E3A]"
                      />
                    </div>

                    {sessionTransfers.length > 0 && (
                      <div className="p-3.5 rounded-xl bg-red-50/60 border border-red-200 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-red-900 inline-flex items-center gap-1.5">
                            <ArrowRightLeft className="w-3.5 h-3.5" />
                            Transferências realizadas nesta conferência ({sessionTransfers.length})
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveTab('transferencias')}
                            className="text-[11px] font-semibold text-red-800 hover:underline cursor-pointer"
                          >
                            Abrir guia de transferências
                          </button>
                        </div>
                        <ul className="space-y-1 text-xs text-slate-700">
                          {sessionTransfers.slice(0, 6).map((tr) => (
                            <li key={tr.id} className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono-tabular font-bold text-[#004222]">
                                {tr.tombo}
                              </span>
                              <span className="truncate max-w-[220px]">{tr.descricao}</span>
                              <span className="text-red-800">
                                ({tr.setorOrigemNome} → {tr.setorDestinoNome} / {tr.localDestino})
                              </span>
                            </li>
                          ))}
                          {sessionTransfers.length > 6 && (
                            <li className="text-[11px] text-slate-500">
                              + {sessionTransfers.length - 6} outra(s) transferência(s)
                            </li>
                          )}
                        </ul>
                      </div>
                    )}

                    {!isClosed && !isPublicMode && canWrite && activeSession && (
                      <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={closeSessionAfter}
                          onChange={(e) => setCloseSessionAfter(e.target.checked)}
                          className="w-4 h-4 rounded border-slate-300 text-[#006E3A]"
                        />
                        Encerrar esta sessão de conferência após enviar o relatório
                      </label>
                    )}

                    <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                      <button
                        type="submit"
                        disabled={savingReport}
                        className="px-5 py-2.5 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] disabled:opacity-50 cursor-pointer"
                      >
                        {savingReport ? 'Enviando...' : 'Registrar Relatório de Atividades'}
                      </button>
                    </div>
                  </>
                )}
              </form>
            )}
          </div>
        )}
      </main>

      {/* Sticky Consolidation Bar (visible on Conferência & Sem Tombo tabs) */}
      {effectiveMode === 'audit' && activeTab !== 'relatorio' && (
        <div className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-[#C3E3CF] px-4 py-3 shadow-[0_-4px_20px_rgba(0,0,0,0.06)] no-print">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span className="font-semibold text-emerald-800 font-mono-tabular">
                {stats.totalConferidos} conferidos
              </span>
              <span className="text-slate-300">·</span>
              <span className="font-semibold text-red-800 font-mono-tabular">
                {stats.totalNaoConferidos} não conferidos
              </span>
              <span className="text-slate-300">·</span>
              <span className="font-semibold text-slate-700 font-mono-tabular">
                {stats.pendentes} não inventariados
              </span>
              {stats.untaggedPendentes > 0 && (
                <>
                  <span className="text-slate-300">·</span>
                  <span className="font-semibold text-amber-800 font-mono-tabular">
                    {stats.untaggedPendentes} sem tombo
                  </span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setActiveTab('relatorio')}
              className="inline-flex items-center justify-center gap-2 min-h-[42px] px-5 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] transition-colors cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              Ir para Relatório de Atividades
            </button>
          </div>
        </div>
      )}

      {/* Modal: Cruzar Bem Sem Tombo com Bem Não Localizado / Pendente */}
      {linkingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-xl max-h-[88vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 shrink-0">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-[#004222]">
                  Cruzar Bem Sem Tombo com Patrimônio
                </h3>
                <p className="text-xs text-slate-600 truncate mt-0.5">
                  Item encontrado: <strong>{linkingItem.descricao}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLinkingItem(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 border-b border-slate-100 space-y-2 shrink-0">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  autoFocus
                  value={linkSearch}
                  onChange={(e) => setLinkSearch(e.target.value)}
                  placeholder="Buscar por tombo, descrição ou local do bem não localizado..."
                  className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                />
              </div>
              <p className="text-[11px] text-slate-500">
                Ao vincular, os dados de localização, estado e status serão gravados no bem selecionado e ele será marcado como <strong>Conferido (tombo manual)</strong>.
              </p>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {linkableAssets.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">
                  Nenhum bem não localizado ou ainda não inventariado corresponde à busca.
                </p>
              ) : (
                linkableAssets.map((candidate) => {
                  const outcome = checksMap.get(candidate.id)?.resultado || 'pendente';
                  const isMissing = outcome === 'nao_localizado';
                  return (
                    <div
                      key={candidate.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 hover:border-[#006E3A]/50 hover:bg-[#F7FBF8] transition-colors"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono-tabular font-bold text-xs text-[#004222]">
                            {candidate.tombo}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 text-[10px] font-semibold rounded ${
                              isMissing
                                ? 'bg-red-100 text-red-800'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {isMissing ? 'Não localizado' : 'Não inventariado'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-800 leading-snug">
                          {candidate.descricao}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {candidate.localizacaoFisica || 'Sem localização'} ·{' '}
                          <span className="capitalize">{candidate.estadoBem}</span> ·{' '}
                          <span className="capitalize">{candidate.statusBem}</span>
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={linkingAssetId === candidate.id}
                        onClick={() => void handleLinkUntagged(candidate)}
                        className="px-3 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] disabled:opacity-50 whitespace-nowrap cursor-pointer shrink-0"
                      >
                        {linkingAssetId === candidate.id ? 'Vinculando...' : 'Vincular este tombo'}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Guia / Relatório Específico de Transferência Patrimonial */}
      {printingTransfer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 print:static print:inset-auto print:bg-white print:p-0">
          <div className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden print:shadow-none print:border-0 print:max-w-none print:rounded-none">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 no-print">
              <h3 className="text-sm sm:text-base font-bold text-[#004222] flex items-center gap-2">
                <ArrowRightLeft className="w-4 h-4 text-[#006E3A]" />
                Guia de Transferência Patrimonial
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Imprimir Guia
                </button>
                <button
                  type="button"
                  onClick={() => setPrintingTransfer(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-6 space-y-5 text-xs text-slate-800 max-h-[82vh] overflow-y-auto print:max-h-none print:overflow-visible print:p-0">
              <div className="border-b border-slate-200 pb-3 flex items-start justify-between gap-4">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#006E3A]">
                    {workspaceName || 'Inventário Patrimonial'}
                  </p>
                  <h4 className="text-base font-bold text-[#004222] mt-0.5">
                    Termo de Transferência de Bem em Auditoria in Loco
                  </h4>
                  {printingTransfer.commissionNome && (
                    <p className="text-xs text-slate-600 mt-0.5">
                      Comissão: <strong>{printingTransfer.commissionNome}</strong>
                    </p>
                  )}
                </div>
                <div className="text-right font-mono-tabular">
                  <span className="block text-[10px] uppercase text-slate-500">Data / Hora</span>
                  <span className="font-semibold">
                    {toDateObj(printingTransfer.transferredAt)?.toLocaleString('pt-BR') || '—'}
                  </span>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono-tabular text-sm font-extrabold text-[#004222]">
                    Tombo: {printingTransfer.tombo}
                  </span>
                  <span className="capitalize text-slate-600">
                    Estado: <strong>{printingTransfer.estadoBem}</strong> · Status:{' '}
                    <strong>{printingTransfer.statusBem}</strong>
                  </span>
                </div>
                <p className="text-sm font-semibold text-slate-900">
                  {printingTransfer.descricao}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl bg-red-50/70 border border-red-200 space-y-1">
                  <span className="block text-[10px] font-bold uppercase text-red-700">
                    Setor / Local de Origem (Anterior)
                  </span>
                  <p className="text-sm font-bold text-red-950">
                    {printingTransfer.setorOrigemNome}
                  </p>
                  <p className="text-xs text-red-800">
                    {printingTransfer.localOrigem || 'Sem sublocalização cadastrada'}
                  </p>
                </div>

                <div className="p-3.5 rounded-xl bg-[#E8F5ED] border border-[#C3E3CF] space-y-1">
                  <span className="block text-[10px] font-bold uppercase text-[#006E3A]">
                    Setor / Local de Destino (Atual)
                  </span>
                  <p className="text-sm font-bold text-[#004222]">
                    {printingTransfer.setorDestinoNome}
                  </p>
                  <p className="text-xs text-[#004D28]">
                    {printingTransfer.localDestino || 'Sem sublocalização'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-lg border border-slate-200">
                  <span className="block text-[10px] font-semibold uppercase text-slate-500">
                    Responsável pela Conferência e Transferência
                  </span>
                  <span className="font-bold text-slate-900 mt-0.5 block">
                    {printingTransfer.conferidoPor}
                  </span>
                </div>
                <div className="p-3 rounded-lg border border-slate-200">
                  <span className="block text-[10px] font-semibold uppercase text-slate-500">
                    Registro / Sessão
                  </span>
                  <span className="font-mono-tabular text-slate-700 mt-0.5 block">
                    {printingTransfer.sessionId || printingTransfer.id}
                  </span>
                </div>
              </div>

              {printingTransfer.observacao && (
                <div className="p-3 rounded-lg border border-slate-200 bg-slate-50">
                  <span className="block text-[10px] font-semibold uppercase text-slate-500 mb-0.5">
                    Observação
                  </span>
                  <p className="text-slate-800">{printingTransfer.observacao}</p>
                </div>
              )}

              <div className="grid grid-cols-2 gap-6 pt-8 text-center text-[11px] text-slate-600">
                <div className="border-t border-slate-400 pt-2">
                  {printingTransfer.conferidoPor}
                  <span className="block text-[10px] text-slate-400">
                    Responsável pela Conferência
                  </span>
                </div>
                <div className="border-t border-slate-400 pt-2">
                  Responsável pelo Setor de Destino
                  <span className="block text-[10px] text-slate-400">
                    {printingTransfer.setorDestinoNome}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Modal: Confirmação de Transferência (Duplo Controle) */}
      {confirmTransferCandidate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 no-print">
          <div className="w-full max-w-lg rounded-2xl bg-white border-2 border-red-300 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 bg-red-50 border-b border-red-200">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-5 h-5 text-red-700 shrink-0" />
                <div>
                  <h3 className="text-sm font-bold text-red-950">
                    Confirmação de Transferência (Duplo Controle)
                  </h3>
                  <p className="text-[11px] text-red-800">
                    Confira os dados do bem antes de efetivar a movimentação entre setores.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={transferringAssetId === confirmTransferCandidate.id}
                onClick={() => setConfirmTransferCandidate(null)}
                className="p-1.5 text-red-500 hover:text-red-900 rounded-lg cursor-pointer disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-tabular text-sm font-extrabold text-red-900">
                    Tombo: {confirmTransferCandidate.tombo}
                  </span>
                  <span className="text-[11px] capitalize text-slate-600">
                    {confirmTransferCandidate.estadoBem} · {confirmTransferCandidate.statusBem}
                  </span>
                </div>
                <p className="text-xs font-semibold text-slate-900 leading-snug">
                  {confirmTransferCandidate.descricao}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-xl bg-red-50/70 border border-red-200">
                  <span className="block text-[10px] font-bold uppercase text-red-700">
                    Setor / Local de Origem
                  </span>
                  <p className="font-bold text-red-950 mt-0.5">
                    {confirmTransferCandidate.setor}
                  </p>
                  <p className="text-[11px] text-red-800">
                    {confirmTransferCandidate.localizacaoFisica || 'Sem sublocalização'}
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-[#E8F5ED] border border-[#C3E3CF]">
                  <span className="block text-[10px] font-bold uppercase text-[#006E3A]">
                    Setor / Local de Destino
                  </span>
                  <p className="font-bold text-[#004222] mt-0.5">{targetSectorName}</p>
                  <p className="text-[11px] text-[#004D28]">
                    {activeWorkLocation || '—'}
                  </p>
                </div>
              </div>

              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px] leading-relaxed">
                Ao confirmar, este bem será transferido definitivamente no patrimônio para{' '}
                <strong>{targetSectorName}</strong> ({activeWorkLocation}), marcado como{' '}
                <strong>Conferido</strong> por{' '}
                <strong>{normalizeServidorNome(auditorName || defaultUserName || 'Auditor')}</strong>{' '}
                e registrado no Relatório de Transferências.
              </div>

              {transferNotes[confirmTransferCandidate.id] && (
                <div className="p-2.5 rounded-lg border border-slate-200 text-[11px] text-slate-700">
                  <strong>Observação:</strong> {transferNotes[confirmTransferCandidate.id]}
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  disabled={transferringAssetId === confirmTransferCandidate.id}
                  onClick={() => setConfirmTransferCandidate(null)}
                  className="px-4 py-2.5 text-xs font-semibold text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-40"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={transferringAssetId === confirmTransferCandidate.id}
                  onClick={async () => {
                    const target = confirmTransferCandidate;
                    await handleConfirmCrossSectorTransfer(target);
                    setConfirmTransferCandidate(null);
                  }}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-bold text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                >
                  {transferringAssetId === confirmTransferCandidate.id ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Confirmando Transferência...
                    </>
                  ) : (
                    <>
                      <ArrowRightLeft className="w-4 h-4" />
                      Confirmar Transferência Definitiva
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
