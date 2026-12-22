import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  RefreshCw,
  Search,
  UserCheck,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  exportPendenciasToCSV,
  exportPendenciasToExcel,
  type PendenciaExportRow,
} from '../lib/excel';
import {
  ActivityReport,
  Asset,
  AssetLocationBucket,
  AuditCheck,
  AuditSession,
  Commission,
  formatDateBR,
  Sector,
  toMillis,
  UntaggedAsset,
} from '../types';
import { SortableTh, useTableSort } from './SortableTh';

interface PendenciasReportViewProps {
  workspaceId: string;
  workspaceName: string;
  sectors: Sector[];
  commissions: Commission[];
  assetLocationBuckets: AssetLocationBucket[];
  auditSessions: AuditSession[];
  checksBySession: Record<string, AuditCheck[]>;
  activityReports: ActivityReport[];
  checksLoading?: boolean;
  onRefreshChecks?: () => Promise<void>;
}

type PendenciaTipo = 'nao_inventariado' | 'nao_localizado' | 'divergencia' | 'sem_tombo';

interface PendenciaItem {
  id: string;
  tipo: PendenciaTipo;
  setor: string;
  local: string;
  tombo: string;
  descricao: string;
  situacaoSetor: string;
  responsavel: string;
  observacao: string;
}

const TIPO_LABEL: Record<PendenciaTipo, string> = {
  nao_inventariado: 'Ainda não inventariado',
  nao_localizado: 'Não localizado',
  divergencia: 'Divergência',
  sem_tombo: 'Sem tombo pendente',
};

