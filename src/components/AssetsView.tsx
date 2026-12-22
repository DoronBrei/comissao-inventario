import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Edit2,
  FileSpreadsheet,
  ListFilter,
  Package,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { api, ApiClientError } from '../lib/api';
import {
  Asset,
  AssetClassificationBucket,
  ESTADOS_BEM,
  EstadoBem,
  LIMITS,
  Sector,
  STATUS_ADMINISTRATIVO,
  STATUS_BEM,
  StatusBem,
  WorkspaceRole,
} from '../types';
import { SortConfig, SortableTh } from './SortableTh';

const TABLE_PAGE_SIZE = 50;

interface AssetsViewProps {
  workspaceId: string;
  role: WorkspaceRole;
  totalAssetsCount: number;
  assetCountsBySector: Record<string, number>;
  assetClassificationBuckets: AssetClassificationBucket[];
  onAssetsMutated?: () => void | Promise<void>;
  sectors: Sector[];
  onOpenImportExport: (tab: 'import' | 'export') => void;
}

type AssetSortKey =
  | 'tombo'
  | 'descricao'
  | 'setor'
  | 'localizacaoFisica'
  | 'status'
  | 'estadoBem'
  | 'statusBem';

const emptyForm = {
  setor: '',
  setorId: '',
  descricao: '',
  dataTombamento: new Date().toISOString().slice(0, 10),
  tombo: '',
  numeroNotaFiscal: '',
  dataNf: '',
  notaEmpenho: '',
  status: 'Tombado',
  placa: '',
  chassi: '',
  localizacaoFisica: '',
  estadoBem: 'bom' as EstadoBem,
  statusBem: 'em uso' as StatusBem,
};

