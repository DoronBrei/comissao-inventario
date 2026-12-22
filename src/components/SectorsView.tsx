import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Edit2,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { api, ApiClientError } from '../lib/api';
import {
  ActivityReport,
  AssetLocationBucket,
  AuditCheck,
  AuditSession,
  LIMITS,
  normalizeServidorNome,
  normalizeServidorQra,
  Sector,
  Servidor,
  toDateObj,
  toMillis,
  WorkspaceRole,
} from '../types';
import { SortableTh, useTableSort } from './SortableTh';

interface SectorsViewProps {
  workspaceId: string;
  role: WorkspaceRole;
  sectors: Sector[];
  assetLocationBuckets: AssetLocationBucket[];
  servidores: Servidor[];
  auditSessions: AuditSession[];
  activityReports: ActivityReport[];
  checksBySession: Record<string, AuditCheck[]>;
  checksLoading: boolean;
  onRefreshChecks: () => Promise<void>;
  onOpenSectorMobile: (sector: Sector) => void;
  onSectorCreated?: (created: Sector) => void;
  onSectorUpdated?: (updated: Sector) => void;
  onSectorDeleted?: (id: string) => void;
  onLocationMutated?: () => void;
}

function parseSubSetoresInput(raw: string): string[] {
  return raw
    .split(/[,;\n]+/)
    .map((s) => s.trim().slice(0, 120))
    .filter(Boolean);
}

function mergeUniqueSubSetores(existing: string[], additions: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of [...existing, ...additions]) {
    const clean = item.trim().slice(0, 120);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(clean);
    }
    if (result.length >= LIMITS.SUBSETORES_ARRAY_MAX) break;
  }
  return result;
}

type SectorAuditStatus = 'auditado' | 'em_andamento' | 'nao_auditado';

interface SectorRow {
  sector: Sector;
  patrimonioQtd: number;
  localizadosQtd: number;
  naoLocalizadosQtd: number;
  status: SectorAuditStatus;
  ultimoInventarioAno: string;
}

