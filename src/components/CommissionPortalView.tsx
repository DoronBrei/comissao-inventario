import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  Loader2,
  LogIn,
  Package,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import { api, type OpenCommissionSectorResponse } from '../lib/api';
import {
  ActivityReport,
  AssetLocationBucket,
  AuditCheck,
  AuditSession,
  Commission,
  formatDateBR,
  normalizeServidorNome,
  Sector,
  Servidor,
} from '../types';
import { FieldAuditView } from './FieldAuditView';

interface CommissionPortalViewProps {
  workspaceId: string;
  workspaceName?: string;
  commission: Commission;
  sectors: Sector[];
  servidores: Servidor[];
  assetLocationBuckets: AssetLocationBucket[];
  auditSessions: AuditSession[];
  checksBySession: Record<string, AuditCheck[]>;
  publicToken?: string;
  canWrite?: boolean;
  defaultUserName?: string;
  onSignInRequest?: () => void;
  onBackToDesktop?: () => void;
  onSectorUpdated?: (updated: Sector) => void;
  onAuditSessionCreated?: (created: AuditSession) => void;
  onAuditSessionUpdated?: (updated: AuditSession) => void;
  onCheckSaved?: (sessionId: string, check: AuditCheck) => void;
  onCheckDeleted?: (sessionId: string, assetId: string) => void;
  onReportCreated?: (created: ActivityReport) => void;
}

type SectorStatusFilter = 'todos' | 'nao_auditado' | 'em_andamento' | 'auditado';
type SectorAuditStatus = 'nao_auditado' | 'em_andamento' | 'auditado';

interface SectorCardStats {
  sector: Sector;
  totalBens: number;
  conferidos: number;
  conferidosManual: number;
  naoLocalizados: number;
  divergencias: number;
  pendentes: number;
  percent: number;
  status: SectorAuditStatus;
  activeSession: AuditSession | null;
}