export const PendenciasReportView: React.FC<PendenciasReportViewProps> = ({
  workspaceId,
  workspaceName,
  sectors,
  commissions,
  assetLocationBuckets,
  auditSessions,
  checksBySession,
  activityReports,
  checksLoading = false,
  onRefreshChecks,
}) => {
  const [assets, setAssets] = useState<Asset[]>([]);
  const [untaggedAssets, setUntaggedAssets] = useState<UntaggedAsset[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [setorFilter, setSetorFilter] = useState<string>('todos');
  const [tipoFilter, setTipoFilter] = useState<'todos' | PendenciaTipo>('todos');
  const [search, setSearch] = useState('');

  const loadData = useCallback(async () => {
    if (!workspaceId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [assetsRes, untaggedRes] = await Promise.all([
        api.queryAssets(workspaceId, { limit: 100000, offset: 0 }),
        api.getWorkspaceUntaggedAssets(workspaceId),
      ]);
      setAssets(assetsRes.items);
      setUntaggedAssets(untaggedRes);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao carregar dados de pendências.');
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const sortedSectors = useMemo(
    () => [...sectors].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    [sectors],
  );

  const activeCommission = useMemo(
    () => commissions.find((c) => c.status === 'ativa') || commissions[0] || null,
    [commissions],
  );

  // Latest check per assetId across all sessions
  const latestCheckByAssetId = useMemo(() => {
    const map = new Map<string, AuditCheck>();
    const sortedSessions = [...auditSessions].sort((a, b) => {
      const ta = toMillis(a.updatedAt) || toMillis(a.createdAt);
      const tb = toMillis(b.updatedAt) || toMillis(b.createdAt);
      return tb - ta;
    });
    for (const sess of sortedSessions) {
      const chks = checksBySession[sess.id] || [];
      for (const chk of chks) {
        const key = chk.assetId;
        if (key && !map.has(key)) {
          map.set(key, chk);
        }
      }
    }
    return map;
  }, [auditSessions, checksBySession]);

  // Sector completion status (unified rule: conferidos + conferidosManual + naoLocalizados >= totalBens => Concluído)
  const sectorStatusMap = useMemo(() => {
    const map = new Map<
      string,
      {
        sector: Sector;
        totalBens: number;
        finalizados: number;
        naoLocalizados: number;
        divergencias: number;
        pendentes: number;
        concluido: boolean;
        statusLabel: string;
        stage2Status: 'validado' | 'dispensado' | 'pendente';
        waiverMotivo?: string;
        stage2PendingItems: number;
      }
    >();

    const waivers = activeCommission?.stage2Waivers || {};

    sortedSectors.forEach((sec) => {
      const secNorm = sec.nome.trim().toLowerCase();
      const subs = (
        sec.subSetores && sec.subSetores.length > 0
          ? sec.subSetores
          : sec.localizacaoPadrao
            ? [sec.localizacaoPadrao]
            : []
      ).map((s) => s.toLowerCase());

      const totalBens = assetLocationBuckets.reduce((acc, b) => {
        const bSetor = (b.setor || '').trim().toLowerCase();
        const bLocal = (b.localizacaoFisica || '').trim().toLowerCase();
        const matched =
          b.setorId === sec.id ||
          bSetor === secNorm ||
          (bLocal !== '' &&
            (bLocal === secNorm || (subs.includes(bLocal) && (!bSetor || bSetor === secNorm))));
        return matched ? acc + b.count : acc;
      }, 0);

      const secSessions = auditSessions.filter(
        (s) =>
          s.setorId === sec.id ||
          s.setorNome.trim().toLowerCase() === secNorm ||
          s.setorNome.trim().toLowerCase() === 'todos os setores',
      );
      const secChecksMap = new Map<string, AuditCheck>();
      secSessions.forEach((s) => {
        (checksBySession[s.id] || []).forEach((c) => {
          if (
            c.setor.trim().toLowerCase() === secNorm ||
            s.setorId === sec.id ||
            s.setorNome.trim().toLowerCase() === secNorm
          ) {
            if (!secChecksMap.has(c.assetId)) secChecksMap.set(c.assetId, c);
          }
        });
      });

      let finalizados = 0;
      let naoLocalizados = 0;
      let divergencias = 0;
      let stage1NonPending = 0;
      let stage2Validated = 0;

      secChecksMap.forEach((c) => {
        if (c.resultado === 'conferido' || c.resultado === 'conferido_manual') {
          finalizados += 1;
        } else if (c.resultado === 'nao_localizado') {
          finalizados += 1;
          naoLocalizados += 1;
        } else if (c.resultado === 'divergencia') {
          divergencias += 1;
        }
        if (c.resultado && c.resultado !== 'pendente') {
          stage1NonPending += 1;
          if (c.validadoEtapa2) stage2Validated += 1;
        }
      });

      const pendentes = Math.max(0, totalBens - finalizados);
      const hasReports = activityReports.some((r) => r.setorNome.trim().toLowerCase() === secNorm);
      const hasClosed = secSessions.some((s) => s.status === 'encerrada');
      const hasActivity = secSessions.length > 0 || hasReports || finalizados + divergencias > 0;

      let concluido = false;
      let statusLabel = 'Não auditado';
      if (totalBens > 0) {
        if (pendentes === 0) {
          concluido = true;
          statusLabel = 'Concluído';
        } else if (hasActivity) {
          statusLabel = 'Em andamento';
        }
      } else if (hasClosed || hasReports) {
        concluido = true;
        statusLabel = 'Concluído';
      } else if (hasActivity) {
        statusLabel = 'Em andamento';
      }

      const waiver = waivers[sec.id];
      const stage2PendingItems = Math.max(0, stage1NonPending - stage2Validated);
      const stage2Status: 'validado' | 'dispensado' | 'pendente' = waiver?.waived
        ? 'dispensado'
        : stage1NonPending > 0 && stage2PendingItems === 0
          ? 'validado'
          : 'pendente';

      map.set(secNorm, {
        sector: sec,
        totalBens,
        finalizados,
        naoLocalizados,
        divergencias,
        pendentes,
        concluido,
        statusLabel,
        stage2Status,
        waiverMotivo: waiver?.motivo,
        stage2PendingItems,
      });
    });

    return map;
  }, [
    sortedSectors,
    activeCommission,
    assetLocationBuckets,
    auditSessions,
    checksBySession,
    activityReports,
  ]);

  // All item-level pending records
  const allPendencias = useMemo<PendenciaItem[]>(() => {
    const items: PendenciaItem[] = [];

    assets.forEach((asset) => {
      const chk = latestCheckByAssetId.get(asset.id);
      const secInfo = sectorStatusMap.get((asset.setor || '').trim().toLowerCase());
      const situacaoSetor = secInfo?.statusLabel || 'Não cadastrado';

      if (!chk || chk.resultado === 'pendente') {
        items.push({
          id: `ni-${asset.id}`,
          tipo: 'nao_inventariado',
          setor: asset.setor || 'Sem setor',
          local: asset.localizacaoFisica || '—',
          tombo: asset.tombo,
          descricao: asset.descricao,
          situacaoSetor,
          responsavel: '—',
          observacao: 'Bem cadastrado no patrimônio ainda não conferido em campo.',
        });
      } else if (chk.resultado === 'nao_localizado') {
        items.push({
          id: `nl-${asset.id}`,
          tipo: 'nao_localizado',
          setor: chk.setor || asset.setor || 'Sem setor',
          local: chk.localizacaoEncontrada || asset.localizacaoFisica || '—',
          tombo: asset.tombo,
          descricao: asset.descricao,
          situacaoSetor,
          responsavel: chk.conferidoPor || '—',
          observacao: chk.observacao || 'Marcado como não localizado durante a conferência.',
        });
      } else if (chk.resultado === 'divergencia') {
        items.push({
          id: `div-${asset.id}`,
          tipo: 'divergencia',
          setor: chk.setor || asset.setor || 'Sem setor',
          local: chk.localizacaoEncontrada || asset.localizacaoFisica || '—',
          tombo: asset.tombo,
          descricao: asset.descricao,
          situacaoSetor,
          responsavel: chk.conferidoPor || '—',
          observacao: chk.observacao || 'Divergência registrada na conferência.',
        });
      }
    });

    untaggedAssets
      .filter((u) => u.status === 'pendente')
      .forEach((u) => {
        const secInfo = sectorStatusMap.get((u.setorNome || '').trim().toLowerCase());
        items.push({
          id: `ut-${u.id}`,
          tipo: 'sem_tombo',
          setor: u.setorNome || 'Sem setor',
          local: u.localizacaoFisica || '—',
          tombo: 'SEM TOMBO',
          descricao: u.descricao,
          situacaoSetor: secInfo?.statusLabel || '—',
          responsavel: u.conferidoPor || '—',
          observacao:
            u.observacao ||
            'Bem encontrado fisicamente sem plaqueta de tombamento aguardando vinculação.',
        });
      });

    return items;
  }, [assets, untaggedAssets, latestCheckByAssetId, sectorStatusMap]);

  const filteredPendencias = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allPendencias.filter((item) => {
      if (setorFilter !== 'todos' && item.setor.trim().toLowerCase() !== setorFilter.toLowerCase()) {
        return false;
      }
      if (tipoFilter !== 'todos' && item.tipo !== tipoFilter) {
        return false;
      }
      if (q) {
        const hay = `${item.tombo} ${item.descricao} ${item.setor} ${item.local} ${item.responsavel} ${item.observacao}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allPendencias, setorFilter, tipoFilter, search]);

  const countsByTipo = useMemo(() => {
    const base =
      setorFilter === 'todos'
        ? allPendencias
        : allPendencias.filter((i) => i.setor.trim().toLowerCase() === setorFilter.toLowerCase());
    return {
      total: base.length,
      naoInventariado: base.filter((i) => i.tipo === 'nao_inventariado').length,
      naoLocalizado: base.filter((i) => i.tipo === 'nao_localizado').length,
      divergencia: base.filter((i) => i.tipo === 'divergencia').length,
      semTombo: base.filter((i) => i.tipo === 'sem_tombo').length,
    };
  }, [allPendencias, setorFilter]);

  const stage2PendingSectors = useMemo(() => {
    return Array.from(sectorStatusMap.values()).filter((s) => s.stage2Status === 'pendente');
  }, [sectorStatusMap]);

  const reportPendenciasNotes = useMemo(() => {
    return activityReports.filter((r) => Boolean(r.pendencias && r.pendencias.trim()));
  }, [activityReports]);

  type PendSortKey = 'tipo' | 'setor' | 'local' | 'tombo' | 'descricao' | 'situacaoSetor';
  const { sortedItems, sortConfig, toggleSort } = useTableSort<PendenciaItem, PendSortKey>(
    filteredPendencias,
    {
      tipo: (i) => TIPO_LABEL[i.tipo],
      setor: (i) => i.setor,
      local: (i) => i.local,
      tombo: (i) => i.tombo,
      descricao: (i) => i.descricao,
      situacaoSetor: (i) => i.situacaoSetor,
    },
    'setor',
    'asc',
  );

  const toExportRows = (): PendenciaExportRow[] =>
    sortedItems.map((i) => ({
      tipo: TIPO_LABEL[i.tipo],
      setor: i.setor,
      local: i.local,
      tombo: i.tombo,
      descricao: i.descricao,
      situacaoSetor: i.situacaoSetor,
      responsavel: i.responsavel,
      observacao: i.observacao,
    }));

  const tipoBadgeClass = (tipo: PendenciaTipo) => {
    switch (tipo) {
      case 'nao_localizado':
        return 'bg-red-50 text-red-800 border-red-200';
      case 'divergencia':
        return 'bg-amber-50 text-amber-800 border-amber-200';
      case 'sem_tombo':
        return 'bg-purple-50 text-purple-800 border-purple-200';
      default:
        return 'bg-slate-100 text-slate-700 border-slate-200';
    }
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 flex-1">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar tombo, descrição, local..."
                className="w-full pl-8 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
              />
            </div>

            <select
              value={setorFilter}
              onChange={(e) => setSetorFilter(e.target.value)}
              className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#006E3A]"
            >
              <option value="todos">Todos os setores</option>
              {sortedSectors.map((s) => (
                <option key={s.id} value={s.nome}>
                  {s.codigo} — {s.nome}
                </option>
              ))}
            </select>

            <select
              value={tipoFilter}
              onChange={(e) => setTipoFilter(e.target.value as 'todos' | PendenciaTipo)}
              className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#006E3A]"
            >
              <option value="todos">Todos os tipos de pendência</option>
              <option value="nao_inventariado">Ainda não inventariado</option>
              <option value="nao_localizado">Não localizado</option>
              <option value="divergencia">Divergência</option>
              <option value="sem_tombo">Sem tombo pendente</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loading || checksLoading}
              onClick={() => {
                void loadData();
                if (onRefreshChecks) void onRefreshChecks();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-[#006E3A] ${loading || checksLoading ? 'animate-spin' : ''}`}
              />
              Atualizar
            </button>
            <button
              type="button"
              disabled={sortedItems.length === 0}
              onClick={() => exportPendenciasToExcel(toExportRows())}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] disabled:opacity-50 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#006E3A]" />
              Excel (.xlsx)
            </button>
            <button
              type="button"
              disabled={sortedItems.length === 0}
              onClick={() => exportPendenciasToCSV(toExportRows())}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              CSV (.csv)
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir / PDF
            </button>
          </div>
        </div>
      </div>

      {/* Print Header */}
      <div className="hidden print-only border-b border-slate-300 pb-4 mb-4">
        <h1 className="text-lg font-bold text-slate-900">Relatório de Pendências do Inventário</h1>
        <p className="text-xs text-slate-600">
          Unidade: {workspaceName} · Filtro Setor:{' '}
          {setorFilter === 'todos' ? 'Todos' : setorFilter} · Emissão:{' '}
          {new Date().toLocaleDateString('pt-BR')}
        </p>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
          {errorMsg}
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Total de Pendências
          </p>
          <p className="text-2xl font-bold font-mono-tabular text-slate-900 mt-1">
            {countsByTipo.total}
          </p>
        </div>
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
            Não Inventariados
          </p>
          <p className="text-2xl font-bold font-mono-tabular text-slate-800 mt-1">
            {countsByTipo.naoInventariado}
          </p>
        </div>
        <div className="bg-red-50/70 border border-red-200 rounded-xl p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-red-800">
            Não Localizados
          </p>
          <p className="text-2xl font-bold font-mono-tabular text-red-900 mt-1">
            {countsByTipo.naoLocalizado}
          </p>
        </div>
        <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800">
            Divergências
          </p>
          <p className="text-2xl font-bold font-mono-tabular text-amber-900 mt-1">
            {countsByTipo.divergencia}
          </p>
        </div>
        <div className="bg-purple-50/70 border border-purple-200 rounded-xl p-4 col-span-2 sm:col-span-1">
          <p className="text-[11px] font-bold uppercase tracking-wider text-purple-800">
            Sem Tombo
          </p>
          <p className="text-2xl font-bold font-mono-tabular text-purple-900 mt-1">
            {countsByTipo.semTombo}
          </p>
        </div>
      </div>

      {/* Main Table of Pending Assets / Untaggables */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            <h3 className="text-sm font-bold text-slate-900">
              Itens Pendentes ({loading ? '...' : sortedItems.length})
            </h3>
          </div>
          <span className="text-[11px] text-slate-500">
            Setores com todos os bens marcados aparecem como <strong>Concluído</strong> mesmo quando possuem itens não localizados.
          </span>
        </div>

        {loading ? (
          <p className="text-xs text-slate-500 p-8 text-center">
            Carregando levantamento de pendências...
          </p>
        ) : sortedItems.length === 0 ? (
          <div className="p-10 text-center space-y-1.5">
            <CheckCircle2 className="w-7 h-7 text-[#006E3A] mx-auto" />
            <p className="text-sm font-semibold text-[#004222]">
              Nenhuma pendência encontrada para os filtros selecionados!
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-[#EBF5EF] border-b border-[#C3E3CF] text-[#004222] font-semibold">
                <tr>
                  <SortableTh label="Tipo" sortKey="tipo" sortConfig={sortConfig} onSort={toggleSort} className="px-4 py-3" />
                  <SortableTh label="Tombo" sortKey="tombo" sortConfig={sortConfig} onSort={toggleSort} className="px-4 py-3" />
                  <SortableTh label="Descrição do Bem" sortKey="descricao" sortConfig={sortConfig} onSort={toggleSort} className="px-4 py-3" />
                  <SortableTh label="Setor" sortKey="setor" sortConfig={sortConfig} onSort={toggleSort} className="px-4 py-3" />
                  <SortableTh label="Local" sortKey="local" sortConfig={sortConfig} onSort={toggleSort} className="px-4 py-3" />
                  <SortableTh label="Situação do Setor" sortKey="situacaoSetor" sortConfig={sortConfig} onSort={toggleSort} className="px-4 py-3" />
                  <th className="px-4 py-3">Detalhes / Observação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sortedItems.map((item) => (
                  <tr key={item.id} className="odd:bg-white even:bg-[#F3F9F5]">
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 text-[11px] font-semibold border rounded ${tipoBadgeClass(
                          item.tipo,
                        )}`}
                      >
                        {TIPO_LABEL[item.tipo]}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono-tabular font-bold text-[#004222] whitespace-nowrap">
                      {item.tombo}
                    </td>
                    <td className="px-4 py-2.5 text-slate-800 max-w-xs">{item.descricao}</td>
                    <td className="px-4 py-2.5 text-slate-800 font-medium">{item.setor}</td>
                    <td className="px-4 py-2.5 text-slate-600">{item.local}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <span
                        className={`text-[11px] font-semibold ${
                          item.situacaoSetor === 'Concluído'
                            ? 'text-[#006E3A]'
                            : item.situacaoSetor === 'Em andamento'
                              ? 'text-amber-700'
                              : 'text-slate-500'
                        }`}
                      >
                        {item.situacaoSetor}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600 max-w-xs">
                      <p>{item.observacao}</p>
                      {item.responsavel !== '—' && (
                        <p className="text-[11px] text-slate-500">Por: {item.responsavel}</p>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Secondary summary: Stage 2 validation pending sectors & Field Report Pendencias */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-[#006E3A]" />
            <h3 className="text-sm font-bold text-slate-900">
              Pendências de 2ª Etapa ({stage2PendingSectors.length} setor(es))
            </h3>
          </div>
          {stage2PendingSectors.length === 0 ? (
            <p className="text-xs text-slate-500">
              Todos os setores estão validados ou dispensados da 2ª etapa.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-100 rounded-lg max-h-64 overflow-y-auto">
              {stage2PendingSectors.map((st) => (
                <div
                  key={st.sector.id}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="font-mono-tabular font-semibold text-[#006E3A]">
                      {st.sector.codigo}
                    </span>
                    <span className="font-semibold text-slate-800 truncate">{st.sector.nome}</span>
                  </div>
                  <span className="font-mono-tabular text-[11px] font-semibold text-amber-800 shrink-0">
                    {st.stage2PendingItems > 0
                      ? `${st.stage2PendingItems} item(ns) pendente(s)`
                      : 'Aguardando conferência'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-[#006E3A]" />
            <h3 className="text-sm font-bold text-slate-900">
              Pendências Declaradas em Relatórios ({reportPendenciasNotes.length})
            </h3>
          </div>
          {reportPendenciasNotes.length === 0 ? (
            <p className="text-xs text-slate-500">
              Nenhuma pendência adicional registrada nos relatórios de campo.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-100 rounded-lg max-h-64 overflow-y-auto">
              {reportPendenciasNotes.map((r) => (
                <div key={r.id} className="p-3 space-y-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <strong className="text-[#004222]">{r.setorNome}</strong>
                    <span className="text-[11px] font-mono-tabular text-slate-500">
                      {formatDateBR(r.dataRelatorio)}
                    </span>
                  </div>
                  <p className="text-slate-700 leading-relaxed">{r.pendencias}</p>
                  <p className="text-[11px] text-slate-500">Responsável: {r.responsavelNome}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
