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
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api, type OpenCommissionSectorResponse } from '../lib/api';
import {
  ActivityReport,
  Asset,
  AssetLocationBucket,
  AssetTransfer,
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
  onAssetTransferred?: (transfer: AssetTransfer, updatedAsset: Asset) => void;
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

function normalizeMatriculaKey(raw?: string): string {
  return (raw || '').trim().toLowerCase();
}

function normalizeMatriculaAlnum(raw?: string): string {
  return (raw || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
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
  onAssetTransferred,
  onReportCreated,
}) => {
  const isPublicMode = Boolean(publicToken);
  const storageMatKey = `inv_portal_mat_${commission.id}`;
  const storageTeamKey = `inv_portal_team_${commission.id}`;

  // Apenas servidores integrantes da comissão atual
  const commissionMemberServidores = useMemo(() => {
    const memberIds = new Set<string>(commission.membrosIds || []);
    if (commission.presidenteId) memberIds.add(commission.presidenteId);

    const memberNamesNorm = new Set<string>();
    if (commission.presidenteNome) {
      memberNamesNorm.add(normalizeServidorNome(commission.presidenteNome).toLowerCase());
    }
    (commission.membrosNomes || []).forEach((n) => {
      const clean = normalizeServidorNome(n).toLowerCase();
      if (clean) memberNamesNorm.add(clean);
    });

    return servidores.filter((s) => {
      if (memberIds.has(s.id)) return true;
      const srvNameNorm = normalizeServidorNome(s.nome).toLowerCase();
      return Boolean(srvNameNorm && memberNamesNorm.has(srvNameNorm));
    });
  }, [
    commission.presidenteId,
    commission.membrosIds,
    commission.presidenteNome,
    commission.membrosNomes,
    servidores,
  ]);

  const findInListByMatricula = (list: Servidor[], raw: string): Servidor | null => {
    const key = normalizeMatriculaKey(raw);
    if (!key) return null;
    const exact = list.find((s) => normalizeMatriculaKey(s.matricula) === key);
    if (exact) return exact;
    const alnum = normalizeMatriculaAlnum(raw);
    if (!alnum) return null;
    return list.find((s) => normalizeMatriculaAlnum(s.matricula) === alnum) || null;
  };

  const [responsavelMatricula, setResponsavelMatricula] = useState<string>(() => {
    try {
      const saved = window.sessionStorage.getItem(storageMatKey) || '';
      if (saved.trim()) return saved.trim();
    } catch {
      // ignore storage failure
    }
    if (defaultUserName) {
      const normDefault = normalizeServidorNome(defaultUserName).toLowerCase();
      const matched = commissionMemberServidores.find(
        (s) => normalizeServidorNome(s.nome).toLowerCase() === normDefault,
      );
      if (matched?.matricula) return matched.matricula;
    }
    return '';
  });

  useEffect(() => {
    if (!responsavelMatricula.trim() && defaultUserName && commissionMemberServidores.length > 0) {
      const normDefault = normalizeServidorNome(defaultUserName).toLowerCase();
      const matched = commissionMemberServidores.find(
        (s) => normalizeServidorNome(s.nome).toLowerCase() === normDefault,
      );
      if (matched?.matricula) setResponsavelMatricula(matched.matricula);
    }
  }, [responsavelMatricula, defaultUserName, commissionMemberServidores]);

  useEffect(() => {
    try {
      if (responsavelMatricula.trim()) {
        window.sessionStorage.setItem(storageMatKey, responsavelMatricula.trim());
      } else {
        window.sessionStorage.removeItem(storageMatKey);
      }
    } catch {
      // ignore storage failure
    }
  }, [responsavelMatricula, storageMatKey]);

  const matchedResponsavel = useMemo(
    () => findInListByMatricula(commissionMemberServidores, responsavelMatricula),
    [commissionMemberServidores, responsavelMatricula],
  );

  const nonCommissionRespMatch = useMemo(() => {
    if (matchedResponsavel || !responsavelMatricula.trim()) return null;
    return findInListByMatricula(servidores, responsavelMatricula);
  }, [matchedResponsavel, responsavelMatricula, servidores]);

  const selectedMember = matchedResponsavel ? normalizeServidorNome(matchedResponsavel.nome) : '';

  // Equipe Adicional (apenas por matrícula e obrigatoriamente integrante da comissão)
  const [additionalMatriculas, setAdditionalMatriculas] = useState<string[]>(() => {
    try {
      const raw = window.sessionStorage.getItem(storageTeamKey);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed)
        ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      if (additionalMatriculas.length > 0) {
        window.sessionStorage.setItem(storageTeamKey, JSON.stringify(additionalMatriculas));
      } else {
        window.sessionStorage.removeItem(storageTeamKey);
      }
    } catch {
      // ignore
    }
  }, [additionalMatriculas, storageTeamKey]);

  const additionalMembers = useMemo(() => {
    const respId = matchedResponsavel?.id;
    const seenIds = new Set<string>();
    const list: Servidor[] = [];
    for (const mat of additionalMatriculas) {
      const srv = findInListByMatricula(commissionMemberServidores, mat);
      if (!srv) continue;
      if (respId && srv.id === respId) continue;
      if (seenIds.has(srv.id)) continue;
      seenIds.add(srv.id);
      list.push(srv);
    }
    return list;
  }, [additionalMatriculas, commissionMemberServidores, matchedResponsavel?.id]);

  const [teamMatriculaInput, setTeamMatriculaInput] = useState('');
  const [teamMatriculaError, setTeamMatriculaError] = useState<string | null>(null);

  const handleAddTeamMemberByMatricula = () => {
    setTeamMatriculaError(null);
    const raw = teamMatriculaInput.trim();
    if (!raw) {
      setTeamMatriculaError('Informe a matrícula do integrante da comissão para incluir.');
      return;
    }

    const matchedInComm = findInListByMatricula(commissionMemberServidores, raw);
    if (!matchedInComm) {
      const inOtherServidores = findInListByMatricula(servidores, raw);
      if (inOtherServidores) {
        setTeamMatriculaError(
          `Matrícula "${raw}" (${normalizeServidorNome(inOtherServidores.nome)}) não integra esta comissão. Apenas membros da comissão podem ser adicionados.`,
        );
      } else {
        setTeamMatriculaError(
          `Matrícula "${raw}" não localizada entre os integrantes desta comissão.`,
        );
      }
      return;
    }

    if (matchedResponsavel && matchedInComm.id === matchedResponsavel.id) {
      setTeamMatriculaError('Este servidor já está identificado como responsável principal.');
      return;
    }

    if (additionalMembers.some((s) => s.id === matchedInComm.id)) {
      setTeamMatriculaError('Este integrante já foi incluído na equipe adicional.');
      return;
    }

    setAdditionalMatriculas((prev) => [...prev, matchedInComm.matricula]);
    setTeamMatriculaInput('');
  };

  const handleRemoveTeamMember = (srv: Servidor) => {
    const targetId = srv.id;
    setAdditionalMatriculas((prev) =>
      prev.filter((m) => findInListByMatricula(commissionMemberServidores, m)?.id !== targetId),
    );
  };

  const [localSectors, setLocalSectors] = useState<Sector[]>(sectors);
  const [localSessions, setLocalSessions] = useState<AuditSession[]>(auditSessions);
  const [localChecksMap, setLocalChecksMap] = useState<Record<string, AuditCheck[]>>(checksBySession);
  const [localBuckets, setLocalBuckets] = useState<AssetLocationBucket[]>(assetLocationBuckets);

  useEffect(() => {
    setLocalSectors(sectors);
  }, [sectors]);

  useEffect(() => {
    setLocalSessions(auditSessions);
  }, [auditSessions]);

  useEffect(() => {
    setLocalChecksMap(checksBySession);
  }, [checksBySession]);

  useEffect(() => {
    setLocalBuckets(assetLocationBuckets);
  }, [assetLocationBuckets]);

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
        const totalBens = localBuckets.reduce((sum, b) => {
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
        if (totalBens > 0 && validConcluded >= totalBens) {
          status = 'auditado';
        } else if (resolved > 0) {
          status = 'em_andamento';
        }

        const percent =
          totalBens > 0 ? Math.min(100, Math.round((validConcluded / totalBens) * 100)) : 0;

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
  }, [localSectors, localBuckets, localSessions, localChecksMap, commission.id]);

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
    if (!matchedResponsavel || !selectedMember) {
      setMemberAlert(
        'Informe uma matrícula válida de integrante desta comissão antes de selecionar um setor.',
      );
      memberSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    setMemberAlert(null);
    setOpenError(null);
    setOpeningSectorId(sec.id);

    const extraNames = additionalMembers.map((s) => normalizeServidorNome(s.nome));

    try {
      const result = publicToken
        ? await api.publicOpenCommissionSectorAudit({
            workspaceId,
            commissionId: commission.id,
            sectorId: sec.id,
            token: publicToken,
            responsavelNome: selectedMember,
            integrantesNomes: extraNames,
          })
        : await api.openCommissionSectorAudit(
            workspaceId,
            commission.id,
            sec.id,
            selectedMember,
            extraNames,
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
        initialTransfers={openedAudit.transfers}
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
        onAssetTransferred={(tr, updatedAsset) => {
          setOpenedAudit((prev) => {
            if (!prev) return prev;
            const existingAssets = prev.assets.some((a) => a.id === updatedAsset.id)
              ? prev.assets.map((a) => (a.id === updatedAsset.id ? updatedAsset : a))
              : [updatedAsset, ...prev.assets];
            const existingTransfers = prev.transfers || [];
            return {
              ...prev,
              assets: existingAssets,
              transfers: [tr, ...existingTransfers.filter((item) => item.id !== tr.id)],
            };
          });
          setLocalBuckets((prev) => {
            const next = prev.map((b) => ({ ...b }));
            const origIdx = next.findIndex((b) => {
              const idMatch = Boolean(tr.setorOrigemId && b.setorId === tr.setorOrigemId);
              const nameMatch = b.setor.trim().toLowerCase() === tr.setorOrigemNome.trim().toLowerCase();
              return (idMatch || nameMatch) && b.count > 0;
            });
            if (origIdx >= 0) {
              next[origIdx].count = Math.max(0, next[origIdx].count - 1);
            }
            const destIdx = next.findIndex((b) => {
              const idMatch = Boolean(tr.setorDestinoId && b.setorId === tr.setorDestinoId);
              const nameMatch = b.setor.trim().toLowerCase() === tr.setorDestinoNome.trim().toLowerCase();
              return idMatch || nameMatch;
            });
            if (destIdx >= 0) {
              next[destIdx].count += 1;
            } else {
              next.push({
                setorId: tr.setorDestinoId || '',
                setor: tr.setorDestinoNome,
                localizacaoFisica: tr.localDestino,
                count: 1,
              });
            }
            return next;
          });
          onAssetTransferred?.(tr, updatedAsset);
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
              <span className="text-[11px] text-slate-500">Concluídos</span>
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

        {/* Step 1: Identificação por Matrícula + Equipe Adicional (somente comissão) */}
        <section
          ref={memberSectionRef}
          className={`bg-white border rounded-xl p-4 sm:p-5 space-y-4 transition-colors ${
            memberAlert ? 'border-red-400 ring-2 ring-red-100' : 'border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-[#006E3A]" />
              <h2 className="text-sm font-bold text-[#004222]">
                1. Identifique-se na Comissão (por Matrícula)
              </h2>
            </div>
            {matchedResponsavel && (
              <span className="text-xs font-semibold text-[#006E3A]">
                Mat. {matchedResponsavel.matricula}
              </span>
            )}
          </div>

          <p className="text-xs text-slate-600">
            Digite exclusivamente sua <strong>matrícula funcional</strong> para se identificar como responsável pela conferência. Apenas integrantes vinculados a esta comissão são autorizados.
          </p>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              Matrícula do Integrante Responsável *
            </label>
            <input
              type="text"
              value={responsavelMatricula}
              onChange={(e) => {
                setResponsavelMatricula(e.target.value);
                setMemberAlert(null);
              }}
              placeholder="Digite sua matrícula (ex: 123456-7)..."
              className="w-full sm:max-w-md min-h-[42px] px-3 py-2 text-sm font-mono-tabular border border-[#C3E3CF] rounded-lg bg-[#F4F9F6] focus:bg-white focus:outline-none focus:border-[#006E3A]"
            />

            {matchedResponsavel ? (
              <div className="flex items-center gap-2 p-2.5 rounded-lg bg-[#E8F5ED] border border-[#C3E3CF] text-xs text-[#004222]">
                <CheckCircle2 className="w-4 h-4 text-[#006E3A] shrink-0" />
                <span>
                  Responsável identificado: <strong>{selectedMember}</strong>{' '}
                  <span className="font-mono-tabular text-slate-600">
                    (Mat. {matchedResponsavel.matricula})
                  </span>
                  {matchedResponsavel.unidade ? ` · ${matchedResponsavel.unidade}` : ''}
                </span>
              </div>
            ) : responsavelMatricula.trim() ? (
              <div className="flex items-center gap-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>
                  {nonCommissionRespMatch
                    ? `A matrícula "${responsavelMatricula.trim()}" (${normalizeServidorNome(nonCommissionRespMatch.nome)}) não pertence aos integrantes desta comissão.`
                    : `Matrícula "${responsavelMatricula.trim()}" não localizada entre os integrantes desta comissão.`}
                </span>
              </div>
            ) : null}
          </div>

          {/* Equipe Adicional na tela inicial, antes do setor, apenas por matrícula */}
          <div className="pt-3 border-t border-slate-100 space-y-2.5">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#006E3A]" />
              <h3 className="text-xs font-bold text-slate-800">
                Equipe Adicional da Conferência (opcional — somente integrantes da comissão, por matrícula)
              </h3>
            </div>
            <p className="text-[11px] text-slate-500">
              Caso outros membros da comissão participem da conferência com você, informe a matrícula deles abaixo antes de selecionar o setor.
            </p>

            <div className="flex flex-col sm:flex-row gap-2 sm:max-w-lg">
              <input
                type="text"
                value={teamMatriculaInput}
                onChange={(e) => {
                  setTeamMatriculaInput(e.target.value);
                  setTeamMatriculaError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddTeamMemberByMatricula();
                  }
                }}
                placeholder="Matrícula do outro membro da comissão..."
                className="flex-1 min-h-[38px] px-3 py-1.5 text-xs font-mono-tabular border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
              />
              <button
                type="button"
                onClick={handleAddTeamMemberByMatricula}
                className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] whitespace-nowrap cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Incluir por Matrícula
              </button>
            </div>

            {teamMatriculaError && (
              <div className="flex items-start gap-2 p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="flex-1">{teamMatriculaError}</span>
                <button
                  type="button"
                  onClick={() => setTeamMatriculaError(null)}
                  className="text-red-500 hover:text-red-800 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {additionalMembers.length > 0 && (
              <div className="flex flex-wrap gap-2 pt-1">
                {additionalMembers.map((srv) => (
                  <span
                    key={srv.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium bg-[#E8F5ED] text-[#004D28] border border-[#C3E3CF] rounded-lg"
                  >
                    <span className="font-mono-tabular font-semibold">Mat. {srv.matricula}</span>
                    <span>— {normalizeServidorNome(srv.nome)}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveTeamMember(srv)}
                      className="text-[#004D28]/70 hover:text-red-700 cursor-pointer"
                      title="Remover integrante"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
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
                <option value="auditado">Concluído ({summaryCounts.auditados})</option>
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
                    ? 'Concluído'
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
                          {item.conferidos + item.conferidosManual + item.naoLocalizados}/{item.totalBens} bens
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
