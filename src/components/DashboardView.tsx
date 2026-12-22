import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Database,
  FileSpreadsheet,
  FileText,
  Link2,
  Package,
  Search,
  UserCheck,
  Users,
  UserX,
} from 'lucide-react';
import {
  ActivityReport,
  AssetLocationBucket,
  AuditCheck,
  AuditSession,
  Commission,
  normalizeServidorNome,
  Sector,
  Servidor,
} from '../types';

export type DashboardTargetTab =
  | 'patrimonio'
  | 'setores'
  | 'servidores'
  | 'comissoes'
  | 'relatorios_campo'
  | 'etapa2'
  | 'relatorios_comissao'
  | 'relatorios_pendencias';

interface DashboardViewProps {
  commissions: Commission[];
  sectors: Sector[];
  servidores: Servidor[];
  assetLocationBuckets: AssetLocationBucket[];
  auditSessions: AuditSession[];
  checksBySession: Record<string, AuditCheck[]>;
  activityReports: ActivityReport[];
  totalAssetsCount: number;
  seededDemo: boolean;
  seeding: boolean;
  onSeedDemo: () => void;
  onOpenImportExport: (tab: 'import' | 'export') => void;
  onNavigateToTab?: (tab: DashboardTargetTab) => void;
  onOpenCommissionPortal?: (commission: Commission) => void;
}

type SectorStatusKey = 'auditado' | 'em_andamento' | 'nao_auditado';
type SectorSortOrder = 'progresso_asc' | 'progresso_desc' | 'nome';

