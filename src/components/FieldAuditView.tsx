import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Loader2,
  MapPin,
  MessageSquare,
  Plus,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  ActivityReport,
  Asset,
  AuditCheck,
  AuditOutcome,
  AuditSession,
  Commission,
  ESTADOS_BEM,
  EstadoBem,
  LIMITS,
  normalizeServidorNome,
  Sector,
  Servidor,
  STATUS_BEM,
  StatusBem,
} from '../types';

interface FieldAuditViewProps {
  workspaceId: string;
  defaultUserName: string;
  mode: 'audit' | 'sector';
  auditSession?: AuditSession | null;
  sector?: Sector | null;
  sectors?: Sector[];
  commissions?: Commission[];
  servidores: Servidor[];
  canWrite?: boolean;
  onBackToDesktop: () => void;
  onAssetUpdated?: (updated: Asset) => void;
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
  const containerRef = useRef<HTMLDivElement>(null);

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

  const commit = (chosen: string, isNew?: boolean) => {
    const clean = chosen.trim().replace(/\s+/g, ' ');
    setQuery(clean);
    setOpen(false);
    onSelect(clean, isNew);
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative">
        <MapPin className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          disabled={disabled}
          value={query}
          maxLength={LIMITS.LOCALIZACAO_MAX}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commit(query, Boolean(query.trim()) && !exactExists);
            } else if (e.key === 'Escape') {
              setQuery(value);
              setOpen(false);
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
        <div className="absolute left-0 right-0 mt-1 z-40 max-h-52 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg py-1">
          {query.trim() && !exactExists && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                commit(query, true);
              }}
              className="w-full flex items-center gap-1.5 px-3 py-2 text-left text-xs font-semibold text-[#004D28] bg-[#E8F5ED] hover:bg-[#D8EFE1] cursor-pointer"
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
            filtered.map((opt) => (
              <button
                key={opt}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  commit(opt, false);
                }}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-[#F3F9F5] cursor-pointer ${
                  opt.toLowerCase() === value.toLowerCase()
                    ? 'font-semibold text-[#004D28] bg-[#E8F5ED]/60'
                    : 'text-slate-700'
                }`}
              >
                <span className="truncate">{opt}</span>
                {opt.toLowerCase() === value.toLowerCase() && (
                  <Check className="w-3.5 h-3.5 text-[#006E3A] shrink-0" />
                )}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
};

export const FieldAuditView: React.FC<FieldAuditViewProps> = ({
  workspaceId,
  defaultUserName,
  mode,
  auditSession: initialAuditSession,
  sector: sectorProp,
  sectors = [],
  commissions = [],
  servidores,
  canWrite = true,
  onBackToDesktop,
  onAssetUpdated,
  onSectorUpdated,
  onAuditSessionCreated,
  onAuditSessionUpdated,
  onCheckSaved,
  onCheckDeleted,
  onReportCreated,
  onOpenReportsTab,
}) => {
  const [activeSession, setActiveSession] = useState<AuditSession | null>(
    initialAuditSession || null,
  );
  const effectiveMode: 'audit' | 'sector' = activeSession ? 'audit' : mode;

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

  const [loadedAssets, setLoadedAssets] = useState<Asset[]>([]);
  const [loadingAssets, setLoadingAssets] = useState(true);
  const [checksMap, setChecksMap] = useState<Map<string, AuditCheck>>(new Map());
  const [drafts, setDrafts] = useState<Record<string, DraftOverrides>>({});
  const [expandedObsIds, setExpandedObsIds] = useState<Set<string>>(new Set());

  const [search, setSearch] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState<'todos' | AuditOutcome>('todos');
  const [visibleLimit, setVisibleLimit] = useState(80);
  const [highlightedAssetId, setHighlightedAssetId] = useState<string | null>(null);

  const [auditorName, setAuditorName] = useState(
    normalizeServidorNome(
      initialAuditSession?.responsavelEquipe || defaultUserName || 'Membro da Comissão',
    ),
  );
  const [savingId, setSavingId] = useState<string | null>(null);
  const [startingConference, setStartingConference] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  // Consolidation / Report modal state
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [repCommId, setRepCommId] = useState(
    initialAuditSession?.commissionId ||
      commissions.find((c) => c.status === 'ativa')?.id ||
      commissions[0]?.id ||
      '',
  );
  const [repData, setRepData] = useState(new Date().toISOString().slice(0, 10));
  const [repAtividade, setRepAtividade] = useState('');
  const [repPendencias, setRepPendencias] = useState('');
  const [repParecer, setRepParecer] = useState('');
  const [closeSessionAfter, setCloseSessionAfter] = useState(false);
  const [savingReport, setSavingReport] = useState(false);
  const [reportSuccess, setReportSuccess] = useState(false);

  const rowRefs = useRef<Record<string, HTMLElement | null>>({});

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
    if (!workspaceId) return;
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
  }, [workspaceId, targetSectorId, targetSectorName]);

  useEffect(() => {
    void loadScopedAssets();
  }, [loadScopedAssets]);

  const loadChecks = useCallback(async () => {
    if (!activeSession?.id || !workspaceId) return;
    try {
      const checks = await api.getAuditChecks(workspaceId, activeSession.id);
      const next = new Map<string, AuditCheck>();
      checks.forEach((chk) => next.set(chk.assetId || chk.id, chk));
      setChecksMap(next);
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Erro ao carregar conferências.',
      );
    }
  }, [workspaceId, activeSession?.id]);

  useEffect(() => {
    if (!activeSession?.id) return;
    void loadChecks();
    const timer = window.setInterval(() => {
      void loadChecks();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [activeSession?.id, loadChecks]);

  const scopedAssets = useMemo(() => {
    return loadedAssets.filter((a) => {
      if (!targetSectorName || targetSectorName === 'Todos os Setores') return true;
      if (targetSectorId && a.setorId === targetSectorId) return true;
      return a.setor.toLowerCase() === targetSectorName.toLowerCase();
    });
  }, [loadedAssets, targetSectorId, targetSectorName]);

  const filteredAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedAssets.filter((a) => {
      if (effectiveMode === 'audit' && outcomeFilter !== 'todos') {
        const check = checksMap.get(a.id);
        const outcome: AuditOutcome = check?.resultado || 'pendente';
        if (outcome !== outcomeFilter) return false;
      }
      if (!q) return true;
      const check = checksMap.get(a.id);
      const loc = check?.localizacaoEncontrada || a.localizacaoFisica || '';
      return (
        a.tombo.toLowerCase().includes(q) ||
        a.descricao.toLowerCase().includes(q) ||
        loc.toLowerCase().includes(q)
      );
    });
  }, [scopedAssets, search, effectiveMode, outcomeFilter, checksMap]);

  useEffect(() => {
    setVisibleLimit(80);
  }, [search, outcomeFilter]);

  const visibleAssets = useMemo(
    () => filteredAssets.slice(0, visibleLimit),
    [filteredAssets, visibleLimit],
  );

  const stats = useMemo(() => {
    let conferidos = 0;
    let conferidosManual = 0;
    let divergencias = 0;
    let naoLocalizados = 0;
    scopedAssets.forEach((a) => {
      const c = checksMap.get(a.id);
      if (c?.resultado === 'conferido') conferidos += 1;
      else if (c?.resultado === 'conferido_manual') conferidosManual += 1;
      else if (c?.resultado === 'divergencia') divergencias += 1;
      else if (c?.resultado === 'nao_localizado') naoLocalizados += 1;
    });
    const pendentes = Math.max(
      0,
      scopedAssets.length - conferidos - conferidosManual - divergencias - naoLocalizados,
    );
    return {
      total: scopedAssets.length,
      conferidos,
      conferidosManual,
      divergencias,
      naoLocalizados,
      pendentes,
    };
  }, [scopedAssets, checksMap]);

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
        const updatedSector = await api.addSectorLocation(workspaceId, resolvedSector.id, clean);
        onSectorUpdated?.(updatedSector);
      } catch {
        // Non-blocking: location will still be stored on the asset check itself
      } finally {
        setSavingNewLocation(false);
      }
    },
    [resolvedSector?.id, savedLocations, workspaceId, onSectorUpdated],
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
      const { check, updatedAsset, updatedSector } = await api.upsertAuditCheck(
        workspaceId,
        activeSession.id,
        asset.id,
        {
          localizacaoEncontrada: finalLocal,
          estadoBem: finalEstado,
          statusBem: finalStatus,
          resultado,
          conferidoPor: normalizeServidorNome(auditorName || defaultUserName || 'Auditor').slice(
            0,
            LIMITS.NAME_MAX,
          ),
          observacao: finalObs,
        },
      );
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
      await api.deleteAuditCheck(workspaceId, activeSession.id, asset.id);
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

  const handleToggleOutcome = (asset: Asset, clicked: AuditOutcome) => {
    if (!activeSession || isClosed) return;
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
    }
  };

  const openReportConsolidation = () => {
    const manualList: string[] = [];
    const missingList: string[] = [];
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
      }
    });

    const locText =
      locationsUsed.size > 0
        ? ` Locais percorridos: ${Array.from(locationsUsed).slice(0, 8).join(', ')}.`
        : '';

    const summary = `Conferência patrimonial in loco realizada no setor ${targetSectorName || 'geral'}: ${stats.conferidos} conferido(s), ${stats.conferidosManual} com tombo manual, ${stats.naoLocalizados} não localizado(s)${
      stats.pendentes > 0 ? ` e ${stats.pendentes} pendente(s)` : ''
    } de um total de ${stats.total} bem(ns).${locText}`.slice(0, 500);

    const pendLines: string[] = [];
    if (manualList.length > 0) {
      pendLines.push(`Tombo manual (${manualList.length}): ${manualList.join('; ')}`);
    }
    if (missingList.length > 0) {
      pendLines.push(`Não localizados (${missingList.length}): ${missingList.join('; ')}`);
    }

    const parecerDefault =
      stats.naoLocalizados === 0 && stats.pendentes === 0
        ? 'Levantamento concluído sem bens ausentes. Acervo compatível com a relação patrimonial.'
        : stats.naoLocalizados > 0
          ? `Conferência concluída com ${stats.naoLocalizados} bem(ns) não localizado(s) para verificação posterior e ${stats.conferidosManual} registro(s) por tombo manual.`
          : `Conferência parcial registrada (${stats.conferidos + stats.conferidosManual} de ${stats.total} bens conferidos).`;

    setRepCommId(
      activeSession?.commissionId ||
        commissions.find((c) => c.status === 'ativa')?.id ||
        commissions[0]?.id ||
        '',
    );
    setRepData(new Date().toISOString().slice(0, 10));
    setRepAtividade(summary);
    setRepPendencias(pendLines.join('\n').slice(0, LIMITS.REPORT_TEXT_MAX));
    setRepParecer(parecerDefault.slice(0, LIMITS.REPORT_TEXT_MAX));
    setReportSuccess(false);
    setReportModalOpen(true);
  };

  const handleSubmitConsolidatedReport = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetComm = commissions.find((c) => c.id === repCommId) || commissions[0];
    if (!targetComm) {
      setActionError('Cadastre ao menos uma comissão antes de gerar o relatório.');
      return;
    }

    setSavingReport(true);
    setActionError(null);
    try {
      const created = await api.createReport(workspaceId, {
        commissionId: targetComm.id,
        commissionNome: targetComm.nome.slice(0, 160),
        dataRelatorio: repData.slice(0, 20),
        setorNome: (targetSectorName || 'Setor Auditado').slice(0, LIMITS.NAME_MAX),
        responsavelNome: normalizeServidorNome(auditorName || defaultUserName || 'Relator').slice(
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
      });
      onReportCreated?.(created);

      if (closeSessionAfter && activeSession && activeSession.status !== 'encerrada') {
        const updatedSession = await api.updateAuditSessionStatus(
          workspaceId,
          activeSession.id,
          'encerrada',
        );
        setActiveSession(updatedSession);
        onAuditSessionUpdated?.(updatedSession);
      }

      setReportSuccess(true);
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
    <div className="min-h-screen bg-[#F4F9F6] pb-28">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-[#C3E3CF] px-3 sm:px-5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBackToDesktop}
          className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          aria-label="Voltar"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        <div className="min-w-0 flex-1 text-center">
          <h1 className="text-sm font-bold text-[#004222] truncate">{headerTitle}</h1>
          <p className="text-[11px] text-slate-500 truncate">
            {resolvedSector?.codigo ? `${resolvedSector.codigo} · ` : ''}
            {effectiveMode === 'audit'
              ? isClosed
                ? 'Conferência encerrada'
                : 'Conferência in loco ativa'
              : `${stats.total} bens listados`}
          </p>
        </div>

        <div className="shrink-0 font-mono-tabular text-xs font-bold text-[#006E3A] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg px-2.5 py-1">
          {effectiveMode === 'audit'
            ? `${totalChecked + stats.naoLocalizados}/${stats.total}`
            : stats.total}
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-3 sm:p-5 space-y-4">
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

        {/* Callout to enable conference mode if opened in read-only sector view */}
        {effectiveMode === 'sector' && canWrite && (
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
                  {servidores.length > 0 && (
                    <select
                      value=""
                      disabled={isClosed}
                      onChange={(e) => {
                        if (e.target.value) setAuditorName(normalizeServidorNome(e.target.value));
                      }}
                      className="min-h-[42px] px-2.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-700 max-w-[140px]"
                    >
                      <option value="">Servidores...</option>
                      {servidores.map((s) => (
                        <option key={s.id} value={s.nome}>
                          {normalizeServidorNome(s.nome)}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              <div>
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1">
                  <MapPin className="w-3.5 h-3.5 text-[#006E3A]" />
                  Local Atual (preenche automaticamente ao marcar)
                </label>
                <LocationPicker
                  value={activeWorkLocation}
                  options={savedLocations}
                  disabled={isClosed}
                  saving={savingNewLocation}
                  placeholder="Selecione ou digite um novo local (ex: Sala do Diretor)"
                  onSelect={(loc, isNew) => {
                    setActiveWorkLocation(loc);
                    if (isNew && loc) {
                      void persistNewLocationToSector(loc);
                      showTempFeedback(`Local "${loc}" salvo para este setor.`);
                    }
                  }}
                />
              </div>
            </div>
          )}

          {/* Live Summary Filter Cards */}
          {effectiveMode === 'audit' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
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
                <span className="text-[11px] font-medium">Total no setor</span>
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
                  {stats.conferidos}
                </span>
                <span className="text-[11px] font-medium">Conferidos</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setOutcomeFilter(
                    outcomeFilter === 'conferido_manual' ? 'todos' : 'conferido_manual',
                  )
                }
                className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                  outcomeFilter === 'conferido_manual'
                    ? 'bg-amber-50 border-amber-500 text-amber-950'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span className="block font-mono-tabular text-lg font-bold leading-tight text-amber-700">
                  {stats.conferidosManual}
                </span>
                <span className="text-[11px] font-medium">Tombo manual</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setOutcomeFilter(
                    outcomeFilter === 'nao_localizado' ? 'todos' : 'nao_localizado',
                  )
                }
                className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                  outcomeFilter === 'nao_localizado'
                    ? 'bg-red-50 border-red-500 text-red-900'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span className="block font-mono-tabular text-lg font-bold leading-tight text-red-700">
                  {stats.naoLocalizados}
                </span>
                <span className="text-[11px] font-medium">Não localizados</span>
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
                <span className="text-[11px] font-medium">Pendentes</span>
              </button>

              {stats.divergencias > 0 ? (
                <button
                  type="button"
                  onClick={() =>
                    setOutcomeFilter(outcomeFilter === 'divergencia' ? 'todos' : 'divergencia')
                  }
                  className={`p-2.5 rounded-lg border text-left transition-colors cursor-pointer ${
                    outcomeFilter === 'divergencia'
                      ? 'bg-orange-50 border-orange-500 text-orange-950'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <span className="block font-mono-tabular text-lg font-bold leading-tight text-orange-700">
                    {stats.divergencias}
                  </span>
                  <span className="text-[11px] font-medium">Divergências</span>
                </button>
              ) : (
                <div className="p-2.5 rounded-lg border border-slate-200 bg-slate-50 flex flex-col justify-center">
                  <span className="block font-mono-tabular text-lg font-bold leading-tight text-[#006E3A]">
                    {stats.total > 0
                      ? `${Math.round(((stats.conferidos + stats.conferidosManual + stats.naoLocalizados) / stats.total) * 100)}%`
                      : '0%'}
                  </span>
                  <span className="text-[11px] font-medium text-slate-600">Progresso</span>
                </div>
              )}
            </div>
          )}

          {/* Fast Tombo Lookup Bar */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder="Buscar por número de tombo (Enter para localizar), descrição ou local..."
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
        </div>

        {/* Asset List */}
        {loadingAssets ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
            <Loader2 className="w-6 h-6 text-[#006E3A] animate-spin mx-auto" />
            <p className="text-sm font-semibold text-slate-900">Carregando bens do setor...</p>
          </div>
        ) : filteredAssets.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
            <p className="text-sm font-semibold text-slate-900">Nenhum bem encontrado</p>
            <p className="text-xs text-slate-500 mt-1">
              Ajuste o número de tombo ou o filtro de conferência aplicado.
            </p>
          </div>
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
                              <div className="flex items-center gap-2">
                                <span className="font-mono-tabular font-bold text-sm text-[#004222]">
                                  {asset.tombo}
                                </span>
                                {isSaving && (
                                  <Loader2 className="w-3.5 h-3.5 text-[#006E3A] animate-spin" />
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
                                      onClick={() =>
                                        void saveCheck(
                                          asset,
                                          resultado === 'pendente' ? 'conferido' : resultado,
                                          { observacao },
                                        )
                                      }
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
                        <div className="flex items-center gap-2">
                          <span className="font-mono-tabular font-bold text-sm text-[#004222]">
                            {asset.tombo}
                          </span>
                          {isSaving && (
                            <Loader2 className="w-3.5 h-3.5 text-[#006E3A] animate-spin" />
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
                              onClick={() =>
                                void saveCheck(
                                  asset,
                                  resultado === 'pendente' ? 'conferido' : resultado,
                                  { observacao },
                                )
                              }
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
      </main>

      {/* Sticky Consolidation Bar */}
      {effectiveMode === 'audit' && canWrite && (
        <div className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-[#C3E3CF] px-4 py-3 shadow-[0_-4px_20px_rgba(0,0,0,0.06)]">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <span className="font-semibold text-emerald-800 font-mono-tabular">
                {stats.conferidos} conferidos
              </span>
              <span className="text-slate-300">·</span>
              <span className="font-semibold text-amber-800 font-mono-tabular">
                {stats.conferidosManual} tombo manual
              </span>
              <span className="text-slate-300">·</span>
              <span className="font-semibold text-red-800 font-mono-tabular">
                {stats.naoLocalizados} não localizados
              </span>
            </div>

            <button
              type="button"
              onClick={openReportConsolidation}
              className="inline-flex items-center justify-center gap-2 min-h-[42px] px-5 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] transition-colors cursor-pointer"
            >
              <FileText className="w-4 h-4" />
              Finalizar e Enviar para Relatório
            </button>
          </div>
        </div>
      )}

      {/* Modal: Consolidar Conferência no Relatório de Atividades */}
      {reportModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-xl bg-white rounded-2xl border border-slate-200 shadow-xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div>
                <h3 className="text-base font-bold text-[#004222]">
                  Consolidar Relatório de Atividades
                </h3>
                <p className="text-xs text-slate-500">
                  Setor auditado: <strong>{targetSectorName}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReportModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {reportSuccess ? (
              <div className="p-6 text-center space-y-4">
                <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h4 className="text-base font-bold text-slate-900">
                    Relatório de atividades registrado!
                  </h4>
                  <p className="text-xs text-slate-600">
                    Os dados consolidados de <strong>{targetSectorName}</strong> já constam no histórico de relatórios da comissão.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setReportModalOpen(false)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                  >
                    Continuar na Conferência
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setReportModalOpen(false);
                      if (onOpenReportsTab) onOpenReportsTab();
                      else onBackToDesktop();
                    }}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] cursor-pointer"
                  >
                    Ver Relatórios de Atividades
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmitConsolidatedReport} className="p-5 space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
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
                    <span className="text-[11px] text-slate-600">Pendentes</span>
                  </div>
                </div>

                {commissions.length === 0 ? (
                  <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
                    Cadastre ao menos uma Comissão em &ldquo;Comissões e Auditoria&rdquo; antes de enviar este relatório.
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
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

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Atividade Executada *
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
                        Bens Não Localizados e Tombos Manuais (Pendências)
                      </label>
                      <textarea
                        rows={3}
                        maxLength={LIMITS.REPORT_TEXT_MAX}
                        value={repPendencias}
                        onChange={(e) => setRepPendencias(e.target.value)}
                        className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Parecer Conclusivo *
                      </label>
                      <textarea
                        required
                        rows={2}
                        maxLength={LIMITS.REPORT_TEXT_MAX}
                        value={repParecer}
                        onChange={(e) => setRepParecer(e.target.value)}
                        className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                      />
                    </div>

                    {!isClosed && activeSession && (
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

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => setReportModalOpen(false)}
                        className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        disabled={savingReport}
                        className="px-5 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] disabled:opacity-50 cursor-pointer"
                      >
                        {savingReport ? 'Enviando...' : 'Enviar para Relatório de Atividades'}
                      </button>
                    </div>
                  </>
                )}
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
