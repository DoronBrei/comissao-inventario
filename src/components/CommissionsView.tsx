import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Edit2,
  FileUp,
  Loader2,
  Plus,
  Printer,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api, ApiClientError } from '../lib/api';
import { authFetch } from '../lib/firebase';
import {
  ActivityReport,
  Commission,
  CommissionStatus,
  formatDateBR,
  LIMITS,
  normalizeServidorNome,
  normalizeServidorQra,
  Sector,
  Servidor,
  WorkspaceRole,
} from '../types';
import { SortableTh, useTableSort } from './SortableTh';

interface CommissionsViewProps {
  workspaceId: string;
  role: WorkspaceRole;
  servidores: Servidor[];
  sectors: Sector[];
  commissions: Commission[];
  activityReports: ActivityReport[];
  onOpenCommissionPortal?: (commission: Commission) => void;
  onCommissionCreated?: (created: Commission) => void;
  onCommissionUpdated?: (updated: Commission) => void;
  onCommissionDeleted?: (id: string) => void;
  onReportDeleted?: (id: string) => void;
  onServidorCreated?: (created: Servidor) => void;
  initialSubTab?: 'comissao' | 'relatorio';
}

interface ExtractedPdfMember {
  nome: string;
  matricula: string;
  qra: string;
  telefone: string;
  unidade: string;
  funcao: string;
}

function normalizeMatchText(raw?: string): string {
  return (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo PDF.'));
    reader.readAsDataURL(file);
  });
}

