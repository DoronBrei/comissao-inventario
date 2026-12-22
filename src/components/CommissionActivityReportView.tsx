import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Printer,
  RefreshCw,
  ShieldCheck,
  Users,
  XCircle,
} from 'lucide-react';
import {
  ActivityReport,
  AssetLocationBucket,
  AuditCheck,
  AuditSession,
  Commission,
  CommissionSchedule,
  formatDateBR,
  Sector,
  toDateObj,
  toMillis,
} from '../types';
import { SortableTh, useTableSort } from './SortableTh';

interface CommissionActivityReportViewProps {
  workspaceName: string;
  commissions: Commission[];
  sectors: Sector[];
  assetLocationBuckets: AssetLocationBucket[];
  activityReports: ActivityReport[];
  auditSessions: AuditSession[];
  checksBySession: Record<string, AuditCheck[]>;
  schedules: CommissionSchedule[];
  checksLoading?: boolean;
  onRefreshChecks?: () => Promise<void>;
}

type LocalAuditStatus = 'auditado' | 'em_andamento' | 'nao_auditado';
type StatusFilter = 'todos' | LocalAuditStatus;

interface SectorConsolidatedRow {
  id: string;
  codigo: string;
  setor: string;
  responsavel: string;
  totalBens: number;
  conferidosRegulares: number;
  conferidosManual: number;
  totalConferidos: number;
  divergencias: number;
  naoLocalizados: number;
  aindaNaoInventariados: number;
  coberturaPct: number;
  status: LocalAuditStatus;
  relatoriosNoPeriodo: number;
  sessoesNoPeriodo: number;
  bensConferidosRelatorio: number;
  bensManuaisRelatorio: number;
  bensNaoLocRelatorio: number;
  ultimaData: string;
}

interface MemberConsolidationRow {
  nome: string;
  papel: 'Presidente' | 'Membro' | 'Outro relator';
  relatorios: number;
  setores: string[];
  bensConferidos: number;
  bensManuais: number;
  bensNaoLocalizados: number;
  ultimaData: string;
}

