import React, { useMemo, useRef, useState } from 'react';
import { AlertCircle, ChevronDown, Edit2, Plus, Search, Trash2, X } from 'lucide-react';
import { api, ApiClientError } from '../lib/api';
import {
  LIMITS,
  normalizeServidorNome,
  normalizeServidorQra,
  Sector,
  Servidor,
  WorkspaceRole,
} from '../types';
import { SortableTh, useTableSort } from './SortableTh';

interface ServidoresViewProps {
  workspaceId: string;
  role: WorkspaceRole;
  servidores: Servidor[];
  sectors: Sector[];
  onServidorCreated?: (created: Servidor) => void;
  onServidorUpdated?: (updated: Servidor) => void;
  onServidorDeleted?: (id: string) => void;
}

export const ServidoresView: React.FC<ServidoresViewProps> = ({
  workspaceId,
  role,
  servidores,
  sectors,
  onServidorCreated,
  onServidorUpdated,
  onServidorDeleted,
}) => {
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [matricula, setMatricula] = useState('');
  const [nome, setNome] = useState('');
  const [qra, setQra] = useState('');
  const [telefone, setTelefone] = useState('');
  const [unidade, setUnidade] = useState('');
  const [unidadeDropdownOpen, setUnidadeDropdownOpen] = useState(false);
  const unidadeBlurTimer = useRef<number | null>(null);

  const canWrite = role === 'admin' || role === 'comissao';

  const sortedSectors = useMemo(
    () => [...sectors].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')),
    [sectors],
  );

  const filteredSectors = useMemo(() => {
    const q = unidade.trim().toLowerCase();
    if (!q) return sortedSectors;
    return sortedSectors.filter(
      (s) =>
        s.nome.toLowerCase().includes(q) ||
        (s.codigo || '').toLowerCase().includes(q),
    );
  }, [sortedSectors, unidade]);

  const filtered = servidores.filter((s) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      s.nome.toLowerCase().includes(q) ||
      s.matricula.toLowerCase().includes(q) ||
      (s.qra || '').toLowerCase().includes(q) ||
      (s.telefone || '').toLowerCase().includes(q) ||
      (s.unidade || '').toLowerCase().includes(q)
    );
  });

  type ServidorSortKey = 'matricula' | 'nome' | 'qra' | 'telefone' | 'unidade';
  const { sortedItems: sortedServidores, sortConfig, toggleSort } = useTableSort<
    Servidor,
    ServidorSortKey
  >(
    filtered,
    {
      matricula: (s) => s.matricula,
      nome: (s) => normalizeServidorNome(s.nome),
      qra: (s) => normalizeServidorQra(s.qra),
      telefone: (s) => s.telefone || '',
      unidade: (s) => s.unidade || '',
    },
    'nome',
    'asc',
  );

  const openCreate = () => {
    setEditingId(null);
    setFormError(null);
    setMatricula('');
    setNome('');
    setQra('');
    setTelefone('');
    setUnidade('');
    setUnidadeDropdownOpen(false);
    setModalOpen(true);
  };

  const openEdit = (srv: Servidor) => {
    setEditingId(srv.id);
    setFormError(null);
    setMatricula(srv.matricula);
    setNome(normalizeServidorNome(srv.nome));
    setQra(normalizeServidorQra(srv.qra));
    setTelefone(srv.telefone || '');
    setUnidade(srv.unidade || '');
    setUnidadeDropdownOpen(false);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    setSaving(true);
    setFormError(null);

    const payload = {
      matricula: matricula.trim().slice(0, 40),
      nome: normalizeServidorNome(nome).slice(0, LIMITS.NAME_MAX),
      qra: normalizeServidorQra(qra).slice(0, 60),
      telefone: telefone.trim().slice(0, 40),
      unidade: unidade.trim().slice(0, LIMITS.NAME_MAX),
    };

    try {
      if (editingId) {
        const updated = await api.updateServidor(workspaceId, editingId, payload);
        onServidorUpdated?.(updated);
      } else {
        const created = await api.createServidor(workspaceId, payload);
        onServidorCreated?.(created);
      }
      setModalOpen(false);
    } catch (error) {
      setFormError(
        error instanceof ApiClientError || error instanceof Error
          ? error.message
          : 'Erro ao salvar servidor.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!canWrite) return;
    setActionError(null);
    try {
      await api.deleteServidor(workspaceId, id);
      onServidorDeleted?.(id);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Erro ao excluir servidor.');
    }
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

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white border border-slate-200 rounded-xl p-4">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar servidor por matrícula, nome, QRA ou unidade..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
          />
        </div>
        {canWrite && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Novo Servidor
          </button>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {sortedServidores.length === 0 ? (
          <div className="p-12 text-center">
            <p className="text-sm font-semibold text-slate-900">Nenhum servidor cadastrado</p>
            <p className="text-xs text-slate-500 mt-1">
              Cadastre os servidores para composição das comissões, auditorias e chefia de setores.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-[#EBF5EF] border-b border-[#C3E3CF] text-[#004222] font-semibold">
                <tr>
                  <SortableTh label="Matrícula" sortKey="matricula" sortConfig={sortConfig} onSort={toggleSort} className="px-4 py-3" />
                  <SortableTh label="Nome" sortKey="nome" sortConfig={sortConfig} onSort={toggleSort} className="px-4 py-3" />
                  <SortableTh label="QRA" sortKey="qra" sortConfig={sortConfig} onSort={toggleSort} className="px-4 py-3" />
                  <SortableTh label="Telefone" sortKey="telefone" sortConfig={sortConfig} onSort={toggleSort} className="px-4 py-3" />
                  <SortableTh label="Unidade" sortKey="unidade" sortConfig={sortConfig} onSort={toggleSort} className="px-4 py-3" />
                  {canWrite && <th className="px-4 py-3 text-right">Ações</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sortedServidores.map((srv) => (
                  <tr key={srv.id} className="odd:bg-white even:bg-[#F3F9F5] hover:bg-[#E6F3EB] transition-colors">
                    <td className="px-4 py-3 font-mono-tabular font-semibold text-[#004222] whitespace-nowrap">
                      {srv.matricula}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">
                      {normalizeServidorNome(srv.nome)}
                    </td>
                    <td className="px-4 py-3 font-mono-tabular text-slate-700 whitespace-nowrap">
                      {normalizeServidorQra(srv.qra) || '—'}
                    </td>
                    <td className="px-4 py-3 font-mono-tabular text-slate-600 whitespace-nowrap">
                      {srv.telefone || '—'}
                    </td>
                    <td className="px-4 py-3 text-slate-700 whitespace-nowrap">{srv.unidade || '—'}</td>
                      {canWrite && (
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEdit(srv)}
                              className="p-1.5 text-slate-500 hover:text-[#006E3A] rounded-md hover:bg-[#E8F5ED] cursor-pointer"
                              title="Editar servidor"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDelete(srv.id)}
                              className="p-1.5 text-slate-400 hover:text-red-700 rounded-md hover:bg-red-50 cursor-pointer"
                              title="Excluir servidor"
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
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-lg rounded-xl bg-white border border-slate-200 shadow-xl overflow-visible">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-slate-900">
                {editingId ? 'Editar Servidor' : 'Cadastrar Servidor'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-6 space-y-4">
              {formError && (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Matrícula *</label>
                  <input
                    required
                    maxLength={40}
                    value={matricula}
                    onChange={(e) => setMatricula(e.target.value)}
                    placeholder="MAT-1001"
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nome *</label>
                  <input
                    required
                    maxLength={LIMITS.NAME_MAX}
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    onBlur={() => setNome((prev) => normalizeServidorNome(prev))}
                    placeholder="Ex: João Silva Santos"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">QRA</label>
                  <input
                    maxLength={60}
                    value={qra}
                    onChange={(e) => setQra(e.target.value.toLocaleUpperCase('pt-BR'))}
                    onBlur={() => setQra((prev) => normalizeServidorQra(prev))}
                    placeholder="Ex: SILVA"
                    className="w-full px-3 py-2 text-sm font-mono-tabular uppercase border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Telefone</label>
                  <input
                    maxLength={40}
                    value={telefone}
                    onChange={(e) => setTelefone(e.target.value)}
                    placeholder="(00) 00000-0000"
                    className="w-full px-3 py-2 text-sm font-mono-tabular border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                </div>
              </div>

              <div className="relative">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Unidade (digite ou selecione um setor)
                </label>
                <div className="relative">
                  <input
                    maxLength={LIMITS.NAME_MAX}
                    value={unidade}
                    onFocus={() => {
                      if (unidadeBlurTimer.current) {
                        window.clearTimeout(unidadeBlurTimer.current);
                      }
                      setUnidadeDropdownOpen(true);
                    }}
                    onBlur={() => {
                      unidadeBlurTimer.current = window.setTimeout(() => {
                        setUnidadeDropdownOpen(false);
                      }, 160);
                    }}
                    onChange={(e) => {
                      setUnidade(e.target.value);
                      setUnidadeDropdownOpen(true);
                    }}
                    placeholder="Digite parte do nome ou selecione na lista..."
                    className="w-full pl-3 pr-9 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:border-[#006E3A]"
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setUnidadeDropdownOpen((prev) => !prev)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-[#006E3A] cursor-pointer"
                    title="Listar setores"
                  >
                    <ChevronDown className="w-4 h-4" />
                  </button>
                </div>

                {unidadeDropdownOpen && (
                  <div className="absolute left-0 right-0 mt-1 max-h-48 overflow-y-auto bg-white border border-[#C3E3CF] rounded-lg shadow-lg z-30 divide-y divide-slate-100">
                    {filteredSectors.length === 0 ? (
                      <div className="px-3 py-2.5 text-xs text-slate-500">
                        {sortedSectors.length === 0
                          ? 'Nenhum setor cadastrado. O texto digitado será salvo como unidade.'
                          : 'Nenhum setor correspondente. O texto digitado será mantido.'}
                      </div>
                    ) : (
                      filteredSectors.map((sec) => (
                        <button
                          key={sec.id}
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            setUnidade(sec.nome);
                            setUnidadeDropdownOpen(false);
                          }}
                          className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2 hover:bg-[#E8F5ED] cursor-pointer ${
                            unidade === sec.nome ? 'bg-[#E8F5ED] font-semibold text-[#004222]' : 'text-slate-700'
                          }`}
                        >
                          <span className="truncate">{sec.nome}</span>
                          {sec.codigo && (
                            <span className="font-mono-tabular text-[11px] text-[#006E3A] shrink-0">
                              {sec.codigo}
                            </span>
                          )}
                        </button>
                      ))
                    )}
                  </div>
                )}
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
                  {saving ? 'Salvando...' : editingId ? 'Salvar Alterações' : 'Cadastrar Servidor'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
