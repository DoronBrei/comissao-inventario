import React, { useEffect, useMemo, useState } from 'react';
import { Building2, Download, FileSpreadsheet, Printer, RefreshCw, ShieldCheck, Users } from 'lucide-react';
import { api } from '../lib/api';
import { exportAssetsToCSV, exportAssetsToExcel } from '../lib/excel';
import {
  ActivityReport,
  Asset,
  AssetClassificationBucket,
  AssetLocationBucket,
  AssetTransfer,
  AuditCheck,
  AuditSession,
  Commission,
  CommissionSchedule,
  ESTADOS_BEM,
  formatDateBR,
  Sector,
  STATUS_BEM,
  toDateObj,
  toMillis,
} from '../types';
import { CommissionActivityReportView } from './CommissionActivityReportView';
import { PendenciasReportView } from './PendenciasReportView';
import { SortableTh, useTableSort } from './SortableTh';
import { TransferReportView } from './TransferReportView';

export type ReportMode =
  | 'consolidado'
  | 'por_local'
  | 'comissao_atividades'
  | 'transferencias'
  | 'pendencias';

interface ReportsViewProps {
  reportMode: ReportMode;
  workspaceId: string;
  workspaceName: string;
  totalAssetsCount: number;
  assetLocationBuckets: AssetLocationBucket[];
  assetClassificationBuckets: AssetClassificationBucket[];
  sectors: Sector[];
  commissions: Commission[];
  activityReports: ActivityReport[];
  auditSessions: AuditSession[];
  checksBySession: Record<string, AuditCheck[]>;
  schedules?: CommissionSchedule[];
  assetTransfers?: AssetTransfer[];
  checksLoading?: boolean;
  onRefreshChecks?: () => Promise<void>;
  onRefreshTransfers?: () => Promise<void>;
}

type LocationAuditStatus = 'auditado' | 'em_andamento' | 'nao_auditado';

interface LocationReportRow {
  id: string;
  codigo: string;
  setor: string;
  responsavel: string;
  totalBens: number;
  localizados: number;
  naoLocalizados: number;
  pendentes: number;
  status: LocationAuditStatus;
  inventariado: boolean;
  ultimoInventario: string;
}

export const ReportsView: React.FC<ReportsViewProps> = (props) => {
  if (props.reportMode === 'comissao_atividades') {
    return (
      <CommissionActivityReportView
        workspaceName={props.workspaceName}
        commissions={props.commissions}
        sectors={props.sectors}
        assetLocationBuckets={props.assetLocationBuckets}
        activityReports={props.activityReports}
        auditSessions={props.auditSessions}
        checksBySession={props.checksBySession}
        schedules={props.schedules || []}
        checksLoading={props.checksLoading}
        onRefreshChecks={props.onRefreshChecks}
      />
    );
  }
  if (props.reportMode === 'transferencias') {
    return (
      <TransferReportView
        workspaceName={props.workspaceName}
        transfers={props.assetTransfers || []}
        commissions={props.commissions}
        sectors={props.sectors}
        onRefreshTransfers={props.onRefreshTransfers}
      />
    );
  }
  if (props.reportMode === 'pendencias') {
    return (
      <PendenciasReportView
        workspaceId={props.workspaceId}
        workspaceName={props.workspaceName}
        sectors={props.sectors}
        commissions={props.commissions}
        assetLocationBuckets={props.assetLocationBuckets}
        auditSessions={props.auditSessions}
        checksBySession={props.checksBySession}
        activityReports={props.activityReports}
        checksLoading={props.checksLoading}
        onRefreshChecks={props.onRefreshChecks}
      />
    );
  }
  return <StandardReportsView {...props} />;
};

