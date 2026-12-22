import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Edit2,
  FileText,
  FileUp,
  Link2,
  Loader2,
  Plus,
  Printer,
  QrCode,
  Radio,
  RefreshCw,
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
  AuditCheck,
  AuditSession,
  Commission,
  CommissionSchedule,
  CommissionStatus,
  formatDateBR,
  LIMITS,
  normalizeServidorNome,
  normalizeServidorQra,
  ScheduleStatus,
  Sector,
  Servidor,
  WorkspaceRole,
} from '../types';
import { QRCodeModal } from './QRCodeModal';
import { SortableTh, useTableSort } from './SortableTh';

interface CommissionsViewProps {
  workspaceId: string;
  role: WorkspaceRole;
  servidores: Servidor[];
  sectors: Sector[];
  commissions: Commission[];
  schedules: CommissionSchedule[];
  activityReports: ActivityReport[];
  auditSessions: AuditSession[];
  onOpenAuditMobile: (session: AuditSession) => void;
  onOpenCommissionPortal?: (commission: Commission) => void;
  onCommissionCreated?: (created: Commission) => void;
  onCommissionUpdated?: (updated: Commission) => void;
  onCommissionDeleted?: (id: string) => void;
  onScheduleCreated?: (created: CommissionSchedule) => void;
  onScheduleUpdated?: (updated: CommissionSchedule) => void;
  onScheduleDeleted?: (id: string) => void;
  onReportCreated?: (created: ActivityReport) => void;
  onReportDeleted?: (id: string) => void;
  onAuditSessionCreated?: (created: AuditSession) => void;
  onAuditSessionUpdated?: (updated: AuditSession) => void;
  onServidorCreated?: (created: Servidor) => void;
  onAuditChecksLoaded?: (sessionId: string, checks: AuditCheck[]) => void;
  initialSubTab?: 'comissao' | 'cronograma' | 'auditoria' | 'relatorio';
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
  schedules,
  activityReports,
  auditSessions,
  onOpenAuditMobile,
  onOpenCommissionPortal,
  onCommissionCreated,
  onCommissionUpdated,
  onCommissionDeleted,
  onScheduleCreated,
  onScheduleUpdated,
  onScheduleDeleted,
  onReportCreated,
  onReportDeleted,
  onAuditSessionCreated,
  onAuditSessionUpdated,
  onServidorCreated,
  onAuditChecksLoaded,
  initialSubTab,
}) => {
  const [subTab, setSubTab] = useState<'comissao' | 'cronograma' | 'auditoria' | 'relatorio'>(
    initialSubTab || 'comissao',
  );
  useEffect(() => {
    if (initialSubTab) setSubTab(initialSubTab);
  }, [initialSubTab]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [qrCommission, setQrCommission] = useState<Commission | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Live checks monitor for selected audit session
  const [liveCommFilter, setLiveCommFilter] = useState<string>('todas');
  const [monitoredAuditId, setMonitoredAuditId] = useState<string>('');
  const [liveChecks, setLiveChecks] = useState<AuditCheck[]>([]);
  const [loadingLiveChecks, setLoadingLiveChecks] = useState(false);

  useEffect(() => {
    if (!monitoredAuditId && auditSessions.length > 0) {
      setMonitoredAuditId(auditSessions[0].id);
    }
  }, [auditSessions, monitoredAuditId]);

  const fetchLiveChecks = useCallback(async () => {
    if (!workspaceId || !monitoredAuditId) {
      setLiveChecks([]);
      return;
    }
    setLoadingLiveChecks(true);
    try {
      const checks = await api.getAuditChecks(workspaceId, monitoredAuditId);
      setLiveChecks(checks);
      onAuditChecksLoaded?.(monitoredAuditId, checks);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Erro ao atualizar conferências da auditoria.',
      );
    } finally {
      setLoadingLiveChecks(false);
    }
  }, [workspaceId, monitoredAuditId, onAuditChecksLoaded]);

  useEffect(() => {
    if (subTab !== 'auditoria' || !monitoredAuditId) return;
    void fetchLiveChecks();
    const timer = window.setInterval(() => {
      void fetchLiveChecks();
    }, 10000);
    return () => window.clearInterval(timer);
  }, [subTab, monitoredAuditId, fetchLiveChecks]);

  const canWrite = role === 'admin' || role === 'comissao';

  // Commission table sorting
  type CommissionSortKey =
    | 'ano'
    | 'nome'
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
      nome: (c) => c.nome,
      portaria: (c) => c.portaria || '',
      presidenteNome: (c) => c.presidenteNome,
      membrosCount: (c) => c.membrosNomes.length,
      dataInicio: (c) => c.dataInicio || '',
      status: (c) => c.status,
    },
    'ano',
    'desc',
  );

  // Schedule table sorting
  type ScheduleSortKey =
    | 'titulo'
    | 'commissionName'
    | 'setorNome'
    | 'dataInicio'
    | 'dataFim'
    | 'dataConclusao'
    | 'status';

  const {
    sortedItems: sortedSchedules,
    sortConfig: schedSortConfig,
    toggleSort: toggleSchedSort,
  } = useTableSort<CommissionSchedule, ScheduleSortKey>(
    schedules,
    {
      titulo: (s) => s.titulo,
      commissionName: (s) => commissions.find((c) => c.id === s.commissionId)?.nome || '',
      setorNome: (s) => s.setorNome || 'Todos os setores',
      dataInicio: (s) => s.dataInicio || s.dataPrevista,
      dataFim: (s) => s.dataFim || s.dataPrevista,
      dataConclusao: (s) => s.dataConclusao || '',
      status: (s) => s.status,
    },
    'dataInicio',
    'asc',
  );

  // Live checks table sorting
  type LiveCheckSortKey = 'tombo' | 'descricao' | 'resultado' | 'localizacaoEncontrada' | 'conferidoPor';
  const {
    sortedItems: sortedLiveChecks,
    sortConfig: checksSortConfig,
    toggleSort: toggleChecksSort,
  } = useTableSort<AuditCheck, LiveCheckSortKey>(
    liveChecks,
    {
      tombo: (c) => c.tombo,
      descricao: (c) => c.descricao,
      resultado: (c) => c.resultado,
      localizacaoEncontrada: (c) => c.localizacaoEncontrada || '',
      conferidoPor: (c) => c.conferidoPor,
    },
    'tombo',
    'asc',
  );

  // Commission Create / Edit modal state
  const [commModalOpen, setCommModalOpen] = useState(false);
  const [editingCommId, setEditingCommId] = useState<string | null>(null);
  const [commSaving, setCommSaving] = useState(false);
  const [commAno, setCommAno] = useState(String(new Date().getFullYear()));
  const [commNome, setCommNome] = useState('');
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

  // Schedule form modal
  const [schedModalOpen, setSchedModalOpen] = useState(false);
  const [schedCommId, setSchedCommId] = useState('');
  const [schedTitulo, setSchedTitulo] = useState('');
  const [schedDataInicio, setSchedDataInicio] = useState(new Date().toISOString().slice(0, 10));
  const [schedDataFim, setSchedDataFim] = useState(new Date().toISOString().slice(0, 10));
  const [schedObs, setSchedObs] = useState('');

  // Activity Report form state
  const [repCommId, setRepCommId] = useState('');
  const [repData, setRepData] = useState(new Date().toISOString().slice(0, 10));
  const [repSetor, setRepSetor] = useState('');
  const [repResp, setRepResp] = useState('');
  const [repAtividade, setRepAtividade] = useState('');
  const [repBensConferidos, setRepBensConferidos] = useState('0');
  const [repBensManual, setRepBensManual] = useState('0');
  const [repBensNaoLoc, setRepBensNaoLoc] = useState('0');
  const [repPendencias, setRepPendencias] = useState('');
  const [repParecer, setRepParecer] = useState('');
  const [repSaving, setRepSaving] = useState(false);

  const selectedRepCommission = useMemo(
    () => commissions.find((c) => c.id === (repCommId || commissions[0]?.id)) || null,
    [commissions, repCommId],
  );

  const repCommissionMembers = useMemo(() => {
    if (!selectedRepCommission) return [];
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
    add(selectedRepCommission.presidenteNome);
    (selectedRepCommission.membrosNomes || []).forEach(add);
    return list;
  }, [selectedRepCommission]);

  useEffect(() => {
    if (repCommissionMembers.length === 0) return;
    const stillValid = repCommissionMembers.some(
      (m) => m.toLowerCase() === repResp.trim().toLowerCase(),
    );
    if (!stillValid) {
      setRepResp(repCommissionMembers[0]);
    }
  }, [repCommissionMembers, repResp]);

  // Quick in-loco conference launcher inside Activity Reports tab
  const [confSetorId, setConfSetorId] = useState('');
  const [confResp, setConfResp] = useState('');
  const [confIntegrantes, setConfIntegrantes] = useState<string[]>([]);
  const [confNovoIntegrante, setConfNovoIntegrante] = useState('');
  const [confStarting, setConfStarting] = useState(false);

  // Audit Session form modal
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [auditTitulo, setAuditTitulo] = useState('');
  const [auditCommId, setAuditCommId] = useState('');
  const [auditSetorId, setAuditSetorId] = useState('');
  const [auditSetorNome, setAuditSetorNome] = useState('Todos os Setores');
  const [auditResp, setAuditResp] = useState('');
  const [auditIntegrantes, setAuditIntegrantes] = useState<string[]>([]);
  const [auditNovoIntegrante, setAuditNovoIntegrante] = useState('');

  // Edit Audit Session Team modal
  const [teamModalSession, setTeamModalSession] = useState<AuditSession | null>(null);
  const [teamResp, setTeamResp] = useState('');
  const [teamIntegrantes, setTeamIntegrantes] = useState<string[]>([]);
  const [teamNovoIntegrante, setTeamNovoIntegrante] = useState('');
  const [teamSaving, setTeamSaving] = useState(false);

  const auditCommissionCandidates = useMemo(() => {
    const comm = commissions.find((c) => c.id === auditCommId);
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
    if (comm) {
      add(comm.presidenteNome);
      (comm.membrosNomes || []).forEach(add);
    } else {
      commissions.forEach((c) => {
        add(c.presidenteNome);
        (c.membrosNomes || []).forEach(add);
      });
    }
    servidores.forEach((s) => add(s.nome));
    return list.sort((a, b) => a.localeCompare(b));
  }, [auditCommId, commissions, servidores]);

  const teamCommissionCandidates = useMemo(() => {
    const comm = teamModalSession?.commissionId
      ? commissions.find((c) => c.id === teamModalSession.commissionId)
      : undefined;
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
    if (comm) {
      add(comm.presidenteNome);
      (comm.membrosNomes || []).forEach(add);
    } else {
      commissions.forEach((c) => {
        add(c.presidenteNome);
        (c.membrosNomes || []).forEach(add);
      });
    }
    servidores.forEach((s) => add(s.nome));
    return list.sort((a, b) => a.localeCompare(b));
  }, [teamModalSession, commissions, servidores]);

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
    setCommNome('');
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
    setCommNome(comm.nome);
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
    const cleanNome = (commNome.trim() || `Comissão Patrimonial ${cleanAno}`).slice(0, 160);
    const cleanPortaria = commPortaria.trim().slice(0, LIMITS.PORTARIA_MAX);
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
      nome: cleanNome,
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

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    const targetCommId = schedCommId || commissions[0]?.id;
    if (!targetCommId) return;
    if (schedDataInicio && schedDataFim && schedDataFim < schedDataInicio) {
      setActionError('A data de término não pode ser anterior à data de início.');
      return;
    }
    setActionError(null);

    try {
      const created = await api.createSchedule(workspaceId, {
        commissionId: targetCommId,
        titulo: schedTitulo.trim().slice(0, 160),
        setorNome: 'Todos os setores',
        responsavelNome: 'Todos os integrantes da comissão',
        dataInicio: schedDataInicio.slice(0, 20),
        dataFim: schedDataFim.slice(0, 20),
        dataPrevista: (schedDataFim || schedDataInicio).slice(0, 20),
        observacoes: schedObs.trim().slice(0, 500),
      });
      onScheduleCreated?.(created);
      setSchedModalOpen(false);
      setSchedTitulo('');
      setSchedObs('');
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Erro ao criar etapa do cronograma.');
    }
  };

  const handleScheduleStatus = async (item: CommissionSchedule, nextStatus: ScheduleStatus) => {
    if (!canWrite) return;
    setActionError(null);
    try {
      const updated = await api.updateScheduleStatus(workspaceId, item.id, nextStatus);
      onScheduleUpdated?.(updated);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Erro ao atualizar etapa.');
    }
  };

  const handleDeleteSchedule = async (id: string) => {
    if (!canWrite) return;
    setActionError(null);
    try {
      await api.deleteSchedule(workspaceId, id);
      onScheduleDeleted?.(id);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Erro ao excluir etapa.');
    }
  };

  const handleCreateActivityReport = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetComm = commissions.find((c) => c.id === (repCommId || commissions[0]?.id));
    if (!targetComm) return;
    setRepSaving(true);
    setActionError(null);
    try {
      const created = await api.createReport(workspaceId, {
        commissionId: targetComm.id,
        commissionNome: targetComm.nome.slice(0, 160),
        dataRelatorio: repData.slice(0, 20),
        setorNome: repSetor.trim().slice(0, LIMITS.NAME_MAX),
        responsavelNome: repResp.trim().slice(0, LIMITS.NAME_MAX),
        atividadeExecutada: repAtividade.trim().slice(0, 500),
        bensConferidos: Math.max(0, parseInt(repBensConferidos, 10) || 0),
        bensConferidosManual: Math.max(0, parseInt(repBensManual, 10) || 0),
        bensNaoLocalizados: Math.max(0, parseInt(repBensNaoLoc, 10) || 0),
        pendencias: repPendencias.trim().slice(0, LIMITS.REPORT_TEXT_MAX),
        parecer: repParecer.trim().slice(0, LIMITS.REPORT_TEXT_MAX),
      });
      onReportCreated?.(created);
      setRepAtividade('');
      setRepPendencias('');
      setRepParecer('');
      setRepBensConferidos('0');
      setRepBensManual('0');
      setRepBensNaoLoc('0');
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Erro ao registrar relatório.');
    } finally {
      setRepSaving(false);
    }
  };

  const handleStartInLocoConference = async () => {
    if (!canWrite) return;
    const selectedSector = sectors.find((s) => s.id === confSetorId) || sectors[0];
    if (!selectedSector) {
      setActionError('Cadastre ao menos um setor antes de iniciar a conferência in loco.');
      return;
    }

    const existingActive = auditSessions.find(
      (a) =>
        a.status === 'ativa' &&
        ((a.setorId && a.setorId === selectedSector.id) ||
          a.setorNome.toLowerCase() === selectedSector.nome.toLowerCase()),
    );
    if (existingActive) {
      onOpenAuditMobile(existingActive);
      return;
    }

    setConfStarting(true);
    setActionError(null);
    try {
      const targetComm =
        commissions.find((c) => c.id === repCommId) ||
        commissions.find((c) => c.status === 'ativa') ||
        commissions[0];
      const created = await api.createAuditSession(workspaceId, {
        titulo: `Conferência — ${selectedSector.nome}`.slice(0, 160),
        commissionId: targetComm?.id || '',
        commissionNome: targetComm?.nome || '',
        setorId: selectedSector.id,
        setorNome: selectedSector.nome,
        responsavelEquipe: (confResp.trim() || repResp.trim() || targetComm?.presidenteNome || 'Comissão').slice(
          0,
          LIMITS.NAME_MAX,
        ),
        integrantesNomes: confIntegrantes,
      });
      setConfIntegrantes([]);
      setConfNovoIntegrante('');
      onAuditSessionCreated?.(created);
      onOpenAuditMobile(created);
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Erro ao iniciar conferência in loco.',
      );
    } finally {
      setConfStarting(false);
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

  const handleCreateAuditSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    setActionError(null);
    const comm = commissions.find((c) => c.id === auditCommId);
    try {
      const created = await api.createAuditSession(workspaceId, {
        titulo: auditTitulo.trim().slice(0, 160),
        commissionId: comm?.id || '',
        commissionNome: comm?.nome || '',
        setorId: auditSetorId.slice(0, 128),
        setorNome: auditSetorNome.slice(0, LIMITS.NAME_MAX),
        responsavelEquipe: auditResp.trim().slice(0, LIMITS.NAME_MAX),
        integrantesNomes: auditIntegrantes,
      });
      onAuditSessionCreated?.(created);
      setMonitoredAuditId(created.id);
      setAuditModalOpen(false);
      setAuditTitulo('');
      setAuditResp('');
      setAuditIntegrantes([]);
      setAuditNovoIntegrante('');
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Erro ao gerar sessão de auditoria.');
    }
  };

  const openTeamModal = (session: AuditSession) => {
    setTeamModalSession(session);
    setTeamResp(session.responsavelEquipe || '');
    setTeamIntegrantes(Array.isArray(session.integrantesNomes) ? session.integrantesNomes : []);
    setTeamNovoIntegrante('');
  };

  const handleSaveTeamModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teamModalSession || !canWrite) return;
    if (!teamResp.trim()) return;
    setTeamSaving(true);
    setActionError(null);
    try {
      const updated = await api.updateAuditSession(workspaceId, teamModalSession.id, {
        responsavelEquipe: teamResp.trim().slice(0, LIMITS.NAME_MAX),
        integrantesNomes: teamIntegrantes,
      });
      onAuditSessionUpdated?.(updated);
      setTeamModalSession(null);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Erro ao atualizar equipe da auditoria.');
    } finally {
      setTeamSaving(false);
    }
  };

  const handleToggleAuditStatus = async (session: AuditSession) => {
    if (!canWrite) return;
    setActionError(null);
    const nextStatus = session.status === 'ativa' ? 'encerrada' : 'ativa';
    try {
      const updated = await api.updateAuditSessionStatus(workspaceId, session.id, nextStatus);
      onAuditSessionUpdated?.(updated);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Erro ao atualizar sessão.');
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

  const featuredCommission = useMemo(
    () => commissions.find((c) => c.status === 'ativa') || commissions[0] || null,
    [commissions],
  );

  const filteredLiveSessions = useMemo(() => {
    if (liveCommFilter === 'todas') return auditSessions;
    return auditSessions.filter((s) => s.commissionId === liveCommFilter);
  }, [auditSessions, liveCommFilter]);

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

      {/* Sub-navigation bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white border border-slate-200 rounded-xl p-4 no-print">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          <button
            type="button"
            onClick={() => setSubTab('comissao')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'comissao' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Comissões e Link Único
          </button>
          <button
            type="button"
            onClick={() => setSubTab('cronograma')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'cronograma' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Cronograma
          </button>
          <button
            type="button"
            onClick={() => setSubTab('auditoria')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'auditoria' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Auditoria ao Vivo
          </button>
          <button
            type="button"
            onClick={() => setSubTab('relatorio')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'relatorio' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Relatórios de Campo
          </button>
        </div>

        {canWrite && (
          <div className="flex items-center gap-2 shrink-0">
            {subTab === 'comissao' && (
              <button
                type="button"
                onClick={openCreateCommission}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Nova Comissão
              </button>
            )}

            {subTab === 'cronograma' && (
              <button
                type="button"
                onClick={() => {
                  const today = new Date().toISOString().slice(0, 10);
                  setSchedCommId(commissions[0]?.id || '');
                  setSchedDataInicio(today);
                  setSchedDataFim(today);
                  setSchedModalOpen(true);
                }}
                disabled={commissions.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] disabled:opacity-50 whitespace-nowrap cursor-pointer"
              >
                <Calendar className="w-4 h-4" />
                Nova Etapa
              </button>
            )}

            {subTab === 'auditoria' && featuredCommission && onOpenCommissionPortal && (
              <button
                type="button"
                onClick={() => onOpenCommissionPortal(featuredCommission)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] whitespace-nowrap cursor-pointer"
              >
                <Link2 className="w-4 h-4" />
                Abrir Portal de Campo
              </button>
            )}
          </div>
        )}
      </div>

      {/* TAB 1: Comissões e Link Único */}
      {subTab === 'comissao' && (
        <div className="space-y-6">
          {/* Destaque do Link Único da Comissão Ativa */}
          {featuredCommission && (
            <div className="bg-white border border-[#C3E3CF] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 text-xs font-bold text-[#004222]">
                  <Link2 className="w-4 h-4 text-[#006E3A] shrink-0" />
                  <span>Link Único da Comissão — {featuredCommission.nome}</span>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Compartilhe este único link com todos os integrantes da comissão. Cada membro se identifica, escolhe o setor, define ou cria a sublocalização e realiza a conferência completa em campo.
                </p>
                <p className="text-[11px] font-mono-tabular text-slate-500 truncate pt-0.5">
                  {buildCommissionUrl(featuredCommission)}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void copyCommissionUrl(featuredCommission)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] whitespace-nowrap cursor-pointer"
                >
                  {copiedId === featuredCommission.id ? (
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedId === featuredCommission.id ? 'Link Copiado' : 'Copiar Link Único'}
                </button>
                <button
                  type="button"
                  onClick={() => setQrCommission(featuredCommission)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap cursor-pointer"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  QR Code
                </button>
                {onOpenCommissionPortal && (
                  <button
                    type="button"
                    onClick={() => onOpenCommissionPortal(featuredCommission)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] whitespace-nowrap cursor-pointer"
                  >
                    Abrir Portal de Campo
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Comissões Constituídas Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Comissões Constituídas</h3>
              <span className="text-xs font-mono-tabular text-slate-500">
                {commissions.length} comissões
              </span>
            </div>
            {sortedCommissions.length === 0 ? (
              <p className="text-xs text-slate-500 p-8 text-center">
                Nenhuma comissão cadastrada. Crie uma comissão para selecionar os membros e gerar o link único da auditoria.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-[#EBF5EF] border-b border-[#C3E3CF] text-[#004222] font-semibold">
                    <tr>
                      <SortableTh label="Ano" sortKey="ano" sortConfig={commSortConfig} onSort={toggleCommSort} className="px-4 py-3" />
                      <SortableTh label="Comissão / Descrição" sortKey="nome" sortConfig={commSortConfig} onSort={toggleCommSort} className="px-4 py-3" />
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
                          <td className="px-4 py-3 min-w-[200px] max-w-[280px]">
                            <div className="font-semibold text-slate-900">{comm.nome}</div>
                            {comm.objetivo && (
                              <div className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">
                                {comm.objetivo}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 font-mono-tabular text-slate-700 whitespace-nowrap">
                            {comm.portaria || '—'}
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">
                            {comm.presidenteNome}
                          </td>
                          <td className="px-4 py-3 text-slate-600 max-w-[200px]">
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
                              <button
                                type="button"
                                onClick={() => setQrCommission(comm)}
                                className="p-1.5 text-slate-600 hover:text-[#006E3A] rounded-md hover:bg-[#E8F5ED] cursor-pointer"
                                title="QR Code do Link Único"
                              >
                                <QrCode className="w-3.5 h-3.5" />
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
        </div>
      )}

      {/* TAB: Cronograma de Atividades */}
      {subTab === 'cronograma' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Cronograma de Atividades</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Etapas e prazos globais aplicados a todos os setores da comissão.
              </p>
            </div>
            <span className="text-xs font-mono-tabular text-slate-500">{schedules.length} etapas</span>
          </div>
          {sortedSchedules.length === 0 ? (
            <p className="text-xs text-slate-500 p-8 text-center">
              Nenhuma etapa no cronograma. Clique em &ldquo;Nova Etapa&rdquo; para planejar o prazo das atividades.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-[#EBF5EF] border-b border-[#C3E3CF] text-[#004222] font-semibold">
                  <tr>
                    <SortableTh label="Atividade / Etapa" sortKey="titulo" sortConfig={schedSortConfig} onSort={toggleSchedSort} className="px-4 py-3" />
                    <SortableTh label="Comissão" sortKey="commissionName" sortConfig={schedSortConfig} onSort={toggleSchedSort} className="px-4 py-3" />
                    <SortableTh label="Abrangência" sortKey="setorNome" sortConfig={schedSortConfig} onSort={toggleSchedSort} className="px-4 py-3" />
                    <SortableTh label="Início" sortKey="dataInicio" sortConfig={schedSortConfig} onSort={toggleSchedSort} className="px-4 py-3" />
                    <SortableTh label="Término" sortKey="dataFim" sortConfig={schedSortConfig} onSort={toggleSchedSort} className="px-4 py-3" />
                    <SortableTh label="Conclusão" sortKey="dataConclusao" sortConfig={schedSortConfig} onSort={toggleSchedSort} className="px-4 py-3" />
                    <SortableTh label="Status" sortKey="status" sortConfig={schedSortConfig} onSort={toggleSchedSort} className="px-4 py-3" />
                    {canWrite && <th className="px-4 py-3 text-right">Ações</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sortedSchedules.map((sc) => {
                    const commName =
                      commissions.find((c) => c.id === sc.commissionId)?.nome || 'Comissão';
                    return (
                      <tr key={sc.id} className="odd:bg-white even:bg-[#F3F9F5] hover:bg-[#E6F3EB] transition-colors">
                        <td className="px-4 py-3 font-medium text-slate-900">
                          <div>{sc.titulo}</div>
                          {sc.observacoes && (
                            <div className="text-[11px] text-slate-500">{sc.observacoes}</div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-slate-600">{commName}</td>
                        <td className="px-4 py-3 text-slate-700">
                          {sc.setorNome || 'Todos os setores'}
                        </td>
                        <td className="px-4 py-3 font-mono-tabular text-slate-600 whitespace-nowrap">
                          {sc.dataInicio ? formatDateBR(sc.dataInicio) : '—'}
                        </td>
                        <td className="px-4 py-3 font-mono-tabular text-slate-600 whitespace-nowrap">
                          {formatDateBR(sc.dataFim || sc.dataPrevista)}
                        </td>
                        <td className="px-4 py-3 font-mono-tabular text-slate-600 whitespace-nowrap">
                          {formatDateBR(sc.dataConclusao)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {canWrite ? (
                            <select
                              value={sc.status}
                              onChange={(e) =>
                                void handleScheduleStatus(sc, e.target.value as ScheduleStatus)
                              }
                              className="px-2 py-1 text-xs font-medium bg-slate-50 border border-slate-200 rounded-md"
                            >
                              <option value="pendente">Pendente</option>
                              <option value="em_andamento">Em andamento</option>
                              <option value="concluida">Concluída</option>
                            </select>
                          ) : (
                            <span className="capitalize">{sc.status.replace('_', ' ')}</span>
                          )}
                        </td>
                        {canWrite && (
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => void handleDeleteSchedule(sc.id)}
                              className="p-1.5 text-slate-400 hover:text-red-700 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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
      )}

      {/* TAB 2: Formulário de Relatório de Atividades */}
      {subTab === 'relatorio' && (
        <div className="space-y-6">
          {/* Conferência in loco Launcher Card */}
          <div className="bg-white border border-[#C3E3CF] rounded-xl p-5 space-y-4 no-print">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-[#004222]">
                  Conferência de Bens in loco (por Tombo e Setor)
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Abra a lista do setor no celular ou desktop, marque conferidos, tombos manuais e não localizados, e envie o resultado consolidado direto para o relatório de atividades.
                </p>
              </div>
            </div>

            {sectors.length === 0 ? (
              <p className="text-xs text-slate-500">
                Cadastre setores na aba &ldquo;Setores&rdquo; para iniciar uma conferência in loco.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Setor a Conferir
                    </label>
                    <select
                      value={confSetorId || sectors[0]?.id || ''}
                      onChange={(e) => setConfSetorId(e.target.value)}
                      className="w-full min-h-[40px] px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                    >
                      {sectors.map((sec) => (
                        <option key={sec.id} value={sec.id}>
                          {sec.codigo} — {sec.nome}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Membro Responsável
                    </label>
                    <input
                      type="text"
                      list="conf-resp-candidates"
                      value={confResp}
                      onChange={(e) => setConfResp(e.target.value)}
                      placeholder="Nome do conferente (opcional)"
                      className="w-full min-h-[40px] px-3 py-2 text-xs border border-slate-200 rounded-lg"
                    />
                    <datalist id="conf-resp-candidates">
                      {auditCommissionCandidates.map((nome) => (
                        <option key={nome} value={nome} />
                      ))}
                    </datalist>
                  </div>

                  <button
                    type="button"
                    disabled={!canWrite || confStarting}
                    onClick={() => void handleStartInLocoConference()}
                    className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] disabled:opacity-50 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {confStarting
                      ? 'Abrindo...'
                      : auditSessions.some((a) => {
                            const target = sectors.find((s) => s.id === (confSetorId || sectors[0]?.id));
                            return (
                              a.status === 'ativa' &&
                              target &&
                              ((a.setorId && a.setorId === target.id) ||
                                a.setorNome.toLowerCase() === target.nome.toLowerCase())
                            );
                          })
                        ? 'Retomar Conferência in loco'
                        : 'Iniciar Conferência in loco'}
                  </button>
                </div>

                {canWrite && (
                  <div className="p-3 rounded-lg bg-[#F4F9F6] border border-[#DCECE2] space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                      <span className="text-[11px] font-semibold text-slate-700 shrink-0">
                        Outros integrantes na conferência (opcional):
                      </span>
                      <div className="flex flex-1 gap-2">
                        <input
                          type="text"
                          list="conf-extra-candidates"
                          value={confNovoIntegrante}
                          onChange={(e) => setConfNovoIntegrante(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              const clean = normalizeServidorNome(confNovoIntegrante);
                              if (
                                clean &&
                                clean.toLowerCase() !== confResp.trim().toLowerCase() &&
                                !confIntegrantes.some((x) => x.toLowerCase() === clean.toLowerCase())
                              ) {
                                setConfIntegrantes((prev) => [...prev, clean]);
                              }
                              setConfNovoIntegrante('');
                            }
                          }}
                          placeholder="Incluir outro servidor (ex.: para 2ª etapa)..."
                          className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                        />
                        <datalist id="conf-extra-candidates">
                          {auditCommissionCandidates
                            .filter(
                              (n) =>
                                n.toLowerCase() !== confResp.trim().toLowerCase() &&
                                !confIntegrantes.some((x) => x.toLowerCase() === n.toLowerCase()),
                            )
                            .map((nome) => (
                              <option key={nome} value={nome} />
                            ))}
                        </datalist>
                        <button
                          type="button"
                          onClick={() => {
                            const clean = normalizeServidorNome(confNovoIntegrante);
                            if (
                              clean &&
                              clean.toLowerCase() !== confResp.trim().toLowerCase() &&
                              !confIntegrantes.some((x) => x.toLowerCase() === clean.toLowerCase())
                            ) {
                              setConfIntegrantes((prev) => [...prev, clean]);
                            }
                            setConfNovoIntegrante('');
                          }}
                          className="px-3 py-1.5 text-xs font-semibold text-[#004D28] bg-white border border-[#C3E3CF] rounded-lg hover:bg-[#E8F5ED] cursor-pointer"
                        >
                          + Incluir
                        </button>
                      </div>
                    </div>
                    {confIntegrantes.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {confIntegrantes.map((nome) => (
                          <span
                            key={nome}
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-white text-[#004D28] border border-[#C3E3CF] rounded-md"
                          >
                            {nome}
                            <button
                              type="button"
                              onClick={() =>
                                setConfIntegrantes((prev) => prev.filter((x) => x !== nome))
                              }
                              className="hover:text-red-700 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          <form
            onSubmit={handleCreateActivityReport}
            className="lg:col-span-2 bg-white border border-slate-200 rounded-xl p-5 space-y-4 h-fit no-print"
          >
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <FileText className="w-4 h-4 text-[#006E3A]" />
              <h3 className="text-sm font-bold text-slate-900">
                Formulário de Relatório de Atividades
              </h3>
            </div>

            {commissions.length === 0 ? (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
                Cadastre ao menos uma Comissão na aba anterior antes de emitir relatórios de atividades.
              </p>
            ) : (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Comissão *</label>
                  <select
                    required
                    value={repCommId || commissions[0]?.id || ''}
                    onChange={(e) => setRepCommId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  >
                    {commissions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nome}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="col-span-2 sm:col-span-4">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Data *</label>
                    <input
                      type="date"
                      required
                      value={repData}
                      onChange={(e) => setRepData(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div className="sm:col-span-1">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Conferidos *
                    </label>
                    <input
                      type="number"
                      min="0"
                      required
                      value={repBensConferidos}
                      onChange={(e) => setRepBensConferidos(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Tombo Manual
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={repBensManual}
                      onChange={(e) => setRepBensManual(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Ausentes
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={repBensNaoLoc}
                      onChange={(e) => setRepBensNaoLoc(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Setor Auditado *
                    </label>
                    <input
                      required
                      maxLength={LIMITS.NAME_MAX}
                      value={repSetor}
                      onChange={(e) => setRepSetor(e.target.value)}
                      placeholder="Ex: Oficina e Logística"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Membro Responsável *
                    </label>
                    {repCommissionMembers.length > 0 ? (
                      <select
                        required
                        value={repResp}
                        onChange={(e) => setRepResp(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#006E3A]"
                      >
                        {repCommissionMembers.map((memberName) => (
                          <option key={memberName} value={memberName}>
                            {memberName}
                            {selectedRepCommission?.presidenteNome &&
                            normalizeServidorNome(selectedRepCommission.presidenteNome).toLowerCase() ===
                              memberName.toLowerCase()
                              ? ' (Presidente)'
                              : ''}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        required
                        maxLength={LIMITS.NAME_MAX}
                        value={repResp}
                        onChange={(e) => setRepResp(e.target.value)}
                        placeholder="Nome do relator"
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                      />
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Atividade Executada *
                  </label>
                  <textarea
                    required
                    rows={2}
                    maxLength={500}
                    value={repAtividade}
                    onChange={(e) => setRepAtividade(e.target.value)}
                    placeholder="Descreva o levantamento físico e conferência realizados..."
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Pendências / Divergências Encontradas
                  </label>
                  <textarea
                    rows={2}
                    maxLength={LIMITS.REPORT_TEXT_MAX}
                    value={repPendencias}
                    onChange={(e) => setRepPendencias(e.target.value)}
                    placeholder="Bens sem plaqueta, transferências não registradas..."
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Parecer Conclusivo *
                  </label>
                  <textarea
                    required
                    rows={2}
                    maxLength={LIMITS.REPORT_TEXT_MAX}
                    value={repParecer}
                    onChange={(e) => setRepParecer(e.target.value)}
                    placeholder="Recomendações da comissão..."
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>

                <button
                  type="submit"
                  disabled={repSaving}
                  className="w-full py-2.5 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] disabled:opacity-50 cursor-pointer"
                >
                  {repSaving ? 'Registrando...' : 'Registrar Relatório de Atividade'}
                </button>
              </>
            )}
          </form>

          <div className="lg:col-span-3 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">Histórico de Relatórios Emitidos</h3>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 no-print cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                Imprimir
              </button>
            </div>

            {activityReports.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">
                Nenhum relatório de atividade registrado até o momento.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {activityReports.map((rep) => (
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
          </div>
        </div>
      )}

      {/* TAB 3: Auditoria ao Vivo (por comissão/setor aberto via Link Único) */}
      {subTab === 'auditoria' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <label className="text-xs font-semibold text-slate-700">Filtrar Comissão:</label>
              <select
                value={liveCommFilter}
                onChange={(e) => setLiveCommFilter(e.target.value)}
                className="px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
              >
                <option value="todas">Todas as comissões</option>
                {commissions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
            </div>
            {featuredCommission && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void copyCommissionUrl(featuredCommission)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] cursor-pointer"
                >
                  {copiedId === featuredCommission.id ? (
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedId === featuredCommission.id ? 'Link Único Copiado' : 'Copiar Link Único'}
                </button>
                <button
                  type="button"
                  onClick={() => setQrCommission(featuredCommission)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  QR Code
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
            <div className="lg:col-span-2 space-y-3">
              {filteredLiveSessions.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
                  <p className="text-sm font-semibold text-slate-900">Nenhuma conferência iniciada</p>
                  <p className="text-xs text-slate-500 mt-1">
                    Quando os integrantes abrirem o Link Único da comissão e selecionarem um setor, o acompanhamento ao vivo aparecerá aqui automaticamente.
                  </p>
                </div>
              ) : (
                filteredLiveSessions.map((session) => {
                  const isSelected = monitoredAuditId === session.id;
                  return (
                    <div
                      key={session.id}
                      onClick={() => setMonitoredAuditId(session.id)}
                      className={`bg-white border rounded-xl p-4 space-y-3 cursor-pointer transition-colors ${
                        isSelected ? 'border-[#006E3A] ring-1 ring-[#006E3A]/20' : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs text-slate-500">
                            {session.setorNome} · Resp.: {session.responsavelEquipe}
                          </p>
                          {Array.isArray(session.integrantesNomes) && session.integrantesNomes.length > 0 && (
                            <p className="text-[11px] text-[#004D28] mt-0.5">
                              Equipe adicional: {session.integrantesNomes.join(', ')}
                            </p>
                          )}
                          <h4 className="text-sm font-bold text-slate-900 mt-0.5">{session.titulo}</h4>
                        </div>
                        <span
                          className={`text-xs font-semibold capitalize ${
                            session.status === 'ativa' ? 'text-emerald-700' : 'text-slate-500'
                          }`}
                        >
                          {session.status}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                        {canWrite && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openTeamModal(session);
                            }}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 cursor-pointer"
                          >
                            <Users className="w-3.5 h-3.5" />
                            Equipe
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenAuditMobile(session);
                          }}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] cursor-pointer"
                        >
                          Abrir Campo
                        </button>

                        {canWrite && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleToggleAuditStatus(session);
                            }}
                            className="ml-auto text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                          >
                            {session.status === 'ativa' ? 'Encerrar' : 'Reabrir'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Live Check Feed */}
            <div className="lg:col-span-3 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Radio className="w-4 h-4 text-emerald-700" />
                  <h3 className="text-sm font-bold text-slate-900">
                    Acompanhamento em Tempo Real ({liveChecks.length} conferências)
                  </h3>
                </div>
                {monitoredAuditId && (
                  <button
                    type="button"
                    disabled={loadingLiveChecks}
                    onClick={() => void fetchLiveChecks()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-md hover:bg-[#D8EFE1] disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingLiveChecks ? 'animate-spin' : ''}`} />
                    Atualizar
                  </button>
                )}
              </div>

              {sortedLiveChecks.length === 0 ? (
                <div className="p-10 text-center">
                  <p className="text-xs text-slate-500">
                    Selecione um setor à esquerda para acompanhar as conferências realizadas pelos membros em campo.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto max-h-[520px]">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-[#EBF5EF] border-b border-[#C3E3CF] text-[#004222] font-semibold sticky top-0">
                      <tr>
                        <SortableTh label="Tombo" sortKey="tombo" sortConfig={checksSortConfig} onSort={toggleChecksSort} className="px-4 py-2.5" />
                        <SortableTh label="Bem" sortKey="descricao" sortConfig={checksSortConfig} onSort={toggleChecksSort} className="px-4 py-2.5" />
                        <SortableTh label="Resultado" sortKey="resultado" sortConfig={checksSortConfig} onSort={toggleChecksSort} className="px-4 py-2.5" />
                        <SortableTh label="Local Encontrado" sortKey="localizacaoEncontrada" sortConfig={checksSortConfig} onSort={toggleChecksSort} className="px-4 py-2.5" />
                        <SortableTh label="Responsável" sortKey="conferidoPor" sortConfig={checksSortConfig} onSort={toggleChecksSort} className="px-4 py-2.5" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {sortedLiveChecks.map((chk) => (
                        <tr key={chk.id} className="odd:bg-white even:bg-[#F3F9F5] hover:bg-[#E6F3EB] transition-colors">
                          <td className="px-4 py-2.5 font-mono-tabular font-semibold text-[#004222] whitespace-nowrap">
                            {chk.tombo}
                          </td>
                          <td className="px-4 py-2.5 text-slate-700 max-w-[200px] truncate">
                            {chk.descricao}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap font-semibold">
                            {chk.resultado === 'conferido' && (
                              <span className="text-emerald-700">Conferido</span>
                            )}
                            {chk.resultado === 'conferido_manual' && (
                              <span className="text-amber-700">Conferido (tombo manual)</span>
                            )}
                            {chk.resultado === 'divergencia' && (
                              <span className="text-amber-700">Divergência</span>
                            )}
                            {chk.resultado === 'nao_localizado' && (
                              <span className="text-red-700">Não localizado</span>
                            )}
                            {chk.resultado === 'pendente' && (
                              <span className="text-slate-500">Pendente</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-slate-600">
                            {chk.localizacaoEncontrada || '—'}
                          </td>
                          <td className="px-4 py-2.5 text-slate-700 whitespace-nowrap">
                            {chk.conferidoPor}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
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

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nome da Comissão</label>
                <input
                  maxLength={160}
                  value={commNome}
                  onChange={(e) => setCommNome(e.target.value)}
                  placeholder={`Ex: Comissão Patrimonial ${commAno || new Date().getFullYear()}`}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                />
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
                  {membersComm.nome} ·{' '}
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

      {/* Modal: Nova Etapa do Cronograma */}
      {schedModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-slate-900">Adicionar Etapa ao Cronograma</h3>
              <button
                type="button"
                onClick={() => setSchedModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateSchedule} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Comissão *</label>
                <select
                  required
                  value={schedCommId}
                  onChange={(e) => setSchedCommId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                >
                  {commissions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nome}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Título da Atividade *</label>
                <input
                  required
                  maxLength={160}
                  value={schedTitulo}
                  onChange={(e) => setSchedTitulo(e.target.value)}
                  placeholder="Ex: Conferência física dos equipamentos de informática"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div className="p-3 rounded-lg bg-[#E8F5ED] border border-[#C3E3CF] text-[11px] text-[#004222] leading-relaxed">
                <strong>Abrangência:</strong> esta etapa aplica-se a <strong>todos os setores</strong>, devendo cada integrante da comissão executar a mesma atividade em seu respectivo setor dentro do prazo abaixo.
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Data de Início *</label>
                  <input
                    type="date"
                    required
                    value={schedDataInicio}
                    onChange={(e) => {
                      setSchedDataInicio(e.target.value);
                      if (schedDataFim && e.target.value > schedDataFim) {
                        setSchedDataFim(e.target.value);
                      }
                    }}
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Data de Término *</label>
                  <input
                    type="date"
                    required
                    min={schedDataInicio || undefined}
                    value={schedDataFim}
                    onChange={(e) => setSchedDataFim(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Observações / Orientações</label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={schedObs}
                  onChange={(e) => setSchedObs(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setSchedModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] cursor-pointer"
                >
                  Salvar Etapa
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Gerar Link de Auditoria em Tempo Real */}
      {auditModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl bg-white border border-slate-200 shadow-xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 sticky top-0 bg-white z-10">
              <h3 className="text-base font-bold text-slate-900">Gerar Link de Auditoria em Campo</h3>
              <button
                type="button"
                onClick={() => setAuditModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateAuditSession} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Título da Auditoria *
                </label>
                <input
                  required
                  maxLength={160}
                  value={auditTitulo}
                  onChange={(e) => setAuditTitulo(e.target.value)}
                  placeholder="Ex: Mutirão Inventário Oficina Principal — Dez/2026"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Setor Alvo *</label>
                  <select
                    value={auditSetorId}
                    onChange={(e) => {
                      const s = sectors.find((x) => x.id === e.target.value);
                      setAuditSetorId(e.target.value);
                      setAuditSetorNome(s ? s.nome : 'Todos os Setores');
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  >
                    <option value="">Todos os Setores</option>
                    {sectors.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.nome}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Comissão</label>
                  <select
                    value={auditCommId}
                    onChange={(e) => setAuditCommId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  >
                    <option value="">Opcional</option>
                    {commissions.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nome}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Responsável pela Conferência *
                </label>
                <input
                  required
                  list="audit-resp-candidates"
                  maxLength={LIMITS.NAME_MAX}
                  value={auditResp}
                  onChange={(e) => setAuditResp(e.target.value)}
                  placeholder="Nome do responsável principal"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
                <datalist id="audit-resp-candidates">
                  {auditCommissionCandidates.map((nome) => (
                    <option key={nome} value={nome} />
                  ))}
                </datalist>
              </div>

              {/* Integrantes adicionais (opcional) */}
              <div className="space-y-2 p-3 rounded-lg bg-[#F4F9F6] border border-[#DCECE2]">
                <label className="block text-xs font-semibold text-slate-800">
                  Integrantes Adicionais (opcional)
                </label>
                <p className="text-[11px] text-slate-500">
                  Inclua outros servidores que participarão desta conferência além do responsável (ex.: para dividir o setor ou realizar a 2ª etapa de validação).
                </p>

                {auditIntegrantes.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {auditIntegrantes.map((nome) => (
                      <span
                        key={nome}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium bg-[#E8F5ED] text-[#004D28] border border-[#C3E3CF] rounded-md"
                      >
                        {nome}
                        <button
                          type="button"
                          onClick={() =>
                            setAuditIntegrantes((prev) => prev.filter((x) => x !== nome))
                          }
                          className="hover:text-red-700 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex gap-2">
                  <input
                    type="text"
                    list="audit-extra-candidates"
                    value={auditNovoIntegrante}
                    onChange={(e) => setAuditNovoIntegrante(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const clean = normalizeServidorNome(auditNovoIntegrante);
                        if (
                          clean &&
                          clean.toLowerCase() !== auditResp.trim().toLowerCase() &&
                          !auditIntegrantes.some((x) => x.toLowerCase() === clean.toLowerCase())
                        ) {
                          setAuditIntegrantes((prev) => [...prev, clean]);
                        }
                        setAuditNovoIntegrante('');
                      }
                    }}
                    placeholder="Adicionar integrante pelo nome..."
                    className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                  <datalist id="audit-extra-candidates">
                    {auditCommissionCandidates
                      .filter(
                        (n) =>
                          n.toLowerCase() !== auditResp.trim().toLowerCase() &&
                          !auditIntegrantes.some((x) => x.toLowerCase() === n.toLowerCase()),
                      )
                      .map((nome) => (
                        <option key={nome} value={nome} />
                      ))}
                  </datalist>
                  <button
                    type="button"
                    onClick={() => {
                      const clean = normalizeServidorNome(auditNovoIntegrante);
                      if (
                        clean &&
                        clean.toLowerCase() !== auditResp.trim().toLowerCase() &&
                        !auditIntegrantes.some((x) => x.toLowerCase() === clean.toLowerCase())
                      ) {
                        setAuditIntegrantes((prev) => [...prev, clean]);
                      }
                      setAuditNovoIntegrante('');
                    }}
                    className="px-3 py-1.5 text-xs font-semibold text-[#004D28] bg-white border border-[#C3E3CF] rounded-lg hover:bg-[#E8F5ED] cursor-pointer"
                  >
                    + Incluir
                  </button>
                </div>

                {auditCommissionCandidates.length > 0 && (
                  <div className="max-h-28 overflow-y-auto border border-slate-200 rounded-lg bg-white divide-y divide-slate-100">
                    {auditCommissionCandidates
                      .filter((n) => n.toLowerCase() !== auditResp.trim().toLowerCase())
                      .map((nome) => {
                        const checked = auditIntegrantes.some(
                          (x) => x.toLowerCase() === nome.toLowerCase(),
                        );
                        return (
                          <label
                            key={nome}
                            className="flex items-center gap-2 px-3 py-1.5 text-xs cursor-pointer hover:bg-[#F4F9F6]"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setAuditIntegrantes((prev) =>
                                  checked
                                    ? prev.filter((x) => x.toLowerCase() !== nome.toLowerCase())
                                    : [...prev, nome],
                                )
                              }
                              className="rounded border-slate-300 text-[#006E3A]"
                            />
                            <span className="truncate text-slate-800">{nome}</span>
                          </label>
                        );
                      })}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setAuditModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] cursor-pointer"
                >
                  Criar Sessão e Gerar Link
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Gerenciar Equipe da Sessão de Auditoria */}
      {teamModalSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl bg-white border border-slate-200 shadow-xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <h3 className="text-base font-bold text-slate-900">Equipe da Conferência</h3>
                <p className="text-[11px] text-slate-500">{teamModalSession.titulo}</p>
              </div>
              <button
                type="button"
                onClick={() => setTeamModalSession(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveTeamModal} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Responsável pela Conferência *
                </label>
                <input
                  required
                  list="team-resp-candidates"
                  maxLength={LIMITS.NAME_MAX}
                  value={teamResp}
                  onChange={(e) => setTeamResp(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
                <datalist id="team-resp-candidates">
                  {teamCommissionCandidates.map((nome) => (
                    <option key={nome} value={nome} />
                  ))}
                </datalist>
              </div>

              <div className="space-y-2 p-3 rounded-lg bg-[#F4F9F6] border border-[#DCECE2]">
                <label className="block text-xs font-semibold text-slate-800">
                  Integrantes Adicionais ({teamIntegrantes.length})
                </label>

                {teamIntegrantes.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {teamIntegrantes.map((nome) => (
                      <span
                        key={nome}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-medium bg-[#E8F5ED] text-[#004D28] border border-[#C3E3CF] rounded-md"
                      >
                        {nome}
                        <button
                          type="button"
                          onClick={() =>
                            setTeamIntegrantes((prev) => prev.filter((x) => x !== nome))
                          }
                          className="hover:text-red-700 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex gap-2">
                  <input
                    type="text"
                    list="team-extra-candidates"
                    value={teamNovoIntegrante}
                    onChange={(e) => setTeamNovoIntegrante(e.target.value)}
                    placeholder="Adicionar integrante pelo nome..."
                    className="flex-1 px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg"
                  />
                  <datalist id="team-extra-candidates">
                    {teamCommissionCandidates
                      .filter(
                        (n) =>
                          n.toLowerCase() !== teamResp.trim().toLowerCase() &&
                          !teamIntegrantes.some((x) => x.toLowerCase() === n.toLowerCase()),
                      )
                      .map((nome) => (
                        <option key={nome} value={nome} />
                      ))}
                  </datalist>
                  <button
                    type="button"
                    onClick={() => {
                      const clean = normalizeServidorNome(teamNovoIntegrante);
                      if (
                        clean &&
                        clean.toLowerCase() !== teamResp.trim().toLowerCase() &&
                        !teamIntegrantes.some((x) => x.toLowerCase() === clean.toLowerCase())
                      ) {
                        setTeamIntegrantes((prev) => [...prev, clean]);
                      }
                      setTeamNovoIntegrante('');
                    }}
                    className="px-3 py-1.5 text-xs font-semibold text-[#004D28] bg-white border border-[#C3E3CF] rounded-lg hover:bg-[#E8F5ED] cursor-pointer"
                  >
                    + Incluir
                  </button>
                </div>

                {teamCommissionCandidates.length > 0 && (
                  <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-lg bg-white divide-y divide-slate-100">
                    {teamCommissionCandidates
                      .filter((n) => n.toLowerCase() !== teamResp.trim().toLowerCase())
                      .map((nome) => {
                        const checked = teamIntegrantes.some(
                          (x) => x.toLowerCase() === nome.toLowerCase(),
                        );
                        return (
                          <label
                            key={nome}
                            className="flex items-center gap-2 px-3 py-1.5 text-xs cursor-pointer hover:bg-[#F4F9F6]"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setTeamIntegrantes((prev) =>
                                  checked
                                    ? prev.filter((x) => x.toLowerCase() !== nome.toLowerCase())
                                    : [...prev, nome],
                                )
                              }
                              className="rounded border-slate-300 text-[#006E3A]"
                            />
                            <span className="truncate text-slate-800">{nome}</span>
                          </label>
                        );
                      })}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setTeamModalSession(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={teamSaving}
                  className="px-5 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] cursor-pointer disabled:opacity-60"
                >
                  {teamSaving ? 'Salvando...' : 'Salvar Equipe'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {qrCommission && (
        <QRCodeModal
          isOpen={!!qrCommission}
          onClose={() => setQrCommission(null)}
          title={qrCommission.nome}
          subtitle={`Link Único da Comissão${qrCommission.portaria ? ` · ${qrCommission.portaria}` : ''}`}
          responsibleLabel={`Presidente: ${qrCommission.presidenteNome} (${qrCommission.membrosNomes.length} integrante(s))`}
          url={buildCommissionUrl(qrCommission)}
        />
      )}
    </div>
  );
};
