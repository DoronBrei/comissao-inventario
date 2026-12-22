import * as XLSX from 'xlsx';
import {
  Asset,
  ESTADOS_BEM,
  EstadoBem,
  LIMITS,
  STATUS_BEM,
  StatusBem,
} from '../types';

export interface AssetRowInput {
  sourceFile: string;
  rowNumber: number;
  setor: string;
  descricao: string;
  dataTombamento: string;
  tombo: string;
  numeroNotaFiscal: string;
  dataNf: string;
  notaEmpenho: string;
  status: string;
  placa: string;
  chassi: string;
  localizacaoFisica: string;
  estadoBem: EstadoBem;
  statusBem: StatusBem;
}

export const ASSET_COLUMNS_HEADERS = [
  'setor',
  'descrição',
  'data tombamento',
  'tombo',
  'numero nota fiscal',
  'data nf',
  'nota empenho',
  'status',
  'placa',
  'chassi',
  'localização física',
  'estado do bem',
  'status do bem',
] as const;

function normalizeHeader(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeDate(raw: unknown): string {
  if (!raw) return '';
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }
  const str = String(raw).trim();
  const brMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(str);
  if (brMatch) {
    return `${brMatch[3]}-${brMatch[2].padStart(2, '0')}-${brMatch[1].padStart(2, '0')}`;
  }
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(str);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  return str.slice(0, 20);
}

function normalizeEstadoBem(raw: unknown): EstadoBem {
  const norm = normalizeHeader(String(raw ?? ''));
  if (norm === 'otimo') return 'ótimo';
  if (norm === 'bom') return 'bom';
  if (norm === 'regular') return 'regular';
  if (norm === 'pessimo') return 'péssimo';
  return 'bom';
}

function normalizeStatusBem(raw: unknown): StatusBem {
  const norm = normalizeHeader(String(raw ?? ''));
  if (norm.includes('uso')) return 'em uso';
  if (norm.includes('defeito')) return 'defeito';
  if (norm.includes('manutencao')) return 'em manutenção';
  if (norm.includes('ocioso')) return 'ocioso';
  if (norm.includes('leilao')) return 'leilão';
  return 'em uso';
}

function findColumnValue(row: Record<string, unknown>, aliases: string[]): unknown {
  const entries = Object.entries(row);
  for (const [key, val] of entries) {
    const normKey = normalizeHeader(key);
    if (aliases.includes(normKey)) {
      return val;
    }
  }
  return '';
}

export async function parseSpreadsheetFile(file: File): Promise<{
  rows: AssetRowInput[];
  warnings: string[];
}> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    return { rows: [], warnings: [`${file.name}: nenhuma planilha encontrada no arquivo.`] };
  }

  const sheet = workbook.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
  const warnings: string[] = [];
  const parsed: AssetRowInput[] = [];

  rawRows.forEach((row, index) => {
    const rowNumber = index + 2;
    const rawSetor = String(
      findColumnValue(row, ['setor', 'departamento', 'unidade']),
    )
      .trim()
      .slice(0, LIMITS.NAME_MAX);
    const rawLocal = String(
      findColumnValue(row, ['local', 'localizacao fisica', 'localizacao', 'sala', 'local fisico']),
    )
      .trim()
      .slice(0, LIMITS.LOCALIZACAO_MAX);
    const descricao = String(
      findColumnValue(row, ['descricao', 'descricao do bem', 'bem', 'item']),
    )
      .trim()
      .slice(0, LIMITS.DESC_MAX);
    const tombo = String(
      findColumnValue(row, ['tombo', 'tombamento', 'numero tombo', 'patrimonio', 'codigo']),
    )
      .trim()
      .slice(0, LIMITS.TOMBO_MAX);

    if (!descricao && !tombo) {
      warnings.push(`${file.name} (linha ${rowNumber}): ignorada por ausência de descrição e tombo.`);
      return;
    }

    if (!tombo) {
      warnings.push(`${file.name} (linha ${rowNumber}): ignorada pois o campo Tombo é obrigatório e único.`);
      return;
    }

    const estadoRaw = findColumnValue(row, ['estado do bem', 'estado', 'conservacao']);
    const statusBemRaw = findColumnValue(row, ['status do bem', 'situacao do bem', 'situacao']);

    const effectiveSetor = (rawSetor || rawLocal || 'Sem Setor').slice(0, LIMITS.NAME_MAX);

    const item: AssetRowInput = {
      sourceFile: file.name,
      rowNumber,
      setor: effectiveSetor,
      descricao: (descricao || `Bem ${tombo}`).slice(0, LIMITS.DESC_MAX),
      dataTombamento: normalizeDate(
        findColumnValue(row, ['data tombamento', 'dt tombamento', 'tombamento data']),
      ),
      tombo,
      numeroNotaFiscal: String(
        findColumnValue(row, ['numero nota fiscal', 'nota fiscal', 'nf', 'num nf', 'n nf']),
      )
        .trim()
        .slice(0, LIMITS.NF_MAX),
      dataNf: normalizeDate(findColumnValue(row, ['data nf', 'data nota fiscal', 'dt nf'])),
      notaEmpenho: String(
        findColumnValue(row, ['nota empenho', 'nota de empenho', 'empenho', 'ne']),
      )
        .trim()
        .slice(0, LIMITS.EMPENHO_MAX),
      status:
        String(findColumnValue(row, ['status', 'status registro', 'situacao cadastral']))
          .trim()
          .slice(0, 40) || 'Tombado',
      placa: String(findColumnValue(row, ['placa', 'placa veiculo']))
        .trim()
        .slice(0, LIMITS.PLACA_MAX),
      chassi: String(findColumnValue(row, ['chassi', 'numero chassi']))
        .trim()
        .slice(0, LIMITS.CHASSI_MAX),
      localizacaoFisica: rawLocal,
      estadoBem: ESTADOS_BEM.includes(normalizeEstadoBem(estadoRaw))
        ? normalizeEstadoBem(estadoRaw)
        : 'bom',
      statusBem: STATUS_BEM.includes(normalizeStatusBem(statusBemRaw))
        ? normalizeStatusBem(statusBemRaw)
        : 'em uso',
    };

    parsed.push(item);
  });

  return { rows: parsed, warnings };
}