export const SectorsView: React.FC<SectorsViewProps> = ({
  workspaceId,
  role,
  sectors,
  assetLocationBuckets,
  servidores,
  auditSessions,
  activityReports,
  checksBySession,
  checksLoading,
  onRefreshChecks,
  onOpenSectorMobile,
  onSectorCreated,
  onSectorUpdated,
  onSectorDeleted,
  onLocationMutated,
}) => {
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleteMotivo, setDeleteMotivo] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);

  const [codigo, setCodigo] = useState('');
  const [nome, setNome] = useState('');
  const [subSetores, setSubSetores] = useState<string[]>([]);
  const [subSetorInput, setSubSetorInput] = useState('');
  const [responsavelId, setResponsavelId] = useState('');
  const [responsavelNome, setResponsavelNome] = useState('');
  const [responsavelMatricula, setResponsavelMatricula] = useState('');
  const [responsavelSearch, setResponsavelSearch] = useState('');
  const [descricao, setDescricao] = useState('');

  // Sub-setor (local) edit & delete with asset usage warning
  const [editingSubIndex, setEditingSubIndex] = useState<number | null>(null);
  const [editingSubValue, setEditingSubValue] = useState('');
  const [locActionState, setLocActionState] = useState<{
    action: 'rename' | 'delete';
    index: number;
    oldLocation: string;
    newLocation?: string;
    applyToAssets: boolean;
    loadingUsage: boolean;
    applying: boolean;
    usage: { assetsCount: number; checksCount: number; untaggedCount: number } | null;
  } | null>(null);

  const canWrite = role === 'admin' || role === 'comissao';

  const getSectorSubList = (sector: Sector): string[] => {
    if (sector.subSetores && sector.subSetores.length > 0) return sector.subSetores;
    if (sector.localizacaoPadrao) return [sector.localizacaoPadrao];
    return [];
  };

  const sectorRows = useMemo<SectorRow[]>(() => {
    const sortedSessions = [...auditSessions].sort((a, b) => {
      const ta = toMillis(a.updatedAt) || toMillis(a.createdAt);
      const tb = toMillis(b.updatedAt) || toMillis(b.createdAt);
      return tb - ta;
    });

    return sectors.map((sector) => {
      const subs = getSectorSubList(sector).map((s) => s.toLowerCase());
      const sectorNameLower = sector.nome.trim().toLowerCase();

      const patrimonioQtd = assetLocationBuckets.reduce((acc, b) => {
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

      // Find matching audit sessions for this sector
      const matchingSessions = sortedSessions.filter(
        (s) =>
          s.setorId === sector.id ||
          s.setorNome.toLowerCase() === sectorNameLower ||
          s.setorNome.toLowerCase() === 'todos os setores',
      );
      const matchingSession = matchingSessions[0];

      // Deduplicate checks across sessions by assetId (newest session first)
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

      let localizadosQtd = 0;
      let finalizadosQtd = 0;
      let divergenciasQtd = 0;
      let naoLocalizadosQtd = 0;
      latestCheckByAsset.forEach((chk) => {
        if (chk.resultado === 'conferido' || chk.resultado === 'conferido_manual') {
          localizadosQtd += 1;
          finalizadosQtd += 1;
        } else if (chk.resultado === 'divergencia') {
          localizadosQtd += 1;
          divergenciasQtd += 1;
        } else if (chk.resultado === 'nao_localizado') {
          naoLocalizadosQtd += 1;
          finalizadosQtd += 1;
        }
      });

      // Determine latest inventory year from audit sessions or activity reports
      let ultimoInventarioAno = '—';
      const matchingReports = activityReports
        .filter((r) => r.setorNome.toLowerCase() === sectorNameLower)
        .sort((a, b) => b.dataRelatorio.localeCompare(a.dataRelatorio));
      const matchingReport = matchingReports[0];

      const hasClosedSession = matchingSessions.some((s) => s.status === 'encerrada');
      const hasAnyActivity =
        matchingSessions.length > 0 ||
        matchingReports.length > 0 ||
        finalizadosQtd + divergenciasQtd > 0;
      const pendentesQtd = Math.max(0, patrimonioQtd - finalizadosQtd);

      let status: SectorAuditStatus = 'nao_auditado';
      if (patrimonioQtd > 0) {
        if (pendentesQtd === 0) {
          status = 'auditado';
        } else if (hasAnyActivity) {
          status = 'em_andamento';
        }
      } else if (hasClosedSession || matchingReports.length > 0) {
        status = 'auditado';
      } else if (hasAnyActivity) {
        status = 'em_andamento';
      }

      const sessionDate =
        toDateObj(matchingSession?.updatedAt) || toDateObj(matchingSession?.createdAt);
      const sessionYear = sessionDate ? String(sessionDate.getFullYear()) : '';

      const reportYear = matchingReport?.dataRelatorio ? matchingReport.dataRelatorio.slice(0, 4) : '';

      if (sessionYear && reportYear) {
        ultimoInventarioAno = sessionYear >= reportYear ? sessionYear : reportYear;
      } else if (sessionYear || reportYear) {
        ultimoInventarioAno = sessionYear || reportYear;
      }

      return {
        sector,
        patrimonioQtd,
        localizadosQtd,
        naoLocalizadosQtd,
        status,
        ultimoInventarioAno,
      };
    });
  }, [sectors, assetLocationBuckets, auditSessions, checksBySession, activityReports]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sectorRows;
    return sectorRows.filter(({ sector }) => {
      const subsText = getSectorSubList(sector).join(' ').toLowerCase();
      return (
        sector.nome.toLowerCase().includes(q) ||
        sector.codigo.toLowerCase().includes(q) ||
        (sector.responsavelNome || '').toLowerCase().includes(q) ||
        subsText.includes(q)
      );
    });
  }, [sectorRows, search]);

  type SectorSortKey = 'nome' | 'patrimonioQtd' | 'localizadosQtd' | 'naoLocalizadosQtd' | 'status' | 'ultimoInventarioAno';
  const { sortedItems: sortedRows, sortConfig, toggleSort } = useTableSort<SectorRow, SectorSortKey>(
    filteredRows,
    {
      nome: (r) => r.sector.nome,
      patrimonioQtd: (r) => r.patrimonioQtd,
      localizadosQtd: (r) => r.localizadosQtd,
      naoLocalizadosQtd: (r) => r.naoLocalizadosQtd,
      status: (r) => (r.status === 'auditado' ? 0 : r.status === 'em_andamento' ? 1 : 2),
      ultimoInventarioAno: (r) => (r.ultimoInventarioAno === '—' ? '' : r.ultimoInventarioAno),
    },
    'nome',
    'asc',
  );

  const filteredServidoresDropdown = useMemo(() => {
    const q = responsavelSearch.trim().toLowerCase();
    if (!q) return servidores;
    return servidores.filter(
      (s) =>
        s.nome.toLowerCase().includes(q) ||
        s.matricula.toLowerCase().includes(q) ||
        (s.qra || '').toLowerCase().includes(q) ||
        (s.unidade || '').toLowerCase().includes(q),
    );
  }, [servidores, responsavelSearch]);

  const openCreate = () => {
    setEditingId(null);
    setConfirmDeleteOpen(false);
    setDeleteMotivo('');
    setEditingSubIndex(null);
    setEditingSubValue('');
    setLocActionState(null);
    setFormError(null);
    setCodigo('');
    setNome('');
    setSubSetores([]);
    setSubSetorInput('');
    setResponsavelId('');
    setResponsavelNome('');
    setResponsavelMatricula('');
    setResponsavelSearch('');
    setDescricao('');
    setModalOpen(true);
  };

  const openEdit = (sector: Sector) => {
    setEditingId(sector.id);
    setConfirmDeleteOpen(false);
    setDeleteMotivo('');
    setEditingSubIndex(null);
    setEditingSubValue('');
    setLocActionState(null);
    setFormError(null);
    setCodigo(sector.codigo);
    setNome(sector.nome);
    const initialSubs =
      sector.subSetores && sector.subSetores.length > 0
        ? sector.subSetores
        : sector.localizacaoPadrao
          ? [sector.localizacaoPadrao]
          : [];
    setSubSetores(initialSubs);
    setSubSetorInput('');

    // Match servidor if responsavelId wasn't stored
    const matchedSrv =
      servidores.find((s) => s.id === sector.responsavelId) ||
      (sector.responsavelNome
        ? servidores.find((s) => s.nome.toLowerCase() === sector.responsavelNome?.toLowerCase())
        : undefined);

    setResponsavelId(matchedSrv?.id || sector.responsavelId || '');
    setResponsavelNome(matchedSrv?.nome || sector.responsavelNome || '');
    setResponsavelMatricula(matchedSrv?.matricula || sector.responsavelMatricula || '');
    setResponsavelSearch('');
    setDescricao(sector.descricao || '');
    setModalOpen(true);
  };

  const handleAddSubSetor = () => {
    const parsed = parseSubSetoresInput(subSetorInput);
    if (parsed.length === 0) return;
    setSubSetores((prev) => mergeUniqueSubSetores(prev, parsed));
    setSubSetorInput('');
  };

  const handleRemoveSubSetor = (index: number) => {
    const targetName = subSetores[index];
    if (!targetName) return;
    if (!editingId) {
      setSubSetores((prev) => prev.filter((_, idx) => idx !== index));
      return;
    }
    setFormError(null);
    setEditingSubIndex(null);
    setLocActionState({
      action: 'delete',
      index,
      oldLocation: targetName,
      applyToAssets: true,
      loadingUsage: true,
      applying: false,
      usage: null,
    });
    void api
      .getSectorLocationUsage(workspaceId, editingId, targetName)
      .then((usage) => {
        setLocActionState((prev) =>
          prev && prev.action === 'delete' && prev.oldLocation === targetName
            ? { ...prev, loadingUsage: false, usage }
            : prev,
        );
      })
      .catch((err) => {
        setFormError(err instanceof Error ? err.message : 'Erro ao verificar bens do local.');
        setLocActionState(null);
      });
  };

  const handleStartEditSubSetor = (index: number) => {
    setFormError(null);
    setLocActionState(null);
    setEditingSubIndex(index);
    setEditingSubValue(subSetores[index] || '');
  };

  const handlePrepareRenameSubSetor = () => {
    if (editingSubIndex === null) return;
    const oldLocation = subSetores[editingSubIndex];
    const cleanNew = editingSubValue.trim().slice(0, LIMITS.LOCALIZACAO_MAX);
    if (!cleanNew) {
      setFormError('Informe o novo nome para o local.');
      return;
    }
    if (cleanNew.toLowerCase() === oldLocation.toLowerCase()) {
      setEditingSubIndex(null);
      setEditingSubValue('');
      return;
    }
    if (
      subSetores.some(
        (s, idx) => idx !== editingSubIndex && s.trim().toLowerCase() === cleanNew.toLowerCase(),
      )
    ) {
      setFormError(`Já existe um local chamado "${cleanNew}" neste setor.`);
      return;
    }
    if (!editingId) {
      setSubSetores((prev) => prev.map((s, idx) => (idx === editingSubIndex ? cleanNew : s)));
      setEditingSubIndex(null);
      setEditingSubValue('');
      return;
    }

    setFormError(null);
    setLocActionState({
      action: 'rename',
      index: editingSubIndex,
      oldLocation,
      newLocation: cleanNew,
      applyToAssets: true,
      loadingUsage: true,
      applying: false,
      usage: null,
    });
    void api
      .getSectorLocationUsage(workspaceId, editingId, oldLocation)
      .then((usage) => {
        setLocActionState((prev) =>
          prev && prev.action === 'rename' && prev.oldLocation === oldLocation
            ? { ...prev, loadingUsage: false, usage }
            : prev,
        );
      })
      .catch((err) => {
        setFormError(err instanceof Error ? err.message : 'Erro ao verificar bens do local.');
        setLocActionState(null);
      });
  };

  const handleConfirmLocationMutation = async () => {
    if (!editingId || !locActionState) return;
    setLocActionState((prev) => (prev ? { ...prev, applying: true } : null));
    setFormError(null);
    try {
      const updated = await api.mutateSectorLocation(workspaceId, editingId, {
        action: locActionState.action,
        oldLocation: locActionState.oldLocation,
        newLocation: locActionState.newLocation,
        applyToAssets: locActionState.applyToAssets,
      });

      // Keep local subSetores synced with updated DB sector + any unsaved new items
      setSubSetores((prev) => {
        if (locActionState.action === 'delete') {
          return prev.filter((_, idx) => idx !== locActionState.index);
        }
        return prev.map((s, idx) =>
          idx === locActionState.index && locActionState.newLocation
            ? locActionState.newLocation
            : s,
        );
      });
      onSectorUpdated?.(updated);
      onLocationMutated?.();
      void onRefreshChecks();
      setEditingSubIndex(null);
      setEditingSubValue('');
      setLocActionState(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Erro ao atualizar local do setor.');
      setLocActionState((prev) => (prev ? { ...prev, applying: false } : null));
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    setSaving(true);
    setFormError(null);

    const pendingSubs = parseSubSetoresInput(subSetorInput);
    const finalSubSetores = mergeUniqueSubSetores(subSetores, pendingSubs);
    const selectedSrv = servidores.find((s) => s.id === responsavelId);
    const finalRespNome = (selectedSrv?.nome || responsavelNome || '').trim().slice(0, LIMITS.NAME_MAX);
    const finalRespMat = (selectedSrv?.matricula || responsavelMatricula || '').trim().slice(0, 40);

    const payload = {
      codigo: codigo.trim().toUpperCase().slice(0, LIMITS.SECTOR_CODE_MAX),
      nome: nome.trim().slice(0, LIMITS.NAME_MAX),
      subSetores: finalSubSetores,
      localizacaoPadrao: (finalSubSetores[0] || '').slice(0, LIMITS.LOCALIZACAO_MAX),
      responsavelId: (selectedSrv?.id || responsavelId || '').slice(0, 128),
      responsavelNome: finalRespNome,
      responsavelMatricula: finalRespMat,
      descricao: descricao.trim().slice(0, 400),
    };

    try {
      if (editingId) {
        const updated = await api.updateSector(workspaceId, editingId, payload);
        onSectorUpdated?.(updated);
      } else {
        const created = await api.createSector(workspaceId, payload);
        onSectorCreated?.(created);
      }
      setModalOpen(false);
    } catch (error) {
      setFormError(
        error instanceof ApiClientError || error instanceof Error
          ? error.message
          : 'Erro ao salvar setor.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteFromEdit = async () => {
    if (!canWrite || !editingId) return;
    setDeleting(true);
    setFormError(null);
    setActionError(null);
    setActionSuccess(null);
    try {
      const res = await api.deleteSector(workspaceId, editingId, deleteMotivo.trim() || undefined);
      onSectorDeleted?.(editingId);
      setModalOpen(false);
      setConfirmDeleteOpen(false);
      setDeleteMotivo('');
      const logCode = res.auditLog?.id ? ` (Log: ${res.auditLog.id})` : '';
      setActionSuccess(`Setor "${codigo} — ${nome}" excluído e registrado no log de auditoria${logCode}.`);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Erro ao excluir setor.');
    } finally {
      setDeleting(false);
    }
  };

  const formatResponsavel = (sector: Sector) => {
    if (!sector.responsavelNome) return 'Não definido';
    const nome = normalizeServidorNome(sector.responsavelNome);
    return sector.responsavelMatricula
      ? `${nome} (Mat. ${sector.responsavelMatricula})`
      : nome;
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

      {actionSuccess && (
        <div className="flex items-center justify-between gap-2 p-3 rounded-lg bg-[#E8F5ED] border border-[#C3E3CF] text-xs text-[#004222]">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#006E3A] shrink-0" />
            <span>{actionSuccess}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionSuccess(null)}
            className="text-[#004D28] hover:text-[#004222] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white border border-slate-200 rounded-xl p-4">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar setor por sigla, nome ou diretor..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {auditSessions.length > 0 && (
            <button
              type="button"
              disabled={checksLoading}
              onClick={() => void onRefreshChecks()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Atualizar contagens de bens localizados e não localizados das auditorias"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#006E3A] ${checksLoading ? 'animate-spin' : ''}`} />
              {checksLoading ? 'Atualizando...' : 'Atualizar Conferências'}
            </button>
          )}
          {canWrite && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Novo Setor
            </button>
          )}
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {sortedRows.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-semibold text-slate-900">Nenhum setor cadastrado</p>
            <p className="text-xs text-slate-500 mt-1">
              Cadastre os setores para vincular diretores/responsáveis, sub-setores e bens patrimoniais.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-[#EBF5EF] border-b border-[#C3E3CF] text-[#004222] font-semibold">
                <tr>
                  <SortableTh label="Setor" sortKey="nome" sortConfig={sortConfig} onSort={toggleSort} className="px-4 py-3" />
                  <SortableTh label="Patrimônio (Qtd)" sortKey="patrimonioQtd" sortConfig={sortConfig} onSort={toggleSort} align="right" className="px-4 py-3" />
                  <SortableTh label="Localizados (Qtd)" sortKey="localizadosQtd" sortConfig={sortConfig} onSort={toggleSort} align="right" className="px-4 py-3" />
                  <SortableTh label="Não Localizados (Qtd)" sortKey="naoLocalizadosQtd" sortConfig={sortConfig} onSort={toggleSort} align="right" className="px-4 py-3" />
                  <SortableTh label="Situação" sortKey="status" sortConfig={sortConfig} onSort={toggleSort} className="px-4 py-3" />
                  <SortableTh label="Último Inventário (Ano)" sortKey="ultimoInventarioAno" sortConfig={sortConfig} onSort={toggleSort} align="right" className="px-4 py-3" />
                  {canWrite && <th className="px-4 py-3 text-right whitespace-nowrap">Ações</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sortedRows.map(({ sector, patrimonioQtd, localizadosQtd, naoLocalizadosQtd, status, ultimoInventarioAno }) => {
                  const subList = getSectorSubList(sector);
                  return (
                    <tr
                      key={sector.id}
                      onClick={() => onOpenSectorMobile(sector)}
                      title="Clique na linha para abrir o inventário deste setor"
                      className="odd:bg-white even:bg-[#F3F9F5] hover:bg-[#E6F3EB] transition-colors cursor-pointer"
                    >
                      <td className="px-4 py-3 min-w-[260px]">
                        <div className="flex items-center gap-2">
                          <span className="font-mono-tabular font-semibold text-[#006E3A]">
                            {sector.codigo}
                          </span>
                          <span className="font-bold text-slate-900 text-sm">{sector.nome}</span>
                        </div>
                        <div className="text-[11px] text-slate-600 mt-0.5">
                          Diretor/Resp.: <span className="font-medium text-slate-800">{formatResponsavel(sector)}</span>
                          {subList.length > 0 && (
                            <span className="text-slate-500"> · Sub-setores: {subList.join(', ')}</span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono-tabular text-right font-semibold text-slate-900 whitespace-nowrap">
                        {patrimonioQtd}
                      </td>
                      <td className="px-4 py-3 font-mono-tabular text-right font-semibold text-[#006E3A] whitespace-nowrap">
                        {localizadosQtd}
                      </td>
                      <td
                        className={`px-4 py-3 font-mono-tabular text-right font-semibold whitespace-nowrap ${
                          naoLocalizadosQtd > 0 ? 'text-red-700' : 'text-slate-600'
                        }`}
                      >
                        {naoLocalizadosQtd}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap font-semibold">
                        <span
                          className={
                            status === 'auditado'
                              ? 'text-[#006E3A]'
                              : status === 'em_andamento'
                                ? 'text-amber-700'
                                : 'text-slate-500'
                          }
                        >
                          {status === 'auditado'
                            ? 'Auditado'
                            : status === 'em_andamento'
                              ? 'Em andamento'
                              : 'Não auditado'}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono-tabular text-right font-semibold text-slate-800 whitespace-nowrap">
                        {ultimoInventarioAno}
                      </td>
                      {canWrite && (
                        <td
                          className="px-4 py-3 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEdit(sector);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-[#006E3A] rounded-md hover:bg-[#E8F5ED] transition-colors cursor-pointer"
                            title="Editar setor"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                            Editar
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-slate-900">
                {editingId ? 'Editar Setor' : 'Cadastrar Novo Setor'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-6 space-y-4 overflow-y-auto">
              {formError && (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Sigla Local (Código) *
                  </label>
                  <input
                    required
                    maxLength={LIMITS.SECTOR_CODE_MAX}
                    value={codigo}
                    onChange={(e) => setCodigo(e.target.value)}
                    placeholder="UPS-01"
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nome do Setor *</label>
                  <input
                    required
                    maxLength={LIMITS.NAME_MAX}
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    placeholder="Ex: UP Sobreira"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Sub-Setor / Local (Localização Física Padrão)
                </label>
                <div className="flex gap-2">
                  <input
                    maxLength={120}
                    value={subSetorInput}
                    onChange={(e) => setSubSetorInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddSubSetor();
                      }
                    }}
                    placeholder="Ex: Sala do Diretor, Sala do Gerente, Pátio 1, Módulo Laboral"
                    className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                  <button
                    type="button"
                    onClick={handleAddSubSetor}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Adicionar
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  Adicione um ou vários sub-setores (separe por vírgula ou pressione Enter).
                </p>

                {subSetores.length > 0 && (
                  <div className="mt-2.5 space-y-1.5 p-2.5 rounded-lg bg-[#F4F9F6] border border-[#C3E3CF] max-h-48 overflow-y-auto">
                    {subSetores.map((sub, idx) => (
                      <div
                        key={`${sub}-${idx}`}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-md"
                      >
                        {editingSubIndex === idx ? (
                          <div className="flex-1 flex items-center gap-1.5">
                            <input
                              type="text"
                              maxLength={LIMITS.LOCALIZACAO_MAX}
                              value={editingSubValue}
                              onChange={(e) => setEditingSubValue(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handlePrepareRenameSubSetor();
                                } else if (e.key === 'Escape') {
                                  setEditingSubIndex(null);
                                  setEditingSubValue('');
                                }
                              }}
                              className="flex-1 px-2 py-1 text-xs border border-[#006E3A] rounded focus:outline-none"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={handlePrepareRenameSubSetor}
                              className="p-1 text-[#006E3A] hover:bg-[#E8F5ED] rounded cursor-pointer"
                              title="Confirmar edição do local"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingSubIndex(null);
                                setEditingSubValue('');
                              }}
                              className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
                              title="Cancelar edição"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <span className="truncate">{sub}</span>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleStartEditSubSetor(idx)}
                                className="p-1 text-slate-500 hover:text-[#006E3A] rounded hover:bg-[#E8F5ED] cursor-pointer"
                                title="Editar nome do local"
                              >
                                <Edit2 className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveSubSetor(idx)}
                                className="p-1 text-slate-400 hover:text-red-700 rounded hover:bg-red-50 cursor-pointer"
                                title="Excluir local"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {locActionState && (
                  <div
                    className={`mt-2.5 p-3.5 rounded-xl border space-y-2.5 ${
                      locActionState.action === 'delete'
                        ? 'bg-amber-50 border-amber-300 text-amber-950'
                        : 'bg-[#F4F9F6] border-[#C3E3CF] text-slate-900'
                    }`}
                  >
                    {locActionState.loadingUsage ? (
                      <div className="flex items-center gap-2 text-xs">
                        <Loader2 className="w-4 h-4 animate-spin text-[#006E3A]" />
                        <span>Verificando bens e conferências vinculados ao local...</span>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-start gap-2 text-xs">
                          <AlertTriangle
                            className={`w-4 h-4 shrink-0 mt-0.5 ${
                              locActionState.action === 'delete' ? 'text-amber-700' : 'text-[#006E3A]'
                            }`}
                          />
                          <div className="space-y-1">
                            <p className="font-bold">
                              {locActionState.action === 'delete'
                                ? `Confirmar exclusão do local "${locActionState.oldLocation}"`
                                : `Renomear local "${locActionState.oldLocation}" para "${locActionState.newLocation}"`}
                            </p>
                            {locActionState.usage &&
                            (locActionState.usage.assetsCount > 0 ||
                              locActionState.usage.checksCount > 0 ||
                              locActionState.usage.untaggedCount > 0) ? (
                              <p className="text-[11px] leading-relaxed">
                                {locActionState.action === 'delete' ? (
                                  <>
                                    <strong>Advertência:</strong> existem{' '}
                                    <strong>{locActionState.usage.assetsCount} bem(ns)</strong>
                                    {locActionState.usage.checksCount > 0
                                      ? ` e ${locActionState.usage.checksCount} conferência(s)`
                                      : ''}
                                    {locActionState.usage.untaggedCount > 0
                                      ? ` e ${locActionState.usage.untaggedCount} bem(ns) sem tombo`
                                      : ''}{' '}
                                    atribuído(s) a este local. Ao confirmar a exclusão, a conferência e localização do(s) bem(ns) ficará com <strong>local em branco</strong>.
                                  </>
                                ) : (
                                  <>
                                    Existem <strong>{locActionState.usage.assetsCount} bem(ns)</strong> e{' '}
                                    <strong>{locActionState.usage.checksCount} conferência(s)</strong> atribuído(s) a este local.
                                  </>
                                )}
                              </p>
                            ) : (
                              <p className="text-[11px] opacity-80">
                                Nenhum bem ou conferência vinculado a este local no momento.
                              </p>
                            )}
                          </div>
                        </div>

                        {locActionState.action === 'rename' &&
                          locActionState.usage &&
                          (locActionState.usage.assetsCount > 0 ||
                            locActionState.usage.checksCount > 0) && (
                            <label className="flex items-center gap-2 text-[11px] font-medium cursor-pointer pl-6">
                              <input
                                type="checkbox"
                                checked={locActionState.applyToAssets}
                                onChange={(e) =>
                                  setLocActionState((prev) =>
                                    prev ? { ...prev, applyToAssets: e.target.checked } : null,
                                  )
                                }
                                className="rounded border-slate-300 text-[#006E3A]"
                              />
                              Atualizar também o local dos bens e conferências vinculados para "{locActionState.newLocation}"
                            </label>
                          )}

                        <div className="flex justify-end gap-2 pt-1">
                          <button
                            type="button"
                            disabled={locActionState.applying}
                            onClick={() => setLocActionState(null)}
                            className="px-3 py-1.5 text-[11px] font-semibold bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            disabled={locActionState.applying}
                            onClick={() => void handleConfirmLocationMutation()}
                            className={`px-3 py-1.5 text-[11px] font-semibold text-white rounded-lg cursor-pointer disabled:opacity-50 ${
                              locActionState.action === 'delete'
                                ? 'bg-red-700 hover:bg-red-800'
                                : 'bg-[#006E3A] hover:bg-[#00572E]'
                            }`}
                          >
                            {locActionState.applying
                              ? 'Aplicando...'
                              : locActionState.action === 'delete'
                                ? 'Confirmar Exclusão do Local'
                                : 'Confirmar Renomeação'}
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* Diretor / Responsável (filtro com dropdown) */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Diretor / Responsável (filtro com dropdown)
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={responsavelSearch}
                    onChange={(e) => setResponsavelSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (filteredServidoresDropdown.length === 0) {
                        if (e.key === 'Escape') setResponsavelSearch('');
                        return;
                      }
                      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                        e.preventDefault();
                        const currentIdx = filteredServidoresDropdown.findIndex((s) => s.id === responsavelId);
                        const nextIdx =
                          e.key === 'ArrowDown'
                            ? currentIdx < 0
                              ? 0
                              : (currentIdx + 1) % filteredServidoresDropdown.length
                            : currentIdx <= 0
                              ? filteredServidoresDropdown.length - 1
                              : currentIdx - 1;
                        const next = filteredServidoresDropdown[nextIdx];
                        if (next) {
                          setResponsavelId(next.id);
                          setResponsavelNome(next.nome);
                          setResponsavelMatricula(next.matricula || '');
                        }
                      } else if (e.key === 'Enter') {
                        e.preventDefault();
                        if (!responsavelId && filteredServidoresDropdown[0]) {
                          const first = filteredServidoresDropdown[0];
                          setResponsavelId(first.id);
                          setResponsavelNome(first.nome);
                          setResponsavelMatricula(first.matricula || '');
                        }
                      } else if (e.key === 'Escape') {
                        setResponsavelSearch('');
                      }
                    }}
                    placeholder="Filtrar servidor por nome, matrícula ou QRA..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                </div>
                <select
                  value={responsavelId}
                  onChange={(e) => {
                    const srv = servidores.find((s) => s.id === e.target.value);
                    setResponsavelId(e.target.value);
                    setResponsavelNome(srv?.nome || '');
                    setResponsavelMatricula(srv?.matricula || '');
                  }}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A] bg-white"
                >
                  <option value="">
                    {responsavelNome && !responsavelId
                      ? `Atual: ${normalizeServidorNome(responsavelNome)}${responsavelMatricula ? ` (Mat. ${responsavelMatricula})` : ''}`
                      : 'Selecione um diretor / responsável...'}
                  </option>
                  {filteredServidoresDropdown.map((s) => (
                    <option key={s.id} value={s.id}>
                      {normalizeServidorNome(s.nome)} — Mat. {s.matricula}
                      {s.qra ? ` (${normalizeServidorQra(s.qra)})` : ''}
                      {s.unidade ? ` · ${s.unidade}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Descrição</label>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={descricao}
                  onChange={(e) => setDescricao(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                />
              </div>

              {editingId && canWrite && confirmDeleteOpen && (
                <div className="p-4 rounded-xl bg-red-50 border border-red-200 space-y-3">
                  <div className="space-y-1">
                    <p className="text-xs font-bold text-red-900">
                      Confirmar exclusão do setor "{codigo} — {nome}"
                    </p>
                    <p className="text-[11px] text-red-800 leading-relaxed">
                      Esta ação removerá o setor do cadastro e gravará automaticamente o registro no log de auditoria do sistema.
                    </p>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-red-900 mb-1">
                      Motivo / Observação (opcional)
                    </label>
                    <input
                      type="text"
                      maxLength={300}
                      value={deleteMotivo}
                      onChange={(e) => setDeleteMotivo(e.target.value)}
                      placeholder="Ex: Setor unificado, encerrado ou cadastrado em duplicidade"
                      className="w-full px-3 py-1.5 text-xs bg-white border border-red-200 rounded-lg focus:outline-none focus:border-red-500"
                    />
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => {
                        setConfirmDeleteOpen(false);
                        setDeleteMotivo('');
                      }}
                      className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                    >
                      Voltar
                    </button>
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => void handleDeleteFromEdit()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-red-700 rounded-lg hover:bg-red-800 disabled:opacity-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {deleting ? 'Excluindo...' : 'Confirmar Exclusão'}
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-200">
                <div>
                  {editingId && canWrite && !confirmDeleteOpen && (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Excluir Setor
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setModalOpen(false)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={saving || deleting}
                    className="px-5 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] disabled:opacity-50 cursor-pointer"
                  >
                    {saving ? 'Salvando...' : editingId ? 'Salvar Alterações' : 'Cadastrar Setor'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
