export type WorkspaceRole = 'admin' | 'comissao' | 'auditor';
export type EstadoBem = 'ótimo' | 'bom' | 'regular' | 'péssimo';
export type StatusBem = 'em uso' | 'defeito' | 'em manutenção' | 'ocioso' | 'leilão';
export type StatusAdministrativo = 'Tombado' | 'Em Processo' | 'Transferido' | 'Baixado';
export type CommissionStatus = 'ativa' | 'planejada' | 'concluída';
export type ScheduleStatus = 'pendente' | 'em_andamento' | 'concluida';
export type AuditSessionStatus = 'ativa' | 'encerrada';
export type AuditOutcome =
  | 'conferido'
  | 'conferido_manual'
  | 'divergencia'
  | 'nao_localizado'
  | 'pendente';

export type DateValue = string | Date | { toMillis?: () => number; toDate?: () => Date } | null;

export const ESTADOS_BEM: EstadoBem[] = ['ótimo', 'bom', 'regular', 'péssimo'];
export const STATUS_BEM: StatusBem[] = ['em uso', 'defeito', 'em manutenção', 'ocioso', 'leilão'];
export const STATUS_ADMINISTRATIVO: StatusAdministrativo[] = ['Tombado', 'Em Processo', 'Transferido', 'Baixado'];

export const LIMITS = {
  NAME_MAX: 120,
  SECTOR_CODE_MAX: 30,
  DESC_MAX: 300,
  TOMBO_MAX: 60,
  NF_MAX: 60,
  EMPENHO_MAX: 60,
  LOCALIZACAO_MAX: 160,
  PLACA_MAX: 30,
  CHASSI_MAX: 50,
  PORTARIA_MAX: 80,
  OBJECTIVE_MAX: 500,
  REPORT_TEXT_MAX: 1000,
  OBSERVACAO_MAX: 400,
  MEMBERS_ARRAY_MAX: 1000,
  SUBSETORES_ARRAY_MAX: 50,
} as const;

export interface Workspace {
  id: string;
  name: string;
  ownerId: string;
  seededDemo: boolean;
  createdAt?: DateValue;
  updatedAt?: DateValue;
}

export interface Servidor {
  id: string;
  matricula: string;
  nome: string;
  qra?: string;
  telefone?: string;
  unidade?: string;
  cargo?: string;
  setorId?: string;
  setorNome?: string;
  ramal?: string;
  ativo?: boolean;
  createdBy: string;
  createdAt?: DateValue;
  updatedAt?: DateValue;
}

export interface Sector {
  id: string;
  codigo: string;
  nome: string;
  subSetores?: string[];
  localizacaoPadrao?: string;
  responsavelId?: string;
  responsavelNome?: string;
  responsavelMatricula?: string;
  descricao?: string;
  qrToken: string;
  createdBy: string;
  createdAt?: DateValue;
  updatedAt?: DateValue;
}

export interface Asset {
  id: string;
  setor: string;
  setorId?: string;
  descricao: string;
  dataTombamento?: string;
  tombo: string;
  numeroNotaFiscal?: string;
  dataNf?: string;
  notaEmpenho?: string;
  status: string;
  valorLiquido?: number;
  placa?: string;
  chassi?: string;
  localizacaoFisica?: string;
  estadoBem: EstadoBem;
  statusBem: StatusBem;
  responsavelId?: string;
  responsavelNome?: string;
  createdBy: string;
  createdAt?: DateValue;
  updatedAt?: DateValue;
}

export interface Stage2WaiverInfo {
  waived: boolean;
  motivo: string;
  waivedBy: string;
  waivedAt: string;
}

export interface Commission {
  id: string;
  ano?: string;
  nome: string;
  portaria?: string;
  presidenteNome: string;
  presidenteId?: string;
  membrosNomes: string[];
  membrosIds?: string[];
  dataInicio?: string;
  dataFim?: string;
  objetivo?: string;
  status: CommissionStatus;
  shareToken?: string;
  stage2Token?: string;
  stage2Waivers?: Record<string, Stage2WaiverInfo>;
  createdBy: string;
  createdAt?: DateValue;
  updatedAt?: DateValue;
}

export interface CommissionSchedule {
  id: string;
  commissionId: string;
  titulo: string;
  setorNome?: string;
  responsavelNome: string;
  dataInicio?: string;
  dataFim?: string;
  dataPrevista: string;
  dataConclusao?: string;
  status: ScheduleStatus;
  observacoes?: string;
  createdBy: string;
  createdAt?: DateValue;
  updatedAt?: DateValue;
}