export const AssetsView: React.FC<AssetsViewProps> = ({
  workspaceId,
  role,
  totalAssetsCount,
  assetCountsBySector,
  assetClassificationBuckets,
  onAssetsMutated,
  sectors,
  onOpenImportExport,
}) => {
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [filterSetor, setFilterSetor] = useState('todos');
  const [filterEstado, setFilterEstado] = useState('todos');
  const [filterStatusBem, setFilterStatusBem] = useState('todos');
  const [sortConfig, setSortConfig] = useState<SortConfig<AssetSortKey>>({
    key: 'tombo',
    direction: 'asc',
  });

  const [hasQueried, setHasQueried] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [items, setItems] = useState<Asset[]>([]);
  const [totalFiltered, setTotalFiltered] = useState(0);
  const [loading, setLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [tomboError, setTomboError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const canWrite = role === 'admin' || role === 'comissao';

  // Build complete sector options from registered sectors + distinct asset sectors in DB
  const uniqueSectors = useMemo(() => {
    const names = new Set<string>(sectors.map((s) => s.nome));
    Object.keys(assetCountsBySector).forEach((name) => {
      if (name) names.add(name);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [sectors, assetCountsBySector]);

  // Complete workspace numerical summary from SQL buckets
  const summaryStats = useMemo(() => {
    let emUso = 0;
    let atencao = 0;
    let bomOtimo = 0;
    for (const b of assetClassificationBuckets) {
      if (b.statusBem === 'em uso') emUso += b.count;
      if (b.statusBem === 'defeito' || b.statusBem === 'em manutenção' || b.statusBem === 'leilão') {
        atencao += b.count;
      }
      if (b.estadoBem === 'bom' || b.estadoBem === 'ótimo') {
        bomOtimo += b.count;
      }
    }
    return {
      totalSectorsWithAssets: Object.keys(assetCountsBySector).filter((k) => (assetCountsBySector[k] || 0) > 0).length,
      emUso,
      atencao,
      bomOtimo,
    };
  }, [assetClassificationBuckets, assetCountsBySector]);

  const fetchPage = useCallback(
    async (opts: {
      page: number;
      search: string;
      setor: string;
      estado: string;
      statusBem: string;
      sort: SortConfig<AssetSortKey>;
    }) => {
      if (!workspaceId) return;
      setLoading(true);
      setActionError(null);
      try {
        const matchedSector =
          opts.setor !== 'todos'
            ? sectors.find((s) => s.nome.toLowerCase() === opts.setor.trim().toLowerCase())
            : undefined;
        const res = await api.queryAssets(workspaceId, {
          search: opts.search.trim() || undefined,
          setor: opts.setor !== 'todos' ? opts.setor : undefined,
          setorId: matchedSector?.id,
          estado: opts.estado !== 'todos' ? opts.estado : undefined,
          statusBem: opts.statusBem !== 'todos' ? opts.statusBem : undefined,
          sortBy: opts.sort?.key || 'tombo',
          sortDir: opts.sort?.direction || 'asc',
          limit: TABLE_PAGE_SIZE,
          offset: (opts.page - 1) * TABLE_PAGE_SIZE,
        });
        setItems(res.items);
        setTotalFiltered(res.totalFiltered);
      } catch (err) {
        setActionError(
          err instanceof Error ? err.message : 'Erro ao consultar bens no banco de dados.',
        );
      } finally {
        setLoading(false);
      }
    },
    [workspaceId, sectors],
  );

  useEffect(() => {
    if (!hasQueried) return;
    void fetchPage({
      page: currentPage,
      search: appliedSearch,
      setor: filterSetor,
      estado: filterEstado,
      statusBem: filterStatusBem,
      sort: sortConfig,
    });
  }, [hasQueried, currentPage, appliedSearch, filterSetor, filterEstado, filterStatusBem, sortConfig, fetchPage]);

  const triggerSearch = (overrideSearch?: string) => {
    const nextSearch = overrideSearch !== undefined ? overrideSearch : searchInput;
    setAppliedSearch(nextSearch);
    setCurrentPage(1);
    setHasQueried(true);
  };

  const handleClearQuery = () => {
    setSearchInput('');
    setAppliedSearch('');
    setFilterSetor('todos');
    setFilterEstado('todos');
    setFilterStatusBem('todos');
    setCurrentPage(1);
    setItems([]);
    setTotalFiltered(0);
    setHasQueried(false);
  };

  const toggleSort = (key: AssetSortKey) => {
    setCurrentPage(1);
    setSortConfig((prev) => {
      if (prev?.key === key) {
        return { key, direction: prev.direction === 'asc' ? 'desc' : 'asc' };
      }
      return { key, direction: 'asc' };
    });
    if (!hasQueried) setHasQueried(true);
  };

  const totalPages = Math.max(1, Math.ceil(totalFiltered / TABLE_PAGE_SIZE));

  const openCreate = () => {
    setEditingId(null);
    setTomboError(null);
    const defaultSub = sectors[0]?.subSetores?.[0] || sectors[0]?.localizacaoPadrao || '';
    setForm({
      ...emptyForm,
      setor: sectors[0]?.nome || '',
      setorId: sectors[0]?.id || '',
      localizacaoFisica: defaultSub,
    });
    setModalOpen(true);
  };

  const openEdit = (asset: Asset) => {
    setEditingId(asset.id);
    setTomboError(null);
    setForm({
      setor: asset.setor,
      setorId: asset.setorId || '',
      descricao: asset.descricao,
      dataTombamento: asset.dataTombamento || '',
      tombo: asset.tombo,
      numeroNotaFiscal: asset.numeroNotaFiscal || '',
      dataNf: asset.dataNf || '',
      notaEmpenho: asset.notaEmpenho || '',
      status: asset.status,
      placa: asset.placa || '',
      chassi: asset.chassi || '',
      localizacaoFisica: asset.localizacaoFisica || '',
      estadoBem: asset.estadoBem,
      statusBem: asset.statusBem,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;

    setTomboError(null);
    setSaving(true);

    const payload = {
      setor: form.setor.trim().slice(0, LIMITS.NAME_MAX) || 'Sem Setor',
      setorId: form.setorId.slice(0, 128),
      descricao: form.descricao.trim().slice(0, LIMITS.DESC_MAX),
      dataTombamento: form.dataTombamento.slice(0, 20),
      tombo: form.tombo.trim().slice(0, LIMITS.TOMBO_MAX),
      numeroNotaFiscal: form.numeroNotaFiscal.trim().slice(0, LIMITS.NF_MAX),
      dataNf: form.dataNf.slice(0, 20),
      notaEmpenho: form.notaEmpenho.trim().slice(0, LIMITS.EMPENHO_MAX),
      status: form.status.trim().slice(0, 40) || 'Tombado',
      placa: form.placa.trim().toUpperCase().slice(0, LIMITS.PLACA_MAX),
      chassi: form.chassi.trim().toUpperCase().slice(0, LIMITS.CHASSI_MAX),
      localizacaoFisica: form.localizacaoFisica.trim().slice(0, LIMITS.LOCALIZACAO_MAX),
      estadoBem: form.estadoBem,
      statusBem: form.statusBem,
    };

    try {
      if (editingId) {
        await api.updateAsset(workspaceId, editingId, payload);
      } else {
        await api.createAsset(workspaceId, payload);
      }
      setModalOpen(false);
      await onAssetsMutated?.();
      if (hasQueried) {
        await fetchPage({
          page: currentPage,
          search: appliedSearch,
          setor: filterSetor,
          estado: filterEstado,
          statusBem: filterStatusBem,
          sort: sortConfig,
        });
      }
    } catch (error) {
      setTomboError(
        error instanceof ApiClientError || error instanceof Error
          ? error.message
          : 'Erro ao salvar bem patrimonial.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!canWrite) return;
    setActionError(null);
    try {
      await api.deleteAsset(workspaceId, id);
      await onAssetsMutated?.();
      if (hasQueried) {
        await fetchPage({
          page: currentPage,
          search: appliedSearch,
          setor: filterSetor,
          estado: filterEstado,
          statusBem: filterStatusBem,
          sort: sortConfig,
        });
      }
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Erro ao excluir bem patrimonial.',
      );
    }
  };

  const estadoTextClass = (estado: EstadoBem) => {
    if (estado === 'ótimo') return 'text-emerald-700 font-semibold';
    if (estado === 'bom') return 'text-[#006E3A] font-medium';
    if (estado === 'regular') return 'text-amber-700 font-medium';
    return 'text-red-700 font-semibold';
  };

  const statusBemTextClass = (st: StatusBem) => {
    if (st === 'em uso') return 'text-emerald-700';
    if (st === 'em manutenção') return 'text-amber-700';
    if (st === 'defeito') return 'text-red-700';
    if (st === 'leilão') return 'text-purple-800';
    return 'text-slate-600';
  };

  return (
    <div className="space-y-6">
      {actionError && (
        <div className="flex items-center justify-between gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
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

      {/* Real Numerical Overview Cards (always complete from DB) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Total de Bens Cadastrados</p>
          <p className="text-2xl font-bold font-mono-tabular text-[#004222] mt-1">{totalAssetsCount}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Setores com Patrimônio</p>
          <p className="text-2xl font-bold font-mono-tabular text-slate-900 mt-1">
            {summaryStats.totalSectorsWithAssets}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Em Uso</p>
          <p className="text-2xl font-bold font-mono-tabular text-[#006E3A] mt-1">
            {summaryStats.emUso}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs text-slate-500">Estado Bom ou Ótimo</p>
          <p className="text-2xl font-bold font-mono-tabular text-slate-900 mt-1">
            {summaryStats.bomOtimo}
          </p>
        </div>
      </div>

      {/* On-Demand Search & Filter Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-white border border-slate-200 rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  triggerSearch();
                }
              }}
              placeholder="Tombo, descrição ou localização..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#006E3A]/20 focus:border-[#006E3A]"
            />
          </div>

          <select
            value={filterSetor}
            onChange={(e) => {
              setFilterSetor(e.target.value);
              setCurrentPage(1);
              setHasQueried(true);
            }}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-[#F4F9F6] border border-[#C3E3CF] rounded-lg focus:outline-none focus:border-[#006E3A]"
          >
            <option value="todos">Todos os setores</option>
            {uniqueSectors.map((s) => (
              <option key={s} value={s}>
                {s}
                {typeof assetCountsBySector[s] === 'number' ? ` (${assetCountsBySector[s]})` : ''}
              </option>
            ))}
          </select>

          <select
            value={filterEstado}
            onChange={(e) => {
              setFilterEstado(e.target.value);
              setCurrentPage(1);
              setHasQueried(true);
            }}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-[#F4F9F6] border border-[#C3E3CF] rounded-lg focus:outline-none focus:border-[#006E3A]"
          >
            <option value="todos">Estado: todos</option>
            {ESTADOS_BEM.map((est) => (
              <option key={est} value={est}>
                Estado: {est}
              </option>
            ))}
          </select>

          <select
            value={filterStatusBem}
            onChange={(e) => {
              setFilterStatusBem(e.target.value);
              setCurrentPage(1);
              setHasQueried(true);
            }}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-[#F4F9F6] border border-[#C3E3CF] rounded-lg focus:outline-none focus:border-[#006E3A]"
          >
            <option value="todos">Status do bem: todos</option>
            {STATUS_BEM.map((sb) => (
              <option key={sb} value={sb}>
                {sb}
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={loading}
            onClick={() => triggerSearch()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Search className="w-3.5 h-3.5 text-[#006E3A]" />
            {loading ? 'Consultando...' : 'Consultar'}
          </button>

          {hasQueried && (
            <button
              type="button"
              onClick={handleClearQuery}
              className="px-3 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Limpar
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onOpenImportExport('import')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#006E3A]" />
            Excel / CSV
          </button>
          {canWrite && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Novo Bem
            </button>
          )}
        </div>
      </div>

      {/* On-Demand Prompt vs Paginated Result Table */}
      {!hasQueried ? (
        <div className="bg-white border border-[#C3E3CF] rounded-xl p-10 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-[#E8F5ED] text-[#006E3A] flex items-center justify-center mx-auto">
            <Package className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-lg mx-auto">
            <h3 className="text-sm font-bold text-[#004222]">Consulta Sob Demanda de Patrimônio</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Para manter a navegação leve mesmo com grandes acervos ({totalAssetsCount} bens no banco), digite um tombo ou descrição acima, selecione um setor/filtro ou clique abaixo para listar de forma paginada ({TABLE_PAGE_SIZE} registros por página).
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => triggerSearch('')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] cursor-pointer"
            >
              <ListFilter className="w-4 h-4" />
              Listar Todos (Paginado)
            </button>
            {canWrite && (
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Cadastrar Bem
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs text-slate-600">
            <span>
              Exibindo <strong className="font-mono-tabular text-slate-900">{items.length}</strong> nesta página ·{' '}
              <strong className="font-mono-tabular text-slate-900">{totalFiltered}</strong> encontrado(s) de{' '}
              <strong className="font-mono-tabular text-slate-900">{totalAssetsCount}</strong> no banco de dados
            </span>
            {loading && <span className="text-[#006E3A] font-semibold">Consultando banco...</span>}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {loading && items.length === 0 ? (
              <div className="p-12 text-center text-xs text-slate-600">
                Consultando bens patrimoniais no banco de dados...
              </div>
            ) : items.length === 0 ? (
              <div className="p-12 text-center">
                <p className="text-sm font-semibold text-slate-900">Nenhum bem patrimonial encontrado</p>
                <p className="text-xs text-slate-500 mt-1">
                  Ajuste os filtros de busca ou cadastre um novo bem.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-[#EBF5EF] border-b border-[#C3E3CF] text-[#004222] font-semibold">
                    <tr>
                      <SortableTh label="Tombo" sortKey="tombo" sortConfig={sortConfig} onSort={toggleSort} className="px-3.5 py-3" />
                      <SortableTh label="Descrição" sortKey="descricao" sortConfig={sortConfig} onSort={toggleSort} className="px-3.5 py-3" />
                      <SortableTh label="Setor" sortKey="setor" sortConfig={sortConfig} onSort={toggleSort} className="px-3.5 py-3" />
                      <SortableTh label="Localização Física" sortKey="localizacaoFisica" sortConfig={sortConfig} onSort={toggleSort} className="px-3.5 py-3" />
                      <SortableTh label="Status" sortKey="status" sortConfig={sortConfig} onSort={toggleSort} className="px-3.5 py-3" />
                      <SortableTh label="Estado do Bem" sortKey="estadoBem" sortConfig={sortConfig} onSort={toggleSort} className="px-3.5 py-3" />
                      <SortableTh label="Status do Bem" sortKey="statusBem" sortConfig={sortConfig} onSort={toggleSort} className="px-3.5 py-3" />
                      {canWrite && <th className="px-3.5 py-3 whitespace-nowrap text-right">Ações</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {items.map((item) => (
                      <tr key={item.id} className="odd:bg-white even:bg-[#F3F9F5] hover:bg-[#E6F3EB] transition-colors">
                        <td className="px-3.5 py-2.5 font-mono-tabular font-semibold text-[#004222] whitespace-nowrap">
                          {item.tombo}
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-800 min-w-[210px] max-w-[280px]">
                          <div className="truncate font-medium" title={item.descricao}>
                            {item.descricao}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-700 whitespace-nowrap">{item.setor}</td>
                        <td className="px-3.5 py-2.5 text-slate-600 whitespace-nowrap">
                          {item.localizacaoFisica || '—'}
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-700 whitespace-nowrap">{item.status}</td>
                        <td className={`px-3.5 py-2.5 capitalize whitespace-nowrap ${estadoTextClass(item.estadoBem)}`}>
                          {item.estadoBem}
                        </td>
                        <td className={`px-3.5 py-2.5 capitalize font-medium whitespace-nowrap ${statusBemTextClass(item.statusBem)}`}>
                          {item.statusBem}
                        </td>
                        {canWrite && (
                          <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => openEdit(item)}
                                className="p-1.5 text-slate-500 hover:text-[#006E3A] rounded-md hover:bg-[#E8F5ED] transition-colors cursor-pointer"
                                title="Editar bem"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDelete(item.id)}
                                className="p-1.5 text-slate-400 hover:text-red-700 rounded-md hover:bg-red-50 transition-colors cursor-pointer"
                                title="Excluir bem"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {totalFiltered > TABLE_PAGE_SIZE && (
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-[#F4F9F6] border-t border-[#DCECE2] text-xs text-slate-700">
                <span className="font-mono-tabular">
                  Página <strong>{currentPage}</strong> de <strong>{totalPages}</strong> ({totalFiltered} registros)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={currentPage <= 1 || loading}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#004D28] bg-white border border-[#C3E3CF] rounded-lg hover:bg-[#E8F5ED] disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Anterior
                  </button>
                  <button
                    type="button"
                    disabled={currentPage >= totalPages || loading}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#004D28] bg-white border border-[#C3E3CF] rounded-lg hover:bg-[#E8F5ED] disabled:opacity-40 cursor-pointer"
                  >
                    Próxima
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-3xl rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-slate-900">
                {editingId ? 'Editar Bem Patrimonial' : 'Cadastrar Novo Bem Patrimonial'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 overflow-y-auto space-y-4">
              {tomboError && (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{tomboError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tombo (Único) *</label>
                  <input
                    required
                    maxLength={LIMITS.TOMBO_MAX}
                    value={form.tombo}
                    onChange={(e) => {
                      setForm({ ...form, tombo: e.target.value });
                      if (tomboError) setTomboError(null);
                    }}
                    placeholder="Ex: PAT-2026-00105"
                    className={`w-full px-3 py-2 text-sm font-mono-tabular border rounded-lg focus:outline-none ${
                      tomboError ? 'border-red-500 focus:border-red-600' : 'border-slate-200 focus:border-[#006E3A]'
                    }`}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Descrição do Bem *</label>
                  <input
                    required
                    maxLength={LIMITS.DESC_MAX}
                    value={form.descricao}
                    onChange={(e) => setForm({ ...form, descricao: e.target.value })}
                    placeholder="Ex: Microcomputador Desktop, Mesa em L, Veículo Utilitário..."
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Setor *</label>
                  {sectors.length > 0 ? (
                    <select
                      required
                      value={form.setor}
                      onChange={(e) => {
                        const chosen = sectors.find((s) => s.nome === e.target.value);
                        const chosenSub = chosen?.subSetores?.[0] || chosen?.localizacaoPadrao || '';
                        setForm({
                          ...form,
                          setor: e.target.value,
                          setorId: chosen?.id || '',
                          localizacaoFisica: form.localizacaoFisica || chosenSub,
                        });
                      }}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                    >
                      <option value="">Selecione um setor</option>
                      {sectors.map((s) => (
                        <option key={s.id} value={s.nome}>
                          {s.nome}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      required
                      maxLength={LIMITS.NAME_MAX}
                      value={form.setor}
                      onChange={(e) => setForm({ ...form, setor: e.target.value })}
                      placeholder="Nome do setor"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Localização / Sub-Setor</label>
                  <input
                    list="sector-subsetores-list"
                    maxLength={LIMITS.LOCALIZACAO_MAX}
                    value={form.localizacaoFisica}
                    onChange={(e) => setForm({ ...form, localizacaoFisica: e.target.value })}
                    placeholder="Ex: Sala Gerente, Pátio 1..."
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                  <datalist id="sector-subsetores-list">
                    {(sectors.find((s) => s.nome === form.setor)?.subSetores || []).map((sub) => (
                      <option key={sub} value={sub} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Data Tombamento</label>
                  <input
                    type="date"
                    value={form.dataTombamento}
                    onChange={(e) => setForm({ ...form, dataTombamento: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nº Nota Fiscal</label>
                  <input
                    maxLength={LIMITS.NF_MAX}
                    value={form.numeroNotaFiscal}
                    onChange={(e) => setForm({ ...form, numeroNotaFiscal: e.target.value })}
                    placeholder="NF-00000"
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Data NF</label>
                  <input
                    type="date"
                    value={form.dataNf}
                    onChange={(e) => setForm({ ...form, dataNf: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nota Empenho</label>
                  <input
                    maxLength={LIMITS.EMPENHO_MAX}
                    value={form.notaEmpenho}
                    onChange={(e) => setForm({ ...form, notaEmpenho: e.target.value })}
                    placeholder="2026NE000001"
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Placa (se veículo)</label>
                  <input
                    maxLength={LIMITS.PLACA_MAX}
                    value={form.placa}
                    onChange={(e) => setForm({ ...form, placa: e.target.value })}
                    placeholder="ABC1D23"
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Chassi (se veículo)</label>
                  <input
                    maxLength={LIMITS.CHASSI_MAX}
                    value={form.chassi}
                    onChange={(e) => setForm({ ...form, chassi: e.target.value })}
                    placeholder="9BWZZZ377VT004251"
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Status Cadastral *</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  >
                    {STATUS_ADMINISTRATIVO.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Estado do Bem *</label>
                  <select
                    value={form.estadoBem}
                    onChange={(e) => setForm({ ...form, estadoBem: e.target.value as EstadoBem })}
                    className="w-full px-3 py-2 text-sm capitalize border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  >
                    {ESTADOS_BEM.map((est) => (
                      <option key={est} value={est}>
                        {est}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Status do Bem *</label>
                  <select
                    value={form.statusBem}
                    onChange={(e) => setForm({ ...form, statusBem: e.target.value as StatusBem })}
                    className="w-full px-3 py-2 text-sm capitalize border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  >
                    {STATUS_BEM.map((sb) => (
                      <option key={sb} value={sb}>
                        {sb}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Salvando...' : editingId ? 'Salvar Alterações' : 'Cadastrar Bem'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
