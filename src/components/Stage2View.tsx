import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  LogIn,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  UserCheck,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  AssetLocationBucket,
  AuditCheck,
  AuditSession,
  Commission,
  formatDateBR,
  normalizeServidorNome,
  Sector,
  Servidor,
  Stage2WaiverInfo,
  toDateObj,
  toMillis,
} from '../types';
import { AuditStage2Panel } from './AuditStage2Panel';

interface Stage2ViewProps {
  workspaceId: string;
  workspaceName: string;
  commissions: Commission[];
  initialCommissionId?: string | null;
  sectors: Sector[];
  servidores: Servidor[];
  assetLocationBuckets: AssetLocationBucket[];
  auditSessions: AuditSession[];
  checksBySession: Record<string, AuditCheck[]>;
  canWrite: boolean;
  isPublicMode?: boolean;
  publicToken?: string;
  onCommissionUpdated?: (updated: Commission) => void;
  onCheckSaved?: (sessionId: string, check: AuditCheck) => void;
  onRefreshChecks?: () => Promise<void>;
  onSignInRequest?: () => void;
}

function normalizePersonKey(raw?: string | null): string {
  return (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function normalizeMatricula(raw?: string | null): string {
  return (raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

export const Stage2View: React.FC<Stage2ViewProps> = ({
  workspaceId,
  workspaceName,
  commissions,
  initialCommissionId,
  sectors,
  servidores,
  assetLocationBuckets,
  auditSessions,
  checksBySession,
  canWrite,
  isPublicMode = false,
  publicToken,
  onCommissionUpdated,
  onCheckSaved,
  onRefreshChecks,
  onSignInRequest,
}) => {
  const sortedCommissions = useMemo(
    () =>
      [...commissions].sort((a, b) => {
        if (a.status === 'ativa' && b.status !== 'ativa') return -1;
        if (a.status !== 'ativa' && b.status === 'ativa') return 1;
        return (b.ano || '').localeCompare(a.ano || '');
      }),
    [commissions],
  );

  const [selectedCommId, setSelectedCommId] = useState<string>(() => {
    if (initialCommissionId && commissions.some((c) => c.id === initialCommissionId)) {
      return initialCommissionId;
    }
    const active = commissions.find((c) => c.status === 'ativa');
    return active?.id || commissions[0]?.id || '';
  });

  useEffect(() => {
    if (initialCommissionId && commissions.some((c) => c.id === initialCommissionId)) {
      setSelectedCommId(initialCommissionId);
    } else if (!selectedCommId || !commissions.some((c) => c.id === selectedCommId)) {
      const active = commissions.find((c) => c.status === 'ativa');
      setSelectedCommId(active?.id || commissions[0]?.id || '');
    }
  }, [initialCommissionId, commissions, selectedCommId]);

  const activeCommission = useMemo(
    () => commissions.find((c) => c.id === selectedCommId) || null,
    [commissions, selectedCommId],
  );

  const commissionMemberNames = useMemo(() => {
    if (!activeCommission) return [];
    const seen = new Set<string>();
    const list: string[] = [];
    const push = (name?: string) => {
      const clean = (name || '').trim();
      const key = normalizePersonKey(clean);
      if (clean && !seen.has(key)) {
        seen.add(key);
        list.push(clean);
      }
    };
    push(activeCommission.presidenteNome);
    (activeCommission.membrosNomes || []).forEach(push);
    return list;
  }, [activeCommission]);

  const commissionMemberServidores = useMemo(() => {
    const memberKeys = new Set(commissionMemberNames.map((n) => normalizePersonKey(n)));
    return servidores.filter((s) => {
      if (activeCommission?.membrosIds?.includes(s.id)) return true;
      return memberKeys.has(normalizePersonKey(s.nome));
    });
  }, [servidores, activeCommission, commissionMemberNames]);

  const storageKey = activeCommission
    ? `sap_stage2_validator_${workspaceId}_${activeCommission.id}`
    : '';

  const [identifiedValidator, setIdentifiedValidator] = useState<Servidor | null>(null);
  const [matriculaInput, setMatriculaInput] = useState('');
  const [matriculaError, setMatriculaError] = useState<string | null>(null);

  // Restore saved validator per commission if valid
  useEffect(() => {
    if (!storageKey) {
      setIdentifiedValidator(null);
      return;
    }
    try {
      const raw = sessionStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { id?: string; matricula?: string };
        const matched = commissionMemberServidores.find(
          (s) =>
            (parsed.id && s.id === parsed.id) ||
            (parsed.matricula &&
              normalizeMatricula(s.matricula) === normalizeMatricula(parsed.matricula)),
        );
        if (matched) {
          setIdentifiedValidator(matched);
          return;
        }
      }
    } catch {
      // Ignore storage errors
    }
    setIdentifiedValidator(null);
  }, [storageKey, commissionMemberServidores]);

  const [copiedLink, setCopiedLink] = useState(false);
  const [sectorSearch, setSectorSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'todos' | 'pendentes' | 'validados' | 'dispensados'>('todos');

  // Active sector Stage 2 session inspection
  const [openedSectorId, setOpenedSectorId] = useState<string | null>(null);
  const [localChecksBySession, setLocalChecksBySession] = useState<Record<string, AuditCheck[]>>(
    checksBySession,
  );
  const [loadingSessionChecks, setLoadingSessionChecks] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Waiver modal state
  const [waiverModalSector, setWaiverModalSector] = useState<Sector | null>(null);
  const [waiverMotivo, setWaiverMotivo] = useState('');
  const [savingWaiver, setSavingWaiver] = useState(false);

  useEffect(() => {
    setLocalChecksBySession((prev) => ({ ...prev, ...checksBySession }));
  }, [checksBySession]);

  const stage2ShareUrl = useMemo(() => {
    if (!activeCommission) return '';
    const token = activeCommission.stage2Token || activeCommission.shareToken || '';
    if (!token) return '';
    const sp = new URLSearchParams();
    sp.set('w', workspaceId);
    sp.set('comissao', activeCommission.id);
    sp.set('etapa2', '1');
    sp.set('token', token);
    return `${window.location.origin}/?${sp.toString()}`;
  }, [workspaceId, activeCommission]);

  const handleCopyStage2Link = () => {
    if (!stage2ShareUrl) return;
    navigator.clipboard.writeText(stage2ShareUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const handleIdentifyByMatricula = (e: React.FormEvent) => {
    e.preventDefault();
    setMatriculaError(null);
    const matNorm = normalizeMatricula(matriculaInput);
    if (!matNorm) {
      setMatriculaError('Digite a matrícula do servidor integrante da comissão.');
      return;
    }

    const foundInComm = commissionMemberServidores.find(
      (s) => normalizeMatricula(s.matricula) === matNorm,
    );
    if (!foundInComm) {
      const existsInWorkspace = servidores.some((s) => normalizeMatricula(s.matricula) === matNorm);
      if (existsInWorkspace) {
        setMatriculaError(
          'Servidor encontrado no cadastro geral, porém não faz parte desta comissão patrimonial.',
        );
      } else {
        setMatriculaError('Matrícula não encontrada entre os integrantes desta comissão.');
      }
      return;
    }

    setIdentifiedValidator(foundInComm);
    setMatriculaInput('');
    if (storageKey) {
      try {
        sessionStorage.setItem(
          storageKey,
          JSON.stringify({ id: foundInComm.id, matricula: foundInComm.matricula }),
        );
      } catch {
        // Ignore storage quota errors
      }
    }
  };

  const handleSwitchValidator = () => {
    setIdentifiedValidator(null);
    setMatriculaInput('');
    setMatriculaError(null);
    if (storageKey) {
      try {
        sessionStorage.removeItem(storageKey);
      } catch {
        // Ignore
      }
    }
  };

  const sectorItems = useMemo(() => {
    if (!activeCommission) return [];
    const waivers = activeCommission.stage2Waivers || {};
    const sortedSectors = [...sectors].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

    const sortedSessions = [...auditSessions]
      .filter((s) => !s.commissionId || s.commissionId === activeCommission.id)
      .sort((a, b) => {
        const ta = toMillis(a.updatedAt) || toMillis(a.createdAt);
        const tb = toMillis(b.updatedAt) || toMillis(b.createdAt);
        return tb - ta;
      });

    return sortedSectors.map((sector) => {
      const secNorm = sector.nome.trim().toLowerCase();
      const subs = (
        sector.subSetores && sector.subSetores.length > 0
          ? sector.subSetores
          : sector.localizacaoPadrao
            ? [sector.localizacaoPadrao]
            : []
      ).map((s) => s.toLowerCase());

      const totalBens = assetLocationBuckets.reduce((acc, b) => {
        const bSetor = (b.setor || '').trim().toLowerCase();
        const bLocal = (b.localizacaoFisica || '').trim().toLowerCase();
        const matched =
          b.setorId === sector.id ||
          bSetor === secNorm ||
          (bLocal !== '' &&
            (bLocal === secNorm || (subs.includes(bLocal) && (!bSetor || bSetor === secNorm))));
        return matched ? acc + b.count : acc;
      }, 0);

      const session =
        sortedSessions.find(
          (s) => s.setorId === sector.id || s.setorNome.trim().toLowerCase() === secNorm,
        ) || null;

      const chks = session ? localChecksBySession[session.id] || [] : [];
      const stage1Checks = chks.filter((c) => c.resultado && c.resultado !== 'pendente');
      const stage1ConcludedCount = chks.filter(
        (c) =>
          c.resultado === 'conferido' ||
          c.resultado === 'conferido_manual' ||
          c.resultado === 'nao_localizado',
      ).length;
      const stage2ValidatedCount = stage1Checks.filter((c) => Boolean(c.validadoEtapa2)).length;
      const stage2PendingCount = Math.max(0, stage1Checks.length - stage2ValidatedCount);
      const waiver: Stage2WaiverInfo | undefined = waivers[sector.id];

      const stage1Concluida = totalBens > 0 ? stage1ConcludedCount >= totalBens : false;
      const stage2Concluida =
        Boolean(waiver?.waived) || (stage1Checks.length > 0 && stage2PendingCount === 0);

      const statusKey: 'dispensado' | 'validado' | 'pendente' = waiver?.waived
        ? 'dispensado'
        : stage1Checks.length > 0 && stage2PendingCount === 0
          ? 'validado'
          : 'pendente';

      return {
        sector,
        totalBens,
        session,
        checks: chks,
        stage1Count: stage1Checks.length,
        stage1Concluida,
        stage2ValidatedCount,
        stage2PendingCount,
        stage2Concluida,
        waiver,
        statusKey,
      };
    });
  }, [activeCommission, sectors, assetLocationBuckets, auditSessions, localChecksBySession]);

  const summary = useMemo(() => {
    const total = sectorItems.length;
    const dispensados = sectorItems.filter((i) => i.statusKey === 'dispensado').length;
    const validados = sectorItems.filter((i) => i.statusKey === 'validado').length;
    const pendentes = total - dispensados - validados;
    const totalStage1 = sectorItems.reduce((acc, i) => acc + i.stage1Count, 0);
    const totalValidated = sectorItems.reduce((acc, i) => acc + i.stage2ValidatedCount, 0);
    return { total, dispensados, validados, pendentes, totalStage1, totalValidated };
  }, [sectorItems]);

  const filteredSectorItems = useMemo(() => {
    const q = sectorSearch.trim().toLowerCase();
    return sectorItems.filter((item) => {
      if (statusFilter === 'dispensados' && item.statusKey !== 'dispensado') return false;
      if (statusFilter === 'validados' && item.statusKey !== 'validado') return false;
      if (statusFilter === 'pendentes' && item.statusKey !== 'pendente') return false;
      if (q) {
        const hay = `${item.sector.codigo} ${item.sector.nome}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sectorItems, sectorSearch, statusFilter]);

  const activeOpenedItem = useMemo(
    () => (openedSectorId ? sectorItems.find((i) => i.sector.id === openedSectorId) || null : null),
    [openedSectorId, sectorItems],
  );

  const handleOpenSectorStage2 = async (sectorId: string, session: AuditSession | null) => {
    if (!session) return;
    setActionError(null);
    setOpenedSectorId(sectorId);
    setLoadingSessionChecks(true);
    try {
      const freshChecks =
        isPublicMode && publicToken
          ? await api.publicGetAuditChecks(workspaceId, session.id, publicToken)
          : await api.getAuditChecks(workspaceId, session.id);
      setLocalChecksBySession((prev) => ({ ...prev, [session.id]: freshChecks }));
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Não foi possível carregar os itens conferidos deste setor.',
      );
    } finally {
      setLoadingSessionChecks(false);
    }
  };

  const handleSaveWaiver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCommission || !waiverModalSector) return;
    setSavingWaiver(true);
    setActionError(null);
    try {
      const updated = await api.setCommissionSectorStage2Waiver(
        workspaceId,
        activeCommission.id,
        waiverModalSector.id,
        {
          waived: true,
          motivo: waiverMotivo.trim() || 'Dispensa registrada pelo gestor por inviabilidade operacional',
          waivedBy: identifiedValidator
            ? normalizeServidorNome(identifiedValidator.nome)
            : 'Gestor',
        },
      );
      onCommissionUpdated?.(updated);
      setWaiverModalSector(null);
      setWaiverMotivo('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao registrar dispensa da 2ª etapa.');
    } finally {
      setSavingWaiver(false);
    }
  };

  const handleReactivateStage2 = async (sector: Sector) => {
    if (!activeCommission) return;
    setActionError(null);
    try {
      const updated = await api.setCommissionSectorStage2Waiver(
        workspaceId,
        activeCommission.id,
        sector.id,
        { waived: false },
      );
      onCommissionUpdated?.(updated);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Erro ao reativar 2ª etapa.');
    }
  };

  const formatDateTimeShort = (val?: Stage2WaiverInfo['waivedAt']) => {
    const d = toDateObj(val);
    if (!d) return '';
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate(),
    ).padStart(2, '0')}`;
    return formatDateBR(iso);
  };

  const effectiveCanWrite = isPublicMode
    ? canWrite && Boolean(identifiedValidator)
    : canWrite;

  const content = (
    <div className="space-y-6">
      {/* Header / Commission & Specific Stage 2 Link */}
      <div className="bg-white border border-[#DCECE2] rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-[#006E3A]" />
              <h2 className="text-base font-bold text-[#004222]">
                2ª Etapa — Validação da Conferência Anterior
              </h2>
            </div>
            <p className="text-xs text-slate-600">
              Conferência independente dos bens já inventariados na 1ª etapa, ou dispensa justificada quando inviável no setor.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!isPublicMode && sortedCommissions.length > 0 && (
              <select
                value={selectedCommId}
                onChange={(e) => {
                  setSelectedCommId(e.target.value);
                  setOpenedSectorId(null);
                }}
                className="px-3 py-2 text-xs font-semibold text-[#004222] bg-[#F4F9F6] border border-[#C3E3CF] rounded-lg focus:outline-none focus:border-[#006E3A]"
              >
                {sortedCommissions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome} {c.status === 'ativa' ? '(Ativa)' : `(${c.status})`}
                  </option>
                ))}
              </select>
            )}

            {onRefreshChecks && !isPublicMode && (
              <button
                type="button"
                onClick={() => void onRefreshChecks()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Atualizar
              </button>
            )}

            {stage2ShareUrl && (
              <button
                type="button"
                onClick={handleCopyStage2Link}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] cursor-pointer"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedLink ? 'Link da 2ª Etapa Copiado!' : 'Copiar Link da 2ª Etapa'}
              </button>
            )}

            {!isPublicMode && stage2ShareUrl && (
              <a
                href={stage2ShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Abrir Link
              </a>
            )}
          </div>
        </div>

        {/* Specific Link display (desktop) */}
        {!isPublicMode && stage2ShareUrl && (
          <div className="p-3 rounded-lg bg-[#F4F9F6] border border-[#DCECE2] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Link2 className="w-4 h-4 text-[#006E3A] shrink-0" />
              <span className="font-semibold text-[#004222] shrink-0">Link específico da 2ª Etapa:</span>
              <code className="text-[11px] font-mono-tabular text-slate-700 truncate">
                {stage2ShareUrl}
              </code>
            </div>
          </div>
        )}

        {/* Matrícula Identification Bar for Stage 2 Validator */}
        {activeCommission && (
          <div className="pt-3 border-t border-slate-100">
            {identifiedValidator ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-lg bg-[#E8F5ED] border border-[#C3E3CF] text-xs">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#006E3A] shrink-0" />
                  <span className="text-[#004222]">
                    Validador identificado (2ª Etapa):{' '}
                    <strong>{normalizeServidorNome(identifiedValidator.nome)}</strong> · Matrícula{' '}
                    <span className="font-mono-tabular font-bold">{identifiedValidator.matricula}</span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleSwitchValidator}
                  className="text-[11px] font-semibold text-[#004D28] hover:underline self-start sm:self-auto cursor-pointer"
                >
                  Trocar matrícula
                </button>
              </div>
            ) : (
              <form
                onSubmit={handleIdentifyByMatricula}
                className="flex flex-col sm:flex-row sm:items-end gap-3 p-3.5 rounded-lg bg-slate-50 border border-slate-200"
              >
                <div className="flex-1">
                  <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-700 mb-1">
                    Identificação do Validador por Matrícula {isPublicMode ? '*' : '(opcional no painel)'}
                  </label>
                  <input
                    type="text"
                    value={matriculaInput}
                    onChange={(e) => {
                      setMatriculaInput(e.target.value);
                      setMatriculaError(null);
                    }}
                    placeholder="Digite sua matrícula (somente integrantes desta comissão)..."
                    className="w-full px-3 py-2 text-xs sm:text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] cursor-pointer whitespace-nowrap"
                >
                  Validar Matrícula
                </button>
              </form>
            )}
            {matriculaError && (
              <div className="mt-2 flex items-center gap-2 p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{matriculaError}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {actionError && (
        <div className="flex items-center justify-between gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-red-500 hover:text-red-800 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {!activeCommission ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
          Cadastre uma comissão em Gestão da Comissão &gt; Comissões e Link Único para utilizar a 2ª etapa.
        </div>
      ) : activeOpenedItem && activeOpenedItem.session ? (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white border border-[#C3E3CF] rounded-xl p-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setOpenedSectorId(null)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Voltar aos Setores
              </button>
              <div>
                <p className="text-sm font-bold text-[#004222]">
                  {activeOpenedItem.sector.codigo} — {activeOpenedItem.sector.nome}
                </p>
                <p className="text-[11px] text-slate-500">
                  Sessão aberta em 1ª etapa por {activeOpenedItem.session.responsavelEquipe}
                </p>
              </div>
            </div>
            {isPublicMode && !identifiedValidator && (
              <span className="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg">
                Identifique sua matrícula acima para habilitar as validações.
              </span>
            )}
          </div>

          {loadingSessionChecks ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
              <Loader2 className="w-6 h-6 text-[#006E3A] animate-spin mx-auto" />
              <p className="text-xs text-slate-600">Carregando conferências da 1ª etapa...</p>
            </div>
          ) : (
            <AuditStage2Panel
              workspaceId={workspaceId}
              session={activeOpenedItem.session}
              checks={activeOpenedItem.checks}
              candidateNames={commissionMemberNames}
              lockedValidatorName={
                identifiedValidator ? normalizeServidorNome(identifiedValidator.nome) : undefined
              }
              canWrite={effectiveCanWrite}
              publicToken={isPublicMode ? publicToken : undefined}
              onCheckUpdated={(chk) => {
                if (!activeOpenedItem.session) return;
                const sid = activeOpenedItem.session.id;
                setLocalChecksBySession((prev) => {
                  const existing = prev[sid] || [];
                  const filtered = existing.filter((c) => c.id !== chk.id && c.assetId !== chk.assetId);
                  return { ...prev, [sid]: [chk, ...filtered] };
                });
                onCheckSaved?.(sid, chk);
              }}
            />
          )}
        </div>
      ) : (
        <>
          {/* Summary KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Setores Cadastrados
              </p>
              <p className="text-2xl font-bold font-mono-tabular text-slate-900 mt-1">
                {summary.total}
              </p>
            </div>
            <div className="bg-[#F4F9F6] border border-[#C3E3CF] rounded-xl p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#004D28]">
                2ª Etapa Concluída
              </p>
              <p className="text-2xl font-bold font-mono-tabular text-[#006E3A] mt-1">
                {summary.validados}
              </p>
            </div>
            <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
                Pendentes de Validação
              </p>
              <p className="text-2xl font-bold font-mono-tabular text-amber-900 mt-1">
                {summary.pendentes}
              </p>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                Dispensados
              </p>
              <p className="text-2xl font-bold font-mono-tabular text-slate-800 mt-1">
                {summary.dispensados}
              </p>
            </div>
          </div>

          {/* Search & Filter */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={sectorSearch}
                onChange={(e) => setSectorSearch(e.target.value)}
                placeholder="Buscar setor por sigla ou nome..."
                className="w-full pl-9 pr-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'todos', label: 'Todos' },
                  { id: 'pendentes', label: 'Pendentes' },
                  { id: 'validados', label: 'Validados' },
                  { id: 'dispensados', label: 'Dispensados' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer ${
                    statusFilter === opt.id
                      ? 'bg-[#006E3A] text-white border-[#006E3A]'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Sectors Grid/Table */}
          <div className="bg-white border border-[#DCECE2] rounded-xl overflow-hidden">
            {filteredSectorItems.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                Nenhum setor encontrado com os filtros aplicados.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-[#EBF5EF] border-b border-[#C3E3CF] text-[#004222] font-semibold">
                    <tr>
                      <th className="px-4 py-3">Setor</th>
                      <th className="px-4 py-3 text-right">Bens</th>
                      <th className="px-4 py-3 text-right">1ª Etapa</th>
                      <th className="px-4 py-3 text-right">Validados (2ª)</th>
                      <th className="px-4 py-3">Situação 2ª Etapa</th>
                      <th className="px-4 py-3 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredSectorItems.map((item) => {
                      const pct =
                        item.stage1Count > 0
                          ? Math.round((item.stage2ValidatedCount / item.stage1Count) * 100)
                          : 0;
                      return (
                        <tr key={item.sector.id} className="odd:bg-white even:bg-[#F3F9F5]">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <Building2 className="w-3.5 h-3.5 text-[#006E3A] shrink-0" />
                              <span className="font-mono-tabular font-semibold text-[#006E3A]">
                                {item.sector.codigo}
                              </span>
                              <span className="font-bold text-slate-900">{item.sector.nome}</span>
                            </div>
                            {item.waiver?.waived && (
                              <p className="text-[11px] text-slate-600 mt-1">
                                <strong>Dispensa:</strong> {item.waiver.motivo || 'Dispensado pelo gestor'}
                                {item.waiver.waivedBy ? ` · Por ${item.waiver.waivedBy}` : ''}
                                {item.waiver.waivedAt ? ` em ${formatDateTimeShort(item.waiver.waivedAt)}` : ''}
                              </p>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-mono-tabular font-semibold text-slate-700">
                            {item.totalBens}
                          </td>
                          <td className="px-4 py-3 text-right font-mono-tabular text-slate-700">
                            {item.stage1Count}
                            {item.stage1Concluida && (
                              <span className="ml-1.5 text-[10px] font-sans font-semibold text-[#006E3A]">
                                (Concluída)
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-mono-tabular font-semibold text-[#004222]">
                            {item.waiver?.waived ? '—' : `${item.stage2ValidatedCount}/${item.stage1Count} (${pct}%)`}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap font-semibold">
                            {item.statusKey === 'dispensado' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded bg-slate-100 text-slate-700 border border-slate-200">
                                <Ban className="w-3 h-3" />
                                Dispensado
                              </span>
                            ) : item.statusKey === 'validado' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded bg-[#E8F5ED] text-[#004D28] border border-[#C3E3CF]">
                                <CheckCircle2 className="w-3 h-3" />
                                Validado
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded bg-amber-50 text-amber-800 border border-amber-200">
                                Aguardando validação
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-2">
                              {!item.waiver?.waived && item.session && item.stage1Count > 0 ? (
                                <button
                                  type="button"
                                  disabled={isPublicMode && !identifiedValidator}
                                  onClick={() => void handleOpenSectorStage2(item.sector.id, item.session)}
                                  title={
                                    isPublicMode && !identifiedValidator
                                      ? 'Valide sua matrícula acima para abrir a validação'
                                      : 'Abrir validação da 2ª etapa'
                                  }
                                  className="inline-flex items-center gap-1 px-3 py-1.5 text-[11px] font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                                >
                                  <UserCheck className="w-3.5 h-3.5" />
                                  Validar Setor
                                </button>
                              ) : !item.waiver?.waived ? (
                                <span className="text-[11px] text-slate-400">Sem itens na 1ª etapa</span>
                              ) : null}

                              {canWrite && !isPublicMode && (
                                item.waiver?.waived ? (
                                  <button
                                    type="button"
                                    onClick={() => void handleReactivateStage2(item.sector)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] cursor-pointer"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    Reativar 2ª Etapa
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setWaiverModalSector(item.sector);
                                      setWaiverMotivo('');
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                                  >
                                    <Ban className="w-3 h-3" />
                                    Dispensar
                                  </button>
                                )
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Waiver Modal */}
      {waiverModalSector && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Dispensar 2ª Etapa no Setor</h3>
                <p className="text-[11px] text-slate-500">
                  {waiverModalSector.codigo} — {waiverModalSector.nome}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWaiverModalSector(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveWaiver} className="p-5 space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Confirma a dispensa da validação em 2ª etapa para este setor? A justificativa ficará registrada no histórico e nos relatórios.
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Justificativa / Motivo da Dispensa *
                </label>
                <textarea
                  required
                  rows={3}
                  maxLength={300}
                  value={waiverMotivo}
                  onChange={(e) => setWaiverMotivo(e.target.value)}
                  placeholder="Ex: Setor com quadro reduzido ou auditoria realizada em equipe completa na 1ª etapa..."
                  className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setWaiverModalSector(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingWaiver}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] disabled:opacity-50 cursor-pointer"
                >
                  {savingWaiver ? 'Salvando...' : 'Confirmar Dispensa'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );

  if (isPublicMode) {
    return (
      <div className="min-h-screen bg-[#F4F9F6]">
        <header className="bg-white border-b border-[#DCECE2] px-4 sm:px-6 h-14 flex items-center justify-between gap-3 sticky top-0 z-20">
          <div className="min-w-0">
            <p className="text-xs font-bold text-[#004222] truncate">
              {workspaceName} · Validação 2ª Etapa
            </p>
            {activeCommission && (
              <p className="text-[11px] text-slate-500 truncate">{activeCommission.nome}</p>
            )}
          </div>
          {onSignInRequest && (
            <button
              type="button"
              onClick={onSignInRequest}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] cursor-pointer shrink-0"
            >
              <LogIn className="w-3.5 h-3.5" />
              Entrar no Sistema
            </button>
          )}
        </header>
        <main className="max-w-6xl mx-auto p-4 sm:p-6">{content}</main>
      </div>
    );
  }

  return content;
};