export interface ActivityReport {
  id: string;
  commissionId: string;
  commissionNome: string;
  dataRelatorio: string;
  setorNome: string;
  responsavelNome: string;
  atividadeExecutada: string;
  bensConferidos: number;
  bensConferidosManual?: number;
  bensNaoLocalizados?: number;
  auditSessionId?: string;
  pendencias?: string;
  parecer: string;
  createdBy: string;
  createdAt?: DateValue;
}

export interface AuditSession {
  id: string;
  titulo: string;
  commissionId?: string;
  commissionNome?: string;
  setorId?: string;
  setorNome: string;
  responsavelEquipe: string;
  integrantesNomes?: string[];
  shareToken: string;
  status: AuditSessionStatus;
  createdBy: string;
  createdAt?: DateValue;
  updatedAt?: DateValue;
}

export interface AuditCheck {
  id: string;
  assetId: string;
  tombo: string;
  descricao: string;
  setor: string;
  localizacaoEncontrada?: string;
  estadoBem: EstadoBem;
  statusBem: StatusBem;
  resultado: AuditOutcome;
  conferidoPor: string;
  conferidoUid: string;
  observacao?: string;
  checkedAt?: DateValue;
  validadoEtapa2?: boolean;
  validadoPor?: string;
  validadoUid?: string;
  validadoEm?: DateValue;
  observacaoEtapa2?: string;
}

export type UntaggedAssetStatus = 'pendente' | 'vinculado';

export interface UntaggedAsset {
  id: string;
  workspaceId?: string;
  sessionId: string;
  setorId?: string;
  setorNome: string;
  descricao: string;
  localizacaoFisica?: string;
  estadoBem: EstadoBem;
  statusBem: StatusBem;
  observacao?: string;
  conferidoPor: string;
  linkedAssetId?: string;
  linkedTombo?: string;
  status: UntaggedAssetStatus;
  createdAt?: DateValue;
  updatedAt?: DateValue;
}

export interface AuditLogEntry {
  id: string;
  workspaceId: string;
  entityType: string;
  entityId: string;
  entityLabel: string;
  action: string;
  actorUid: string;
  actorEmail: string;
  motivo: string;
  details: Record<string, unknown>;
  createdAt?: DateValue;
}

export interface AssetTransfer {
  id: string;
  workspaceId?: string;
  sessionId?: string;
  commissionId?: string;
  commissionNome?: string;
  assetId: string;
  tombo: string;
  descricao: string;
  setorOrigemId?: string;
  setorOrigemNome: string;
  localOrigem?: string;
  setorDestinoId?: string;
  setorDestinoNome: string;
  localDestino: string;
  estadoBem: EstadoBem;
  statusBem: StatusBem;
  conferidoPor: string;
  conferidoUid?: string;
  observacao?: string;
  transferredAt?: DateValue;
}

export interface AssetLocationBucket {
  setorId: string;
  setor: string;
  localizacaoFisica: string;
  count: number;
}

export interface AssetClassificationBucket {
  setorId: string;
  setor: string;
  estadoBem: string;
  statusBem: string;
  count: number;
}

export function toMillis(val?: DateValue): number {
  if (!val) return 0;
  if (typeof val === 'string') return Date.parse(val) || 0;
  if (val instanceof Date) return val.getTime();
  if (typeof val.toMillis === 'function') return val.toMillis();
  if (typeof val.toDate === 'function') return val.toDate().getTime();
  return 0;
}

export function toDateObj(val?: DateValue): Date | null {
  const ms = toMillis(val);
  return ms > 0 ? new Date(ms) : null;
}

export function generateToken(length = 24): string {
  const pool = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  const buf = new Uint8Array(length);
  crypto.getRandomValues(buf);
  let out = '';
  for (let i = 0; i < buf.length; i++) {
    out += pool[buf[i] % pool.length];
  }
  return out;
}

export function formatDateBR(iso?: string): string {
  if (!iso) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (match) return `${match[3]}/${match[2]}/${match[1]}`;
  return iso;
}

export function normalizeTombo(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, '');
}

export function normalizeServidorNome(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map(
      (part) =>
        part.charAt(0).toLocaleUpperCase('pt-BR') +
        part.slice(1).toLocaleLowerCase('pt-BR'),
    )
    .join(' ');
}

export function normalizeServidorQra(raw?: string | null): string {
  return (raw || '').trim().replace(/\s+/g, ' ').toLocaleUpperCase('pt-BR');
}