export async function parseMultipleSpreadsheetFiles(files: File[]): Promise<{
  rows: AssetRowInput[];
  warnings: string[];
}> {
  const results = await Promise.all(files.map((f) => parseSpreadsheetFile(f)));
  return {
    rows: results.flatMap((r) => r.rows),
    warnings: results.flatMap((r) => r.warnings),
  };
}

function mapAssetToExportRow(asset: Asset): Record<string, string | number> {
  return {
    'setor': asset.setor,
    'descrição': asset.descricao,
    'data tombamento': asset.dataTombamento || '',
    'tombo': asset.tombo,
    'numero nota fiscal': asset.numeroNotaFiscal || '',
    'data nf': asset.dataNf || '',
    'nota empenho': asset.notaEmpenho || '',
    'status': asset.status,
    'placa': asset.placa || '',
    'chassi': asset.chassi || '',
    'localização física': asset.localizacaoFisica || '',
    'estado do bem': asset.estadoBem,
    'status do bem': asset.statusBem,
  };
}

export function exportAssetsToExcel(assets: Asset[], filename = 'patrimonio_export.xlsx'): void {
  const rows = assets.map(mapAssetToExportRow);
  const worksheet = XLSX.utils.json_to_sheet(rows, {
    header: [...ASSET_COLUMNS_HEADERS],
  });
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Patrimônio');
  XLSX.writeFile(workbook, filename);
}

export function exportAssetsToCSV(assets: Asset[], filename = 'patrimonio_export.csv'): void {
  const rows = assets.map(mapAssetToExportRow);
  const worksheet = XLSX.utils.json_to_sheet(rows, {
    header: [...ASSET_COLUMNS_HEADERS],
  });
  const csv = XLSX.utils.sheet_to_csv(worksheet, { FS: ';' });
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadTemplateSpreadsheet(format: 'xlsx' | 'csv'): void {
  const sample: Asset[] = [
    {
      id: 'modelo',
      setor: 'Gerência Administrativa',
      descricao: 'Notebook Corporativo 15.6" i7 16GB',
      dataTombamento: '2026-01-15',
      tombo: 'PAT-2026-00001',
      numeroNotaFiscal: 'NF-10420',
      dataNf: '2026-01-10',
      notaEmpenho: '2026NE000125',
      status: 'Tombado',
      placa: '',
      chassi: '',
      localizacaoFisica: 'Sala Gerente',
      estadoBem: 'ótimo',
      statusBem: 'em uso',
      createdBy: 'template',
    },
  ];
  if (format === 'xlsx') {
    exportAssetsToExcel(sample, 'modelo_importacao_patrimonio.xlsx');
  } else {
    exportAssetsToCSV(sample, 'modelo_importacao_patrimonio.csv');
  }
}
