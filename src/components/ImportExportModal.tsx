import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Trash2, Upload, X } from 'lucide-react';
import { api, ApiClientError } from '../lib/api';
import {
  ASSET_COLUMNS_HEADERS,
  AssetRowInput,
  downloadTemplateSpreadsheet,
  exportAssetsToCSV,
  exportAssetsToExcel,
  parseMultipleSpreadsheetFiles,
} from '../lib/excel';
import {
  LIMITS,
  normalizeTombo,
  Sector,
} from '../types';
import { SortableTh, useTableSort } from './SortableTh';

interface ImportExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceId: string;
  totalAssetsCount: number;
  sectors: Sector[];
  initialTab?: 'import' | 'export';
  onImportSuccess?: () => void | Promise<void>;
}

interface PreviewRowEvaluated extends AssetRowInput {
  isDuplicate: boolean;
  duplicateReason?: string;
}

type PreviewSortKey =
  | 'tombo'
  | 'descricao'
  | 'setor'
  | 'localizacaoFisica'
  | 'estadoBem'
  | 'statusBem'
  | 'sourceFile'
  | 'isDuplicate';

export const ImportExportModal: React.FC<ImportExportModalProps> = ({
  isOpen,
  onClose,
  workspaceId,
  totalAssetsCount,
  sectors,
  initialTab = 'import',
  onImportSuccess,
}) => {
  const [tab, setTab] = useState<'import' | 'export'>(initialTab);
  const [rawRows, setRawRows] = useState<AssetRowInput[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [fileNames, setFileNames] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState<'xlsx' | 'csv' | null>(null);
  const [existingTombos, setExistingTombos] = useState<string[]>([]);
  const [loadingTombos, setLoadingTombos] = useState(false);
  const [importSummary, setImportSummary] = useState<{
    assetsCount: number;
    sectorsCount: number;
    skippedDuplicates: number;
  } | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const fetchTombos = useCallback(async () => {
    if (!workspaceId) return;
    setLoadingTombos(true);
    try {
      const tombos = await api.getWorkspaceTombos(workspaceId);
      setExistingTombos(tombos);
    } catch {
      // Fallback to server-side duplicate protection on confirm
    } finally {
      setLoadingTombos(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    if (isOpen) {
      void fetchTombos();
    }
  }, [isOpen, fetchTombos]);

  const existingTomboSet = useMemo(() => {
    const set = new Set<string>();
    existingTombos.forEach((norm) => {
      if (norm) set.add(normalizeTombo(norm));
    });
    return set;
  }, [existingTombos]);

  const evaluatedRows = useMemo<PreviewRowEvaluated[]>(() => {
    const seenInImport = new Set<string>();
    return rawRows.map((row) => {
      const norm = normalizeTombo(row.tombo);
      if (existingTomboSet.has(norm)) {
        return {
          ...row,
          isDuplicate: true,
          duplicateReason: 'Tombo já cadastrado no sistema',
        };
      }
      if (seenInImport.has(norm)) {
        return {
          ...row,
          isDuplicate: true,
          duplicateReason: 'Tombo duplicado nos arquivos selecionados',
        };
      }
      seenInImport.add(norm);
      return { ...row, isDuplicate: false };
    });
  }, [rawRows, existingTomboSet]);

  const validRows = useMemo(
    () => evaluatedRows.filter((r) => !r.isDuplicate),
    [evaluatedRows],
  );
  const duplicateRowsCount = evaluatedRows.length - validRows.length;

  const newLocalsToCreate = useMemo(() => {
    const existingKeys = new Set<string>();
    sectors.forEach((s) => {
      if (s.nome) existingKeys.add(s.nome.trim().toLowerCase());
      if (s.localizacaoPadrao) existingKeys.add(s.localizacaoPadrao.trim().toLowerCase());
      (s.subSetores || []).forEach((sub) => {
        if (sub) existingKeys.add(sub.trim().toLowerCase());
      });
    });

    const pending = new Map<string, { nome: string; localizacaoPadrao: string }>();
    validRows.forEach((row) => {
      const setorName = row.setor.trim();
      const localName = row.localizacaoFisica.trim();

      if (setorName && setorName.toLowerCase() !== 'sem setor') {
        const key = setorName.toLowerCase();
        if (!existingKeys.has(key) && !pending.has(key)) {
          pending.set(key, {
            nome: setorName.slice(0, LIMITS.NAME_MAX),
            localizacaoPadrao: (localName || setorName).slice(0, LIMITS.LOCALIZACAO_MAX),
          });
        }
      }

      if (localName && !setorName) {
        const localKey = localName.toLowerCase();
        if (!existingKeys.has(localKey) && !pending.has(localKey)) {
          pending.set(localKey, {
            nome: localName.slice(0, LIMITS.NAME_MAX),
            localizacaoPadrao: localName.slice(0, LIMITS.LOCALIZACAO_MAX),
          });
        }
      }
    });

    return Array.from(pending.values());
  }, [validRows, sectors]);

  const { sortedItems: sortedPreview, sortConfig, toggleSort } = useTableSort<
    PreviewRowEvaluated,
    PreviewSortKey
  >(evaluatedRows, {
    tombo: (r) => r.tombo,
    descricao: (r) => r.descricao,
    setor: (r) => r.setor,
    localizacaoFisica: (r) => r.localizacaoFisica,
    estadoBem: (r) => r.estadoBem,
    statusBem: (r) => r.statusBem,
    sourceFile: (r) => r.sourceFile,
    isDuplicate: (r) => (r.isDuplicate ? 1 : 0),
  });

  if (!isOpen) return null;

  const handleFilesChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    setParseError(null);
    setImportError(null);
    setImportSummary(null);

    try {
      const result = await parseMultipleSpreadsheetFiles(files);
      setFileNames((prev) => Array.from(new Set([...prev, ...files.map((f) => f.name)])));
      setRawRows((prev) => [...prev, ...result.rows]);
      setWarnings((prev) => [...prev, ...result.warnings]);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'Erro ao ler planilhas.');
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
    let totalAssets = 0;
    let totalSectors = 0;
    let totalServerSkipped = 0;

    try {
      const chunkSize = 1000;
      for (let i = 0; i < validRows.length; i += chunkSize) {
        const chunk = validRows.slice(i, i + chunkSize).map((row) => ({
          setor: row.setor,
          descricao: row.descricao,
          dataTombamento: row.dataTombamento,
          tombo: row.tombo,
          numeroNotaFiscal: row.numeroNotaFiscal,
          dataNf: row.dataNf,
          notaEmpenho: row.notaEmpenho,
          status: row.status,
          placa: row.placa,
          chassi: row.chassi,
          localizacaoFisica: row.localizacaoFisica,
          estadoBem: row.estadoBem,
          statusBem: row.statusBem,
        }));

        const res = await api.importAssetsBulk(workspaceId, chunk);
        totalAssets += res.assetsCount;
        totalSectors += res.sectorsCount;
        totalServerSkipped += res.skippedDuplicates;
      }

      setImportSummary({
        assetsCount: totalAssets,
        sectorsCount: totalSectors,
        skippedDuplicates: duplicateRowsCount + totalServerSkipped,
      });
      setRawRows([]);
      setFileNames([]);
      setWarnings([]);
      await fetchTombos();
      await onImportSuccess?.();
    } catch (error) {
      setImportError(
        error instanceof ApiClientError || error instanceof Error
          ? error.message
          : 'Erro ao gravar registros no banco de dados.',
      );
    } finally {
      setImporting(false);
    }
  };

  const handleExport = async (format: 'xlsx' | 'csv') => {
    setExporting(format);
    setExportError(null);
    try {
      const res = await api.queryAssets(workspaceId, { limit: 100000, offset: 0 });
      if (format === 'xlsx') {
        exportAssetsToExcel(res.items);
      } else {
        exportAssetsToCSV(res.items);
      }
    } catch (error) {
      setExportError(
        error instanceof ApiClientError || error instanceof Error
          ? error.message
          : 'Erro ao consultar bens patrimoniais para exportação.',
      );
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
      <div className="w-full max-w-5xl rounded-xl bg-white border border-slate-200 shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div className="flex items-center gap-4">
            <h3 className="text-base font-bold text-slate-900">Importação e Exportação de Dados</h3>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setTab('import')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  tab === 'import' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Importar Excel / CSV
              </button>
              <button
                type="button"
                onClick={() => setTab('export')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  tab === 'export' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Exportar Dados
              </button>
            </div>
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
          {tab === 'import' ? (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-4 rounded-lg border border-slate-200 bg-slate-50">
                <div>
                  <p className="text-sm font-semibold text-slate-900">Modelo de Planilha Padrão</p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Colunas suportadas: {ASSET_COLUMNS_HEADERS.join(', ')}. Tombos duplicados são bloqueados e novos locais são cadastrados automaticamente.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => downloadTemplateSpreadsheet('xlsx')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Modelo .xlsx
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadTemplateSpreadsheet('csv')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Modelo .csv
                  </button>
                </div>
              </div>

              <label className="flex flex-col items-center justify-center border-2 border-dashed border-[#B8DFC7] rounded-xl p-7 hover:border-[#006E3A] hover:bg-[#E8F5ED]/60 transition-colors cursor-pointer">
                <Upload className="w-8 h-8 text-[#006E3A] mb-2" />
                <span className="text-sm font-semibold text-slate-900 text-center">
                  {fileNames.length > 0
                    ? `${fileNames.length} arquivo(s) carregado(s): ${fileNames.join(', ')} (clique para adicionar mais)`
                    : 'Clique para selecionar um ou múltiplos arquivos .xlsx, .xls ou .csv'}
                </span>
                <span className="text-xs text-slate-500 mt-1">
                  {loadingTombos
                    ? 'Sincronizando tombos cadastrados para validação de duplicidade...'
                    : `Seleção múltipla habilitada · Validação de tombo único contra ${existingTombos.length} registros`}
                </span>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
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
                      Importação concluída: {importSummary.assetsCount} bens adicionados.
                    </p>
                    <p>
                      {importSummary.sectorsCount > 0
                        ? `${importSummary.sectorsCount} novo(s) local(is) cadastrado(s) automaticamente em Setores.`
                        : 'Todos os locais já existiam no cadastro.'}
                      {importSummary.skippedDuplicates > 0
                        ? ` ${importSummary.skippedDuplicates} registro(s) com tombo duplicado foram ignorados.`
                        : ''}
                    </p>
                  </div>
                </div>
              )}

              {warnings.length > 0 && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1 max-h-28 overflow-y-auto">
                  <p className="font-semibold">Avisos de leitura ({warnings.length}):</p>
                  {warnings.slice(0, 10).map((w, i) => (
                    <p key={i}>{w}</p>
                  ))}
                </div>
              )}

              {evaluatedRows.length > 0 && (
                <div className="space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="text-xs text-slate-700 space-y-0.5">
                      <p className="text-sm font-semibold text-slate-900">
                        Pré-visualização ({validRows.length} válidos · {duplicateRowsCount} duplicados ignorados)
                      </p>
                      {newLocalsToCreate.length > 0 && (
                        <p className="text-[#006E3A] font-medium">
                          +{newLocalsToCreate.length} novo(s) local(is) serão adicionados automaticamente:{' '}
                          {newLocalsToCreate
                            .slice(0, 4)
                            .map((l) => l.nome)
                            .join(', ')}
                          {newLocalsToCreate.length > 4 ? '...' : ''}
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
                          <SortableTh label="Tombo" sortKey="tombo" sortConfig={sortConfig} onSort={toggleSort} className="px-3 py-2" />
                          <SortableTh label="Validação" sortKey="isDuplicate" sortConfig={sortConfig} onSort={toggleSort} className="px-3 py-2" />
                          <SortableTh label="Descrição" sortKey="descricao" sortConfig={sortConfig} onSort={toggleSort} className="px-3 py-2" />
                          <SortableTh label="Setor" sortKey="setor" sortConfig={sortConfig} onSort={toggleSort} className="px-3 py-2" />
                          <SortableTh label="Local" sortKey="localizacaoFisica" sortConfig={sortConfig} onSort={toggleSort} className="px-3 py-2" />
                          <SortableTh label="Estado" sortKey="estadoBem" sortConfig={sortConfig} onSort={toggleSort} className="px-3 py-2" />
                          <SortableTh label="Status do Bem" sortKey="statusBem" sortConfig={sortConfig} onSort={toggleSort} className="px-3 py-2" />
                          <SortableTh label="Arquivo" sortKey="sourceFile" sortConfig={sortConfig} onSort={toggleSort} className="px-3 py-2" />
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {sortedPreview.slice(0, 60).map((row, idx) => (
                          <tr
                            key={`${row.sourceFile}-${row.rowNumber}-${idx}`}
                            className={row.isDuplicate ? '!bg-red-50/80 text-slate-500' : 'odd:bg-white even:bg-[#F3F9F5] hover:bg-[#E6F3EB]'}
                          >
                            <td className="px-3 py-2 font-mono-tabular font-medium text-slate-900 whitespace-nowrap">
                              {row.tombo}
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
                            <td className="px-3 py-2 text-slate-700 max-w-[200px] truncate">{row.descricao}</td>
                            <td className="px-3 py-2 text-slate-600 whitespace-nowrap">{row.setor}</td>
                            <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                              {row.localizacaoFisica || '—'}
                            </td>
                            <td className="px-3 py-2 text-slate-700 capitalize whitespace-nowrap">{row.estadoBem}</td>
                            <td className="px-3 py-2 text-slate-700 capitalize whitespace-nowrap">{row.statusBem}</td>
                            <td className="px-3 py-2 text-slate-500 max-w-[140px] truncate">{row.sourceFile}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="space-y-4">
              {exportError && (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{exportError}</span>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-5 rounded-xl border border-slate-200 bg-white flex flex-col justify-between">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">Exportar Planilha Excel (.xlsx)</h4>
                    <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                      Gera arquivo Excel nativo com todas as colunas cadastrais para{' '}
                      <strong className="font-mono-tabular">{totalAssetsCount}</strong> bens patrimoniais.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={totalAssetsCount === 0 || exporting !== null}
                    onClick={() => void handleExport('xlsx')}
                    className="mt-5 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#006E3A] rounded-lg hover:bg-[#00572E] disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    {exporting === 'xlsx' ? 'Consultando e gerando...' : 'Baixar Excel (.xlsx)'}
                  </button>
                </div>

                <div className="p-5 rounded-xl border border-slate-200 bg-white flex flex-col justify-between">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900">Exportar Arquivo CSV (.csv)</h4>
                    <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                      Formato tabular delimitado por ponto e vírgula em UTF-8 compatível com Excel e sistemas públicos.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={totalAssetsCount === 0 || exporting !== null}
                    onClick={() => void handleExport('csv')}
                    className="mt-5 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    {exporting === 'csv' ? 'Consultando e gerando...' : 'Baixar CSV (.csv)'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
