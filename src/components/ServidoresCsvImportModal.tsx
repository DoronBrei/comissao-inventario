import React, { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Trash2, Upload, X } from 'lucide-react';
import { api, ApiClientError } from '../lib/api';
import {
  downloadServidoresTemplateCSV,
  parseServidoresCsvFiles,
  SERVIDOR_COLUMNS_HEADERS,
  ServidorRowInput,
} from '../lib/excel';
import { Servidor } from '../types';
import { SortableTh, useTableSort } from './SortableTh';

interface ServidoresCsvImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceId: string;
  existingServidores: Servidor[];
  onImportSuccess?: (created: Servidor[]) => void;
}

interface PreviewServidorEvaluated extends ServidorRowInput {
  isDuplicate: boolean;
  duplicateReason?: string;
}

type PreviewSortKey =
  | 'matricula'
  | 'isDuplicate'
  | 'nome'
  | 'qra'
  | 'telefone'
  | 'unidade'
  | 'sourceFile';

export const ServidoresCsvImportModal: React.FC<ServidoresCsvImportModalProps> = ({
  isOpen,
  onClose,
  workspaceId,
  existingServidores,
  onImportSuccess,
}) => {
  const [rawRows, setRawRows] = useState<ServidorRowInput[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [fileNames, setFileNames] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const [importSummary, setImportSummary] = useState<{
    insertedCount: number;
    skippedDuplicates: number;
  } | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const existingMatriculaSet = useMemo(() => {
    const set = new Set<string>();
    existingServidores.forEach((srv) => {
      const mat = (srv.matricula || '').trim().toLowerCase();
      if (mat) set.add(mat);
    });
    return set;
  }, [existingServidores]);

  const evaluatedRows = useMemo<PreviewServidorEvaluated[]>(() => {
    const seenInImport = new Set<string>();
    return rawRows.map((row) => {
      const matKey = row.matricula.trim().toLowerCase();
      if (existingMatriculaSet.has(matKey)) {
        return {
          ...row,
          isDuplicate: true,
          duplicateReason: 'Matrícula já cadastrada no sistema',
        };
      }
      if (seenInImport.has(matKey)) {
        return {
          ...row,
          isDuplicate: true,
          duplicateReason: 'Matrícula duplicada nos arquivos selecionados',
        };
      }
      seenInImport.add(matKey);
      return { ...row, isDuplicate: false };
    });
  }, [rawRows, existingMatriculaSet]);

  const validRows = useMemo(
    () => evaluatedRows.filter((r) => !r.isDuplicate),
    [evaluatedRows],
  );
  const duplicateRowsCount = evaluatedRows.length - validRows.length;

  const { sortedItems: sortedPreview, sortConfig, toggleSort } = useTableSort<
    PreviewServidorEvaluated,
    PreviewSortKey
  >(evaluatedRows, {
    matricula: (r) => r.matricula,
    isDuplicate: (r) => (r.isDuplicate ? 1 : 0),
    nome: (r) => r.nome,
    qra: (r) => r.qra,
    telefone: (r) => r.telefone,
    unidade: (r) => r.unidade,
    sourceFile: (r) => r.sourceFile,
  });

  if (!isOpen) return null;

  const handleFilesChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const selected = Array.from(fileList);
    const csvFiles = selected.filter((f) => f.name.toLowerCase().endsWith('.csv'));
    const rejected = selected.filter((f) => !f.name.toLowerCase().endsWith('.csv'));

    setParseError(
      rejected.length > 0
        ? `Apenas arquivos .csv são aceitos (${rejected.map((f) => f.name).join(', ')} ignorado(s)).`
        : null,
    );
    setImportError(null);
    setImportSummary(null);

    if (csvFiles.length === 0) {
      e.target.value = '';
      return;
    }

    try {
      const result = await parseServidoresCsvFiles(csvFiles);
      setFileNames((prev) => Array.from(new Set([...prev, ...csvFiles.map((f) => f.name)])));
      setRawRows((prev) => [...prev, ...result.rows]);
      setWarnings((prev) => [...prev, ...result.warnings]);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Erro ao ler arquivo CSV.');
    } finally {
      e.target.value = '';
    }
  };

  const handleClearFiles = () => {
    setRawRows([]);
    setWarnings([]);
    setFileNames([]);
    setParseError(null);
    setImportError(null);
    setImportSummary(null);
  };

  const handleConfirmImport = async () => {
    if (validRows.length === 0) return;
    setImporting(true);
    setImportError(null);

    let totalInserted = 0;
    let totalServerSkipped = 0;
    const allCreated: Servidor[] = [];

    try {
      const chunkSize = 1000;
      for (let i = 0; i < validRows.length; i += chunkSize) {
        const chunk = validRows.slice(i, i + chunkSize).map((row) => ({
          matricula: row.matricula,
          nome: row.nome,
          qra: row.qra,
          telefone: row.telefone,
          unidade: row.unidade,
        }));

        const res = await api.importServidoresBulk(workspaceId, chunk);
        totalInserted += res.insertedCount;
        totalServerSkipped += res.skippedDuplicates + res.skippedInvalid;
        if (Array.isArray(res.created) && res.created.length > 0) {
          allCreated.push(...res.created);
        }
      }

      if (allCreated.length > 0) {
        onImportSuccess?.(allCreated);
      }

      setImportSummary({
        insertedCount: totalInserted,
        skippedDuplicates: duplicateRowsCount + totalServerSkipped,
      });
      setRawRows([]);
      setFileNames([]);
      setWarnings([]);
    } catch (error) {
      setImportError(
        error instanceof ApiClientError || error instanceof Error
          ? error.message
          : 'Erro ao gravar servidores no banco de dados.',
      );
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
      <div className="w-full max-w-4xl rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <h3 className="text-base font-bold text-slate-900">Importar Servidores via CSV</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Carregue um ou mais arquivos .csv com delimitador ponto e vírgula (;) ou vírgula (,).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg transition-colors cursor-pointer"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-4 rounded-lg border border-slate-200 bg-slate-50">
            <div>
              <p className="text-sm font-semibold text-slate-900">Modelo de Arquivo CSV Padrão</p>
              <p className="text-xs text-slate-600 mt-0.5">
                Colunas suportadas: {SERVIDOR_COLUMNS_HEADERS.join(', ')}. Matrícula e Nome são obrigatórios; matrículas já cadastradas são ignoradas.
              </p>
            </div>
            <button
              type="button"
              onClick={() => downloadServidoresTemplateCSV()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Modelo .csv
            </button>
          </div>

          <label className="flex flex-col items-center justify-center border-2 border-dashed border-[#B8DFC7] rounded-xl p-7 hover:border-[#006E3A] hover:bg-[#E8F5ED]/60 transition-colors cursor-pointer">
            <Upload className="w-8 h-8 text-[#006E3A] mb-2" />
            <span className="text-sm font-semibold text-slate-900 text-center">
              {fileNames.length > 0
                ? `${fileNames.length} arquivo(s) carregado(s): ${fileNames.join(', ')} (clique para adicionar mais)`
                : 'Clique para selecionar um ou mais arquivos .csv'}
            </span>
            <span className="text-xs text-slate-500 mt-1">
              Validação de matrícula única contra {existingServidores.length} servidor(es) cadastrado(s)
            </span>
            <input
              type="file"
              accept=".csv,text/csv"
              multiple
              onChange={handleFilesChange}
              className="hidden"
            />
          </label>

          {parseError && (
            <div className="flex items-center gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{parseError}</span>
            </div>
          )}

          {importError && (
            <div className="flex items-center gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{importError}</span>
            </div>
          )}

          {importSummary && (
            <div className="flex items-start gap-2.5 p-4 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
              <div className="space-y-0.5">
                <p className="text-sm font-semibold">
                  Importação concluída: {importSummary.insertedCount} servidor(es) adicionado(s).
                </p>
                {importSummary.skippedDuplicates > 0 && (
                  <p>
                    {importSummary.skippedDuplicates} registro(s) com matrícula duplicada ou inválida foram ignorados.
                  </p>
                )}
              </div>
            </div>
          )}

          {warnings.length > 0 && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1 max-h-28 overflow-y-auto">
              <p className="font-semibold">Avisos de leitura ({warnings.length}):</p>
              {warnings.slice(0, 10).map((w, i) => (
                <p key={i}>{w}</p>
              ))}
              {warnings.length > 10 && (
                <p className="italic">...e mais {warnings.length - 10} aviso(s).</p>
              )}
            </div>
          )}

          {evaluatedRows.length > 0 && (
            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="text-xs text-slate-700 space-y-0.5">
                  <p className="text-sm font-semibold text-slate-900">
                    Pré-visualização ({validRows.length} válidos · {duplicateRowsCount} duplicados ignorados)
                  </p>
                  {sortedPreview.length > 100 && (
                    <p className="text-slate-500">
                      Exibindo os primeiros 100 registros de {sortedPreview.length} lidos.
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleClearFiles}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Limpar
                  </button>
                  <button
                    type="button"
                    disabled={importing || validRows.length === 0}
                    onClick={() => void handleConfirmImport()}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    {importing ? 'Importando...' : `Confirmar Importação (${validRows.length})`}
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-lg max-h-64">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-[#EBF5EF] border-b border-[#C3E3CF] text-[#004222] font-semibold sticky top-0">
                    <tr>
                      <SortableTh label="Matrícula" sortKey="matricula" sortConfig={sortConfig} onSort={toggleSort} className="px-3 py-2" />
                      <SortableTh label="Validação" sortKey="isDuplicate" sortConfig={sortConfig} onSort={toggleSort} className="px-3 py-2" />
                      <SortableTh label="Nome" sortKey="nome" sortConfig={sortConfig} onSort={toggleSort} className="px-3 py-2" />
                      <SortableTh label="QRA" sortKey="qra" sortConfig={sortConfig} onSort={toggleSort} className="px-3 py-2" />
                      <SortableTh label="Telefone" sortKey="telefone" sortConfig={sortConfig} onSort={toggleSort} className="px-3 py-2" />
                      <SortableTh label="Unidade" sortKey="unidade" sortConfig={sortConfig} onSort={toggleSort} className="px-3 py-2" />
                      <SortableTh label="Arquivo" sortKey="sourceFile" sortConfig={sortConfig} onSort={toggleSort} className="px-3 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sortedPreview.slice(0, 100).map((row, idx) => (
                      <tr
                        key={`${row.sourceFile}-${row.rowNumber}-${idx}`}
                        className={row.isDuplicate ? '!bg-red-50/80 text-slate-500' : 'odd:bg-white even:bg-[#F3F9F5] hover:bg-[#E6F3EB]'}
                      >
                        <td className="px-3 py-2 font-mono-tabular font-medium text-slate-900 whitespace-nowrap">
                          {row.matricula}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {row.isDuplicate ? (
                            <span className="font-semibold text-red-700" title={row.duplicateReason}>
                              Duplicado (ignorado)
                            </span>
                          ) : (
                            <span className="font-medium text-emerald-700">Pronto</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-800 whitespace-nowrap">{row.nome}</td>
                        <td className="px-3 py-2 font-mono-tabular text-slate-700 whitespace-nowrap">
                          {row.qra || '—'}
                        </td>
                        <td className="px-3 py-2 font-mono-tabular text-slate-600 whitespace-nowrap">
                          {row.telefone || '—'}
                        </td>
                        <td className="px-3 py-2 text-slate-700 max-w-[180px] truncate">
                          {row.unidade || '—'}
                        </td>
                        <td className="px-3 py-2 text-slate-500 max-w-[140px] truncate">{row.sourceFile}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