function toIsoDateOnly(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function extractDateOnly(val?: string | Date | { toDate?: () => Date; toMillis?: () => number } | null): string {
  if (!val) return '';
  if (typeof val === 'string') {
    const m = val.match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
    const parsed = new Date(val);
    return Number.isNaN(parsed.getTime()) ? '' : toIsoDateOnly(parsed);
  }
  const d = toDateObj(val);
  return d ? toIsoDateOnly(d) : '';
}

function inDateRange(dateIso: string, start: string, end: string): boolean {
  if (!start && !end) return true;
  if (!dateIso) return false;
  if (start && dateIso < start) return false;
  if (end && dateIso > end) return false;
  return true;
}

function csvCell(val: string | number | undefined | null): string {
  const raw = String(val ?? '');
  const escaped = raw.replace(/"/g, '""');
  return `"${escaped}"`;
}

export const CommissionActivityReportView: React.FC<CommissionActivityReportViewProps> = ({
  workspaceName,
  commissions,
  sectors,
  assetLocationBuckets,
  activityReports,
  auditSessions,
  checksBySession,
  schedules,
  checksLoading = false,
  onRefreshChecks,
}) => {
  const sortedCommissions = useMemo(
    () =>
      [...commissions].sort((a, b) => {
        if (a.status === 'ativa' && b.status !== 'ativa') return -1;
        if (a.status !== 'ativa' && b.status === 'ativa') return 1;
        return (b.ano || '').localeCompare(a.ano || '') || a.nome.localeCompare(b.nome);
      }),
    [commissions],
  );

  const [selectedCommissionId, setSelectedCommissionId] = useState<string>(
    () => sortedCommissions[0]?.id || '',
  );
  const [dataInicio, setDataInicio] = useState<string>('');
  const [dataFim, setDataFim] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('todos');
  const [initializedDatesFor, setInitializedDatesFor] = useState<string>('');

  useEffect(() => {
    if (!selectedCommissionId && sortedCommissions[0]) {
      setSelectedCommissionId(sortedCommissions[0].id);
    } else if (
      selectedCommissionId &&
      sortedCommissions.length > 0 &&
      !sortedCommissions.some((c) => c.id === selectedCommissionId)
    ) {
      setSelectedCommissionId(sortedCommissions[0].id);
    }
  }, [selectedCommissionId, sortedCommissions]);

  const selectedCommission = useMemo(
    () => sortedCommissions.find((c) => c.id === selectedCommissionId) || null,
    [sortedCommissions, selectedCommissionId],
  );

  // Initialize default period when selecting a commission for the first time
  useEffect(() => {
    if (!selectedCommission || initializedDatesFor === selectedCommission.id) return;
    if (selectedCommission.dataInicio || selectedCommission.dataFim) {
      setDataInicio(selectedCommission.dataInicio || '');
      setDataFim(selectedCommission.dataFim || '');
    } else {
      const now = new Date();
      const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      setDataInicio(toIsoDateOnly(firstOfMonth));
      setDataFim(toIsoDateOnly(now));
    }
    setInitializedDatesFor(selectedCommission.id);
  }, [selectedCommission, initializedDatesFor]);

  const applyPreset = (preset: 'comissao' | 'mes_atual' | 'ultimos_30' | 'tudo') => {
    const now = new Date();
    if (preset === 'comissao') {
      setDataInicio(selectedCommission?.dataInicio || '');
      setDataFim(selectedCommission?.dataFim || '');
    } else if (preset === 'mes_atual') {
      const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      setDataInicio(toIsoDateOnly(firstOfMonth));
      setDataFim(toIsoDateOnly(now));
    } else if (preset === 'ultimos_30') {
      const past = new Date(now);
      past.setDate(past.getDate() - 30);
      setDataInicio(toIsoDateOnly(past));
      setDataFim(toIsoDateOnly(now));
    } else {
      setDataInicio('');
      setDataFim('');
    }
  };

  // Commission reports filtered by selected commission and date range
  const commissionReportsInPeriod = useMemo(() => {
    if (!selectedCommission) return [];
    const commNameLower = selectedCommission.nome.trim().toLowerCase();
    return activityReports
      .filter((r) => {
        const matchesComm =
          r.commissionId === selectedCommission.id ||
          (!r.commissionId && r.commissionNome.trim().toLowerCase() === commNameLower);
        if (!matchesComm) return false;
        const rDate = extractDateOnly(r.dataRelatorio) || extractDateOnly(r.createdAt);
        return inDateRange(rDate, dataInicio, dataFim);
      })
      .sort((a, b) => {
        const da = extractDateOnly(a.dataRelatorio) || extractDateOnly(a.createdAt);
        const db = extractDateOnly(b.dataRelatorio) || extractDateOnly(b.createdAt);
        return db.localeCompare(da);
      });
  }, [selectedCommission, activityReports, dataInicio, dataFim]);

  // Sessions associated with this commission (including sessions linked in reports)
  const commissionSessions = useMemo(() => {
    if (!selectedCommission) return [];
    const commNameLower = selectedCommission.nome.trim().toLowerCase();
    const linkedIds = new Set(
      activityReports
        .filter((r) => r.commissionId === selectedCommission.id && r.auditSessionId)
        .map((r) => r.auditSessionId as string),
    );
    return auditSessions.filter((s) => {
      if (s.commissionId === selectedCommission.id) return true;
      if (linkedIds.has(s.id)) return true;
      if (!s.commissionId && s.commissionNome && s.commissionNome.trim().toLowerCase() === commNameLower) {
        return true;
      }
      return false;
    });
  }, [selectedCommission, auditSessions, activityReports]);

  // Filter sessions that had activity inside the date range
  const commissionSessionsInPeriod = useMemo(() => {
    return commissionSessions.filter((s) => {
      const updatedIso = extractDateOnly(s.updatedAt) || extractDateOnly(s.createdAt);
      const createdIso = extractDateOnly(s.createdAt);
      if (inDateRange(updatedIso, dataInicio, dataFim) || inDateRange(createdIso, dataInicio, dataFim)) {
        return true;
      }
      const chks = checksBySession[s.id] || [];
      return chks.some((c) => {
        const cIso = extractDateOnly(c.checkedAt) || updatedIso;
        return inDateRange(cIso, dataInicio, dataFim);
      });
    });
  }, [commissionSessions, checksBySession, dataInicio, dataFim]);

  // Schedules for this commission overlapping the date range
  const schedulesInPeriod = useMemo(() => {
    if (!selectedCommission) return [];
    return schedules
      .filter((sc) => {
        if (sc.commissionId !== selectedCommission.id) return false;
        const scStart = extractDateOnly(sc.dataInicio) || extractDateOnly(sc.dataPrevista);
        const scEnd = extractDateOnly(sc.dataFim) || extractDateOnly(sc.dataPrevista) || scStart;
        const doneDate = extractDateOnly(sc.dataConclusao);
        if (!dataInicio && !dataFim) return true;
        const overlaps =
          Boolean(scStart || scEnd) &&
          (!dataFim || (scStart || scEnd) <= dataFim) &&
          (!dataInicio || (scEnd || scStart) >= dataInicio);
        return overlaps || (Boolean(doneDate) && inDateRange(doneDate, dataInicio, dataFim));
      })
      .sort((a, b) =>
        (a.dataInicio || a.dataPrevista || '').localeCompare(b.dataInicio || b.dataPrevista || ''),
      );
  }, [selectedCommission, schedules, dataInicio, dataFim]);

  // Consolidated rows per registered sector
  const sectorRows = useMemo<SectorConsolidatedRow[]>(() => {
    const sortedSectors = [...sectors].sort((a, b) => a.nome.localeCompare(b.nome));

    return sortedSectors.map((sector) => {
      const sectorNameLower = sector.nome.trim().toLowerCase();
      const subs = (
        sector.subSetores && sector.subSetores.length > 0
          ? sector.subSetores
          : sector.localizacaoPadrao
            ? [sector.localizacaoPadrao]
            : []
      ).map((s) => s.toLowerCase());

      // Total system assets in this sector from SQL buckets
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

      // Reports for this sector in period
      const sectorReports = commissionReportsInPeriod.filter(
        (r) => r.setorNome.trim().toLowerCase() === sectorNameLower,
      );

      // Sessions for this sector in period
      const sectorSessions = commissionSessionsInPeriod.filter((s) => {
        const sNomeLower = s.setorNome.trim().toLowerCase();
        return (
          s.setorId === sector.id ||
          sNomeLower === sectorNameLower ||
          sNomeLower === 'todos os setores'
        );
      });

      // Deduplicate checks by assetId (keep most recent check within date range)
      const latestCheckByAsset = new Map<string, AuditCheck>();
      const checkTimeByAsset = new Map<string, number>();

      sectorSessions.forEach((session) => {
        const isGeneralSession = session.setorNome.trim().toLowerCase() === 'todos os setores';
        const fallbackDate = extractDateOnly(session.updatedAt) || extractDateOnly(session.createdAt);
        const sessionChecks = checksBySession[session.id] || [];
        sessionChecks.forEach((chk) => {
          if (isGeneralSession && chk.setor.trim().toLowerCase() !== sectorNameLower) return;
          const chkDate = extractDateOnly(chk.checkedAt) || fallbackDate;
          if (!inDateRange(chkDate, dataInicio, dataFim)) return;
          const ts = toMillis(chk.checkedAt) || toMillis(session.updatedAt) || toMillis(session.createdAt);
          const prevTs = checkTimeByAsset.get(chk.assetId) ?? -1;
          if (ts >= prevTs) {
            checkTimeByAsset.set(chk.assetId, ts);
            latestCheckByAsset.set(chk.assetId, chk);
          }
        });
      });

      let conferidosRegulares = 0;
      let conferidosManual = 0;
      let divergencias = 0;
      let naoLocalizados = 0;

      latestCheckByAsset.forEach((chk) => {
        if (chk.resultado === 'conferido') conferidosRegulares += 1;
        else if (chk.resultado === 'conferido_manual') conferidosManual += 1;
        else if (chk.resultado === 'divergencia') divergencias += 1;
        else if (chk.resultado === 'nao_localizado') naoLocalizados += 1;
      });

      const totalConferidos = conferidosRegulares + conferidosManual;
      const finalizados = totalConferidos + naoLocalizados;
      const processados = finalizados + divergencias;
      const aindaNaoInventariados = Math.max(0, totalBens - finalizados);
      const coberturaPct = totalBens > 0 ? Math.min(100, Math.round((finalizados / totalBens) * 100)) : 0;

      const bensConferidosRelatorio = sectorReports.reduce((acc, r) => acc + (r.bensConferidos || 0), 0);
      const bensManuaisRelatorio = sectorReports.reduce((acc, r) => acc + (r.bensConferidosManual || 0), 0);
      const bensNaoLocRelatorio = sectorReports.reduce((acc, r) => acc + (r.bensNaoLocalizados || 0), 0);

      const hasClosedSessionInPeriod = sectorSessions.some((s) => s.status === 'encerrada');
      const hasAnyActivityInPeriod =
        sectorSessions.length > 0 || sectorReports.length > 0 || processados > 0;

      let status: LocalAuditStatus = 'nao_auditado';
      if (totalBens > 0) {
        if (aindaNaoInventariados === 0) {
          status = 'auditado';
        } else if (hasAnyActivityInPeriod) {
          status = 'em_andamento';
        }
      } else if (sectorReports.length > 0 || hasClosedSessionInPeriod) {
        status = 'auditado';
      } else if (hasAnyActivityInPeriod) {
        status = 'em_andamento';
      }

      const candidateDates: string[] = [];
      sectorReports.forEach((r) => {
        const d = extractDateOnly(r.dataRelatorio) || extractDateOnly(r.createdAt);
        if (d) candidateDates.push(d);
      });
      sectorSessions.forEach((s) => {
        const d = extractDateOnly(s.updatedAt) || extractDateOnly(s.createdAt);
        if (d) candidateDates.push(d);
      });
      candidateDates.sort((a, b) => b.localeCompare(a));

      return {
        id: sector.id,
        codigo: sector.codigo || '—',
        setor: sector.nome,
        responsavel: sector.responsavelNome || 'Não definido',
        totalBens,
        conferidosRegulares,
        conferidosManual,
        totalConferidos,
        divergencias,
        naoLocalizados,
        aindaNaoInventariados,
        coberturaPct,
        status,
        relatoriosNoPeriodo: sectorReports.length,
        sessoesNoPeriodo: sectorSessions.length,
        bensConferidosRelatorio,
        bensManuaisRelatorio,
        bensNaoLocRelatorio,
        ultimaData: candidateDates[0] || '',
      };
    });
  }, [
    sectors,
    assetLocationBuckets,
    commissionReportsInPeriod,
    commissionSessionsInPeriod,
    checksBySession,
    dataInicio,
    dataFim,
  ]);

  const filteredSectorRows = useMemo(() => {
    if (statusFilter === 'todos') return sectorRows;
    return sectorRows.filter((r) => r.status === statusFilter);
  }, [sectorRows, statusFilter]);

  const sectorSortAccessors = useMemo(
    () => ({
      setor: (r: SectorConsolidatedRow) => r.setor,
      status: (r: SectorConsolidatedRow) =>
        r.status === 'auditado' ? 0 : r.status === 'em_andamento' ? 1 : 2,
      totalBens: (r: SectorConsolidatedRow) => r.totalBens,
      totalConferidos: (r: SectorConsolidatedRow) => r.totalConferidos,
      conferidosManual: (r: SectorConsolidatedRow) => r.conferidosManual,
      divergencias: (r: SectorConsolidatedRow) => r.divergencias,
      naoLocalizados: (r: SectorConsolidatedRow) => r.naoLocalizados,
      aindaNaoInventariados: (r: SectorConsolidatedRow) => r.aindaNaoInventariados,
      coberturaPct: (r: SectorConsolidatedRow) => r.coberturaPct,
      relatoriosNoPeriodo: (r: SectorConsolidatedRow) => r.relatoriosNoPeriodo,
    }),
    [],
  );

  const {
    sortedItems: sortedSectorRows,
    sortConfig: sectorSortConfig,
    toggleSort: requestSectorSort,
  } = useTableSort<SectorConsolidatedRow, keyof typeof sectorSortAccessors>(
    filteredSectorRows,
    sectorSortAccessors,
    'setor',
    'asc',
  );

  // Executive KPIs
  const kpis = useMemo(() => {
    const totalLocais = sectorRows.length;
    const locaisAuditados = sectorRows.filter((r) => r.status === 'auditado').length;
    const locaisEmAndamento = sectorRows.filter((r) => r.status === 'em_andamento').length;
    const locaisNaoAuditados = sectorRows.filter((r) => r.status === 'nao_auditado').length;

    const totalBens = sectorRows.reduce((acc, r) => acc + r.totalBens, 0);
    const totalConferidosRegulares = sectorRows.reduce((acc, r) => acc + r.conferidosRegulares, 0);
    const totalConferidosManual = sectorRows.reduce((acc, r) => acc + r.conferidosManual, 0);
    const totalConferidos = totalConferidosRegulares + totalConferidosManual;
    const totalDivergencias = sectorRows.reduce((acc, r) => acc + r.divergencias, 0);
    const totalNaoLocalizados = sectorRows.reduce((acc, r) => acc + r.naoLocalizados, 0);
    const totalFinalizados = totalConferidos + totalNaoLocalizados;
    const totalProcessados = totalFinalizados + totalDivergencias;
    const totalPendentes = Math.max(0, totalBens - totalFinalizados);
    const coberturaGeralPct = totalBens > 0 ? Math.min(100, Math.round((totalFinalizados / totalBens) * 100)) : 0;

    const totalRelatorios = commissionReportsInPeriod.length;
    const relatorioBensConferidos = commissionReportsInPeriod.reduce(
      (acc, r) => acc + (r.bensConferidos || 0),
      0,
    );
    const relatorioBensManual = commissionReportsInPeriod.reduce(
      (acc, r) => acc + (r.bensConferidosManual || 0),
      0,
    );
    const relatorioBensNaoLoc = commissionReportsInPeriod.reduce(
      (acc, r) => acc + (r.bensNaoLocalizados || 0),
      0,
    );

    return {
      totalLocais,
      locaisAuditados,
      locaisEmAndamento,
      locaisNaoAuditados,
      totalBens,
      totalConferidosRegulares,
      totalConferidosManual,
      totalConferidos,
      totalDivergencias,
      totalNaoLocalizados,
      totalProcessados,
      totalPendentes,
      coberturaGeralPct,
      totalRelatorios,
      relatorioBensConferidos,
      relatorioBensManual,
      relatorioBensNaoLoc,
      sessoesNoPeriodo: commissionSessionsInPeriod.length,
    };
  }, [sectorRows, commissionReportsInPeriod, commissionSessionsInPeriod]);

  // Member consolidation (combines official commission roster + activity reports emitted in period)
  const memberRows = useMemo<MemberConsolidationRow[]>(() => {
    if (!selectedCommission) return [];
    const map = new Map<
      string,
      {
        nome: string;
        papel: 'Presidente' | 'Membro' | 'Outro relator';
        relatorios: number;
        setores: Set<string>;
        bensConferidos: number;
        bensManuais: number;
        bensNaoLocalizados: number;
        ultimaData: string;
      }
    >();

    const addOrGet = (nomeRaw: string, papel: 'Presidente' | 'Membro' | 'Outro relator') => {
      const clean = nomeRaw.trim();
      const key = clean.toLowerCase();
      if (!map.has(key)) {
        map.set(key, {
          nome: clean,
          papel,
          relatorios: 0,
          setores: new Set<string>(),
          bensConferidos: 0,
          bensManuais: 0,
          bensNaoLocalizados: 0,
          ultimaData: '',
        });
      }
      return map.get(key)!;
    };

    if (selectedCommission.presidenteNome?.trim()) {
      addOrGet(selectedCommission.presidenteNome, 'Presidente');
    }
    (selectedCommission.membrosNomes || []).forEach((m) => {
      if (!m?.trim()) return;
      const key = m.trim().toLowerCase();
      if (!map.has(key)) {
        addOrGet(m, 'Membro');
      }
    });

    commissionReportsInPeriod.forEach((r) => {
      const entry = addOrGet(r.responsavelNome || 'Não informado', 'Outro relator');
      entry.relatorios += 1;
      if (r.setorNome?.trim()) entry.setores.add(r.setorNome.trim());
      entry.bensConferidos += r.bensConferidos || 0;
      entry.bensManuais += r.bensConferidosManual || 0;
      entry.bensNaoLocalizados += r.bensNaoLocalizados || 0;
      const d = extractDateOnly(r.dataRelatorio) || extractDateOnly(r.createdAt);
      if (d && (!entry.ultimaData || d > entry.ultimaData)) {
        entry.ultimaData = d;
      }
    });

    return Array.from(map.values())
      .map((item) => ({
        nome: item.nome,
        papel: item.papel,
        relatorios: item.relatorios,
        setores: Array.from(item.setores).sort((a, b) => a.localeCompare(b)),
        bensConferidos: item.bensConferidos,
        bensManuais: item.bensManuais,
        bensNaoLocalizados: item.bensNaoLocalizados,
        ultimaData: item.ultimaData,
      }))
      .sort((a, b) => {
        const rank = (p: MemberConsolidationRow['papel']) =>
          p === 'Presidente' ? 0 : p === 'Membro' ? 1 : 2;
        return rank(a.papel) - rank(b.papel) || b.relatorios - a.relatorios || a.nome.localeCompare(b.nome);
      });
  }, [selectedCommission, commissionReportsInPeriod]);

  const periodoLabel = useMemo(() => {
    if (dataInicio && dataFim) return `${formatDateBR(dataInicio)} a ${formatDateBR(dataFim)}`;
    if (dataInicio) return `A partir de ${formatDateBR(dataInicio)}`;
    if (dataFim) return `Até ${formatDateBR(dataFim)}`;
    return 'Todo o período';
  }, [dataInicio, dataFim]);

  const handleExportCSV = () => {
    if (!selectedCommission) return;
    const statusLabel = (s: LocalAuditStatus) =>
      s === 'auditado' ? 'Auditado' : s === 'em_andamento' ? 'Em andamento' : 'Não auditado';

    const lines: string[] = [];
    lines.push([csvCell('RELATÓRIO CONSOLIDADO DE ATIVIDADES DA COMISSÃO')].join(';'));
    lines.push([csvCell('Unidade'), csvCell(workspaceName)].join(';'));
    lines.push([csvCell('Comissão'), csvCell(selectedCommission.nome)].join(';'));
    lines.push([csvCell('Portaria'), csvCell(selectedCommission.portaria || '—')].join(';'));
    lines.push([csvCell('Presidente'), csvCell(selectedCommission.presidenteNome)].join(';'));
    lines.push([csvCell('Integrantes'), csvCell((selectedCommission.membrosNomes || []).join(', '))].join(';'));
    lines.push([csvCell('Período Analisado'), csvCell(periodoLabel)].join(';'));
    lines.push([csvCell('Emitido em'), csvCell(formatDateBR(toIsoDateOnly(new Date())))].join(';'));
    lines.push('');

    lines.push([csvCell('RESUMO EXECUTIVO')].join(';'));
    lines.push([csvCell('Total de Locais'), csvCell(kpis.totalLocais)].join(';'));
    lines.push([csvCell('Locais Auditados'), csvCell(kpis.locaisAuditados)].join(';'));
    lines.push([csvCell('Locais em Andamento'), csvCell(kpis.locaisEmAndamento)].join(';'));
    lines.push([csvCell('Locais Não Auditados'), csvCell(kpis.locaisNaoAuditados)].join(';'));
    lines.push([csvCell('Total de Bens no Sistema'), csvCell(kpis.totalBens)].join(';'));
    lines.push([csvCell('Bens Conferidos (Regulares)'), csvCell(kpis.totalConferidosRegulares)].join(';'));
    lines.push([csvCell('Bens Conferidos (Tombo Manual)'), csvCell(kpis.totalConferidosManual)].join(';'));
    lines.push([csvCell('Total de Bens Conferidos'), csvCell(kpis.totalConferidos)].join(';'));
    lines.push([csvCell('Divergências'), csvCell(kpis.totalDivergencias)].join(';'));
    lines.push([csvCell('Não Localizados'), csvCell(kpis.totalNaoLocalizados)].join(';'));
    lines.push([csvCell('Ainda Não Inventariados'), csvCell(kpis.totalPendentes)].join(';'));
    lines.push([csvCell('Cobertura Geral (%)'), csvCell(`${kpis.coberturaGeralPct}%`)].join(';'));
    lines.push([csvCell('Relatórios Emitidos no Período'), csvCell(kpis.totalRelatorios)].join(';'));
    lines.push('');

    lines.push([csvCell('CONSOLIDAÇÃO POR LOCAL / SETOR')].join(';'));
    lines.push(
      [
        'Código',
        'Setor / Local',
        'Responsável',
        'Situação',
        'Total Bens',
        'Conferidos Regulares',
        'Tombo Manual',
        'Total Conferidos',
        'Divergências',
        'Não Localizados',
        'Ainda Não Inventariados',
        'Cobertura (%)',
        'Relatórios no Período',
        'Última Movimentação',
      ]
        .map(csvCell)
        .join(';'),
    );

    sectorRows.forEach((r) => {
      lines.push(
        [
          r.codigo,
          r.setor,
          r.responsavel,
          statusLabel(r.status),
          r.totalBens,
          r.conferidosRegulares,
          r.conferidosManual,
          r.totalConferidos,
          r.divergencias,
          r.naoLocalizados,
          r.aindaNaoInventariados,
          `${r.coberturaPct}%`,
          r.relatoriosNoPeriodo,
          r.ultimaData ? formatDateBR(r.ultimaData) : '—',
        ]
          .map(csvCell)
          .join(';'),
      );
    });

    lines.push('');
    lines.push([csvCell('RELATÓRIOS EMITIDOS PELOS INTEGRANTES NO PERÍODO')].join(';'));
    lines.push(
      [
        'Data',
        'Setor',
        'Membro Responsável',
        'Atividade Executada',
        'Bens Conferidos',
        'Tombo Manual',
        'Não Localizados',
        'Pendências',
        'Parecer Conclusivo',
      ]
        .map(csvCell)
        .join(';'),
    );
    commissionReportsInPeriod.forEach((r) => {
      lines.push(
        [
          formatDateBR(r.dataRelatorio),
          r.setorNome,
          r.responsavelNome,
          r.atividadeExecutada,
          r.bensConferidos,
          r.bensConferidosManual || 0,
          r.bensNaoLocalizados || 0,
          r.pendencias || '',
          r.parecer,
        ]
          .map(csvCell)
          .join(';'),
      );
    });

    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeName = selectedCommission.nome
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '');
    link.href = url;
    link.download = `relatorio_comissao_${safeName || 'atividades'}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const renderStatusBadge = (status: LocalAuditStatus) => {
    if (status === 'auditado') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-[#E8F5ED] text-[#004D28] border border-[#C3E3CF] rounded">
          <CheckCircle2 className="w-3 h-3" />
          Auditado
        </span>
      );
    }
    if (status === 'em_andamento') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 rounded">
          <Clock className="w-3 h-3" />
          Em andamento
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-200 rounded">
        <XCircle className="w-3 h-3" />
        Não auditado
      </span>
    );
  };

  if (sortedCommissions.length === 0) {
    return (
      <div className="bg-white border border-[#DCECE2] rounded-xl p-10 text-center space-y-2">
        <ShieldCheck className="w-8 h-8 text-slate-300 mx-auto" />
        <p className="text-sm font-semibold text-slate-700">Nenhuma comissão cadastrada</p>
        <p className="text-xs text-slate-500">
          Cadastre uma comissão em Operacional &gt; Comissões para emitir o relatório consolidado de atividades.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Formal institutional print header */}
      <div className="hidden print-only border-b-2 border-[#006E3A] pb-3 mb-4">
        <p className="text-[10px] font-bold uppercase tracking-widest text-[#006E3A]">
          Governo do Estado do Ceará · Secretaria da Administração Penitenciária · Polícia Penal
        </p>
        <h1 className="text-lg font-bold text-slate-900 mt-0.5">
          Relatório Consolidado de Atividades da Comissão de Inventário
        </h1>
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-700 mt-1.5">
          <span>
            <strong>Unidade:</strong> {workspaceName}
          </span>
          <span>
            <strong>Comissão:</strong> {selectedCommission?.nome}
          </span>
          {selectedCommission?.portaria && (
            <span>
              <strong>Portaria:</strong> {selectedCommission.portaria}
            </span>
          )}
          <span>
            <strong>Período:</strong> {periodoLabel}
          </span>
          <span>
            <strong>Emitido em:</strong> {formatDateBR(toIsoDateOnly(new Date()))}
          </span>
        </div>
      </div>

      {/* Filters & actions toolbar */}
      <div className="no-print bg-white border border-[#DCECE2] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                Comissão de Inventário
              </label>
              <select
                value={selectedCommissionId}
                onChange={(e) => {
                  setSelectedCommissionId(e.target.value);
                  setInitializedDatesFor('');
                }}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#006E3A]"
              >
                {sortedCommissions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                    {c.ano ? ` (${c.ano})` : ''}
                    {c.status === 'ativa' ? ' · Em exercício' : ' · Encerrada'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                Data Inicial
              </label>
              <input
                type="date"
                value={dataInicio}
                onChange={(e) => setDataInicio(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#006E3A]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
                Data Final
              </label>
              <input
                type="date"
                value={dataFim}
                onChange={(e) => setDataFim(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#006E3A]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onRefreshChecks && (
              <button
                type="button"
                onClick={() => void onRefreshChecks()}
                disabled={checksLoading}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#004D28] bg-[#E8F5ED] hover:bg-[#D8EFE1] border border-[#C3E3CF] rounded-lg transition-colors cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checksLoading ? 'animate-spin' : ''}`} />
                Atualizar dados
              </button>
            )}
            <button
              type="button"
              onClick={handleExportCSV}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#006E3A] hover:bg-[#00552C] rounded-lg transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir / PDF
            </button>
          </div>
        </div>

        {/* Quick date presets */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 mr-1">
            <Calendar className="w-3.5 h-3.5" />
            Atalhos:
          </span>
          <button
            type="button"
            onClick={() => applyPreset('comissao')}
            className="px-2.5 py-1 text-[11px] font-semibold text-[#004D28] bg-[#F4F9F6] hover:bg-[#E8F5ED] border border-[#C3E3CF] rounded-md cursor-pointer"
          >
            Período da comissão
          </button>
          <button
            type="button"
            onClick={() => applyPreset('mes_atual')}
            className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md cursor-pointer"
          >
            Mês atual
          </button>
          <button
            type="button"
            onClick={() => applyPreset('ultimos_30')}
            className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md cursor-pointer"
          >
            Últimos 30 dias
          </button>
          <button
            type="button"
            onClick={() => applyPreset('tudo')}
            className="px-2.5 py-1 text-[11px] font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md cursor-pointer"
          >
            Todo o período
          </button>
          <span className="ml-auto text-[11px] text-slate-500">
            Intervalo ativo: <strong className="text-slate-800">{periodoLabel}</strong>
          </span>
        </div>
      </div>

      {/* Commission Identification Card */}
      {selectedCommission && (
        <section className="bg-white border border-[#DCECE2] rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-[#006E3A]" />
                <h2 className="text-base font-bold text-[#004222]">{selectedCommission.nome}</h2>
                <span
                  className={`px-2 py-0.5 text-[11px] font-semibold rounded ${
                    selectedCommission.status === 'ativa'
                      ? 'bg-[#E8F5ED] text-[#004D28] border border-[#C3E3CF]'
                      : 'bg-slate-100 text-slate-600 border border-slate-200'
                  }`}
                >
                  {selectedCommission.status === 'ativa' ? 'Em exercício' : 'Encerrada'}
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-1">
                {selectedCommission.portaria ? `Portaria: ${selectedCommission.portaria}` : 'Portaria não informada'}
                {' · '}
                Vigência:{' '}
                {selectedCommission.dataInicio ? formatDateBR(selectedCommission.dataInicio) : '—'} a{' '}
                {selectedCommission.dataFim ? formatDateBR(selectedCommission.dataFim) : '—'}
                {selectedCommission.ano ? ` · Exercício ${selectedCommission.ano}` : ''}
              </p>
            </div>
            <div className="text-right text-xs text-slate-500">
              <p>Período consolidado</p>
              <p className="font-semibold text-slate-800">{periodoLabel}</p>
            </div>
          </div>

          {selectedCommission.objetivo && (
            <p className="text-xs text-slate-700 bg-[#F4F9F6] border border-[#DCECE2] rounded-lg px-3.5 py-2.5 leading-relaxed">
              <strong className="text-[#004222]">Objetivo:</strong> {selectedCommission.objetivo}
            </p>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1 border-t border-slate-100">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Presidente da Comissão
              </p>
              <p className="text-sm font-semibold text-slate-900 mt-0.5">
                {selectedCommission.presidenteNome || 'Não informado'}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Integrantes Designados ({selectedCommission.membrosNomes?.length || 0})
              </p>
              <p className="text-xs text-slate-700 mt-0.5 leading-relaxed">
                {selectedCommission.membrosNomes && selectedCommission.membrosNomes.length > 0
                  ? selectedCommission.membrosNomes.join(' · ')
                  : 'Nenhum integrante listado'}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* Executive KPIs */}
      <section className="space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 px-0.5">
          Resumo Executivo para Níveis Superiores
        </h3>

        {/* Row 1: Locations */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white border border-[#DCECE2] rounded-xl p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Total de Locais
            </p>
            <p className="text-2xl font-bold font-mono-tabular text-slate-900 mt-1">
              {kpis.totalLocais}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">Setores cadastrados na unidade</p>
          </div>
          <div className="bg-[#F4F9F6] border border-[#C3E3CF] rounded-xl p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#004D28]">
              Locais Auditados
            </p>
            <p className="text-2xl font-bold font-mono-tabular text-[#004222] mt-1">
              {kpis.locaisAuditados}
            </p>
            <p className="text-[11px] text-[#006E3A] mt-1">
              {kpis.totalLocais > 0
                ? `${Math.round((kpis.locaisAuditados / kpis.totalLocais) * 100)}% do total`
                : '0% do total'}
            </p>
          </div>
          <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-amber-800">
              Em Andamento
            </p>
            <p className="text-2xl font-bold font-mono-tabular text-amber-900 mt-1">
              {kpis.locaisEmAndamento}
            </p>
            <p className="text-[11px] text-amber-700 mt-1">Auditorias abertas ou parciais</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Ainda Não Auditados
            </p>
            <p className="text-2xl font-bold font-mono-tabular text-slate-700 mt-1">
              {kpis.locaisNaoAuditados}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">Sem registros no período</p>
          </div>
        </div>

        {/* Row 2: Assets & Activity Reports */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="bg-white border border-[#DCECE2] rounded-xl p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Acervo Total
            </p>
            <p className="text-xl font-bold font-mono-tabular text-slate-900 mt-1">
              {kpis.totalBens.toLocaleString('pt-BR')}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">Bens cadastrados</p>
          </div>
          <div className="bg-white border border-[#C3E3CF] rounded-xl p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#004D28]">
              Bens Conferidos
            </p>
            <p className="text-xl font-bold font-mono-tabular text-[#006E3A] mt-1">
              {kpis.totalConferidos.toLocaleString('pt-BR')}
            </p>
            <p className="text-[11px] text-slate-600 mt-1">
              {kpis.totalConferidosRegulares.toLocaleString('pt-BR')} reg. ·{' '}
              {kpis.totalConferidosManual.toLocaleString('pt-BR')} tombo manual
            </p>
          </div>
          <div className="bg-white border border-[#DCECE2] rounded-xl p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-red-700">
              Não Loc. / Diverg.
            </p>
            <p className="text-xl font-bold font-mono-tabular text-red-800 mt-1">
              {(kpis.totalNaoLocalizados + kpis.totalDivergencias).toLocaleString('pt-BR')}
            </p>
            <p className="text-[11px] text-slate-600 mt-1">
              {kpis.totalNaoLocalizados.toLocaleString('pt-BR')} não loc. ·{' '}
              {kpis.totalDivergencias.toLocaleString('pt-BR')} diverg.
            </p>
          </div>
          <div className="bg-white border border-[#DCECE2] rounded-xl p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Não Inventariados
            </p>
            <p className="text-xl font-bold font-mono-tabular text-slate-800 mt-1">
              {kpis.totalPendentes.toLocaleString('pt-BR')}
            </p>
            <p className="text-[11px] text-[#006E3A] font-semibold mt-1">
              Cobertura: {kpis.coberturaGeralPct}%
            </p>
          </div>
          <div className="bg-white border border-[#DCECE2] rounded-xl p-4 col-span-2 lg:col-span-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Relatórios Emitidos
            </p>
            <p className="text-xl font-bold font-mono-tabular text-[#004222] mt-1">
              {kpis.totalRelatorios}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              {kpis.sessoesNoPeriodo} auditoria(s) no período
            </p>
          </div>
        </div>

        {/* Reconciliation notice if reports declare counts different from live checks */}
        {kpis.totalRelatorios > 0 && (
          <div className="bg-[#F4F9F6] border border-[#DCECE2] rounded-lg px-4 py-2.5 text-xs text-slate-700 flex flex-wrap gap-x-6 gap-y-1">
            <span className="font-semibold text-[#004222]">
              Consolidado declarado nos {kpis.totalRelatorios} relatório(s) emitidos no período:
            </span>
            <span>
              <strong>{kpis.relatorioBensConferidos.toLocaleString('pt-BR')}</strong> conferidos
            </span>
            <span>
              <strong>{kpis.relatorioBensManual.toLocaleString('pt-BR')}</strong> tombo manual
            </span>
            <span>
              <strong>{kpis.relatorioBensNaoLoc.toLocaleString('pt-BR')}</strong> não localizados
            </span>
          </div>
        )}
      </section>

      {/* Detailed Consolidation by Location */}
      <section className="bg-white border border-[#DCECE2] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#006E3A]" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Situação Consolidada por Local / Setor ({filteredSectorRows.length})
              </h3>
              <p className="text-[11px] text-slate-500">
                Conferências apuradas no sistema no período selecionado e vínculo com relatórios da comissão.
              </p>
            </div>
          </div>

          <div className="no-print flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'todos', label: 'Todos' },
                { id: 'auditado', label: 'Auditados' },
                { id: 'em_andamento', label: 'Em andamento' },
                { id: 'nao_auditado', label: 'Não auditados' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setStatusFilter(opt.id)}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors cursor-pointer ${
                  statusFilter === opt.id
                    ? 'bg-[#006E3A] text-white border-[#006E3A]'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-[#F4F9F6]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#F4F9F6] text-slate-700 border-b border-[#DCECE2]">
              <tr>
                <SortableTh label="Setor / Local" sortKey="setor" sortConfig={sectorSortConfig} onSort={requestSectorSort} className="px-4 py-2.5 text-left" />
                <SortableTh label="Situação" sortKey="status" sortConfig={sectorSortConfig} onSort={requestSectorSort} className="px-3 py-2.5 text-left" />
                <SortableTh label="Total Bens" sortKey="totalBens" sortConfig={sectorSortConfig} onSort={requestSectorSort} align="right" className="px-3 py-2.5" />
                <SortableTh label="Conferidos" sortKey="totalConferidos" sortConfig={sectorSortConfig} onSort={requestSectorSort} align="right" className="px-3 py-2.5" />
                <SortableTh label="Manual" sortKey="conferidosManual" sortConfig={sectorSortConfig} onSort={requestSectorSort} align="right" className="px-3 py-2.5" />
                <SortableTh label="Diverg." sortKey="divergencias" sortConfig={sectorSortConfig} onSort={requestSectorSort} align="right" className="px-3 py-2.5" />
                <SortableTh label="Não Loc." sortKey="naoLocalizados" sortConfig={sectorSortConfig} onSort={requestSectorSort} align="right" className="px-3 py-2.5" />
                <SortableTh label="Pendentes" sortKey="aindaNaoInventariados" sortConfig={sectorSortConfig} onSort={requestSectorSort} align="right" className="px-3 py-2.5" />
                <SortableTh label="Cobertura" sortKey="coberturaPct" sortConfig={sectorSortConfig} onSort={requestSectorSort} align="right" className="px-3 py-2.5" />
                <SortableTh label="Relat." sortKey="relatoriosNoPeriodo" sortConfig={sectorSortConfig} onSort={requestSectorSort} className="px-3 py-2.5 text-center" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sortedSectorRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                    Nenhum setor corresponde ao filtro selecionado.
                  </td>
                </tr>
              ) : (
                sortedSectorRows.map((row) => (
                  <tr key={row.id} className="hover:bg-[#F9FCFA]">
                    <td className="px-4 py-2.5">
                      <p className="font-semibold text-slate-900">{row.setor}</p>
                      <p className="text-[11px] text-slate-500">
                        {row.codigo} · Resp.: {row.responsavel}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{renderStatusBadge(row.status)}</td>
                    <td className="px-3 py-2.5 text-right font-mono-tabular text-slate-800">
                      {row.totalBens.toLocaleString('pt-BR')}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-tabular font-semibold text-[#006E3A]">
                      {row.totalConferidos.toLocaleString('pt-BR')}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-tabular text-amber-800">
                      {row.conferidosManual.toLocaleString('pt-BR')}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-tabular text-amber-700">
                      {row.divergencias.toLocaleString('pt-BR')}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-tabular text-red-700">
                      {row.naoLocalizados.toLocaleString('pt-BR')}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-tabular text-slate-600">
                      {row.aindaNaoInventariados.toLocaleString('pt-BR')}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-tabular font-semibold text-slate-800">
                      {row.coberturaPct}%
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono-tabular text-slate-700">
                      {row.relatoriosNoPeriodo}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {filteredSectorRows.length > 0 && (
              <tfoot className="bg-[#E8F5ED]/60 font-bold text-[#004222] border-t border-[#C3E3CF]">
                <tr>
                  <td className="px-4 py-2.5">TOTAIS ({filteredSectorRows.length} locais)</td>
                  <td className="px-3 py-2.5">—</td>
                  <td className="px-3 py-2.5 text-right font-mono-tabular">
                    {filteredSectorRows.reduce((a, r) => a + r.totalBens, 0).toLocaleString('pt-BR')}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono-tabular">
                    {filteredSectorRows.reduce((a, r) => a + r.totalConferidos, 0).toLocaleString('pt-BR')}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono-tabular">
                    {filteredSectorRows.reduce((a, r) => a + r.conferidosManual, 0).toLocaleString('pt-BR')}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono-tabular">
                    {filteredSectorRows.reduce((a, r) => a + r.divergencias, 0).toLocaleString('pt-BR')}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono-tabular">
                    {filteredSectorRows.reduce((a, r) => a + r.naoLocalizados, 0).toLocaleString('pt-BR')}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono-tabular">
                    {filteredSectorRows.reduce((a, r) => a + r.aindaNaoInventariados, 0).toLocaleString('pt-BR')}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono-tabular">
                    {(() => {
                      const tb = filteredSectorRows.reduce((a, r) => a + r.totalBens, 0);
                      const tp = filteredSectorRows.reduce(
                        (a, r) => a + r.totalConferidos + r.naoLocalizados,
                        0,
                      );
                      return `${tb > 0 ? Math.min(100, Math.round((tp / tb) * 100)) : 0}%`;
                    })()}
                  </td>
                  <td className="px-3 py-2.5 text-center font-mono-tabular">
                    {filteredSectorRows.reduce((a, r) => a + r.relatoriosNoPeriodo, 0)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>

      {/* Member Productivity Consolidation */}
      <section className="bg-white border border-[#DCECE2] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-2">
          <Users className="w-4 h-4 text-[#006E3A]" />
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Participação e Consolidação por Integrante da Comissão ({memberRows.length})
            </h3>
            <p className="text-[11px] text-slate-500">
              Relatórios emitidos e quantitativos declarados por membro no intervalo selecionado.
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#F4F9F6] text-slate-700 border-b border-[#DCECE2]">
              <tr>
                <th className="px-4 py-2.5 text-left font-bold">Integrante</th>
                <th className="px-3 py-2.5 text-left font-bold">Função</th>
                <th className="px-3 py-2.5 text-center font-bold">Relatórios</th>
                <th className="px-3 py-2.5 text-left font-bold">Setores Relatados</th>
                <th className="px-3 py-2.5 text-right font-bold">Conferidos</th>
                <th className="px-3 py-2.5 text-right font-bold">Tombo Manual</th>
                <th className="px-3 py-2.5 text-right font-bold">Não Loc.</th>
                <th className="px-3 py-2.5 text-right font-bold">Último Registro</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {memberRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-6 text-center text-slate-500">
                    Nenhum integrante vinculado a esta comissão.
                  </td>
                </tr>
              ) : (
                memberRows.map((m) => (
                  <tr key={m.nome} className="hover:bg-[#F9FCFA]">
                    <td className="px-4 py-2.5 font-semibold text-slate-900">{m.nome}</td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`px-2 py-0.5 text-[10px] font-semibold rounded ${
                          m.papel === 'Presidente'
                            ? 'bg-[#E8F5ED] text-[#004D28] border border-[#C3E3CF]'
                            : m.papel === 'Membro'
                              ? 'bg-slate-100 text-slate-700 border border-slate-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {m.papel}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono-tabular font-semibold text-slate-800">
                      {m.relatorios}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600 max-w-xs truncate">
                      {m.setores.length > 0 ? m.setores.join(', ') : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-tabular text-[#006E3A]">
                      {m.bensConferidos.toLocaleString('pt-BR')}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-tabular text-amber-800">
                      {m.bensManuais.toLocaleString('pt-BR')}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-tabular text-red-700">
                      {m.bensNaoLocalizados.toLocaleString('pt-BR')}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-tabular text-slate-600">
                      {m.ultimaData ? formatDateBR(m.ultimaData) : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Commission Schedule inside period */}
      {schedulesInPeriod.length > 0 && (
        <section className="bg-white border border-[#DCECE2] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#006E3A]" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Etapas do Cronograma no Período ({schedulesInPeriod.length})
              </h3>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#F4F9F6] text-slate-700 border-b border-[#DCECE2]">
                <tr>
                  <th className="px-4 py-2.5 text-left font-bold">Etapa / Atividade</th>
                  <th className="px-3 py-2.5 text-left font-bold">Abrangência</th>
                  <th className="px-3 py-2.5 text-center font-bold">Início</th>
                  <th className="px-3 py-2.5 text-center font-bold">Término</th>
                  <th className="px-3 py-2.5 text-center font-bold">Conclusão</th>
                  <th className="px-3 py-2.5 text-left font-bold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {schedulesInPeriod.map((sc) => (
                  <tr key={sc.id} className="hover:bg-[#F9FCFA]">
                    <td className="px-4 py-2.5">
                      <p className="font-semibold text-slate-900">{sc.titulo}</p>
                      {sc.observacoes && (
                        <p className="text-[11px] text-slate-500 mt-0.5">{sc.observacoes}</p>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">{sc.setorNome || 'Todos os setores'}</td>
                    <td className="px-3 py-2.5 text-center font-mono-tabular text-slate-600">
                      {sc.dataInicio ? formatDateBR(sc.dataInicio) : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono-tabular text-slate-600">
                      {sc.dataFim
                        ? formatDateBR(sc.dataFim)
                        : sc.dataPrevista
                          ? formatDateBR(sc.dataPrevista)
                          : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-center font-mono-tabular text-slate-600">
                      {sc.dataConclusao ? formatDateBR(sc.dataConclusao) : '—'}
                    </td>
                    <td className="px-3 py-2.5 capitalize text-slate-700">
                      {sc.status === 'concluida'
                        ? 'Concluído'
                        : sc.status === 'em_andamento'
                          ? 'Em andamento'
                          : 'Pendente'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Detailed Activity Reports emitted in period */}
      <section className="bg-white border border-[#DCECE2] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center gap-2">
          <FileText className="w-4 h-4 text-[#006E3A]" />
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Relatórios Emitidos pelos Integrantes no Período ({commissionReportsInPeriod.length})
            </h3>
            <p className="text-[11px] text-slate-500">
              Detalhamento integral das atividades executadas, pendências e pareceres conclusivos.
            </p>
          </div>
        </div>

        {commissionReportsInPeriod.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-slate-500">
            Nenhum relatório de atividade foi emitido por esta comissão no intervalo selecionado.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {commissionReportsInPeriod.map((rep) => (
              <article key={rep.id} className="p-5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-[#004222]">{rep.setorNome}</h4>
                    <p className="text-[11px] text-slate-500">
                      Emitido em <strong className="text-slate-700">{formatDateBR(rep.dataRelatorio)}</strong>
                      {' · '}
                      Relator: <strong className="text-slate-700">{rep.responsavelNome}</strong>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-tabular">
                    <span className="px-2 py-0.5 rounded bg-[#E8F5ED] text-[#004D28] border border-[#C3E3CF] font-semibold">
                      {rep.bensConferidos} conferido(s)
                    </span>
                    {(rep.bensConferidosManual || 0) > 0 && (
                      <span className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                        {rep.bensConferidosManual} manual(is)
                      </span>
                    )}
                    {(rep.bensNaoLocalizados || 0) > 0 && (
                      <span className="px-2 py-0.5 rounded bg-red-50 text-red-800 border border-red-200 font-semibold">
                        {rep.bensNaoLocalizados} não loc.
                      </span>
                    )}
                  </div>
                </div>

                <div className="text-xs text-slate-700 leading-relaxed whitespace-pre-line">
                  <strong className="text-slate-900">Atividade executada:</strong> {rep.atividadeExecutada}
                </div>

                {rep.pendencias && (
                  <div className="text-xs text-amber-900 bg-amber-50/70 border border-amber-200 rounded-lg px-3 py-2 leading-relaxed whitespace-pre-line">
                    <strong>Pendências:</strong> {rep.pendencias}
                  </div>
                )}

                <div className="text-xs text-slate-800 bg-[#F4F9F6] border border-[#DCECE2] rounded-lg px-3 py-2 leading-relaxed whitespace-pre-line">
                  <strong className="text-[#004222]">Parecer conclusivo:</strong> {rep.parecer}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
