import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowRightLeft,
  Calendar,
  Download,
  FileSpreadsheet,
  Printer,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { exportTransfersToCSV, exportTransfersToExcel } from '../lib/excel';
import {
  AssetTransfer,
  Commission,
  formatDateBR,
  Sector,
  toDateObj,
  toMillis,
} from '../types';
import { SortableTh, useTableSort } from './SortableTh';

interface TransferReportViewProps {
  workspaceName: string;
  transfers: AssetTransfer[];
  commissions: Commission[];
  sectors: Sector[];
  loading?: boolean;
  onRefreshTransfers?: () => Promise<void>;
}

type TransferSortKey =
  | 'transferredAt'
  | 'tombo'
  | 'descricao'
  | 'setorOrigemNome'
  | 'setorDestinoNome'
  | 'conferidoPor';

export const TransferReportView: React.FC<TransferReportViewProps> = ({
  workspaceName,
  transfers,
  commissions,
  sectors,
  loading = false,
  onRefreshTransfers,
}) => {
  const [commissionFilter, setCommissionFilter] = useState<string>('todas');
  const [originFilter, setOriginFilter] = useState<string>('todos');
  const [destFilter, setDestFilter] = useState<string>('todos');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [search, setSearch] = useState<string>('');
  const [refreshing, setRefreshing] = useState(false);
  const [printingTransfer, setPrintingTransfer] = useState<AssetTransfer | null>(null);

  const sectorOptions = useMemo(() => {
    const seen = new Map<string, string>();
    const add = (name?: string) => {
      const clean = (name || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!seen.has(key)) seen.set(key, clean);
    };
    sectors.forEach((s) => add(s.nome));
    transfers.forEach((t) => {
      add(t.setorOrigemNome);
      add(t.setorDestinoNome);
    });
    return Array.from(seen.values()).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [sectors, transfers]);

  const sortedCommissions = useMemo(
    () => [...commissions].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    [commissions],
  );

  const filteredTransfers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const startMs = startDate ? new Date(`${startDate}T00:00:00`).getTime() : null;
    const endMs = endDate ? new Date(`${endDate}T23:59:59.999`).getTime() : null;

    return transfers.filter((tr) => {
      if (commissionFilter !== 'todas') {
        if ((tr.commissionId || '') !== commissionFilter) return false;
      }
      if (originFilter !== 'todos') {
        if (tr.setorOrigemNome.trim().toLowerCase() !== originFilter.toLowerCase()) {
          return false;
        }
      }
      if (destFilter !== 'todos') {
        if (tr.setorDestinoNome.trim().toLowerCase() !== destFilter.toLowerCase()) {
          return false;
        }
      }
      const ms = toMillis(tr.transferredAt);
      if (startMs !== null && (!ms || ms < startMs)) return false;
      if (endMs !== null && (!ms || ms > endMs)) return false;
      if (!q) return true;

      return (
        tr.tombo.toLowerCase().includes(q) ||
        tr.descricao.toLowerCase().includes(q) ||
        tr.setorOrigemNome.toLowerCase().includes(q) ||
        (tr.localOrigem || '').toLowerCase().includes(q) ||
        tr.setorDestinoNome.toLowerCase().includes(q) ||
        tr.localDestino.toLowerCase().includes(q) ||
        tr.conferidoPor.toLowerCase().includes(q) ||
        (tr.commissionNome || '').toLowerCase().includes(q) ||
        (tr.observacao || '').toLowerCase().includes(q)
      );
    });
  }, [transfers, commissionFilter, originFilter, destFilter, startDate, endDate, search]);

  const sortAccessors = useMemo<
    Record<TransferSortKey, (item: AssetTransfer) => string | number | null | undefined>
  >(
    () => ({
      transferredAt: (item) => toMillis(item.transferredAt),
      tombo: (item) => item.tombo,
      descricao: (item) => item.descricao,
      setorOrigemNome: (item) => item.setorOrigemNome,
      setorDestinoNome: (item) => item.setorDestinoNome,
      conferidoPor: (item) => item.conferidoPor,
    }),
    [],
  );

  const { sortedItems, sortConfig, toggleSort } = useTableSort<AssetTransfer, TransferSortKey>(
    filteredTransfers,
    sortAccessors,
    'transferredAt',
    'desc',
  );

  const metrics = useMemo(() => {
    const origins = new Set<string>();
    const destinations = new Set<string>();
    let latestMs = 0;

    filteredTransfers.forEach((tr) => {
      if (tr.setorOrigemNome) origins.add(tr.setorOrigemNome.trim().toLowerCase());
      if (tr.setorDestinoNome) destinations.add(tr.setorDestinoNome.trim().toLowerCase());
      const ms = toMillis(tr.transferredAt);
      if (ms > latestMs) latestMs = ms;
    });

    return {
      total: filteredTransfers.length,
      originsCount: origins.size,
      destinationsCount: destinations.size,
      latestDate: latestMs ? new Date(latestMs).toLocaleDateString('pt-BR') : '—',
    };
  }, [filteredTransfers]);

  const hasActiveFilters =
    commissionFilter !== 'todas' ||
    originFilter !== 'todos' ||
    destFilter !== 'todos' ||
    Boolean(startDate) ||
    Boolean(endDate) ||
    Boolean(search.trim());

  const handleClearFilters = () => {
    setCommissionFilter('todas');
    setOriginFilter('todos');
    setDestFilter('todos');
    setStartDate('');
    setEndDate('');
    setSearch('');
  };

  const handleRefresh = async () => {
    if (!onRefreshTransfers) return;
    setRefreshing(true);
    try {
      await onRefreshTransfers();
    } finally {
      setRefreshing(false);
    }
  };

  const selectedCommissionName =
    commissionFilter === 'todas'
      ? 'Todas as Comissões'
      : sortedCommissions.find((c) => c.id === commissionFilter)?.nome || 'Comissão';

  return (
    <div className="space-y-5">
      {/* Main Report Container (hidden from print only when individual Guia modal is open) */}
      <div className={`space-y-5 ${printingTransfer ? 'no-print' : ''}`}>
        {/* Print-only Header */}
        <div className="hidden print:block border-b border-slate-300 pb-3">
          <p className="text-xs font-bold uppercase tracking-wider text-[#006E3A]">
            {workspaceName || 'Inventário SAP'}
          </p>
          <h1 className="text-lg font-bold text-slate-900">
            Relatório Específico de Transferências Patrimoniais
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Comissão: {selectedCommissionName}
            {startDate || endDate
              ? ` · Período: ${startDate ? formatDateBR(startDate) : 'início'} até ${endDate ? formatDateBR(endDate) : 'hoje'}`
              : ''}
            {' · '}Emitido em {new Date().toLocaleString('pt-BR')}
          </p>
        </div>

        {/* Header & Action Bar */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print">
          <div>
            <h2 className="text-base font-bold text-[#004222] flex items-center gap-2">
              <ArrowRightLeft className="w-4 h-4 text-[#006E3A]" />
              Relatório de Transferências Entre Setores
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Histórico completo de bens localizados em setores divergentes e transferidos durante a conferência in loco.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onRefreshTransfers && (
              <button
                type="button"
                disabled={refreshing || loading}
                onClick={() => void handleRefresh()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshing || loading ? 'animate-spin' : ''}`} />
                Atualizar
              </button>
            )}
            <button
              type="button"
              disabled={sortedItems.length === 0}
              onClick={() => exportTransfersToExcel(sortedItems)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#004D28] bg-white border border-[#C3E3CF] rounded-lg hover:bg-[#E8F5ED] disabled:opacity-40 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#006E3A]" />
              Excel (.xlsx)
            </button>
            <button
              type="button"
              disabled={sortedItems.length === 0}
              onClick={() => exportTransfersToCSV(sortedItems)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
            <button
              type="button"
              disabled={sortedItems.length === 0}
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] disabled:opacity-40 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir Relatório
            </button>
          </div>
        </div>

        {/* Filters */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 no-print">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="lg:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Pesquisar (tombo, descrição, local ou responsável)
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Ex: PAT-00123, Cadeira, Sala 02..."
                  className="w-full pl-8 pr-8 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Comissão
              </label>
              <select
                value={commissionFilter}
                onChange={(e) => setCommissionFilter(e.target.value)}
                className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#006E3A]"
              >
                <option value="todas">Todas as comissões</option>
                {sortedCommissions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Setor de Origem
              </label>
              <select
                value={originFilter}
                onChange={(e) => setOriginFilter(e.target.value)}
                className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#006E3A]"
              >
                <option value="todos">Todos de origem</option>
                {sectorOptions.map((nome) => (
                  <option key={nome} value={nome}>
                    {nome}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Setor de Destino
              </label>
              <select
                value={destFilter}
                onChange={(e) => setDestFilter(e.target.value)}
                className="w-full px-2.5 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#006E3A]"
              >
                <option value="todos">Todos de destino</option>
                {sectorOptions.map((nome) => (
                  <option key={nome} value={nome}>
                    {nome}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1 font-semibold text-slate-600">
                <Calendar className="w-3.5 h-3.5 text-[#006E3A]" />
                Período:
              </span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
              />
              <span className="text-slate-400">até</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-mono-tabular border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
              />
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="text-xs font-semibold text-red-700 hover:underline cursor-pointer"
              >
                Limpar filtros
              </button>
            )}
          </div>
        </div>

        {/* Summary Metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Transferências Listadas
            </span>
            <span className="block font-mono-tabular text-2xl font-extrabold text-[#004222] mt-1">
              {metrics.total}
            </span>
            <span className="text-[11px] text-slate-500">
              de {transfers.length} no histórico geral
            </span>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Setores de Origem
            </span>
            <span className="block font-mono-tabular text-2xl font-extrabold text-red-700 mt-1">
              {metrics.originsCount}
            </span>
            <span className="text-[11px] text-slate-500">unidades cedentes</span>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Setores de Destino
            </span>
            <span className="block font-mono-tabular text-2xl font-extrabold text-[#006E3A] mt-1">
              {metrics.destinationsCount}
            </span>
            <span className="text-[11px] text-slate-500">unidades receptoras</span>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Última Movimentação
            </span>
            <span className="block font-mono-tabular text-xl font-extrabold text-slate-800 mt-1.5">
              {metrics.latestDate}
            </span>
            <span className="text-[11px] text-slate-500">registro mais recente</span>
          </div>
        </div>

        {/* Transfers Table */}
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {sortedItems.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <ArrowRightLeft className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-800">
                Nenhuma transferência patrimonial encontrada
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {transfers.length === 0
                  ? 'Quando um membro da comissão confirmar um tombo localizado em outro setor durante a conferência in loco, o histórico completo aparecerá aqui.'
                  : 'Ajuste os filtros aplicados para visualizar os registros.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[#EBF5EF] border-b border-[#C3E3CF] text-[#004222]">
                  <tr>
                    <SortableTh
                      label="Data / Hora"
                      sortKey="transferredAt"
                      sortConfig={sortConfig}
                      onSort={toggleSort}
                      className="px-3.5 py-3"
                    />
                    <SortableTh
                      label="Tombo"
                      sortKey="tombo"
                      sortConfig={sortConfig}
                      onSort={toggleSort}
                      className="px-3 py-3"
                    />
                    <SortableTh
                      label="Descrição do Bem"
                      sortKey="descricao"
                      sortConfig={sortConfig}
                      onSort={toggleSort}
                      className="px-3 py-3"
                    />
                    <SortableTh
                      label="Origem (Anterior)"
                      sortKey="setorOrigemNome"
                      sortConfig={sortConfig}
                      onSort={toggleSort}
                      className="px-3 py-3"
                    />
                    <SortableTh
                      label="Destino (Atual)"
                      sortKey="setorDestinoNome"
                      sortConfig={sortConfig}
                      onSort={toggleSort}
                      className="px-3 py-3"
                    />
                    <SortableTh
                      label="Responsável / Comissão"
                      sortKey="conferidoPor"
                      sortConfig={sortConfig}
                      onSort={toggleSort}
                      className="px-3 py-3"
                    />
                    <th className="px-3 py-3">Observação</th>
                    <th className="px-3.5 py-3 text-right no-print">Guia</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sortedItems.map((tr) => {
                    const dt = toDateObj(tr.transferredAt);
                    return (
                      <tr key={tr.id} className="align-top">
                        <td className="px-3.5 py-3 font-mono-tabular whitespace-nowrap text-slate-700">
                          {dt ? (
                            <>
                              <span className="font-semibold block">
                                {dt.toLocaleDateString('pt-BR')}
                              </span>
                              <span className="text-[11px] text-slate-500">
                                {dt.toLocaleTimeString('pt-BR', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-3 py-3 font-mono-tabular font-bold text-[#004222] whitespace-nowrap">
                          {tr.tombo}
                        </td>
                        <td className="px-3 py-3 max-w-[260px]">
                          <p className="font-medium text-slate-900 line-clamp-2">{tr.descricao}</p>
                          <span className="text-[11px] capitalize text-slate-500">
                            {tr.estadoBem} · {tr.statusBem}
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <span className="font-semibold text-red-800 block">
                            {tr.setorOrigemNome}
                          </span>
                          <span className="text-[11px] text-slate-500 block">
                            {tr.localOrigem || 'Sem local cadastrado'}
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-start gap-1">
                            <ArrowRight className="w-3.5 h-3.5 text-[#006E3A] shrink-0 mt-0.5 hidden xl:block" />
                            <div>
                              <span className="font-semibold text-[#006E3A] block">
                                {tr.setorDestinoNome}
                              </span>
                              <span className="text-[11px] text-slate-600 block">
                                {tr.localDestino}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <span className="font-medium text-slate-900 block">
                            {tr.conferidoPor}
                          </span>
                          {tr.commissionNome && (
                            <span className="text-[11px] text-slate-500 block">
                              {tr.commissionNome}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-slate-600 max-w-[200px]">
                          {tr.observacao || '—'}
                        </td>
                        <td className="px-3.5 py-3 text-right no-print">
                          <button
                            type="button"
                            onClick={() => setPrintingTransfer(tr)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] cursor-pointer whitespace-nowrap"
                          >
                            <Printer className="w-3 h-3" />
                            Ver Guia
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
      </div>

      {/* Modal: Guia / Termo Específico de Transferência Patrimonial */}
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
    </div>
  );
};