export const CommissionsView: React.FC<CommissionsViewProps> = ({
  workspaceId,
  role,
  servidores,
  sectors,
  commissions,
  activityReports,
  onOpenCommissionPortal,
  onCommissionCreated,
  onCommissionUpdated,
  onCommissionDeleted,
  onReportDeleted,
  onServidorCreated,
  initialSubTab,
}) => {
  const [subTab, setSubTab] = useState<'comissao' | 'relatorio'>(initialSubTab || 'comissao');
  useEffect(() => {
    if (initialSubTab) setSubTab(initialSubTab);
  }, [initialSubTab]);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const canWrite = role === 'admin' || role === 'comissao';

  // Commission table sorting
  type CommissionSortKey =
    | 'ano'
    | 'portaria'
    | 'presidenteNome'
    | 'membrosCount'
    | 'dataInicio'
    | 'status';

  const {
    sortedItems: sortedCommissions,
    sortConfig: commSortConfig,
    toggleSort: toggleCommSort,
  } = useTableSort<Commission, CommissionSortKey>(
    commissions,
    {
      ano: (c) => c.ano || c.dataInicio?.slice(0, 4) || '',
      portaria: (c) => c.portaria || '',
      presidenteNome: (c) => c.presidenteNome,
      membrosCount: (c) => c.membrosNomes.length,
      dataInicio: (c) => c.dataInicio || '',
      status: (c) => c.status,
    },
    'ano',
    'desc',
  );

  // Commission Create / Edit modal state
  const [commModalOpen, setCommModalOpen] = useState(false);
  const [editingCommId, setEditingCommId] = useState<string | null>(null);
  const [commSaving, setCommSaving] = useState(false);
  const [commAno, setCommAno] = useState(String(new Date().getFullYear()));
  const [commPortaria, setCommPortaria] = useState('');
  const [commStatus, setCommStatus] = useState<CommissionStatus>('ativa');
  const [commPresidenteId, setCommPresidenteId] = useState('');
  const [commPresidenteNome, setCommPresidenteNome] = useState('');
  const [presidenteSearch, setPresidenteSearch] = useState('');
  const [commInicio, setCommInicio] = useState(new Date().toISOString().slice(0, 10));
  const [commFim, setCommFim] = useState('');
  const [commObjetivo, setCommObjetivo] = useState('');
  const [commMemberIds, setCommMemberIds] = useState<string[]>([]);
  const [commUnlinkedMembers, setCommUnlinkedMembers] = useState<string[]>([]);
  const [commMemberSearch, setCommMemberSearch] = useState('');

  // Inline delete confirm for commissions
  const [confirmDeleteCommId, setConfirmDeleteCommId] = useState<string | null>(null);

  // Members modal state
  const [membersComm, setMembersComm] = useState<Commission | null>(null);
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([]);
  const [unlinkedMemberNames, setUnlinkedMemberNames] = useState<string[]>([]);
  const [memberSearch, setMemberSearch] = useState('');
  const [activeMemberIdx, setActiveMemberIdx] = useState(-1);
  const memberOptionRefs = React.useRef<(HTMLLabelElement | null)[]>([]);
  const [membersSaving, setMembersSaving] = useState(false);
  const [pdfExtracting, setPdfExtracting] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [pdfFileName, setPdfFileName] = useState<string | null>(null);
  const [extractedPortaria, setExtractedPortaria] = useState('');
  const [extractedMembers, setExtractedMembers] = useState<ExtractedPdfMember[]>([]);
  const [creatingFromPdfIdx, setCreatingFromPdfIdx] = useState<number | null>(null);

  // Histórico de Relatórios Emitidos — Filtros (Setor, Data/Intervalo, Responsável)
  const [repFilterSetor, setRepFilterSetor] = useState<string>('todos');
  const [repFilterResp, setRepFilterResp] = useState<string>('todos');
  const [repFilterDataInicio, setRepFilterDataInicio] = useState<string>('');
  const [repFilterDataFim, setRepFilterDataFim] = useState<string>('');

  const reportSectorOptions = useMemo(() => {
    const map = new Map<string, string>();
    sectors.forEach((s) => {
      if (s.nome.trim()) map.set(s.nome.trim().toLowerCase(), s.nome.trim());
    });
    activityReports.forEach((r) => {
      if (r.setorNome.trim()) map.set(r.setorNome.trim().toLowerCase(), r.setorNome.trim());
    });
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [sectors, activityReports]);

  const reportRespOptions = useMemo(() => {
    const map = new Map<string, string>();
    activityReports.forEach((r) => {
      const clean = normalizeServidorNome(r.responsavelNome || '');
      if (clean) map.set(clean.toLowerCase(), clean);
    });
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [activityReports]);

  const filteredReports = useMemo(() => {
    return activityReports.filter((rep) => {
      if (repFilterSetor !== 'todos') {
        if ((rep.setorNome || '').trim().toLowerCase() !== repFilterSetor.toLowerCase()) {
          return false;
        }
      }
      if (repFilterResp !== 'todos') {
        const cleanResp = normalizeServidorNome(rep.responsavelNome || '');
        if (cleanResp.toLowerCase() !== repFilterResp.toLowerCase()) {
          return false;
        }
      }
      const repDate = (rep.dataRelatorio || '').slice(0, 10);
      if (repFilterDataInicio && (!repDate || repDate < repFilterDataInicio)) {
        return false;
      }
      if (repFilterDataFim && (!repDate || repDate > repFilterDataFim)) {
        return false;
      }
      return true;
    });
  }, [activityReports, repFilterSetor, repFilterResp, repFilterDataInicio, repFilterDataFim]);

  const hasReportFilters =
    repFilterSetor !== 'todos' ||
    repFilterResp !== 'todos' ||
    Boolean(repFilterDataInicio) ||
    Boolean(repFilterDataFim);

  const filteredPresidentes = useMemo(() => {
    const q = presidenteSearch.trim().toLowerCase();
    if (!q) return servidores;
    return servidores.filter(
      (s) =>
        s.nome.toLowerCase().includes(q) ||
        s.matricula.toLowerCase().includes(q) ||
        (s.qra || '').toLowerCase().includes(q) ||
        (s.unidade || '').toLowerCase().includes(q),
    );
  }, [servidores, presidenteSearch]);

  const filteredServidoresForMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return servidores;
    return servidores.filter(
      (s) =>
        s.nome.toLowerCase().includes(q) ||
        s.matricula.toLowerCase().includes(q) ||
        (s.qra || '').toLowerCase().includes(q) ||
        (s.unidade || '').toLowerCase().includes(q),
    );
  }, [servidores, memberSearch]);

  const filteredServidoresForCommModal = useMemo(() => {
    const q = commMemberSearch.trim().toLowerCase();
    if (!q) return servidores;
    return servidores.filter(
      (s) =>
        s.nome.toLowerCase().includes(q) ||
        s.matricula.toLowerCase().includes(q) ||
        (s.qra || '').toLowerCase().includes(q) ||
        (s.unidade || '').toLowerCase().includes(q),
    );
  }, [servidores, commMemberSearch]);

  const findMatchingServidor = (candidate: { nome?: string; matricula?: string }): Servidor | undefined => {
    const matNorm = normalizeMatchText(candidate.matricula);
    if (matNorm) {
      const byMat = servidores.find((s) => normalizeMatchText(s.matricula) === matNorm);
      if (byMat) return byMat;
    }
    const nomeNorm = normalizeMatchText(candidate.nome);
    if (!nomeNorm) return undefined;
    const exact = servidores.find((s) => normalizeMatchText(s.nome) === nomeNorm);
    if (exact) return exact;
    return servidores.find((s) => {
      const srvNorm = normalizeMatchText(s.nome);
      return srvNorm.length >= 6 && (srvNorm.includes(nomeNorm) || nomeNorm.includes(srvNorm));
    });
  };

  const openCreateCommission = () => {
    setEditingCommId(null);
    const currentYear = String(new Date().getFullYear());
    setCommAno(currentYear);
    setCommPortaria('');
    setCommStatus('ativa');
    setCommPresidenteId(servidores[0]?.id || '');
    setCommPresidenteNome(servidores[0]?.nome || '');
    setPresidenteSearch('');
    setCommInicio(new Date().toISOString().slice(0, 10));
    setCommFim('');
    setCommObjetivo('');
    setCommMemberIds([]);
    setCommUnlinkedMembers([]);
    setCommMemberSearch('');
    setCommModalOpen(true);
  };

  const openEditCommission = (comm: Commission) => {
    setEditingCommId(comm.id);
    setCommAno(comm.ano || comm.dataInicio?.slice(0, 4) || String(new Date().getFullYear()));
    setCommPortaria(comm.portaria || '');
    setCommStatus(comm.status);
    setCommPresidenteId(comm.presidenteId || '');
    setCommPresidenteNome(comm.presidenteNome || '');
    setPresidenteSearch('');
    setCommInicio(comm.dataInicio || '');
    setCommFim(comm.dataFim || '');
    setCommObjetivo(comm.objetivo || '');

    const matchedIds = new Set<string>(comm.membrosIds || []);
    const unlinked: string[] = [];
    for (const name of comm.membrosNomes || []) {
      const srv = findMatchingServidor({ nome: name });
      if (srv) matchedIds.add(srv.id);
      else if (name.trim()) unlinked.push(name.trim());
    }
    setCommMemberIds(Array.from(matchedIds));
    setCommUnlinkedMembers(unlinked);
    setCommMemberSearch('');
    setCommModalOpen(true);
  };

  const handleSaveCommission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    setCommSaving(true);
    setActionError(null);
    const cleanAno = (commAno.trim() || String(new Date().getFullYear())).slice(0, 10);
    const cleanPortaria = commPortaria.trim().slice(0, LIMITS.PORTARIA_MAX);
    const derivedNome = `Comissão Patrimonial ${cleanAno}`.slice(0, 160);
    const selectedSrv = servidores.find((s) => s.id === commPresidenteId);
    const cleanPresidenteNome = (selectedSrv?.nome || commPresidenteNome.trim() || 'Presidente').slice(
      0,
      LIMITS.NAME_MAX,
    );

    const selectedMemberNames = commMemberIds
      .map((id) => servidores.find((s) => s.id === id)?.nome)
      .filter((n): n is string => Boolean(n));
    const finalMembrosNomes = Array.from(
      new Set([...selectedMemberNames, ...commUnlinkedMembers]),
    ).slice(0, LIMITS.MEMBERS_ARRAY_MAX);
    const finalMembrosIds = commMemberIds.slice(0, LIMITS.MEMBERS_ARRAY_MAX);

    const payload = {
      ano: cleanAno,
      nome: derivedNome,
      portaria: cleanPortaria,
      presidenteNome: cleanPresidenteNome,
      presidenteId: commPresidenteId.slice(0, 128),
      membrosIds: finalMembrosIds,
      membrosNomes: finalMembrosNomes,
      dataInicio: commInicio.slice(0, 20),
      dataFim: commFim.slice(0, 20),
      objetivo: commObjetivo.trim().slice(0, LIMITS.OBJECTIVE_MAX),
      status: commStatus,
    };

    try {
      if (editingCommId) {
        const updated = await api.updateCommission(workspaceId, editingCommId, payload);
        onCommissionUpdated?.(updated);
      } else {
        const created = await api.createCommission(workspaceId, payload);
        onCommissionCreated?.(created);
      }
      setCommModalOpen(false);
    } catch (error) {
      setActionError(
        error instanceof ApiClientError || error instanceof Error
          ? error.message
          : 'Erro ao salvar comissão.',
      );
    } finally {
      setCommSaving(false);
    }
  };

  const openMembersModal = (comm: Commission) => {
    setMembersComm(comm);
    setMemberSearch('');
    setPdfError(null);
    setPdfFileName(null);
    setExtractedPortaria('');
    setExtractedMembers([]);

    const matchedIds = new Set<string>(comm.membrosIds || []);
    const unlinked: string[] = [];

    for (const name of comm.membrosNomes || []) {
      const srv = findMatchingServidor({ nome: name });
      if (srv) {
        matchedIds.add(srv.id);
      } else if (name.trim()) {
        unlinked.push(name.trim());
      }
    }

    setSelectedMemberIds(Array.from(matchedIds));
    setUnlinkedMemberNames(unlinked);
  };

  const toggleMemberId = (id: string) => {
    setSelectedMemberIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((item) => item !== id);
      }
      if (prev.length + unlinkedMemberNames.length >= LIMITS.MEMBERS_ARRAY_MAX) {
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleExtractPdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setPdfError(null);
    setPdfFileName(file.name);
    setPdfExtracting(true);
    setExtractedMembers([]);
    setExtractedPortaria('');

    try {
      const pdfBase64 = await readFileAsBase64(file);
      const response = await authFetch('/api/extract-members-pdf', {
        method: 'POST',
        body: JSON.stringify({ pdfBase64, fileName: file.name }),
      });

      const data = (await response.json()) as {
        error?: string;
        portariaNumero?: string;
        members?: ExtractedPdfMember[];
      };

      if (!response.ok) {
        throw new Error(data.error || 'Erro ao extrair membros do PDF.');
      }

      const list = Array.isArray(data.members) ? data.members : [];
      setExtractedPortaria(data.portariaNumero || '');
      setExtractedMembers(list);

      const autoMatchedIds: string[] = [];
      for (const m of list) {
        const match = findMatchingServidor(m);
        if (match && !autoMatchedIds.includes(match.id)) {
          autoMatchedIds.push(match.id);
        }
      }
      if (autoMatchedIds.length > 0) {
        setSelectedMemberIds((prev) =>
          Array.from(new Set([...prev, ...autoMatchedIds])).slice(0, LIMITS.MEMBERS_ARRAY_MAX),
        );
      }
    } catch (err) {
      setPdfError(err instanceof Error ? err.message : 'Falha na leitura do PDF.');
    } finally {
      setPdfExtracting(false);
    }
  };

  const handleRegisterAndAddExtracted = async (ext: ExtractedPdfMember, idx: number) => {
    if (!canWrite) return;
    setCreatingFromPdfIdx(idx);
    setPdfError(null);

    try {
      const cleanMatricula = (ext.matricula || `MAT-${Date.now().toString().slice(-5)}`).slice(0, 40);
      const cleanNome = normalizeServidorNome(ext.nome).slice(0, LIMITS.NAME_MAX);
      const created = await api.createServidor(workspaceId, {
        matricula: cleanMatricula,
        nome: cleanNome,
        qra: normalizeServidorQra(ext.qra).slice(0, 60),
        telefone: (ext.telefone || '').slice(0, 40),
        unidade: (ext.unidade || '').slice(0, LIMITS.NAME_MAX),
      });
      onServidorCreated?.(created);
      setSelectedMemberIds((prev) =>
        prev.includes(created.id) ? prev : [...prev, created.id].slice(0, LIMITS.MEMBERS_ARRAY_MAX),
      );
    } catch (error) {
      setPdfError(error instanceof Error ? error.message : 'Erro ao cadastrar servidor extraído.');
    } finally {
      setCreatingFromPdfIdx(null);
    }
  };

  const handleSaveMembers = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || !membersComm) return;
    setMembersSaving(true);
    setActionError(null);

    const selectedNames = selectedMemberIds
      .map((id) => servidores.find((s) => s.id === id)?.nome)
      .filter((n): n is string => Boolean(n));

    const finalNames = Array.from(new Set([...selectedNames, ...unlinkedMemberNames])).slice(
      0,
      LIMITS.MEMBERS_ARRAY_MAX,
    );
    const finalIds = selectedMemberIds.slice(0, LIMITS.MEMBERS_ARRAY_MAX);

    try {
      const updated = await api.updateCommission(workspaceId, membersComm.id, {
        ano: membersComm.ano || membersComm.dataInicio?.slice(0, 4) || String(new Date().getFullYear()),
        membrosIds: finalIds,
        membrosNomes: finalNames,
      });
      onCommissionUpdated?.(updated);
      setMembersComm(null);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Erro ao salvar membros.');
    } finally {
      setMembersSaving(false);
    }
  };

  const handleDeleteCommission = async (id: string) => {
    if (!canWrite) return;
    setActionError(null);
    try {
      await api.deleteCommission(workspaceId, id);
      onCommissionDeleted?.(id);
      setConfirmDeleteCommId(null);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Erro ao excluir comissão.');
    }
  };

  const handleDeleteReport = async (id: string) => {
    if (!canWrite) return;
    setActionError(null);
    try {
      await api.deleteReport(workspaceId, id);
      onReportDeleted?.(id);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Erro ao excluir relatório.');
    }
  };

  const buildCommissionUrl = (comm: Commission) =>
    `${window.location.origin}/?w=${encodeURIComponent(workspaceId)}&comissao=${encodeURIComponent(comm.id)}&token=${encodeURIComponent(comm.shareToken || '')}`;

  const copyCommissionUrl = async (comm: Commission) => {
    try {
      await navigator.clipboard.writeText(buildCommissionUrl(comm));
      setCopiedId(comm.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // ignore
    }
  };

  const selectedPresidenteObj = servidores.find((s) => s.id === commPresidenteId);

  return (
    <div className="space-y-6">
      {actionError && (
        <div className="flex items-center justify-between gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 no-print">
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

      {/* TAB 1: Comissões Constituídas */}
      {subTab === 'comissao' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Comissões Constituídas</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Gerencie as comissões, integrantes e o link único de acesso para conferência em campo.
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <span className="text-xs font-mono-tabular text-slate-500">
                {commissions.length} comissões
              </span>
              {canWrite && (
                <button
                  type="button"
                  onClick={openCreateCommission}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Nova Comissão
                </button>
              )}
            </div>
          </div>

          {sortedCommissions.length === 0 ? (
            <p className="text-xs text-slate-500 p-8 text-center">
              Nenhuma comissão cadastrada. Clique em &ldquo;Nova Comissão&rdquo; para selecionar os membros e gerar o link único da auditoria.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[#EBF5EF] border-b border-[#C3E3CF] text-[#004222] font-semibold">
                  <tr>
                    <SortableTh label="Ano" sortKey="ano" sortConfig={commSortConfig} onSort={toggleCommSort} className="px-4 py-3" />
                    <SortableTh label="Portaria / Ato" sortKey="portaria" sortConfig={commSortConfig} onSort={toggleCommSort} className="px-4 py-3" />
                    <SortableTh label="Presidente" sortKey="presidenteNome" sortConfig={commSortConfig} onSort={toggleCommSort} className="px-4 py-3" />
                    <SortableTh label="Membros" sortKey="membrosCount" sortConfig={commSortConfig} onSort={toggleCommSort} className="px-4 py-3" />
                    <SortableTh label="Vigência" sortKey="dataInicio" sortConfig={commSortConfig} onSort={toggleCommSort} className="px-4 py-3" />
                    <SortableTh label="Status" sortKey="status" sortConfig={commSortConfig} onSort={toggleCommSort} className="px-4 py-3" />
                    <th className="px-4 py-3 text-right whitespace-nowrap">Ações e Link Único</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sortedCommissions.map((comm) => {
                    const displayAno = comm.ano || comm.dataInicio?.slice(0, 4) || '—';
                    return (
                      <tr key={comm.id} className="odd:bg-white even:bg-[#F3F9F5] hover:bg-[#E6F3EB] transition-colors">
                        <td className="px-4 py-3 font-mono-tabular font-semibold text-[#004222] whitespace-nowrap">
                          {displayAno}
                        </td>
                        <td className="px-4 py-3 font-mono-tabular text-slate-700 whitespace-nowrap">
                          {comm.portaria || '—'}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">
                          {comm.presidenteNome}
                        </td>
                        <td className="px-4 py-3 text-slate-600 max-w-[240px]">
                          <span className="font-mono-tabular font-semibold text-slate-900">
                            {comm.membrosNomes.length}
                          </span>{' '}
                          {comm.membrosNomes.length > 0 && (
                            <span className="text-[11px] text-slate-500 block truncate" title={comm.membrosNomes.join(', ')}>
                              {comm.membrosNomes.join(', ')}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 font-mono-tabular text-slate-600 whitespace-nowrap">
                          {formatDateBR(comm.dataInicio)} – {formatDateBR(comm.dataFim)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`font-semibold capitalize ${
                              comm.status === 'ativa'
                                ? 'text-emerald-700'
                                : comm.status === 'concluída'
                                  ? 'text-slate-500'
                                  : 'text-amber-700'
                            }`}
                          >
                            {comm.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void copyCommissionUrl(comm)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-md hover:bg-[#D8EFE1] cursor-pointer"
                              title="Copiar link único da comissão"
                            >
                              {copiedId === comm.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-700" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                              {copiedId === comm.id ? 'Copiado' : 'Link'}
                            </button>
                            {onOpenCommissionPortal && (
                              <button
                                type="button"
                                onClick={() => onOpenCommissionPortal(comm)}
                                className="px-2.5 py-1.5 text-xs font-semibold text-white bg-[#006E3A] rounded-md hover:bg-[#00572E] cursor-pointer"
                                title="Abrir portal de conferência desta comissão"
                              >
                                Portal
                              </button>
                            )}
                            {canWrite && (
                              <button
                                type="button"
                                onClick={() => openMembersModal(comm)}
                                className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-md hover:bg-slate-200 cursor-pointer"
                                title="Gerenciar membros da comissão"
                              >
                                <Users className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canWrite && (
                              <button
                                type="button"
                                onClick={() => openEditCommission(comm)}
                                className="p-1.5 text-slate-500 hover:text-[#006E3A] rounded-md hover:bg-[#E8F5ED] cursor-pointer"
                                title="Editar comissão"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canWrite && (
                              confirmDeleteCommId === comm.id ? (
                                <div className="inline-flex items-center gap-1 ml-1">
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteCommission(comm.id)}
                                    className="px-2 py-1 text-[11px] font-semibold text-white bg-red-700 rounded hover:bg-red-800 cursor-pointer"
                                  >
                                    Confirmar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteCommId(null)}
                                    className="px-1.5 py-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                                  >
                                    Não
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteCommId(comm.id)}
                                  className="p-1.5 text-slate-400 hover:text-red-700 rounded-md hover:bg-red-50 cursor-pointer"
                                  title="Excluir comissão"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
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
      )}

      {/* TAB 2: Relatórios de Campo — Histórico de Relatórios Emitidos */}
      {subTab === 'relatorio' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Histórico de Relatórios Emitidos</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Consulte os relatórios consolidados enviados pelas equipes durante a conferência em campo.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-mono-tabular text-slate-500">
                {filteredReports.length} de {activityReports.length} relatório(s)
              </span>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 no-print cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Imprimir
              </button>
            </div>
          </div>

          {/* Filtros do Histórico: Setor, Data / Intervalo de Datas, Responsável */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 p-3.5 rounded-lg bg-[#F4F9F6] border border-[#DCECE2] no-print">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Setor</label>
              <select
                value={repFilterSetor}
                onChange={(e) => setRepFilterSetor(e.target.value)}
                className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
              >
                <option value="todos">Todos os setores</option>
                {reportSectorOptions.map((nome) => (
                  <option key={nome} value={nome}>
                    {nome}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Data Inicial</label>
              <input
                type="date"
                value={repFilterDataInicio}
                onChange={(e) => setRepFilterDataInicio(e.target.value)}
                className="w-full px-2.5 py-2 text-xs font-mono-tabular bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Data Final</label>
              <input
                type="date"
                min={repFilterDataInicio || undefined}
                value={repFilterDataFim}
                onChange={(e) => setRepFilterDataFim(e.target.value)}
                className="w-full px-2.5 py-2 text-xs font-mono-tabular bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">Responsável</label>
              <select
                value={repFilterResp}
                onChange={(e) => setRepFilterResp(e.target.value)}
                className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
              >
                <option value="todos">Todos os responsáveis</option>
                {reportRespOptions.map((resp) => (
                  <option key={resp} value={resp}>
                    {resp}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end">
              <button
                type="button"
                disabled={!hasReportFilters}
                onClick={() => {
                  setRepFilterSetor('todos');
                  setRepFilterResp('todos');
                  setRepFilterDataInicio('');
                  setRepFilterDataFim('');
                }}
                className="w-full px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                Limpar filtros
              </button>
            </div>
          </div>

          {filteredReports.length === 0 ? (
            <p className="text-xs text-slate-500 py-8 text-center">
              {activityReports.length === 0
                ? 'Nenhum relatório de atividade registrado até o momento.'
                : 'Nenhum relatório encontrado com os filtros aplicados.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredReports.map((rep) => (
                <div key={rep.id} className="py-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-mono-tabular">{formatDateBR(rep.dataRelatorio)}</span>
                        <span>·</span>
                        <span className="font-medium text-slate-700">{rep.setorNome}</span>
                        <span>·</span>
                        <span className="text-emerald-700 font-semibold font-mono-tabular">
                          {rep.bensConferidos} conferidos
                        </span>
                        {(rep.bensConferidosManual || 0) > 0 && (
                          <>
                            <span>·</span>
                            <span className="text-amber-700 font-semibold font-mono-tabular">
                              {rep.bensConferidosManual} tombo manual
                            </span>
                          </>
                        )}
                        {(rep.bensNaoLocalizados || 0) > 0 && (
                          <>
                            <span>·</span>
                            <span className="text-red-700 font-semibold font-mono-tabular">
                              {rep.bensNaoLocalizados} não localizados
                            </span>
                          </>
                        )}
                      </p>
                      <h4 className="text-sm font-bold text-slate-900 mt-0.5">{rep.commissionNome}</h4>
                    </div>
                    {canWrite && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteReport(rep.id)}
                        className="p-1 text-slate-400 hover:text-red-700 no-print cursor-pointer"
                        title="Excluir relatório"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-slate-700">
                    <strong>Atividade:</strong> {rep.atividadeExecutada}
                  </p>
                  {rep.pendencias && (
                    <p className="text-xs text-amber-800">
                      <strong>Pendências:</strong> {rep.pendencias}
                    </p>
                  )}
                  <p className="text-xs text-slate-700">
                    <strong>Parecer:</strong> {rep.parecer}
                  </p>
                  <p className="text-[11px] text-slate-500">Relator responsável: {rep.responsavelNome}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Modal: Criar / Editar Comissão Patrimonial */}
      {commModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-xl rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-slate-900">
                {editingCommId ? 'Editar Comissão Patrimonial' : 'Criar Comissão Patrimonial'}
              </h3>
              <button
                type="button"
                onClick={() => setCommModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveCommission} className="p-6 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Ano *</label>
                  <input
                    required
                    maxLength={10}
                    value={commAno}
                    onChange={(e) => setCommAno(e.target.value)}
                    placeholder="2026"
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Portaria / Ato <span className="font-normal text-slate-400">(opcional)</span>
                  </label>
                  <input
                    maxLength={LIMITS.PORTARIA_MAX}
                    value={commPortaria}
                    onChange={(e) => setCommPortaria(e.target.value)}
                    placeholder="Ex: Portaria nº 045/2026"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Status *</label>
                  <select
                    value={commStatus}
                    onChange={(e) => setCommStatus(e.target.value as CommissionStatus)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  >
                    <option value="ativa">Ativa</option>
                    <option value="planejada">Planejada</option>
                    <option value="concluída">Concluída</option>
                  </select>
                </div>
              </div>

              {/* Presidente */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Presidente (localizar no cadastro de servidores) *
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={presidenteSearch}
                    onChange={(e) => setPresidenteSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (filteredPresidentes.length === 0) {
                        if (e.key === 'Escape') setPresidenteSearch('');
                        return;
                      }
                      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                        e.preventDefault();
                        const currentIdx = filteredPresidentes.findIndex((s) => s.id === commPresidenteId);
                        const nextIdx =
                          e.key === 'ArrowDown'
                            ? currentIdx < 0
                              ? 0
                              : (currentIdx + 1) % filteredPresidentes.length
                            : currentIdx <= 0
                              ? filteredPresidentes.length - 1
                              : currentIdx - 1;
                        const next = filteredPresidentes[nextIdx];
                        if (next) {
                          setCommPresidenteId(next.id);
                          setCommPresidenteNome(next.nome);
                        }
                      } else if (e.key === 'Enter') {
                        e.preventDefault();
                        if (!commPresidenteId && filteredPresidentes[0]) {
                          setCommPresidenteId(filteredPresidentes[0].id);
                          setCommPresidenteNome(filteredPresidentes[0].nome);
                        }
                      } else if (e.key === 'Escape') {
                        setPresidenteSearch('');
                      }
                    }}
                    placeholder="Buscar servidor por nome, matrícula ou QRA..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                </div>
                {servidores.length > 0 ? (
                  <select
                    required
                    value={commPresidenteId}
                    onChange={(e) => {
                      const s = servidores.find((x) => x.id === e.target.value);
                      setCommPresidenteId(e.target.value);
                      setCommPresidenteNome(s?.nome || '');
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A] bg-white"
                  >
                    <option value="">Selecione o presidente cadastrado...</option>
                    {filteredPresidentes.map((s) => (
                      <option key={s.id} value={s.id}>
                        {normalizeServidorNome(s.nome)} — Mat. {s.matricula}
                        {s.qra ? ` (${normalizeServidorQra(s.qra)})` : ''}
                        {s.unidade ? ` · ${s.unidade}` : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    required
                    maxLength={LIMITS.NAME_MAX}
                    value={commPresidenteNome}
                    onChange={(e) => setCommPresidenteNome(e.target.value)}
                    placeholder="Nenhum servidor cadastrado — digite o nome do presidente"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                )}
                {selectedPresidenteObj && (
                  <p className="text-[11px] text-slate-500">
                    Selecionado:{' '}
                    <span className="font-semibold text-slate-800">{normalizeServidorNome(selectedPresidenteObj.nome)}</span>{' '}
                    <span className="font-mono-tabular">(Mat. {selectedPresidenteObj.matricula})</span>
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Data Início</label>
                  <input
                    type="date"
                    value={commInicio}
                    onChange={(e) => setCommInicio(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Data Término</label>
                  <input
                    type="date"
                    value={commFim}
                    onChange={(e) => setCommFim(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Descrição</label>
                <textarea
                  rows={2}
                  maxLength={LIMITS.OBJECTIVE_MAX}
                  value={commObjetivo}
                  onChange={(e) => setCommObjetivo(e.target.value)}
                  placeholder="Descreva as atribuições e o escopo da comissão..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                />
              </div>

              {/* Integrantes da Comissão (seleção completa do cadastro de servidores) */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-700">
                    Integrantes da Comissão ({commMemberIds.length + commUnlinkedMembers.length} selecionado(s))
                  </label>
                  {servidores.length > 0 && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const toAdd = filteredServidoresForCommModal.map((s) => s.id);
                          setCommMemberIds((prev) =>
                            Array.from(new Set([...prev, ...toAdd])).slice(0, LIMITS.MEMBERS_ARRAY_MAX),
                          );
                        }}
                        className="px-2.5 py-1 text-[11px] font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-md hover:bg-[#D8EFE1] cursor-pointer"
                      >
                        Selecionar todos
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCommMemberIds([]);
                          setCommUnlinkedMembers([]);
                        }}
                        className="px-2.5 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 rounded-md hover:bg-slate-200 cursor-pointer"
                      >
                        Limpar
                      </button>
                    </div>
                  )}
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={commMemberSearch}
                    onChange={(e) => setCommMemberSearch(e.target.value)}
                    placeholder="Filtrar integrantes por nome, matrícula ou unidade..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                </div>

                {servidores.length === 0 ? (
                  <p className="text-[11px] text-slate-500 p-3 border border-slate-200 rounded-lg text-center">
                    Cadastre servidores na aba &ldquo;Servidores&rdquo; para incluí-los na comissão.
                  </p>
                ) : (
                  <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-44 overflow-y-auto">
                    {filteredServidoresForCommModal.map((srv) => {
                      const checked = commMemberIds.includes(srv.id);
                      return (
                        <label
                          key={srv.id}
                          className={`flex items-center justify-between gap-2 px-3 py-2 text-xs cursor-pointer ${
                            checked ? 'bg-[#E8F5ED]' : 'hover:bg-[#F3F9F5]'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setCommMemberIds((prev) =>
                                  prev.includes(srv.id)
                                    ? prev.filter((x) => x !== srv.id)
                                    : [...prev, srv.id].slice(0, LIMITS.MEMBERS_ARRAY_MAX),
                                )
                              }
                              className="rounded border-slate-300 text-[#006E3A] focus:ring-[#006E3A]"
                            />
                            <div className="min-w-0">
                              <span className="font-medium text-slate-900 block truncate">
                                {normalizeServidorNome(srv.nome)}
                              </span>
                              <span className="text-[11px] text-slate-500 block truncate">
                                Mat. {srv.matricula}
                                {srv.unidade ? ` · ${srv.unidade}` : ''}
                              </span>
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setCommModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={commSaving}
                  className="px-5 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] disabled:opacity-50 cursor-pointer"
                >
                  {commSaving
                    ? 'Salvando...'
                    : editingCommId
                      ? 'Salvar Alterações'
                      : 'Criar Comissão'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Gerenciar Membros da Comissão (Servidores Cadastrados + Extração PDF) */}
      {membersComm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-3xl rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <h3 className="text-base font-bold text-slate-900">Membros da Comissão</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {membersComm.portaria || `Ano ${membersComm.ano || membersComm.dataInicio?.slice(0, 4) || ''}`} ·{' '}
                  <span className="font-mono-tabular">
                    {selectedMemberIds.length + unlinkedMemberNames.length}
                  </span>{' '}
                  membro(s) selecionado(s)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMembersComm(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveMembers} className="p-6 space-y-5 overflow-y-auto">
              {/* Extração via PDF */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-slate-900">
                      Extrair Membros de Documento PDF (Portaria / Ato)
                    </p>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Envie um PDF para identificar automaticamente servidores e cruzar com o cadastro existente.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#004D28] bg-white border border-[#B8DFC7] rounded-lg hover:bg-[#E8F5ED] whitespace-nowrap shrink-0 cursor-pointer">
                    {pdfExtracting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FileUp className="w-3.5 h-3.5" />
                    )}
                    {pdfExtracting ? 'Extraindo dados...' : 'Selecionar PDF'}
                    <input
                      type="file"
                      accept="application/pdf,.pdf"
                      onChange={handleExtractPdf}
                      disabled={pdfExtracting}
                      className="hidden"
                    />
                  </label>
                </div>

                {pdfFileName && !pdfExtracting && !pdfError && (
                  <p className="text-[11px] text-slate-600">
                    Arquivo processado: <strong className="text-slate-900">{pdfFileName}</strong>
                    {extractedPortaria ? ` · Ato identificado: ${extractedPortaria}` : ''}
                  </p>
                )}

                {pdfError && (
                  <div className="flex items-center gap-2 p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{pdfError}</span>
                  </div>
                )}

                {extractedMembers.length > 0 && (
                  <div className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-48 overflow-y-auto">
                    {extractedMembers.map((ext, idx) => {
                      const matchedSrv = findMatchingServidor(ext);
                      const isSelected = matchedSrv ? selectedMemberIds.includes(matchedSrv.id) : false;
                      return (
                        <div
                          key={`${ext.nome}-${idx}`}
                          className="px-3 py-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 truncate">
                              {normalizeServidorNome(ext.nome)}
                              {ext.matricula && (
                                <span className="ml-2 font-mono-tabular font-normal text-slate-500">
                                  Mat. {ext.matricula}
                                </span>
                              )}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {[ext.funcao, normalizeServidorQra(ext.qra), ext.unidade].filter(Boolean).join(' · ') ||
                                'Extraído do PDF'}
                            </p>
                          </div>

                          {matchedSrv ? (
                            <button
                              type="button"
                              onClick={() => toggleMemberId(matchedSrv.id)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                                isSelected
                                  ? 'text-emerald-800 bg-emerald-50 border border-emerald-200'
                                  : 'text-slate-700 bg-slate-100 hover:bg-slate-200'
                              }`}
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              {isSelected ? 'Incluído' : 'Incluir'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={creatingFromPdfIdx === idx}
                              onClick={() => void handleRegisterAndAddExtracted(ext, idx)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-md hover:bg-[#D8EFE1] whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
                            >
                              <UserPlus className="w-3 h-3" />
                              {creatingFromPdfIdx === idx
                                ? 'Cadastrando...'
                                : 'Cadastrar e Incluir'}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Seleção entre Servidores Cadastrados */}
              <div className="space-y-2.5">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="text-xs font-bold text-slate-900">
                      Servidores Cadastrados ({servidores.length})
                    </label>
                    {servidores.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            const toAdd = filteredServidoresForMembers.map((s) => s.id);
                            setSelectedMemberIds((prev) =>
                              Array.from(new Set([...prev, ...toAdd])).slice(0, LIMITS.MEMBERS_ARRAY_MAX),
                            );
                          }}
                          className="px-2.5 py-1 text-[11px] font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-md hover:bg-[#D8EFE1] cursor-pointer"
                        >
                          Selecionar todos
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedMemberIds([]);
                            setUnlinkedMemberNames([]);
                          }}
                          className="px-2.5 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 rounded-md hover:bg-slate-200 cursor-pointer"
                        >
                          Limpar seleção
                        </button>
                      </>
                    )}
                  </div>
                  <div className="relative w-full sm:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={memberSearch}
                      onChange={(e) => {
                        setMemberSearch(e.target.value);
                        setActiveMemberIdx(0);
                      }}
                      onKeyDown={(e) => {
                        const len = filteredServidoresForMembers.length;
                        if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          if (len === 0) return;
                          const next = activeMemberIdx < 0 ? 0 : (activeMemberIdx + 1) % len;
                          setActiveMemberIdx(next);
                          memberOptionRefs.current[next]?.scrollIntoView({ block: 'nearest' });
                        } else if (e.key === 'ArrowUp') {
                          e.preventDefault();
                          if (len === 0) return;
                          const next = activeMemberIdx <= 0 ? len - 1 : activeMemberIdx - 1;
                          setActiveMemberIdx(next);
                          memberOptionRefs.current[next]?.scrollIntoView({ block: 'nearest' });
                        } else if (e.key === 'Enter') {
                          e.preventDefault();
                          const targetIdx = activeMemberIdx >= 0 ? activeMemberIdx : 0;
                          const srv = filteredServidoresForMembers[targetIdx];
                          if (srv) toggleMemberId(srv.id);
                        } else if (e.key === 'Escape') {
                          setMemberSearch('');
                          setActiveMemberIdx(-1);
                        }
                      }}
                      placeholder="Filtrar servidor..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                    />
                  </div>
                </div>

                {servidores.length === 0 ? (
                  <p className="text-xs text-slate-500 p-6 border border-slate-200 rounded-lg text-center">
                    Nenhum servidor cadastrado. Cadastre servidores na aba &ldquo;Servidores&rdquo; ou importe via PDF acima.
                  </p>
                ) : (
                  <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-60 overflow-y-auto">
                    {filteredServidoresForMembers.map((srv, idx) => {
                      const checked = selectedMemberIds.includes(srv.id);
                      const isActive = activeMemberIdx === idx;
                      return (
                        <label
                          key={srv.id}
                          ref={(el) => {
                            memberOptionRefs.current[idx] = el;
                          }}
                          onMouseEnter={() => setActiveMemberIdx(idx)}
                          className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs cursor-pointer transition-colors ${
                            isActive
                              ? 'bg-[#D8EFE1] ring-1 ring-inset ring-[#006E3A]/40'
                              : checked
                                ? 'bg-[#E8F5ED]'
                                : 'hover:bg-[#F3F9F5]'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleMemberId(srv.id)}
                              className="rounded border-slate-300 text-[#006E3A] focus:ring-[#006E3A]"
                            />
                            <div className="min-w-0">
                              <p className="font-semibold text-slate-900 truncate">{normalizeServidorNome(srv.nome)}</p>
                              <p className="text-[11px] text-slate-500 truncate">
                                <span className="font-mono-tabular">Mat. {srv.matricula}</span>
                                {srv.qra ? ` · QRA: ${normalizeServidorQra(srv.qra)}` : ''}
                                {srv.unidade ? ` · ${srv.unidade}` : ''}
                              </p>
                            </div>
                          </div>
                          {srv.telefone && (
                            <span className="font-mono-tabular text-[11px] text-slate-500 whitespace-nowrap">
                              {srv.telefone}
                            </span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                )}

                {unlinkedMemberNames.length > 0 && (
                  <div className="pt-2">
                    <p className="text-[11px] font-semibold text-slate-600 mb-1">
                      Outros nomes vinculados anteriormente:
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {unlinkedMemberNames.map((name, i) => (
                        <span
                          key={`${name}-${i}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-xs bg-slate-100 border border-slate-200 rounded-md text-slate-700"
                        >
                          {name}
                          <button
                            type="button"
                            onClick={() =>
                              setUnlinkedMemberNames((prev) => prev.filter((_, idx) => idx !== i))
                            }
                            className="text-slate-400 hover:text-red-700 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setMembersComm(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={membersSaving}
                  className="px-5 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] disabled:opacity-50 cursor-pointer"
                >
                  {membersSaving ? 'Salvando...' : 'Salvar Membros'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