function normalizePersonKey(raw?: string | null): string {
  return (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  commissions,
  sectors,
  servidores,
  assetLocationBuckets,
  auditSessions,
  checksBySession,
  activityReports,
  totalAssetsCount,
  seededDemo,
  seeding,
  onSeedDemo,
  onOpenImportExport,
  onNavigateToTab,
  onOpenCommissionPortal,
}) => {
  const [selectedCommId, setSelectedCommId] = useState<string>(() => {
    const active = commissions.find((c) => c.status === 'ativa');
    return active?.id || commissions[0]?.id || 'todas';
  });

  const hasAutoSelectedRef = useRef(commissions.length > 0);

  useEffect(() => {
    if (!hasAutoSelectedRef.current && commissions.length > 0) {
      hasAutoSelectedRef.current = true;
      const active = commissions.find((c) => c.status === 'ativa');
      setSelectedCommId(active?.id || commissions[0]?.id || 'todas');
      return;
    }
    if (selectedCommId !== 'todas' && !commissions.some((c) => c.id === selectedCommId)) {
      const active = commissions.find((c) => c.status === 'ativa');
      setSelectedCommId(active?.id || commissions[0]?.id || 'todas');
    }
  }, [commissions, selectedCommId]);

  const [sectorFilter, setSectorFilter] = useState('');
  const [sectorSort, setSectorSort] = useState<SectorSortOrder>('progresso_asc');

  const selectedCommission = useMemo(
    () => (selectedCommId === 'todas' ? null : commissions.find((c) => c.id === selectedCommId) || null),
    [commissions, selectedCommId],
  );

  const scopedSessions = useMemo(() => {
    if (selectedCommId === 'todas') return auditSessions;
    return auditSessions.filter((s) => s.commissionId === selectedCommId);
  }, [auditSessions, selectedCommId]);

  const scopedReports = useMemo(() => {
    if (selectedCommId === 'todas') return activityReports;
    return activityReports.filter((r) => r.commissionId === selectedCommId);
  }, [activityReports, selectedCommId]);

  // 1. Sector-by-sector consolidation (strict status rule)
  const sectorProgressList = useMemo(() => {
    return sectors.map((sec) => {
      const secNorm = sec.nome.trim().toLowerCase();
      const totalBens = assetLocationBuckets.reduce((sum, b) => {
        const matchId = Boolean(b.setorId && b.setorId === sec.id);
        const matchName = b.setor.trim().toLowerCase() === secNorm;
        return matchId || matchName ? sum + b.count : sum;
      }, 0);

      const matchingSessions = scopedSessions.filter(
        (s) => (s.setorId && s.setorId === sec.id) || s.setorNome.trim().toLowerCase() === secNorm,
      );

      // Deduplicate by assetId keeping most recent check across matching sessions
      const latestCheckByAsset = new Map<string, AuditCheck>();
      matchingSessions.forEach((sess) => {
        const chks = checksBySession[sess.id] || [];
        chks.forEach((c) => {
          const key = c.assetId || c.id;
          if (!latestCheckByAsset.has(key)) {
            latestCheckByAsset.set(key, c);
          }
        });
      });

      let conferidos = 0;
      let conferidosManual = 0;
      let naoLocalizados = 0;
      let divergencias = 0;
      let validadosEtapa2 = 0;

      latestCheckByAsset.forEach((c) => {
        if (c.resultado === 'conferido') conferidos += 1;
        else if (c.resultado === 'conferido_manual') conferidosManual += 1;
        else if (c.resultado === 'nao_localizado') naoLocalizados += 1;
        else if (c.resultado === 'divergencia') divergencias += 1;
        if (c.resultado !== 'pendente' && c.validadoEtapa2) validadosEtapa2 += 1;
      });

      const finalizados = conferidos + conferidosManual + naoLocalizados;
      const resolved = finalizados + divergencias;
      const pendentes = Math.max(0, totalBens - finalizados);

      let status: SectorStatusKey = 'nao_auditado';
      if (totalBens > 0 && pendentes === 0) {
        status = 'auditado';
      } else if (resolved > 0) {
        status = 'em_andamento';
      }

      const percent = totalBens > 0 ? Math.min(100, Math.round((finalizados / totalBens) * 100)) : 0;

      return {
        sector: sec,
        totalBens,
        conferidos,
        conferidosManual,
        naoLocalizados,
        divergencias,
        pendentes,
        resolved,
        validadosEtapa2,
        percent,
        status,
      };
    });
  }, [sectors, assetLocationBuckets, scopedSessions, checksBySession]);

  // 2. Overall Evolution Totals
  const overallTotals = useMemo(() => {
    let totalBens = 0;
    let conferidos = 0;
    let conferidosManual = 0;
    let naoLocalizados = 0;
    let divergencias = 0;
    let pendentes = 0;
    let validadosEtapa2 = 0;
    let auditadosCount = 0;
    let emAndamentoCount = 0;
    let naoAuditadosCount = 0;

    sectorProgressList.forEach((item) => {
      totalBens += item.totalBens;
      conferidos += item.conferidos;
      conferidosManual += item.conferidosManual;
      naoLocalizados += item.naoLocalizados;
      divergencias += item.divergencias;
      pendentes += item.pendentes;
      validadosEtapa2 += item.validadosEtapa2;
      if (item.status === 'auditado') auditadosCount += 1;
      else if (item.status === 'em_andamento') emAndamentoCount += 1;
      else naoAuditadosCount += 1;
    });

    // Fallback when totalAssetsCount > sum of sector buckets (e.g. assets without sector)
    const effectiveTotal = Math.max(totalBens, totalAssetsCount);
    const finalizados = conferidos + conferidosManual + naoLocalizados;
    const resolved = finalizados + divergencias;
    const effectivePending = Math.max(0, effectiveTotal - finalizados);
    const overallPct =
      effectiveTotal > 0 ? Math.min(100, Math.round((finalizados / effectiveTotal) * 100)) : 0;

    return {
      totalBens: effectiveTotal,
      conferidos,
      conferidosManual,
      naoLocalizados,
      divergencias,
      pendentes: effectivePending,
      resolved,
      validadosEtapa2,
      overallPct,
      auditadosCount,
      emAndamentoCount,
      naoAuditadosCount,
    };
  }, [sectorProgressList, totalAssetsCount]);

  // 3. Visible Sector List (sorted & filtered)
  const visibleSectors = useMemo(() => {
    const q = sectorFilter.trim().toLowerCase();
    const list = sectorProgressList.filter((item) => {
      if (!q) return true;
      return (
        item.sector.nome.toLowerCase().includes(q) ||
        item.sector.codigo.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sectorSort === 'progresso_asc') {
        if (a.percent !== b.percent) return a.percent - b.percent;
        return b.totalBens - a.totalBens;
      }
      if (sectorSort === 'progresso_desc') {
        if (a.percent !== b.percent) return b.percent - a.percent;
        return b.totalBens - a.totalBens;
      }
      return a.sector.nome.localeCompare(b.sector.nome, 'pt-BR');
    });
  }, [sectorProgressList, sectorFilter, sectorSort]);

  // 4. Activity per Server & Inactive Servers
  const serverActivity = useMemo(() => {
    const servidorUnitByKey = new Map<string, string>();
    servidores.forEach((s) => {
      const key = normalizePersonKey(s.nome);
      if (key && s.unidade) servidorUnitByKey.set(key, s.unidade);
    });

    interface MemberStat {
      key: string;
      nome: string;
      papel: string;
      unidade: string;
      etapa1: number;
      etapa2: number;
      relatorios: number;
      total: number;
    }

    const statsMap = new Map<string, MemberStat>();
    const ensureMember = (rawName?: string, papel = 'Integrante') => {
      const clean = normalizeServidorNome(rawName || '');
      const key = normalizePersonKey(clean);
      if (!key) return null;
      const existing = statsMap.get(key);
      if (existing) {
        if (papel === 'Presidente') existing.papel = 'Presidente';
        return existing;
      }
      const created: MemberStat = {
        key,
        nome: clean,
        papel,
        unidade: servidorUnitByKey.get(key) || '',
        etapa1: 0,
        etapa2: 0,
        relatorios: 0,
        total: 0,
      };
      statsMap.set(key, created);
      return created;
    };

    const targetCommissions = selectedCommission ? [selectedCommission] : commissions;
    targetCommissions.forEach((c) => {
      ensureMember(c.presidenteNome, 'Presidente');
      (c.membrosNomes || []).forEach((m) => ensureMember(m, 'Integrante'));
    });

    // If no commissions exist yet, list registered servidores so manager sees roster
    if (statsMap.size === 0 && servidores.length > 0) {
      servidores.forEach((s) => ensureMember(s.nome, 'Servidor'));
    }

    scopedSessions.forEach((sess) => {
      const chks = checksBySession[sess.id] || [];
      chks.forEach((c) => {
        if (c.resultado && c.resultado !== 'pendente' && c.conferidoPor) {
          const entry = ensureMember(c.conferidoPor, 'Conferente');
          if (entry) {
            entry.etapa1 += 1;
            entry.total += 1;
          }
        }
        if (c.validadoEtapa2 && c.validadoPor) {
          const entry = ensureMember(c.validadoPor, 'Validador');
          if (entry) {
            entry.etapa2 += 1;
            entry.total += 1;
          }
        }
      });
    });

    scopedReports.forEach((rep) => {
      if (rep.responsavelNome) {
        const entry = ensureMember(rep.responsavelNome, 'Relator');
        if (entry) {
          entry.relatorios += 1;
          entry.total += 1;
        }
      }
    });

    const all = Array.from(statsMap.values());
    const active = all.filter((m) => m.total > 0).sort((a, b) => b.total - a.total);
    const inactive = all
      .filter((m) => m.total === 0)
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    const maxActivity = active.reduce((max, m) => Math.max(max, m.total), 0);

    return { all, active, inactive, maxActivity };
  }, [selectedCommission, commissions, servidores, scopedSessions, checksBySession, scopedReports]);

  // SVG Donut ring geometry
  const donutRadius = 52;
  const donutCircumference = 2 * Math.PI * donutRadius;
  const donutSegments = useMemo(() => {
    const total = overallTotals.totalBens || 1;
    const raw = [
      { key: 'conferidos', label: 'Conferidos', value: overallTotals.conferidos, color: '#006E3A' },
      { key: 'manual', label: 'Tombo Manual', value: overallTotals.conferidosManual, color: '#0D9488' },
      { key: 'divergencia', label: 'Divergências', value: overallTotals.divergencias, color: '#D97706' },
      { key: 'nao_localizado', label: 'Não Localizados', value: overallTotals.naoLocalizados, color: '#DC2626' },
      { key: 'pendente', label: 'Pendentes', value: overallTotals.pendentes, color: '#E2E8F0' },
    ];
    let offset = 0;
    return raw.map((seg) => {
      const length = overallTotals.totalBens > 0 ? (seg.value / total) * donutCircumference : 0;
      const item = { ...seg, length, offset };
      offset += length;
      return item;
    });
  }, [overallTotals, donutCircumference]);

  return (
    <div className="space-y-6">
      {/* Onboarding Callout when DB is empty */}
      {totalAssetsCount === 0 && !seededDemo && (
        <div className="bg-white border border-[#C3E3CF] rounded-xl p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-[#004222]">Bem-vindo ao Inventário SAP</h2>
            <p className="text-xs text-slate-600 mt-1 max-w-2xl leading-relaxed">
              Importe sua planilha de bens patrimoniais, cadastre os setores e servidores e gere o Link Único da comissão para iniciar as auditorias em campo.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onOpenImportExport('import')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] transition-colors cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Importar Excel / CSV
            </button>
            <button
              type="button"
              disabled={seeding}
              onClick={onSeedDemo}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] disabled:opacity-50 transition-colors cursor-pointer"
            >
              <Database className="w-4 h-4" />
              {seeding ? 'Carregando...' : 'Carregar Base Inicial'}
            </button>
          </div>
        </div>
      )}

      {/* Top Filter & Quick Workflow Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div>
            <label
              htmlFor="dashboard-commission-filter"
              className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1"
            >
              Comissão Monitorada
            </label>
            <select
              id="dashboard-commission-filter"
              value={selectedCommId}
              onChange={(e) => setSelectedCommId(e.target.value)}
              className="min-w-[240px] px-3 py-2 text-xs sm:text-sm font-semibold text-[#004222] bg-[#F4F9F6] border border-[#C3E3CF] rounded-lg focus:outline-none focus:border-[#006E3A]"
            >
              <option value="todas">Todas as comissões ({commissions.length})</option>
              {commissions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome} {c.status === 'ativa' ? '(Ativa)' : `(${c.status})`}
                </option>
              ))}
            </select>
          </div>

          {selectedCommission && (
            <div className="text-xs text-slate-600 sm:pt-4 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>
                Presidente: <strong className="text-slate-900">{selectedCommission.presidenteNome}</strong>
              </span>
              <span className="text-slate-300">·</span>
              <span className="font-mono-tabular">
                {selectedCommission.membrosNomes.length} integrante(s)
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {selectedCommission && onOpenCommissionPortal && (
            <button
              type="button"
              onClick={() => onOpenCommissionPortal(selectedCommission)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] whitespace-nowrap cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5" />
              Abrir Portal da Comissão
            </button>
          )}
          {onNavigateToTab && (
            <>
              <button
                type="button"
                onClick={() => onNavigateToTab('comissoes')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] whitespace-nowrap cursor-pointer"
              >
                <ClipboardCheck className="w-3.5 h-3.5" />
                Gerir Comissões
              </button>
              <button
                type="button"
                onClick={() => onNavigateToTab('relatorios_comissao')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                Relatório Consolidado
              </button>
            </>
          )}
        </div>
      </div>

      {/* 4 Executive KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Progresso Geral do Inventário</span>
            <Package className="w-4 h-4 text-[#006E3A]" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono-tabular text-[#004222]">
              {overallTotals.overallPct}%
            </span>
            <span className="text-xs font-mono-tabular text-slate-500">
              {overallTotals.resolved}/{overallTotals.totalBens} bens
            </span>
          </div>
          <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-[#006E3A] transition-all"
              style={{ width: `${overallTotals.overallPct}%` }}
            />
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Situação dos Setores</span>
            <Building2 className="w-4 h-4 text-[#006E3A]" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono-tabular text-[#004222]">
              {overallTotals.auditadosCount}/{sectors.length}
            </span>
            <span className="text-xs text-slate-600">auditados</span>
          </div>
          <p className="text-[11px] font-mono-tabular text-slate-500">
            {overallTotals.emAndamentoCount} em andamento · {overallTotals.naoAuditadosCount} pendentes
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Atividade da Equipe</span>
            <Users className="w-4 h-4 text-[#006E3A]" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono-tabular text-[#004222]">
              {serverActivity.active.length}/{serverActivity.all.length}
            </span>
            <span className="text-xs text-slate-600">servidores ativos</span>
          </div>
          <p className="text-[11px] font-mono-tabular text-amber-800">
            {serverActivity.inactive.length} sem atividade registrada
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Relatórios e Validações</span>
            <UserCheck className="w-4 h-4 text-[#006E3A]" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono-tabular text-[#004222]">
              {scopedReports.length}
            </span>
            <span className="text-xs text-slate-600">relatório(s) emitido(s)</span>
          </div>
          <p className="text-[11px] font-mono-tabular text-slate-500">
            {overallTotals.validadosEtapa2} item(ns) validados na 2ª etapa
          </p>
        </div>
      </div>

      {/* Charts Row: Overall Evolution Donut + Progress per Sector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Evolução Geral */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-5">
          <div>
            <h3 className="text-sm font-bold text-[#004222]">Evolução Geral da Auditoria</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Distribuição dos bens patrimoniais por situação de conferência.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-6">
            <div className="relative w-36 h-36 shrink-0 flex items-center justify-center">
              <svg viewBox="0 0 140 140" className="w-36 h-36 -rotate-90">
                <circle
                  cx="70"
                  cy="70"
                  r={donutRadius}
                  fill="none"
                  stroke="#F1F5F9"
                  strokeWidth="16"
                />
                {overallTotals.totalBens > 0 &&
                  donutSegments.map((seg) =>
                    seg.length > 0 ? (
                      <circle
                        key={seg.key}
                        cx="70"
                        cy="70"
                        r={donutRadius}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth="16"
                        strokeDasharray={`${seg.length} ${donutCircumference - seg.length}`}
                        strokeDashoffset={-seg.offset}
                      />
                    ) : null,
                  )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-2xl font-extrabold font-mono-tabular text-[#004222]">
                  {overallTotals.overallPct}%
                </span>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Conferido
                </span>
              </div>
            </div>

            <div className="flex-1 w-full space-y-2 text-xs">
              {donutSegments.map((seg) => {
                const pct =
                  overallTotals.totalBens > 0
                    ? Math.round((seg.value / overallTotals.totalBens) * 100)
                    : 0;
                return (
                  <div key={seg.key} className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0"
                        style={{ backgroundColor: seg.color }}
                      />
                      <span className="text-slate-700 truncate">{seg.label}</span>
                    </div>
                    <span className="font-mono-tabular font-semibold text-slate-900 shrink-0">
                      {seg.value}{' '}
                      <span className="text-[11px] font-normal text-slate-500">({pct}%)</span>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Sector Coverage Summary Bar */}
          <div className="pt-4 border-t border-slate-100 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700">Cobertura por Setores ({sectors.length})</span>
              <span className="font-mono-tabular text-slate-500">
                {sectors.length > 0
                  ? `${Math.round((overallTotals.auditadosCount / sectors.length) * 100)}% concluídos`
                  : '0%'}
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex">
              {sectors.length > 0 && (
                <>
                  <div
                    className="h-full bg-[#006E3A]"
                    style={{
                      width: `${(overallTotals.auditadosCount / sectors.length) * 100}%`,
                    }}
                    title={`Auditados: ${overallTotals.auditadosCount}`}
                  />
                  <div
                    className="h-full bg-amber-500"
                    style={{
                      width: `${(overallTotals.emAndamentoCount / sectors.length) * 100}%`,
                    }}
                    title={`Em andamento: ${overallTotals.emAndamentoCount}`}
                  />
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 font-mono-tabular">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-sm bg-[#006E3A]" />
                {overallTotals.auditadosCount} Auditados
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-sm bg-amber-500" />
                {overallTotals.emAndamentoCount} Em andamento
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-sm bg-slate-300" />
                {overallTotals.naoAuditadosCount} Não auditados
              </span>
            </div>
          </div>
        </section>

        {/* Evolução por Setor */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#004222]">Evolução por Setor</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Um setor é considerado concluído quando todos os itens estiverem marcados como conferido, tombo manual ou não localizado.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={sectorFilter}
                  onChange={(e) => setSectorFilter(e.target.value)}
                  placeholder="Filtrar setor..."
                  className="w-36 sm:w-44 pl-7 pr-2.5 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                />
              </div>
              <select
                value={sectorSort}
                onChange={(e) => setSectorSort(e.target.value as SectorSortOrder)}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#006E3A]"
              >
                <option value="progresso_asc">Menor progresso</option>
                <option value="progresso_desc">Maior progresso</option>
                <option value="nome">Ordem alfabética</option>
              </select>
            </div>
          </div>

          {visibleSectors.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              {sectors.length === 0
                ? 'Cadastre setores e importe os bens patrimoniais para acompanhar o progresso por setor.'
                : 'Nenhum setor corresponde ao filtro aplicado.'}
            </div>
          ) : (
            <div className="space-y-3 max-h-[340px] overflow-y-auto pr-1">
              {visibleSectors.map((item) => {
                const okPct =
                  item.totalBens > 0
                    ? ((item.conferidos + item.conferidosManual) / item.totalBens) * 100
                    : 0;
                const divPct =
                  item.totalBens > 0 ? (item.divergencias / item.totalBens) * 100 : 0;
                const missPct =
                  item.totalBens > 0 ? (item.naoLocalizados / item.totalBens) * 100 : 0;

                const statusLabel =
                  item.status === 'auditado'
                    ? 'Auditado'
                    : item.status === 'em_andamento'
                      ? 'Em andamento'
                      : 'Não auditado';
                const statusColor =
                  item.status === 'auditado'
                    ? 'text-[#006E3A]'
                    : item.status === 'em_andamento'
                      ? 'text-amber-700'
                      : 'text-slate-500';

                return (
                  <div key={item.sector.id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="font-mono-tabular text-[11px] text-slate-400 shrink-0">
                          {item.sector.codigo}
                        </span>
                        <span className="font-semibold text-slate-900 truncate">
                          {item.sector.nome}
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0 font-mono-tabular text-[11px]">
                        <span className={`font-sans font-semibold ${statusColor}`}>
                          {statusLabel}
                        </span>
                        <span className="text-slate-600">
                          {item.resolved}/{item.totalBens}
                        </span>
                        <span className="font-bold text-[#004222] w-9 text-right">
                          {item.percent}%
                        </span>
                      </div>
                    </div>

                    <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden flex">
                      {okPct > 0 && (
                        <div
                          className="h-full bg-[#006E3A]"
                          style={{ width: `${okPct}%` }}
                          title={`Conferidos: ${item.conferidos + item.conferidosManual}`}
                        />
                      )}
                      {divPct > 0 && (
                        <div
                          className="h-full bg-amber-500"
                          style={{ width: `${divPct}%` }}
                          title={`Divergências: ${item.divergencias}`}
                        />
                      )}
                      {missPct > 0 && (
                        <div
                          className="h-full bg-red-600"
                          style={{ width: `${missPct}%` }}
                          title={`Não localizados: ${item.naoLocalizados}`}
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Team Activity Row: Activity per Server Chart + Servers Without Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Atividade por Servidor */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#004222]">Atividade por Servidor</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Volume de conferências (1ª etapa), validações (2ª etapa) e relatórios enviados por integrante.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 shrink-0">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#006E3A]" />
                1ª Etapa
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-teal-600" />
                2ª Etapa
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-blue-600" />
                Relatórios
              </span>
            </div>
          </div>

          {serverActivity.active.length === 0 ? (
            <div className="py-10 text-center space-y-1.5">
              <CheckCircle2 className="w-6 h-6 text-slate-300 mx-auto" />
              <p className="text-xs font-semibold text-slate-700">
                Nenhuma atividade registrada ainda pelos servidores
              </p>
              <p className="text-xs text-slate-500">
                Assim que os membros iniciarem a conferência pelo Link Único, o desempenho individual aparecerá aqui.
              </p>
            </div>
          ) : (
            <div className="space-y-3 max-h-[320px] overflow-y-auto pr-1">
              {serverActivity.active.map((m) => {
                const max = serverActivity.maxActivity || 1;
                const w1 = (m.etapa1 / max) * 100;
                const w2 = (m.etapa2 / max) * 100;
                const w3 = (m.relatorios / max) * 100;
                return (
                  <div key={m.key} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="font-semibold text-slate-900 truncate">{m.nome}</span>
                        <span className="text-[11px] text-slate-400 shrink-0">{m.papel}</span>
                      </div>
                      <div className="font-mono-tabular text-[11px] text-slate-600 shrink-0">
                        <strong className="text-[#004222]">{m.total}</strong> ações (
                        {m.etapa1} conf. · {m.etapa2} val. · {m.relatorios} rel.)
                      </div>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden flex">
                      {w1 > 0 && <div className="h-full bg-[#006E3A]" style={{ width: `${w1}%` }} />}
                      {w2 > 0 && <div className="h-full bg-teal-600" style={{ width: `${w2}%` }} />}
                      {w3 > 0 && <div className="h-full bg-blue-600" style={{ width: `${w3}%` }} />}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Servidores sem Atividade Registrada */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#004222] flex items-center gap-1.5">
                <UserX className="w-4 h-4 text-amber-700" />
                Servidores sem Atividade ({serverActivity.inactive.length})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Integrantes da comissão que ainda não registraram conferências, validações ou relatórios.
              </p>
            </div>
          </div>

          {serverActivity.all.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <AlertTriangle className="w-6 h-6 text-slate-300 mx-auto" />
              <p className="text-xs text-slate-500">
                Cadastre uma comissão e inclua servidores para acompanhar quem ainda não iniciou.
              </p>
              {onNavigateToTab && (
                <button
                  type="button"
                  onClick={() => onNavigateToTab('comissoes')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#006E3A] hover:underline cursor-pointer"
                >
                  Ir para Comissões <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ) : serverActivity.inactive.length === 0 ? (
            <div className="py-10 text-center space-y-1.5">
              <CheckCircle2 className="w-7 h-7 text-[#006E3A] mx-auto" />
              <p className="text-xs font-bold text-[#004222]">
                Todos os integrantes possuem atividade registrada!
              </p>
              <p className="text-[11px] text-slate-500">
                100% da equipe escalada já atuou nas auditorias ou relatórios.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[300px] overflow-y-auto border border-slate-100 rounded-lg">
              {serverActivity.inactive.map((m) => (
                <div
                  key={m.key}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs bg-amber-50/30"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 truncate">{m.nome}</p>
                    <p className="text-[11px] text-slate-500 truncate">
                      {m.papel}
                      {m.unidade ? ` · ${m.unidade}` : ''}
                    </p>
                  </div>
                  <span className="text-[11px] font-semibold text-amber-800 shrink-0">
                    0 ações
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