const StandardReportsView: React.FC<ReportsViewProps> = ({
  reportMode,
  workspaceId,
  workspaceName,
  totalAssetsCount,
  assetLocationBuckets,
  assetClassificationBuckets,
  sectors,
  commissions,
  activityReports,
  auditSessions,
  checksBySession,
  checksLoading = false,
  onRefreshChecks,
}) => {
  const sortedSectors = useMemo(
    () => [...sectors].sort((a, b) => a.nome.localeCompare(b.nome)),
    [sectors],
  );

  const [selectedSetor, setSelectedSetor] = useState<string>(() =>
    reportMode === 'por_local' ? sortedSectors[0]?.nome || '' : 'todos',
  );
  const [localAssets, setLocalAssets] = useState<Asset[]>([]);
  const [loadingLocalAssets, setLoadingLocalAssets] = useState(false);
  const [exporting, setExporting] = useState<'xlsx' | 'csv' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (reportMode === 'consolidado') {
      setSelectedSetor('todos');
    } else {
      setSelectedSetor((prev) => {
        if (prev && prev !== 'todos' && sortedSectors.some((s) => s.nome === prev)) {
          return prev;
        }
        return sortedSectors[0]?.nome || '';
      });
    }
  }, [reportMode, sortedSectors]);

  // Active commissions ("em exercício")
  const activeCommissions = useMemo(
    () =>
      commissions
        .filter((c) => c.status === 'ativa')
        .sort((a, b) => (b.ano || '').localeCompare(a.ano || '')),
    [commissions],
  );

  // Per-location metrics using 100% complete SQL location buckets
  const locationRows = useMemo<LocationReportRow[]>(() => {
    const sortedSessions = [...auditSessions].sort((a, b) => {
      const ta = toMillis(a.updatedAt) || toMillis(a.createdAt);
      const tb = toMillis(b.updatedAt) || toMillis(b.createdAt);
      return tb - ta;
    });

    return sortedSectors.map((sector) => {
      const subs = (
        sector.subSetores && sector.subSetores.length > 0
          ? sector.subSetores
          : sector.localizacaoPadrao
            ? [sector.localizacaoPadrao]
            : []
      ).map((s) => s.toLowerCase());

      const sectorNameLower = sector.nome.trim().toLowerCase();
      const totalBens = assetLocationBuckets.reduce((acc, b) => {
        const bSetor = (b.setor || '').trim().toLowerCase();
        const bLocal = (b.localizacaoFisica || '').trim().toLowerCase();
        const matched =
          b.setorId === sector.id ||
          bSetor === sectorNameLower ||
          (bLocal !== '' &&
            (bLocal === sectorNameLower ||
              (subs.includes(bLocal) && (!bSetor || bSetor === sectorNameLower))));
        return matched ? acc + b.count : acc;
      }, 0);

      const matchingSessions = sortedSessions.filter(
        (s) =>
          s.setorId === sector.id ||
          s.setorNome.toLowerCase() === sectorNameLower ||
          s.setorNome.toLowerCase() === 'todos os setores',
      );
      const latestSession = matchingSessions[0];

      // Deduplicate checks across sector sessions by assetId (newest session first)
      const latestCheckByAsset = new Map<string, AuditCheck>();
      matchingSessions.forEach((sess) => {
        const chks = checksBySession[sess.id] || [];
        chks.forEach((chk) => {
          if (
            chk.setor.toLowerCase() === sectorNameLower ||
            sess.setorId === sector.id ||
            sess.setorNome.toLowerCase() === sectorNameLower
          ) {
            const key = chk.assetId || chk.id;
            if (!latestCheckByAsset.has(key)) {
              latestCheckByAsset.set(key, chk);
            }
          }
        });
      });

      let localizados = 0;
      let finalizados = 0;
      let divergencias = 0;
      let naoLocalizados = 0;
      latestCheckByAsset.forEach((chk) => {
        if (chk.resultado === 'conferido' || chk.resultado === 'conferido_manual') {
          localizados += 1;
          finalizados += 1;
        } else if (chk.resultado === 'divergencia') {
          localizados += 1;
          divergencias += 1;
        } else if (chk.resultado === 'nao_localizado') {
          naoLocalizados += 1;
          finalizados += 1;
        }
      });

      const matchingReports = activityReports
        .filter((r) => r.setorNome.toLowerCase() === sectorNameLower)
        .sort((a, b) => b.dataRelatorio.localeCompare(a.dataRelatorio));

      const hasClosedSession = matchingSessions.some((s) => s.status === 'encerrada');
      const hasAnyActivity =
        matchingSessions.length > 0 ||
        matchingReports.length > 0 ||
        finalizados + divergencias > 0;
      const pendentes = Math.max(0, totalBens - finalizados);

      let status: LocationAuditStatus = 'nao_auditado';
      if (totalBens > 0) {
        if (pendentes === 0) {
          status = 'auditado';
        } else if (hasAnyActivity) {
          status = 'em_andamento';
        }
      } else if (hasClosedSession || matchingReports.length > 0) {
        status = 'auditado';
      } else if (hasAnyActivity) {
        status = 'em_andamento';
      }
      const inventariado = status === 'auditado';

      let ultimoInventario = '—';
      const sessionDate =
        toDateObj(latestSession?.updatedAt) || toDateObj(latestSession?.createdAt);
      const sessionYear = sessionDate ? String(sessionDate.getFullYear()) : '';
      const reportYear = matchingReports[0]?.dataRelatorio
        ? matchingReports[0].dataRelatorio.slice(0, 4)
        : '';

      if (sessionYear && reportYear) {
        ultimoInventario = sessionYear >= reportYear ? sessionYear : reportYear;
      } else if (sessionYear || reportYear) {
        ultimoInventario = sessionYear || reportYear;
      }

      return {
        id: sector.id,
        codigo: sector.codigo,
        setor: sector.nome,
        responsavel: sector.responsavelNome || 'Não definido',
        totalBens,
        localizados,
        naoLocalizados,
        pendentes,
        status,
        inventariado,
        ultimoInventario,
      };
    });
  }, [sortedSectors, assetLocationBuckets, auditSessions, checksBySession, activityReports]);

  // Global coverage KPIs (5.3.1)
  const totalLocais = sectors.length;
  const locaisInventariados = useMemo(
    () => locationRows.filter((r) => r.inventariado).length,
    [locationRows],
  );
  const totalLocaisPendentes = Math.max(0, totalLocais - locaisInventariados);

  const activeSectorObj = useMemo(
    () => sortedSectors.find((s) => s.nome === selectedSetor) || null,
    [sortedSectors, selectedSetor],
  );

  // On-demand query only when viewing "Por Local"
  useEffect(() => {
    if (reportMode !== 'por_local' || !workspaceId) {
      setLocalAssets([]);
      return;
    }
    const secName = activeSectorObj?.nome || selectedSetor;
    if (!secName || secName === 'todos') {
      setLocalAssets([]);
      return;
    }

    let cancelled = false;
    setLoadingLocalAssets(true);
    setActionError(null);

    api
      .queryAssets(workspaceId, {
        setor: secName,
        setorId: activeSectorObj?.id,
        limit: 100000,
        offset: 0,
      })
      .then((res) => {
        if (!cancelled) setLocalAssets(res.items);
      })
      .catch((error) => {
        if (!cancelled) {
          setActionError(
            error instanceof Error ? error.message : 'Erro ao carregar relação de bens do local.',
          );
          setLocalAssets([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingLocalAssets(false);
      });

    return () => {
      cancelled = true;
    };
  }, [reportMode, workspaceId, activeSectorObj?.id, activeSectorObj?.nome, selectedSetor]);

  const activeLocationRow = useMemo(() => {
    if (reportMode === 'consolidado' || !selectedSetor || selectedSetor === 'todos') {
      return null;
    }
    return locationRows.find((r) => r.setor === selectedSetor) || null;
  }, [reportMode, selectedSetor, locationRows]);

  // Consolidated localized / not localized totals (5.2)
  const { totalBensDisplay, totalLocalizado, totalNaoLocalizado, totalBensPendente } = useMemo(() => {
    if (reportMode === 'por_local' && activeLocationRow) {
      return {
        totalBensDisplay: activeLocationRow.totalBens,
        totalLocalizado: activeLocationRow.localizados,
        totalNaoLocalizado: activeLocationRow.naoLocalizados,
        totalBensPendente: activeLocationRow.pendentes,
      };
    }

    const totalAssetsConsolidated = totalAssetsCount;
    const sumLoc = locationRows.reduce((acc, r) => acc + r.localizados, 0);
    const sumNaoLoc = locationRows.reduce((acc, r) => acc + r.naoLocalizados, 0);

    // Fallback if checks exist on sessions without matching registered sectors
    let locFallback = 0;
    let naoLocFallback = 0;
    if (locationRows.length === 0) {
      const seenAssetIds = new Set<string>();
      const allChecks = Object.values(checksBySession)
        .flat()
        .sort((a, b) => toMillis(b.checkedAt) - toMillis(a.checkedAt));
      for (const chk of allChecks) {
        if (seenAssetIds.has(chk.assetId)) continue;
        seenAssetIds.add(chk.assetId);
        if (
          chk.resultado === 'conferido' ||
          chk.resultado === 'conferido_manual' ||
          chk.resultado === 'divergencia'
        ) {
          locFallback += 1;
        } else if (chk.resultado === 'nao_localizado') {
          naoLocFallback += 1;
        }
      }
    }

    const finalLoc = locationRows.length > 0 ? sumLoc : locFallback;
    const finalNaoLoc = locationRows.length > 0 ? sumNaoLoc : naoLocFallback;

    return {
      totalBensDisplay: totalAssetsConsolidated,
      totalLocalizado: finalLoc,
      totalNaoLocalizado: finalNaoLoc,
      totalBensPendente: Math.max(0, totalAssetsConsolidated - finalLoc - finalNaoLoc),
    };
  }, [reportMode, activeLocationRow, totalAssetsCount, locationRows, checksBySession]);

  // Scoped classification buckets (100% complete counts without loading all rows)
  const scopedClassificationBuckets = useMemo(() => {
    if (reportMode === 'consolidado' || !selectedSetor || selectedSetor === 'todos') {
      return assetClassificationBuckets;
    }
    const secLower = selectedSetor.trim().toLowerCase();
    return assetClassificationBuckets.filter(
      (b) =>
        (activeSectorObj && b.setorId === activeSectorObj.id) ||
        b.setor.trim().toLowerCase() === secLower,
    );
  }, [reportMode, selectedSetor, activeSectorObj, assetClassificationBuckets]);

  const scopedClassificationTotal = useMemo(
    () => scopedClassificationBuckets.reduce((acc, b) => acc + b.count, 0),
    [scopedClassificationBuckets],
  );

  // Classification breakdowns (counts & percentages only — no monetary values per 5.1)
  const estadoStats = useMemo(() => {
    return ESTADOS_BEM.map((estado) => {
      const count = scopedClassificationBuckets
        .filter((b) => b.estadoBem === estado)
        .reduce((acc, b) => acc + b.count, 0);
      const pct =
        scopedClassificationTotal > 0 ? Math.round((count / scopedClassificationTotal) * 100) : 0;
      return { estado, count, pct };
    });
  }, [scopedClassificationBuckets, scopedClassificationTotal]);

  const statusStats = useMemo(() => {
    return STATUS_BEM.map((statusBem) => {
      const count = scopedClassificationBuckets
        .filter((b) => b.statusBem === statusBem)
        .reduce((acc, b) => acc + b.count, 0);
      const pct =
        scopedClassificationTotal > 0 ? Math.round((count / scopedClassificationTotal) * 100) : 0;
      return { statusBem, count, pct };
    });
  }, [scopedClassificationBuckets, scopedClassificationTotal]);

  // Map assetId -> latest check outcome for Por Local detail table
  const checkOutcomeByAssetId = useMemo(() => {
    const map = new Map<string, AuditCheck>();
    const sortedSessions = [...auditSessions].sort((a, b) => {
      const ta = toMillis(a.updatedAt) || toMillis(a.createdAt);
      const tb = toMillis(b.updatedAt) || toMillis(b.createdAt);
      return tb - ta;
    });
    for (const session of sortedSessions) {
      const chks = checksBySession[session.id] || [];
      for (const chk of chks) {
        if (!map.has(chk.assetId)) {
          map.set(chk.assetId, chk);
        }
      }
    }
    return map;
  }, [auditSessions, checksBySession]);

  type LocSortKey = 'setor' | 'totalBens' | 'localizados' | 'naoLocalizados' | 'pendentes' | 'ultimoInventario';
  const {
    sortedItems: sortedLocationRows,
    sortConfig: locSortConfig,
    toggleSort: toggleLocSort,
  } = useTableSort<LocationReportRow, LocSortKey>(
    locationRows,
    {
      setor: (r) => r.setor,
      totalBens: (r) => r.totalBens,
      localizados: (r) => r.localizados,
      naoLocalizados: (r) => r.naoLocalizados,
      pendentes: (r) => r.pendentes,
      ultimoInventario: (r) => (r.ultimoInventario === '—' ? '' : r.ultimoInventario),
    },
    'setor',
    'asc',
  );

  type LocalAssetSortKey = 'tombo' | 'descricao' | 'localizacaoFisica' | 'estadoBem' | 'statusBem';
  const {
    sortedItems: sortedLocalAssets,
    sortConfig: localAssetSortConfig,
    toggleSort: toggleLocalAssetSort,
  } = useTableSort<Asset, LocalAssetSortKey>(
    localAssets,
    {
      tombo: (a) => a.tombo,
      descricao: (a) => a.descricao,
      localizacaoFisica: (a) => a.localizacaoFisica || '',
      estadoBem: (a) => a.estadoBem,
      statusBem: (a) => a.statusBem,
    },
    'tombo',
    'asc',
  );

  const exportFileNameBase =
    reportMode === 'consolidado'
      ? 'relatorio_consolidado'
      : `relatorio_local_${(selectedSetor || 'geral').toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;

  const handleExport = async (format: 'xlsx' | 'csv') => {
    setExporting(format);
    setActionError(null);
    try {
      let rowsToExport = localAssets;
      if (reportMode === 'consolidado') {
        const res = await api.queryAssets(workspaceId, { limit: 100000, offset: 0 });
        rowsToExport = res.items;
      } else if (rowsToExport.length === 0 && (activeSectorObj?.nome || selectedSetor)) {
        const res = await api.queryAssets(workspaceId, {
          setor: activeSectorObj?.nome || selectedSetor,
          setorId: activeSectorObj?.id,
          limit: 100000,
          offset: 0,
        });
        rowsToExport = res.items;
      }

      if (format === 'xlsx') {
        exportAssetsToExcel(rowsToExport, `${exportFileNameBase}.xlsx`);
      } else {
        exportAssetsToCSV(rowsToExport, `${exportFileNameBase}.csv`);
      }
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Erro ao exportar relatório do banco de dados.',
      );
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="space-y-6">
      {actionError && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 no-print">
          {actionError}
        </div>
      )}

      {/* Report Filter & Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white border border-slate-200 rounded-xl p-4 no-print">
        <div className="flex flex-wrap items-center gap-3">
          {reportMode === 'por_local' ? (
            <>
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-[#006E3A]" />
                Local / Setor:
              </label>
              {sortedSectors.length > 0 ? (
                <select
                  value={selectedSetor}
                  onChange={(e) => setSelectedSetor(e.target.value)}
                  className="px-3 py-2 text-xs font-medium text-slate-800 bg-[#F4F9F6] border border-[#C3E3CF] rounded-lg focus:outline-none focus:border-[#006E3A] min-w-[220px]"
                >
                  {sortedSectors.map((s) => (
                    <option key={s.id} value={s.nome}>
                      {s.codigo} — {s.nome}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="text-xs text-slate-500">Nenhum local/setor cadastrado</span>
              )}
            </>
          ) : (
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-[#006E3A]" />
              <span className="text-xs font-semibold text-[#004222]">
                Escopo: Consolidado Geral ({totalLocais} locais · {totalBensDisplay} bens)
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onRefreshChecks && auditSessions.length > 0 && (
            <button
              type="button"
              disabled={checksLoading}
              onClick={() => void onRefreshChecks()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#006E3A] ${checksLoading ? 'animate-spin' : ''}`} />
              {checksLoading ? 'Atualizando...' : 'Atualizar Conferências'}
            </button>
          )}
          <button
            type="button"
            disabled={totalBensDisplay === 0 || exporting !== null}
            onClick={() => void handleExport('xlsx')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] disabled:opacity-50 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#006E3A]" />
            {exporting === 'xlsx' ? 'Exportando...' : 'Excel (.xlsx)'}
          </button>
          <button
            type="button"
            disabled={totalBensDisplay === 0 || exporting !== null}
            onClick={() => void handleExport('csv')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            {exporting === 'csv' ? 'Exportando...' : 'CSV (.csv)'}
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

      {/* Print Header */}
      <div className="hidden print-only border-b border-slate-300 pb-4 mb-4">
        <h1 className="text-lg font-bold text-slate-900">
          {reportMode === 'consolidado'
            ? 'Relatório Consolidado de Inventário Patrimonial'
            : `Relatório de Inventário por Local — ${selectedSetor || 'Setor'}`}
        </h1>
        <p className="text-xs text-slate-600">
          Unidade: {workspaceName} · Escopo:{' '}
          {reportMode === 'consolidado' ? 'Geral Consolidado' : selectedSetor || '—'} · Emissão:{' '}
          {new Date().toLocaleDateString('pt-BR')}
        </p>
      </div>

      {/* Selected Location Identity Banner (Por Local mode) */}
      {reportMode === 'por_local' && activeSectorObj && (
        <div className="bg-white border border-[#C3E3CF] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono-tabular text-xs font-bold text-[#006E3A]">
                {activeSectorObj.codigo}
              </span>
              <h2 className="text-base font-bold text-[#004222]">{activeSectorObj.nome}</h2>
            </div>
            <p className="text-xs text-slate-600 mt-0.5">
              Diretor / Responsável:{' '}
              <span className="font-semibold text-slate-800">
                {activeSectorObj.responsavelNome || 'Não definido'}
              </span>
              {activeSectorObj.responsavelMatricula
                ? ` (Mat. ${activeSectorObj.responsavelMatricula})`
                : ''}
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs">
            <div>
              <span className="text-slate-500">Situação do Local: </span>
              <span
                className={`font-bold ${
                  activeLocationRow?.status === 'auditado'
                    ? 'text-[#006E3A]'
                    : activeLocationRow?.status === 'em_andamento'
                      ? 'text-amber-700'
                      : 'text-slate-600'
                }`}
              >
                {activeLocationRow?.status === 'auditado'
                  ? 'Auditado'
                  : activeLocationRow?.status === 'em_andamento'
                    ? 'Em andamento'
                    : 'Não auditado'}
              </span>
            </div>
            <div>
              <span className="text-slate-500">Último Inventário: </span>
              <span className="font-mono-tabular font-bold text-slate-800">
                {activeLocationRow?.ultimoInventario || '—'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* KPIs Row 1: Bens / Localizado / Não Localizado (5.2) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">
            {reportMode === 'por_local' ? 'Total de Bens no Local' : 'Total de Bens'}
          </p>
          <p className="text-2xl font-bold font-mono-tabular text-slate-900 mt-1">
            {totalBensDisplay}
          </p>
          {reportMode === 'por_local' && (
            <p className="text-[11px] text-slate-500 mt-1">
              Pendentes de conferência: <strong className="font-mono-tabular">{totalBensPendente}</strong>
            </p>
          )}
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total Localizado</p>
          <p className="text-2xl font-bold font-mono-tabular text-[#006E3A] mt-1">
            {totalLocalizado}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {totalBensDisplay > 0
              ? `${Math.round((totalLocalizado / totalBensDisplay) * 100)}% do total`
              : 'Conferidos em auditoria'}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total Não Localizado</p>
          <p
            className={`text-2xl font-bold font-mono-tabular mt-1 ${
              totalNaoLocalizado > 0 ? 'text-red-700' : 'text-slate-800'
            }`}
          >
            {totalNaoLocalizado}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {totalBensDisplay > 0
              ? `${Math.round((totalNaoLocalizado / totalBensDisplay) * 100)}% do total`
              : 'Registrados como não localizados'}
          </p>
        </div>
      </div>

      {/* KPIs Row 2: Total de Locais, Locais Inventariados, Total Pendente (5.3.1) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total de Locais</p>
          <p className="text-2xl font-bold font-mono-tabular text-slate-900 mt-1">
            {totalLocais}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Setores / unidades cadastradas</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Locais Inventariados</p>
          <p className="text-2xl font-bold font-mono-tabular text-[#006E3A] mt-1">
            {locaisInventariados}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {totalLocais > 0
              ? `${Math.round((locaisInventariados / totalLocais) * 100)}% dos locais`
              : 'Com conferência ou relatório'}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total Pendente</p>
          <p
            className={`text-2xl font-bold font-mono-tabular mt-1 ${
              totalLocaisPendentes > 0 ? 'text-amber-700' : 'text-[#006E3A]'
            }`}
          >
            {totalLocaisPendentes}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Locais aguardando inventário</p>
        </div>
      </div>

      {/* Comissão de Inventário em Exercício (5.3) */}
      <div className="bg-white border border-[#C3E3CF] rounded-xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#006E3A]" />
          <h3 className="text-sm font-bold text-[#004222]">
            Comissão de Inventário em Exercício
          </h3>
        </div>

        {activeCommissions.length === 0 ? (
          <p className="text-xs text-slate-500">
            Nenhuma comissão de inventário com status &quot;ativa&quot; cadastrada no momento.
          </p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {activeCommissions.map((com) => (
              <div
                key={com.id}
                className="p-3.5 rounded-lg bg-[#F4F9F6] border border-[#DCECE2] space-y-1.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-[#004222] text-sm">{com.nome}</span>
                  {com.portaria && (
                    <span className="font-mono-tabular text-[11px] font-semibold text-[#006E3A]">
                      {com.portaria}
                    </span>
                  )}
                </div>
                <div className="text-slate-700">
                  <span className="font-semibold">Presidente:</span> {com.presidenteNome}
                  {(com.dataInicio || com.dataFim) && (
                    <span className="text-slate-500">
                      {' '}
                      · Vigência: {formatDateBR(com.dataInicio)} a {formatDateBR(com.dataFim)}
                    </span>
                  )}
                </div>
                {com.membrosNomes.length > 0 && (
                  <div className="flex items-start gap-1.5 text-slate-600">
                    <Users className="w-3.5 h-3.5 text-[#006E3A] shrink-0 mt-0.5" />
                    <span>
                      <strong className="text-slate-700">Membros:</strong>{' '}
                      {com.membrosNomes.join(', ')}
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Analytical Breakdown: Estado do Bem & Status do Bem (counts & % only) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Classificação por Estado do Bem</h3>
          <div className="space-y-3">
            {estadoStats.map((row) => (
              <div key={row.estado} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold capitalize text-slate-800">{row.estado}</span>
                  <span className="font-mono-tabular text-slate-700 font-semibold">
                    {row.count} ({row.pct}%)
                  </span>
                </div>
                <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      row.estado === 'ótimo'
                        ? 'bg-emerald-600'
                        : row.estado === 'bom'
                          ? 'bg-[#006E3A]'
                          : row.estado === 'regular'
                            ? 'bg-amber-600'
                            : 'bg-red-600'
                    }`}
                    style={{ width: `${row.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-slate-900">Classificação por Status do Bem</h3>
          <div className="space-y-3">
            {statusStats.map((row) => (
              <div key={row.statusBem} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold capitalize text-slate-800">{row.statusBem}</span>
                  <span className="font-mono-tabular text-slate-700 font-semibold">
                    {row.count} ({row.pct}%)
                  </span>
                </div>
                <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      row.statusBem === 'em uso'
                        ? 'bg-emerald-600'
                        : row.statusBem === 'em manutenção'
                          ? 'bg-amber-600'
                          : row.statusBem === 'defeito'
                            ? 'bg-red-600'
                            : row.statusBem === 'leilão'
                              ? 'bg-purple-700'
                              : 'bg-slate-500'
                    }`}
                    style={{ width: `${row.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Mode-specific Table */}
      {reportMode === 'consolidado' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h3 className="text-sm font-bold text-slate-900">
              Resumo Consolidado por Local / Setor
            </h3>
          </div>
          {sortedLocationRows.length === 0 ? (
            <p className="text-xs text-slate-500 p-8 text-center">
              Nenhum local / setor cadastrado para exibição.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[#EBF5EF] border-b border-[#C3E3CF] text-[#004222] font-semibold">
                  <tr>
                    <SortableTh label="Local / Setor" sortKey="setor" sortConfig={locSortConfig} onSort={toggleLocSort} className="px-4 py-3" />
                    <SortableTh label="Total de Bens" sortKey="totalBens" sortConfig={locSortConfig} onSort={toggleLocSort} align="right" className="px-4 py-3" />
                    <SortableTh label="Localizados" sortKey="localizados" sortConfig={locSortConfig} onSort={toggleLocSort} align="right" className="px-4 py-3" />
                    <SortableTh label="Não Localizados" sortKey="naoLocalizados" sortConfig={locSortConfig} onSort={toggleLocSort} align="right" className="px-4 py-3" />
                    <SortableTh label="Pendentes" sortKey="pendentes" sortConfig={locSortConfig} onSort={toggleLocSort} align="right" className="px-4 py-3" />
                    <th className="px-4 py-3 whitespace-nowrap">Situação</th>
                    <SortableTh label="Último Inventário" sortKey="ultimoInventario" sortConfig={locSortConfig} onSort={toggleLocSort} align="right" className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sortedLocationRows.map((row) => (
                    <tr
                      key={row.id}
                      className="odd:bg-white even:bg-[#F3F9F5] hover:bg-[#E6F3EB] transition-colors"
                    >
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">
                          <span className="font-mono-tabular text-[#006E3A] mr-1.5">{row.codigo}</span>
                          {row.setor}
                        </div>
                        <div className="text-[11px] text-slate-500">Resp.: {row.responsavel}</div>
                      </td>
                      <td className="px-4 py-3 font-mono-tabular text-right font-semibold text-slate-900">
                        {row.totalBens}
                      </td>
                      <td className="px-4 py-3 font-mono-tabular text-right font-semibold text-[#006E3A]">
                        {row.localizados}
                      </td>
                      <td
                        className={`px-4 py-3 font-mono-tabular text-right font-semibold ${
                          row.naoLocalizados > 0 ? 'text-red-700' : 'text-slate-600'
                        }`}
                      >
                        {row.naoLocalizados}
                      </td>
                      <td className="px-4 py-3 font-mono-tabular text-right text-amber-700 font-semibold">
                        {row.pendentes}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap font-semibold">
                        <span
                          className={
                            row.status === 'auditado'
                              ? 'text-[#006E3A]'
                              : row.status === 'em_andamento'
                                ? 'text-amber-700'
                                : 'text-slate-500'
                          }
                        >
                          {row.status === 'auditado'
                            ? 'Auditado'
                            : row.status === 'em_andamento'
                              ? 'Em andamento'
                              : 'Não auditado'}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono-tabular text-right text-slate-700">
                        {row.ultimoInventario}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              Relação de Bens do Local ({loadingLocalAssets ? '...' : sortedLocalAssets.length})
            </h3>
          </div>
          {loadingLocalAssets ? (
            <p className="text-xs text-slate-500 p-8 text-center">
              Carregando relação de bens deste local no banco de dados...
            </p>
          ) : sortedLocalAssets.length === 0 ? (
            <p className="text-xs text-slate-500 p-8 text-center">
              Nenhum bem patrimonial encontrado para este local.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[#EBF5EF] border-b border-[#C3E3CF] text-[#004222] font-semibold">
                  <tr>
                    <SortableTh label="Tombo" sortKey="tombo" sortConfig={localAssetSortConfig} onSort={toggleLocalAssetSort} className="px-4 py-3" />
                    <SortableTh label="Descrição" sortKey="descricao" sortConfig={localAssetSortConfig} onSort={toggleLocalAssetSort} className="px-4 py-3" />
                    <SortableTh label="Localização Física" sortKey="localizacaoFisica" sortConfig={localAssetSortConfig} onSort={toggleLocalAssetSort} className="px-4 py-3" />
                    <SortableTh label="Estado" sortKey="estadoBem" sortConfig={localAssetSortConfig} onSort={toggleLocalAssetSort} className="px-4 py-3" />
                    <SortableTh label="Status do Bem" sortKey="statusBem" sortConfig={localAssetSortConfig} onSort={toggleLocalAssetSort} className="px-4 py-3" />
                    <th className="px-4 py-3 whitespace-nowrap">Conferência</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sortedLocalAssets.map((a) => {
                    const chk = checkOutcomeByAssetId.get(a.id);
                    const statusLabel =
                      chk?.resultado === 'conferido'
                        ? 'Localizado'
                        : chk?.resultado === 'conferido_manual'
                          ? 'Localizado (Tombo Manual)'
                          : chk?.resultado === 'divergencia'
                            ? 'Localizado (Divergência)'
                            : chk?.resultado === 'nao_localizado'
                              ? 'Não Localizado'
                              : 'Pendente';
                    const statusColor =
                      chk?.resultado === 'conferido' ||
                      chk?.resultado === 'conferido_manual' ||
                      chk?.resultado === 'divergencia'
                        ? 'text-[#006E3A]'
                        : chk?.resultado === 'nao_localizado'
                          ? 'text-red-700'
                          : 'text-slate-500';
                    return (
                      <tr
                        key={a.id}
                        className="odd:bg-white even:bg-[#F3F9F5] hover:bg-[#E6F3EB] transition-colors"
                      >
                        <td className="px-4 py-2.5 font-mono-tabular font-semibold text-[#004222] whitespace-nowrap">
                          {a.tombo}
                        </td>
                        <td className="px-4 py-2.5 text-slate-800">{a.descricao}</td>
                        <td className="px-4 py-2.5 text-slate-600">{a.localizacaoFisica || '—'}</td>
                        <td className="px-4 py-2.5 capitalize text-slate-800">{a.estadoBem}</td>
                        <td className="px-4 py-2.5 capitalize text-slate-700">{a.statusBem}</td>
                        <td className={`px-4 py-2.5 font-semibold whitespace-nowrap ${statusColor}`}>
                          {statusLabel}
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
    </div>
  );
};
