import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Loader2,
  MapPin,
  Search,
  ShieldAlert,
  UserCheck,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  Asset,
  AuditCheck,
  AuditOutcome,
  AuditSession,
  ESTADOS_BEM,
  EstadoBem,
  formatDateBR,
  LIMITS,
  Sector,
  STATUS_BEM,
  StatusBem,
  toDateObj,
} from '../types';

interface AuditStage2PanelProps {
  workspaceId: string;
  session: AuditSession;
  checks: AuditCheck[];
  candidateNames: string[];
  defaultValidatorName?: string;
  lockedValidatorName?: string;
  canWrite: boolean;
  publicToken?: string;
  onCheckUpdated: (check: AuditCheck, updatedAsset?: Asset | null, updatedSector?: Sector | null) => void;
}

type ValidationFilter = 'todos' | 'pendentes' | 'validados';

function normalizePersonKey(raw?: string | null): string {
  return (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function outcomeLabel(outcome: AuditOutcome): string {
  switch (outcome) {
    case 'conferido':
      return 'Conferido';
    case 'conferido_manual':
      return 'Conferido (Tombo Manual)';
    case 'divergencia':
      return 'Divergência';
    case 'nao_localizado':
      return 'Não localizado';
    default:
      return 'Pendente';
  }
}

function outcomeBadgeClass(outcome: AuditOutcome): string {
  switch (outcome) {
    case 'conferido':
      return 'bg-[#E8F5ED] text-[#004D28] border-[#C3E3CF]';
    case 'conferido_manual':
      return 'bg-teal-50 text-teal-800 border-teal-200';
    case 'divergencia':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'nao_localizado':
      return 'bg-red-50 text-red-800 border-red-200';
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200';
  }
}

export const AuditStage2Panel: React.FC<AuditStage2PanelProps> = ({
  workspaceId,
  session,
  checks,
  candidateNames,
  defaultValidatorName = '',
  lockedValidatorName,
  canWrite,
  publicToken,
  onCheckUpdated,
}) => {
  const stage1Checks = useMemo(
    () =>
      checks
        .filter((c) => c.resultado && c.resultado !== 'pendente')
        .sort((a, b) => a.tombo.localeCompare(b.tombo, 'pt-BR', { numeric: true })),
    [checks],
  );

  // Pick a default validator different from session's main responsável when possible
  const [validatorName, setValidatorName] = useState<string>(() => {
    if (lockedValidatorName?.trim()) return lockedValidatorName.trim();
    const respKey = normalizePersonKey(session.responsavelEquipe);
    const otherFromTeam = (session.integrantesNomes || []).find(
      (n) => normalizePersonKey(n) && normalizePersonKey(n) !== respKey,
    );
    if (otherFromTeam) return otherFromTeam;
    if (defaultValidatorName && normalizePersonKey(defaultValidatorName) !== respKey) {
      return defaultValidatorName;
    }
    const otherCandidate = candidateNames.find(
      (n) => normalizePersonKey(n) && normalizePersonKey(n) !== respKey,
    );
    return otherCandidate || '';
  });

  useEffect(() => {
    if (lockedValidatorName?.trim()) {
      setValidatorName(lockedValidatorName.trim());
      return;
    }
    if (validatorName.trim()) return;
    const respKey = normalizePersonKey(session.responsavelEquipe);
    const other =
      (session.integrantesNomes || []).find((n) => normalizePersonKey(n) !== respKey) ||
      candidateNames.find((n) => normalizePersonKey(n) !== respKey);
    if (other) setValidatorName(other);
  }, [lockedValidatorName, session.responsavelEquipe, session.integrantesNomes, candidateNames, validatorName]);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<ValidationFilter>('todos');
  const [localFilter, setLocalFilter] = useState<string>('todos');
  const [busyAssetId, setBusyAssetId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [editingCheck, setEditingCheck] = useState<AuditCheck | null>(null);
  const [editResultado, setEditResultado] = useState<AuditOutcome>('conferido');
  const [editEstado, setEditEstado] = useState<EstadoBem>('bom');
  const [editStatusBem, setEditStatusBem] = useState<StatusBem>('em uso');
  const [editLocal, setEditLocal] = useState('');
  const [editObs, setEditObs] = useState('');
  const [editSaving, setEditSaving] = useState(false);

  const uniqueLocations = useMemo(() => {
    const map = new Map<string, string>();
    stage1Checks.forEach((c) => {
      const clean = (c.localizacaoEncontrada || '').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!map.has(key)) map.set(key, clean);
    });
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [stage1Checks]);

  const filteredChecks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stage1Checks.filter((c) => {
      if (statusFilter === 'validados' && !c.validadoEtapa2) return false;
      if (statusFilter === 'pendentes' && c.validadoEtapa2) return false;
      if (localFilter === '__sem_local__') {
        if ((c.localizacaoEncontrada || '').trim()) return false;
      } else if (localFilter !== 'todos') {
        if ((c.localizacaoEncontrada || '').trim().toLowerCase() !== localFilter.toLowerCase()) {
          return false;
        }
      }
      if (q) {
        const hay = `${c.tombo} ${c.descricao} ${c.localizacaoEncontrada || ''} ${c.conferidoPor}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [stage1Checks, search, statusFilter, localFilter]);

  const validatedCount = useMemo(
    () => stage1Checks.filter((c) => Boolean(c.validadoEtapa2)).length,
    [stage1Checks],
  );
  const pendingValidationCount = stage1Checks.length - validatedCount;
  const isClosed = session.status === 'encerrada';
  const validatorKey = normalizePersonKey(validatorName);

  const invokeValidate = async (
    assetId: string,
    payload: {
      validado: boolean;
      validadoPor?: string;
      observacaoEtapa2?: string;
      localizacaoEncontrada?: string;
      estadoBem?: string;
      statusBem?: string;
      resultado?: string;
    },
  ) => {
    if (publicToken) {
      return api.publicValidateAuditCheckStage2(workspaceId, session.id, assetId, publicToken, payload);
    }
    return api.validateAuditCheckStage2(workspaceId, session.id, assetId, payload);
  };

  const handleToggleValidate = async (chk: AuditCheck) => {
    if (!canWrite || isClosed) return;
    setErrorMsg(null);
    const nextVal = !chk.validadoEtapa2;

    if (nextVal) {
      if (!validatorName.trim()) {
        setErrorMsg('Informe o nome do servidor validador (2ª etapa) antes de validar os itens.');
        return;
      }
      if (validatorKey === normalizePersonKey(chk.conferidoPor)) {
        setErrorMsg(
          `Separação obrigatória: o item ${chk.tombo} foi conferido na 1ª etapa por "${chk.conferidoPor}". A 2ª etapa deve ser executada por um servidor diferente.`,
        );
        return;
      }
    }

    setBusyAssetId(chk.assetId);
    try {
      const res = await invokeValidate(chk.assetId, {
        validado: nextVal,
        validadoPor: validatorName.trim(),
      });
      onCheckUpdated(res.check, res.updatedAsset, res.updatedSector);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao validar item na 2ª etapa.');
    } finally {
      setBusyAssetId(null);
    }
  };

  const openEditModal = (chk: AuditCheck) => {
    setErrorMsg(null);
    if (!validatorName.trim()) {
      setErrorMsg('Informe o nome do servidor validador (2ª etapa) antes de editar divergências.');
      return;
    }
    if (validatorKey === normalizePersonKey(chk.conferidoPor)) {
      setErrorMsg(
        `Separação obrigatória: o item ${chk.tombo} foi conferido na 1ª etapa por "${chk.conferidoPor}". Escolha outro servidor para a 2ª etapa.`,
      );
      return;
    }
    setEditingCheck(chk);
    setEditResultado(chk.resultado);
    setEditEstado(chk.estadoBem);
    setEditStatusBem(chk.statusBem);
    setEditLocal(chk.localizacaoEncontrada || '');
    setEditObs(chk.observacaoEtapa2 || '');
  };

  const handleSaveEditAndValidate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCheck) return;
    setEditSaving(true);
    setErrorMsg(null);
    try {
      const res = await invokeValidate(editingCheck.assetId, {
        validado: true,
        validadoPor: validatorName.trim(),
        resultado: editResultado,
        estadoBem: editEstado,
        statusBem: editStatusBem,
        localizacaoEncontrada: editLocal.trim(),
        observacaoEtapa2: editObs.trim(),
      });
      onCheckUpdated(res.check, res.updatedAsset, res.updatedSector);
      setEditingCheck(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao salvar validação com edição.');
    } finally {
      setEditSaving(false);
    }
  };

  const formatDateTimeShort = (val?: AuditCheck['validadoEm']) => {
    const d = toDateObj(val);
    if (!d) return '';
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate(),
    ).padStart(2, '0')}`;
    const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return `${formatDateBR(iso)} ${time}`;
  };

  return (
    <div className="space-y-4">
      {/* Header / Validator Selector */}
      <div className="bg-white border border-[#DCECE2] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-[#006E3A]" />
              <h2 className="text-sm sm:text-base font-bold text-[#004222]">
                2ª Etapa — Validação da Conferência Anterior
              </h2>
            </div>
            <p className="text-xs text-slate-600">
              Confira os itens registrados na 1ª etapa marcando o checkbox de validação.{' '}
              <strong>Regra obrigatória:</strong> o servidor validador deve ser diferente de quem executou a 1ª etapa em cada item.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center shrink-0">
            <div className="px-3 py-2 rounded-lg bg-slate-50 border border-slate-200">
              <p className="text-[10px] font-bold uppercase text-slate-500">1ª Etapa</p>
              <p className="text-base font-bold font-mono-tabular text-slate-900">
                {stage1Checks.length}
              </p>
            </div>
            <div className="px-3 py-2 rounded-lg bg-[#E8F5ED] border border-[#C3E3CF]">
              <p className="text-[10px] font-bold uppercase text-[#004D28]">Validados</p>
              <p className="text-base font-bold font-mono-tabular text-[#006E3A]">
                {validatedCount}
              </p>
            </div>
            <div className="px-3 py-2 rounded-lg bg-amber-50 border border-amber-200">
              <p className="text-[10px] font-bold uppercase text-amber-800">Pendentes</p>
              <p className="text-base font-bold font-mono-tabular text-amber-900">
                {pendingValidationCount}
              </p>
            </div>
          </div>
        </div>

        {/* Validator Name + Filters */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-3 border-t border-slate-100">
          <div className="md:col-span-4">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
              Servidor Validador (2ª Etapa) *
            </label>
            <input
              type="text"
              list="stage2-validator-candidates"
              disabled={!canWrite || isClosed || Boolean(lockedValidatorName?.trim())}
              readOnly={Boolean(lockedValidatorName?.trim())}
              maxLength={LIMITS.NAME_MAX}
              value={validatorName}
              onChange={(e) => {
                if (lockedValidatorName?.trim()) return;
                setValidatorName(e.target.value);
                setErrorMsg(null);
              }}
              placeholder="Selecione ou digite outro servidor..."
              className={`w-full px-3 py-2 text-xs sm:text-sm border border-[#C3E3CF] rounded-lg focus:outline-none focus:border-[#006E3A] ${
                lockedValidatorName?.trim()
                  ? 'bg-[#E8F5ED] font-semibold text-[#004222] cursor-not-allowed'
                  : 'bg-[#F4F9F6] focus:bg-white'
              }`}
            />
            <datalist id="stage2-validator-candidates">
              {candidateNames.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </div>

          <div className="md:col-span-3">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
              Buscar item
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tombo, descrição ou 1º conferente..."
                className="w-full pl-8 pr-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
              />
            </div>
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
              Situação
            </label>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as ValidationFilter)}
              className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#006E3A]"
            >
              <option value="todos">Todos</option>
              <option value="pendentes">Pendentes</option>
              <option value="validados">Validados</option>
            </select>
          </div>

          <div className="md:col-span-3">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-1">
              Local
            </label>
            <select
              value={localFilter}
              onChange={(e) => setLocalFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:border-[#006E3A]"
            >
              <option value="todos">Todos os locais</option>
              <option value="__sem_local__">Sem local informado</option>
              {uniqueLocations.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          </div>
        </div>

        {errorMsg && (
          <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
            <span className="flex-1">{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              className="text-red-500 hover:text-red-800 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* List of Stage 1 Items to Validate */}
      {stage1Checks.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <AlertTriangle className="w-7 h-7 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-slate-700">
            Nenhum item conferido na 1ª etapa ainda
          </p>
          <p className="text-xs text-slate-500">
            Registre as conferências na aba &ldquo;1ª Etapa (Conferência)&rdquo; para liberar a validação da 2ª etapa.
          </p>
        </div>
      ) : filteredChecks.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-xs text-slate-500">
          Nenhum item encontrado com os filtros aplicados.
        </div>
      ) : (
        <div className="bg-white border border-[#DCECE2] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#F4F9F6] text-slate-700 border-b border-[#DCECE2]">
                <tr>
                  <th className="px-3 py-3 text-center font-bold w-14">Validar</th>
                  <th className="px-3 py-3 text-left font-bold">Bem / Tombo</th>
                  <th className="px-3 py-3 text-left font-bold">Local</th>
                  <th className="px-3 py-3 text-left font-bold">1ª Etapa</th>
                  <th className="px-3 py-3 text-left font-bold">Estado / Status</th>
                  <th className="px-3 py-3 text-left font-bold">Validação (2ª Etapa)</th>
                  <th className="px-3 py-3 text-right font-bold">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredChecks.map((chk) => {
                  const samePerson =
                    Boolean(validatorKey) && validatorKey === normalizePersonKey(chk.conferidoPor);
                  const isBusy = busyAssetId === chk.assetId;
                  const disabledCheck = !canWrite || isClosed || isBusy || (samePerson && !chk.validadoEtapa2);

                  return (
                    <tr
                      key={chk.assetId}
                      className={chk.validadoEtapa2 ? 'bg-[#F4F9F6]/60' : 'hover:bg-slate-50'}
                    >
                      <td className="px-3 py-3 text-center align-top">
                        {isBusy ? (
                          <Loader2 className="w-4 h-4 text-[#006E3A] animate-spin mx-auto" />
                        ) : (
                          <input
                            type="checkbox"
                            checked={Boolean(chk.validadoEtapa2)}
                            disabled={disabledCheck}
                            onChange={() => void handleToggleValidate(chk)}
                            title={
                              samePerson && !chk.validadoEtapa2
                                ? 'Servidor igual ao da 1ª etapa — selecione outro validador.'
                                : chk.validadoEtapa2
                                  ? 'Desmarcar validação'
                                  : 'Validar trabalho da 1ª etapa'
                            }
                            className="w-4 h-4 rounded border-slate-300 text-[#006E3A] focus:ring-[#006E3A] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          />
                        )}
                      </td>
                      <td className="px-3 py-3 align-top">
                        <p className="font-mono-tabular font-bold text-[#004222]">{chk.tombo}</p>
                        <p className="text-slate-700 leading-snug max-w-xs">{chk.descricao}</p>
                        {chk.observacao && (
                          <p className="text-[11px] text-slate-500 mt-0.5">Obs. 1ª: {chk.observacao}</p>
                        )}
                      </td>
                      <td className="px-3 py-3 align-top text-slate-700">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                          {chk.localizacaoEncontrada || '—'}
                        </span>
                      </td>
                      <td className="px-3 py-3 align-top space-y-1">
                        <span
                          className={`inline-block px-2 py-0.5 text-[11px] font-semibold border rounded ${outcomeBadgeClass(
                            chk.resultado,
                          )}`}
                        >
                          {outcomeLabel(chk.resultado)}
                        </span>
                        <p className="text-[11px] text-slate-500">
                          Por: <strong className="text-slate-700">{chk.conferidoPor}</strong>
                        </p>
                      </td>
                      <td className="px-3 py-3 align-top text-slate-700 capitalize">
                        <div>{chk.estadoBem}</div>
                        <div className="text-[11px] text-slate-500">{chk.statusBem}</div>
                      </td>
                      <td className="px-3 py-3 align-top">
                        {chk.validadoEtapa2 ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#004D28]">
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#006E3A]" />
                              Validado
                            </span>
                            <p className="text-[11px] text-slate-600">{chk.validadoPor}</p>
                            {chk.validadoEm && (
                              <p className="text-[10px] font-mono-tabular text-slate-400">
                                {formatDateTimeShort(chk.validadoEm)}
                              </p>
                            )}
                            {chk.observacaoEtapa2 && (
                              <p className="text-[11px] text-amber-800 mt-0.5">
                                Obs. 2ª: {chk.observacaoEtapa2}
                              </p>
                            )}
                          </div>
                        ) : samePerson ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-red-700">
                            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                            Mesmo servidor da 1ª etapa
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-400">Aguardando validação</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right align-top whitespace-nowrap">
                        {canWrite && !isClosed && (
                          <button
                            type="button"
                            disabled={samePerson}
                            onClick={() => openEditModal(chk)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#004D28] bg-[#E8F5ED] border border-[#C3E3CF] rounded-lg hover:bg-[#D8EFE1] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Edit3 className="w-3 h-3" />
                            Editar
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modal: Editar Divergência na 2ª Etapa */}
      {editingCheck && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Corrigir Divergência e Validar (2ª Etapa)
                </h3>
                <p className="text-[11px] text-slate-500">
                  Tombo {editingCheck.tombo} · 1ª etapa por {editingCheck.conferidoPor}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingCheck(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEditAndValidate} className="p-5 space-y-3.5">
              <div className="p-3 rounded-lg bg-[#F4F9F6] border border-[#DCECE2] text-xs text-slate-700">
                <strong className="text-[#004222]">{editingCheck.descricao}</strong>
                <div className="mt-1 text-[11px] text-slate-600">
                  Validador: <strong>{validatorName}</strong>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Resultado da Conferência
                </label>
                <select
                  value={editResultado}
                  onChange={(e) => setEditResultado(e.target.value as AuditOutcome)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="conferido">Conferido</option>
                  <option value="conferido_manual">Conferido (Tombo Manual)</option>
                  <option value="divergencia">Divergência</option>
                  <option value="nao_localizado">Não localizado</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Localização Encontrada
                </label>
                <input
                  type="text"
                  maxLength={LIMITS.LOCALIZACAO_MAX}
                  value={editLocal}
                  onChange={(e) => setEditLocal(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Estado</label>
                  <select
                    value={editEstado}
                    onChange={(e) => setEditEstado(e.target.value as EstadoBem)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white capitalize"
                  >
                    {ESTADOS_BEM.map((st) => (
                      <option key={st} value={st} className="capitalize">
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
                  <select
                    value={editStatusBem}
                    onChange={(e) => setEditStatusBem(e.target.value as StatusBem)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white capitalize"
                  >
                    {STATUS_BEM.map((st) => (
                      <option key={st} value={st} className="capitalize">
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Justificativa / Observação da 2ª Etapa
                </label>
                <textarea
                  rows={3}
                  maxLength={LIMITS.OBSERVACAO_MAX}
                  value={editObs}
                  onChange={(e) => setEditObs(e.target.value)}
                  placeholder="Descreva a correção realizada ou divergência identificada..."
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditingCheck(null)}
                  className="px-4 py-2 text-xs font-semibold text-slate-700 border border-slate-200 rounded-lg cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="px-5 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] cursor-pointer disabled:opacity-60"
                >
                  {editSaving ? 'Salvando...' : 'Salvar e Validar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