export const CommissionPortalView: React.FC<CommissionPortalViewProps> = ({
  workspaceId,
  workspaceName,
  commission,
  sectors,
  servidores,
  assetLocationBuckets,
  auditSessions,
  checksBySession,
  publicToken,
  canWrite = true,
  defaultUserName = '',
  onSignInRequest,
  onBackToDesktop,
  onSectorUpdated,
  onAuditSessionCreated,
  onAuditSessionUpdated,
  onCheckSaved,
  onCheckDeleted,
  onReportCreated,
}) => {
  const isPublicMode = Boolean(publicToken);
  const storageKey = `inv_portal_member_${commission.id}`;

  const memberOptions = useMemo(() => {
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
    add(commission.presidenteNome);
    (commission.membrosNomes || []).forEach(add);
    if (list.length === 0) {
      servidores.forEach((s) => add(s.nome));
    }
    return list;
  }, [commission.presidenteNome, commission.membrosNomes, servidores]);

  const [selectedMember, setSelectedMember] = useState<string>(() => {
    try {
      const saved = window.sessionStorage.getItem(storageKey) || '';
      if (saved.trim()) return normalizeServidorNome(saved);
    } catch {
      // ignore storage failure
    }
    if (defaultUserName) {
      const normDefault = normalizeServidorNome(defaultUserName).toLowerCase();
      const matched = memberOptions.find((m) => m.toLowerCase() === normDefault);
      if (matched) return matched;
    }
    return '';
  });

  useEffect(() => {
    if (!selectedMember && defaultUserName && memberOptions.length > 0) {
      const normDefault = normalizeServidorNome(defaultUserName).toLowerCase();
      const matched = memberOptions.find((m) => m.toLowerCase() === normDefault);
      if (matched) setSelectedMember(matched);
    }
  }, [selectedMember, defaultUserName, memberOptions]);

  useEffect(() => {
    try {
      if (selectedMember.trim()) {
        window.sessionStorage.setItem(storageKey, selectedMember);
      } else {
        window.sessionStorage.removeItem(storageKey);
      }
    } catch {
      // ignore storage failure
    }
  }, [selectedMember, storageKey]);

  const [localSectors, setLocalSectors] = useState<Sector[]>(sectors);
  const [localSessions, setLocalSessions] = useState<AuditSession[]>(auditSessions);
  const [localChecksMap, setLocalChecksMap] = useState<Record<string, AuditCheck[]>>(checksBySession);

  useEffect(() => {
    setLocalSectors(sectors);
  }, [sectors]);

  useEffect(() => {
    setLocalSessions(auditSessions);
  }, [auditSessions]);

  useEffect(() => {
    setLocalChecksMap(checksBySession);
  }, [checksBySession]);

  const [sectorSearch, setSectorSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<SectorStatusFilter>('todos');
  const [memberAlert, setMemberAlert] = useState<string | null>(null);
  const [openingSectorId, setOpeningSectorId] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const [openedAudit, setOpenedAudit] = useState<OpenCommissionSectorResponse | null>(null);

  const memberSectionRef = useRef<HTMLDivElement>(null);

  const sectorCards = useMemo<SectorCardStats[]>(() => {
    return localSectors
      .map((sec) => {
        const secNorm = sec.nome.trim().toLowerCase();
        const totalBens = assetLocationBuckets.reduce((sum, b) => {
          const matchById = Boolean(b.setorId && b.setorId === sec.id);
          const matchByName = b.setor.trim().toLowerCase() === secNorm;
          return matchById || matchByName ? sum + b.count : sum;
        }, 0);

        const matchingSessions = localSessions.filter(
          (s) =>
            s.commissionId === commission.id &&
            ((s.setorId && s.setorId === sec.id) || s.setorNome.trim().toLowerCase() === secNorm),
        );
        const preferredSession =
          matchingSessions.find((s) => s.status === 'ativa') || matchingSessions[0] || null;

        const checks = preferredSession ? localChecksMap[preferredSession.id] || [] : [];
        let conferidos = 0;
        let conferidosManual = 0;
        let naoLocalizados = 0;
        let divergencias = 0;

        checks.forEach((c) => {
          if (c.resultado === 'conferido') conferidos += 1;
          else if (c.resultado === 'conferido_manual') conferidosManual += 1;
          else if (c.resultado === 'nao_localizado') naoLocalizados += 1;
          else if (c.resultado === 'divergencia') divergencias += 1;
        });

        const validConcluded = conferidos + conferidosManual + naoLocalizados;
        const resolved = validConcluded + divergencias;
        const pendentes = Math.max(0, totalBens - resolved);

        let status: SectorAuditStatus = 'nao_auditado';
        if (totalBens > 0 && pendentes === 0 && divergencias === 0) {
          status = 'auditado';
        } else if (resolved > 0) {
          status = 'em_andamento';
        }

        const percent = totalBens > 0 ? Math.min(100, Math.round((resolved / totalBens) * 100)) : 0;

        return {
          sector: sec,
          totalBens,
          conferidos,
          conferidosManual,
          naoLocalizados,
          divergencias,
          pendentes,
          percent,
          status,
          activeSession: preferredSession,
        };
      })
      .sort((a, b) => a.sector.nome.localeCompare(b.sector.nome, 'pt-BR'));
  }, [localSectors, assetLocationBuckets, localSessions, localChecksMap, commission.id]);

  const summaryCounts = useMemo(() => {
    let auditados = 0;
    let emAndamento = 0;
    let naoAuditados = 0;
    sectorCards.forEach((s) => {
      if (s.status === 'auditado') auditados += 1;
      else if (s.status === 'em_andamento') emAndamento += 1;
      else naoAuditados += 1;
    });
    return {
      total: sectorCards.length,
      auditados,
      emAndamento,
      naoAuditados,
    };
  }, [sectorCards]);

  const filteredSectors = useMemo(() => {
    const q = sectorSearch.trim().toLowerCase();
    return sectorCards.filter((item) => {
      if (statusFilter !== 'todos' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.sector.nome.toLowerCase().includes(q) ||
        item.sector.codigo.toLowerCase().includes(q)
      );
    });
  }, [sectorCards, sectorSearch, statusFilter]);

  const handleOpenSector = async (sec: Sector) => {
    if (!selectedMember.trim()) {
      setMemberAlert(
        'Identifique primeiro qual integrante da comissão está realizando a conferência antes de selecionar um setor.',
      );
      memberSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    setMemberAlert(null);
    setOpenError(null);
    setOpeningSectorId(sec.id);

    try {
      const result = publicToken
        ? await api.publicOpenCommissionSectorAudit({
            workspaceId,
            commissionId: commission.id,
            sectorId: sec.id,
            token: publicToken,
            responsavelNome: selectedMember.trim(),
          })
        : await api.openCommissionSectorAudit(
            workspaceId,
            commission.id,
            sec.id,
            selectedMember.trim(),
          );

      setLocalSessions((prev) => {
        const exists = prev.some((s) => s.id === result.session.id);
        return exists
          ? prev.map((s) => (s.id === result.session.id ? result.session : s))
          : [result.session, ...prev];
      });
      setLocalChecksMap((prev) => ({
        ...prev,
        [result.session.id]: result.checks,
      }));
      if (
        !auditSessions.some((s) => s.id === result.session.id) &&
        onAuditSessionCreated
      ) {
        onAuditSessionCreated(result.session);
      }
      setOpenedAudit(result);
    } catch (err) {
      setOpenError(
        err instanceof Error ? err.message : 'Erro ao abrir auditoria do setor.',
      );
    } finally {
      setOpeningSectorId(null);
    }
  };

  if (openedAudit) {
    return (
      <FieldAuditView
        workspaceId={workspaceId}
        workspaceName={workspaceName}
        defaultUserName={selectedMember || defaultUserName || 'Membro da Comissão'}
        mode="audit"
        auditSession={openedAudit.session}
        sector={openedAudit.sector}
        sectors={localSectors}
        commissions={[commission]}
        servidores={servidores}
        canWrite={isPublicMode || canWrite}
        publicToken={publicToken}
        initialAssets={openedAudit.assets}
        initialChecks={openedAudit.checks}
        initialUntaggedAssets={openedAudit.untaggedAssets}
        onSignInRequest={onSignInRequest}
        onBackToPortal={() => setOpenedAudit(null)}
        onBackToDesktop={() => setOpenedAudit(null)}
        onSectorUpdated={(updated) => {
          setLocalSectors((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
          onSectorUpdated?.(updated);
        }}
        onAuditSessionUpdated={(updated) => {
          setLocalSessions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
          onAuditSessionUpdated?.(updated);
        }}
        onCheckSaved={(sessionId, chk) => {
          setLocalChecksMap((prev) => {
            const existing = prev[sessionId] || [];
            const filtered = existing.filter((c) => c.id !== chk.id && c.assetId !== chk.assetId);
            return { ...prev, [sessionId]: [chk, ...filtered] };
          });
          onCheckSaved?.(sessionId, chk);
        }}
        onCheckDeleted={(sessionId, assetId) => {
          setLocalChecksMap((prev) => {
            const existing = prev[sessionId] || [];
            return { ...prev, [sessionId]: existing.filter((c) => c.assetId !== assetId) };
          });
          onCheckDeleted?.(sessionId, assetId);
        }}
        onReportCreated={onReportCreated}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F4F9F6] pb-16">
      <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-[#C3E3CF] px-3 sm:px-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          {!isPublicMode && onBackToDesktop && (
            <button
              type="button"
              onClick={onBackToDesktop}
              className="min-h-[38px] px-2.5 inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Voltar ao Painel</span>
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-sm font-bold text-[#004222] truncate">{commission.nome}</h1>
            <p className="text-[11px] text-slate-500 truncate">
              {workspaceName ? `${workspaceName} · ` : ''}
              Portal Único da Comissão
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isPublicMode && onSignInRequest && (
            <button
              type="button"
              onClick={onSignInRequest}
              className="min-h-[36px] px-3 inline-flex items-center gap-1.5 rounded-lg text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] hover:bg-[#D8EFE1] cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              Entrar
            </button>
          )}
        </div>
      </header>

      <main className="max-w-5xl mx-auto p-4 sm:p-6 space-y-5">
        {/* Commission Info Banner */}
        <section className="bg-white border border-[#C3E3CF] rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
              {commission.portaria && (
                <span className="font-mono-tabular font-semibold text-[#004222]">
                  {commission.portaria}
                </span>
              )}
              {(commission.dataInicio || commission.dataFim) && (
                <span className="inline-flex items-center gap-1 font-mono-tabular">
                  <Calendar className="w-3.5 h-3.5 text-[#006E3A]" />
                  {commission.dataInicio ? formatDateBR(commission.dataInicio) : '—'} –{' '}
                  {commission.dataFim ? formatDateBR(commission.dataFim) : 'Em aberto'}
                </span>
              )}
              <span>
                Presidente: <strong className="text-slate-900">{commission.presidenteNome}</strong>
              </span>
            </div>
            {commission.objetivo && (
              <p className="text-xs text-slate-600 leading-relaxed">{commission.objetivo}</p>
            )}
          </div>

          <div className="flex items-center gap-4 shrink-0 text-xs border-t sm:border-t-0 pt-3 sm:pt-0 border-slate-100">
            <div className="text-center">
              <span className="block font-mono-tabular text-lg font-bold text-[#006E3A]">
                {summaryCounts.auditados}
              </span>
              <span className="text-[11px] text-slate-500">Auditados</span>
            </div>
            <div className="text-center">
              <span className="block font-mono-tabular text-lg font-bold text-amber-700">
                {summaryCounts.emAndamento}
              </span>
              <span className="text-[11px] text-slate-500">Em andamento</span>
            </div>
            <div className="text-center">
              <span className="block font-mono-tabular text-lg font-bold text-slate-700">
                {summaryCounts.naoAuditados}
              </span>
              <span className="text-[11px] text-slate-500">Não auditados</span>
            </div>
          </div>
        </section>

        {/* Step 1: Identificação do Integrante */}
        <section
          ref={memberSectionRef}
          className={`bg-white border rounded-xl p-4 sm:p-5 space-y-3 transition-colors ${
            memberAlert ? 'border-red-400 ring-2 ring-red-100' : 'border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-[#006E3A]" />
              <h2 className="text-sm font-bold text-[#004222]">
                1. Identifique-se na Comissão
              </h2>
            </div>
            {selectedMember && (
              <span className="text-xs font-semibold text-[#006E3A]">
                Selecionado: {selectedMember}
              </span>
            )}
          </div>

          <p className="text-xs text-slate-600">
            Selecione seu nome entre os integrantes da comissão para registrar sua autoria nas conferências e no relatório final.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <select
              value={selectedMember}
              onChange={(e) => {
                setSelectedMember(e.target.value);
                setMemberAlert(null);
              }}
              className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#C3E3CF] rounded-lg bg-[#F4F9F6] focus:bg-white focus:outline-none focus:border-[#006E3A]"
            >
              <option value="">Selecione o integrante da comissão...</option>
              {memberOptions.map((nome) => (
                <option key={nome} value={nome}>
                  {nome}
                  {normalizeServidorNome(commission.presidenteNome).toLowerCase() ===
                  nome.toLowerCase()
                    ? ' (Presidente)'
                    : ''}
                </option>
              ))}
            </select>

            <input
              type="text"
              value={selectedMember}
              onChange={(e) => {
                setSelectedMember(e.target.value);
                setMemberAlert(null);
              }}
              onBlur={() => setSelectedMember((p) => normalizeServidorNome(p))}
              placeholder="Ou digite seu nome caso não esteja listado..."
              className="w-full min-h-[42px] px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
            />
          </div>

          {memberAlert && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="flex-1 font-medium">{memberAlert}</span>
              <button
                type="button"
                onClick={() => setMemberAlert(null)}
                className="text-red-500 hover:text-red-800 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </section>

        {/* Step 2: Selecionar Setor para Auditar (APENAS SETORES) */}
        <section className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[#004222] flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[#006E3A]" />
                  2. Escolha o Setor para Auditar ({summaryCounts.total})
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Apenas os setores principais são exibidos aqui. Ao abrir um setor, você escolherá ou criará a sublocalização (sala) antes de iniciar a conferência.
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={sectorSearch}
                  onChange={(e) => setSectorSearch(e.target.value)}
                  placeholder="Filtrar setor por nome ou código..."
                  className="w-full min-h-[40px] pl-9 pr-8 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                />
                {sectorSearch && (
                  <button
                    type="button"
                    onClick={() => setSectorSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as SectorStatusFilter)}
                className="min-h-[40px] px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#006E3A]"
              >
                <option value="todos">Todos os setores ({summaryCounts.total})</option>
                <option value="nao_auditado">Não auditado ({summaryCounts.naoAuditados})</option>
                <option value="em_andamento">Em andamento ({summaryCounts.emAndamento})</option>
                <option value="auditado">Auditado ({summaryCounts.auditados})</option>
              </select>
            </div>

            {openError && (
              <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="flex-1">{openError}</span>
                <button
                  type="button"
                  onClick={() => setOpenError(null)}
                  className="text-red-500 hover:text-red-800 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {filteredSectors.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-1">
              <Building2 className="w-7 h-7 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-800">Nenhum setor encontrado</p>
              <p className="text-xs text-slate-500">
                Ajuste a busca ou cadastre setores na base patrimonial.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredSectors.map((item) => {
                const isOpening = openingSectorId === item.sector.id;
                const statusColor =
                  item.status === 'auditado'
                    ? 'text-[#006E3A]'
                    : item.status === 'em_andamento'
                      ? 'text-amber-700'
                      : 'text-slate-500';
                const statusText =
                  item.status === 'auditado'
                    ? 'Auditado'
                    : item.status === 'em_andamento'
                      ? 'Em andamento'
                      : 'Não auditado';

                return (
                  <button
                    key={item.sector.id}
                    type="button"
                    disabled={openingSectorId !== null}
                    onClick={() => void handleOpenSector(item.sector)}
                    className="text-left bg-white border border-slate-200 hover:border-[#006E3A] rounded-xl p-4 space-y-3 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-[11px] font-mono-tabular text-slate-500">
                          <span>{item.sector.codigo}</span>
                          <span>·</span>
                          <span className={`font-sans font-semibold inline-flex items-center gap-1 ${statusColor}`}>
                            {item.status === 'auditado' ? (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            ) : (
                              <Clock className="w-3.5 h-3.5" />
                            )}
                            {statusText}
                          </span>
                        </div>
                        <h3 className="text-sm font-bold text-[#004222] mt-0.5 truncate">
                          {item.sector.nome}
                        </h3>
                      </div>

                      <span className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-[#006E3A]">
                        {isOpening ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            Abrindo...
                          </>
                        ) : item.status === 'nao_auditado' ? (
                          'Iniciar'
                        ) : (
                          'Continuar'
                        )}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full transition-all ${
                            item.status === 'auditado'
                              ? 'bg-[#006E3A]'
                              : item.status === 'em_andamento'
                                ? 'bg-amber-500'
                                : 'bg-slate-300'
                          }`}
                          style={{ width: `${item.percent}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-600 font-mono-tabular">
                        <span className="inline-flex items-center gap-1">
                          <Package className="w-3 h-3 text-slate-400" />
                          {item.conferidos + item.conferidosManual + item.naoLocalizados + item.divergencias}/
                          {item.totalBens} bens
                        </span>
                        <span>{item.percent}%</span>
                      </div>
                    </div>

                    {item.activeSession && (
                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                        <span className="truncate">
                          Resp.: <strong className="text-slate-700">{item.activeSession.responsavelEquipe}</strong>
                        </span>
                        <span className="inline-flex items-center gap-1 text-[#004D28] shrink-0">
                          <FileText className="w-3 h-3" />
                          Sessão ativa
                        </span>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
};
