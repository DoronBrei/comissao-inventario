import {
  ActivityReport,
  Asset,
  AssetClassificationBucket,
  AssetLocationBucket,
  AssetTransfer,
  AuditCheck,
  AuditLogEntry,
  AuditSession,
  Commission,
  CommissionSchedule,
  Sector,
  Servidor,
  UntaggedAsset,
  WorkspaceRole,
} from '../types';
import { authFetch } from './firebase';

export class ApiClientError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function parseJson<T>(res: Response): Promise<T> {
  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    // Non-JSON response
  }
  if (!res.ok) {
    const msg =
      payload && typeof payload === 'object' && 'error' in payload && typeof (payload as { error?: unknown }).error === 'string'
        ? (payload as { error: string }).error
        : `Erro HTTP ${res.status}`;
    throw new ApiClientError(res.status, msg);
  }
  return payload as T;
}

export interface BootstrapResponse {
  workspace: {
    id: string;
    name: string;
    ownerId: string;
    seededDemo: boolean;
  };
  role: WorkspaceRole;
  sectors: Sector[];
  servidores: Servidor[];
  commissions: Commission[];
  schedules: CommissionSchedule[];
  activityReports: ActivityReport[];
  auditSessions: AuditSession[];
  totalAssetsCount: number;
  assets: Asset[];
  assetCountsBySector: Record<string, number>;
  assetLocationBuckets: AssetLocationBucket[];
  assetClassificationBuckets: AssetClassificationBucket[];
  checksBySession: Record<string, AuditCheck[]>;
  assetTransfers: AssetTransfer[];
}

export interface PublicAuditBootstrapResponse {
  workspaceId: string;
  workspaceName: string;
  mode: 'audit' | 'sector';
  session: AuditSession | null;
  sector: Sector | null;
  sectors: Sector[];
  commissions: Commission[];
  servidores: Servidor[];
  assets: Asset[];
  checks: AuditCheck[];
  untaggedAssets: UntaggedAsset[];
  transfers?: AssetTransfer[];
}

export interface PublicCommissionBootstrapResponse {
  workspaceId: string;
  workspaceName: string;
  commission: Commission;
  sectors: Sector[];
  servidores: Servidor[];
  assetLocationBuckets: AssetLocationBucket[];
  auditSessions: AuditSession[];
  checksBySession: Record<string, AuditCheck[]>;
}

export interface OpenCommissionSectorResponse {
  session: AuditSession;
  sector: Sector;
  assets: Asset[];
  checks: AuditCheck[];
  untaggedAssets: UntaggedAsset[];
  transfers?: AssetTransfer[];
}

export interface ConfirmTransferResponse {
  transfer: AssetTransfer;
  check: AuditCheck;
  updatedAsset: Asset;
  updatedSector?: Sector | null;
}

export const api = {
  async ensureWorkspace(): Promise<{
    workspaceId: string;
    workspaceName: string;
    role: WorkspaceRole;
    seededDemo: boolean;
  }> {
    const res = await authFetch('/api/workspace/ensure', { method: 'POST' });
    return parseJson(res);
  },

  async joinWorkspace(params: {
    workspaceId: string;
    inviteToken: string;
    auditId?: string | null;
    sectorId?: string | null;
    commissionId?: string | null;
  }): Promise<{ workspaceId: string; workspaceName: string; role: WorkspaceRole }> {
    const res = await authFetch('/api/workspace/join', {
      method: 'POST',
      body: JSON.stringify(params),
    });
    return parseJson(res);
  },

  async getBootstrap(workspaceId: string): Promise<BootstrapResponse> {
    const res = await authFetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/bootstrap`);
    return parseJson(res);
  },

  async seedDemo(workspaceId: string): Promise<{ alreadySeeded: boolean }> {
    const res = await authFetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/seed-demo`, {
      method: 'POST',
    });
    return parseJson(res);
  },

  async queryAssets(
    workspaceId: string,
    params: {
      search?: string;
      setor?: string;
      setorId?: string;
      estado?: string;
      statusBem?: string;
      sortBy?: string;
      sortDir?: string;
      limit?: number;
      offset?: number;
    },
  ): Promise<{ items: Asset[]; totalFiltered: number }> {
    const sp = new URLSearchParams();
    if (params.search) sp.set('search', params.search);
    if (params.setor) sp.set('setor', params.setor);
    if (params.setorId) sp.set('setorId', params.setorId);
    if (params.estado) sp.set('estado', params.estado);
    if (params.statusBem) sp.set('statusBem', params.statusBem);
    if (params.sortBy) sp.set('sortBy', params.sortBy);
    if (params.sortDir) sp.set('sortDir', params.sortDir);
    if (params.limit !== undefined) sp.set('limit', String(params.limit));
    if (params.offset !== undefined) sp.set('offset', String(params.offset));
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/assets?${sp.toString()}`,
    );
    return parseJson(res);
  },

  async getWorkspaceTombos(workspaceId: string): Promise<string[]> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/assets/tombos`,
    );
    const data = await parseJson<{ tombos: string[] }>(res);
    return data.tombos;
  },

  async createAsset(workspaceId: string, payload: Record<string, unknown>): Promise<Asset> {
    const res = await authFetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/assets`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async updateAsset(
    workspaceId: string,
    assetId: string,
    payload: Record<string, unknown>,
  ): Promise<Asset> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/assets/${encodeURIComponent(assetId)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    );
    return parseJson(res);
  },

  async deleteAsset(workspaceId: string, assetId: string): Promise<void> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/assets/${encodeURIComponent(assetId)}`,
      { method: 'DELETE' },
    );
    await parseJson(res);
  },

  async importAssetsBulk(
    workspaceId: string,
    rows: Record<string, unknown>[],
  ): Promise<{ assetsCount: number; sectorsCount: number; skippedDuplicates: number }> {
    const res = await authFetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/assets/import`, {
      method: 'POST',
      body: JSON.stringify({ rows }),
    });
    return parseJson(res);
  },

  async createSector(workspaceId: string, payload: Record<string, unknown>): Promise<Sector> {
    const res = await authFetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/sectors`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async updateSector(
    workspaceId: string,
    sectorId: string,
    payload: Record<string, unknown>,
  ): Promise<Sector> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/sectors/${encodeURIComponent(sectorId)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    );
    return parseJson(res);
  },

  async deleteSector(
    workspaceId: string,
    sectorId: string,
    motivo?: string,
  ): Promise<{ ok: boolean; auditLog?: AuditLogEntry }> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/sectors/${encodeURIComponent(sectorId)}`,
      {
        method: 'DELETE',
        body: motivo ? JSON.stringify({ motivo }) : undefined,
      },
    );
    return parseJson(res);
  },

  async getAuditLogs(workspaceId: string): Promise<AuditLogEntry[]> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/audit-logs`,
    );
    const data = await parseJson<{ logs: AuditLogEntry[] }>(res);
    return data.logs;
  },

  async createServidor(workspaceId: string, payload: Record<string, unknown>): Promise<Servidor> {
    const res = await authFetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/servidores`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async updateServidor(
    workspaceId: string,
    servidorId: string,
    payload: Record<string, unknown>,
  ): Promise<Servidor> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/servidores/${encodeURIComponent(servidorId)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    );
    return parseJson(res);
  },

  async deleteServidor(workspaceId: string, servidorId: string): Promise<void> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/servidores/${encodeURIComponent(servidorId)}`,
      { method: 'DELETE' },
    );
    await parseJson(res);
  },

  async importServidoresBulk(
    workspaceId: string,
    rows: Array<{
      matricula: string;
      nome: string;
      qra?: string;
      telefone?: string;
      unidade?: string;
    }>,
  ): Promise<{
    insertedCount: number;
    skippedDuplicates: number;
    skippedInvalid: number;
    created: Servidor[];
  }> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/servidores/import`,
      {
        method: 'POST',
        body: JSON.stringify({ rows }),
      },
    );
    return parseJson(res);
  },

  async createCommission(
    workspaceId: string,
    payload: Record<string, unknown>,
  ): Promise<Commission> {
    const res = await authFetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/commissions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async updateCommission(
    workspaceId: string,
    commissionId: string,
    payload: Record<string, unknown>,
  ): Promise<Commission> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/commissions/${encodeURIComponent(commissionId)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    );
    return parseJson(res);
  },

  async deleteCommission(workspaceId: string, commissionId: string): Promise<void> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/commissions/${encodeURIComponent(commissionId)}`,
      { method: 'DELETE' },
    );
    await parseJson(res);
  },

  async createSchedule(
    workspaceId: string,
    payload: Record<string, unknown>,
  ): Promise<CommissionSchedule> {
    const res = await authFetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/schedules`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async updateScheduleStatus(
    workspaceId: string,
    scheduleId: string,
    status: string,
  ): Promise<CommissionSchedule> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/schedules/${encodeURIComponent(scheduleId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      },
    );
    return parseJson(res);
  },

  async deleteSchedule(workspaceId: string, scheduleId: string): Promise<void> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/schedules/${encodeURIComponent(scheduleId)}`,
      { method: 'DELETE' },
    );
    await parseJson(res);
  },

  async createReport(
    workspaceId: string,
    payload: Record<string, unknown>,
  ): Promise<ActivityReport> {
    const res = await authFetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/reports`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson(res);
  },

  async deleteReport(workspaceId: string, reportId: string): Promise<void> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/reports/${encodeURIComponent(reportId)}`,
      { method: 'DELETE' },
    );
    await parseJson(res);
  },

  async createAuditSession(
    workspaceId: string,
    payload: Record<string, unknown>,
  ): Promise<AuditSession> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/audit-sessions`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
    return parseJson(res);
  },

  async updateAuditSessionStatus(
    workspaceId: string,
    sessionId: string,
    status: string,
  ): Promise<AuditSession> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/audit-sessions/${encodeURIComponent(sessionId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      },
    );
    return parseJson(res);
  },

  async updateAuditSession(
    workspaceId: string,
    sessionId: string,
    payload: { status?: string; responsavelEquipe?: string; integrantesNomes?: string[] },
  ): Promise<AuditSession> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/audit-sessions/${encodeURIComponent(sessionId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    );
    return parseJson(res);
  },

  async getAuditChecks(workspaceId: string, sessionId: string): Promise<AuditCheck[]> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/audit-sessions/${encodeURIComponent(sessionId)}/checks`,
    );
    const data = await parseJson<{ checks: AuditCheck[] }>(res);
    return data.checks;
  },

  async addSectorLocation(
    workspaceId: string,
    sectorId: string,
    nome: string,
  ): Promise<Sector> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/sectors/${encodeURIComponent(sectorId)}/locations`,
      {
        method: 'POST',
        body: JSON.stringify({ nome }),
      },
    );
    return parseJson(res);
  },

  async getSectorLocationUsage(
    workspaceId: string,
    sectorId: string,
    location: string,
  ): Promise<{ assetsCount: number; checksCount: number; untaggedCount: number }> {
    const sp = new URLSearchParams();
    sp.set('location', location);
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/sectors/${encodeURIComponent(sectorId)}/location-usage?${sp.toString()}`,
    );
    return parseJson(res);
  },

  async mutateSectorLocation(
    workspaceId: string,
    sectorId: string,
    payload: {
      action: 'rename' | 'delete';
      oldLocation: string;
      newLocation?: string;
      applyToAssets?: boolean;
    },
  ): Promise<Sector> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/sectors/${encodeURIComponent(sectorId)}/location-action`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
    return parseJson(res);
  },

  async upsertAuditCheck(
    workspaceId: string,
    sessionId: string,
    assetId: string,
    payload: Record<string, unknown>,
  ): Promise<{ check: AuditCheck; updatedAsset: Asset; updatedSector?: Sector | null }> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/audit-sessions/${encodeURIComponent(sessionId)}/checks/${encodeURIComponent(assetId)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
    );
    return parseJson(res);
  },

  async validateAuditCheckStage2(
    workspaceId: string,
    sessionId: string,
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
  ): Promise<{ check: AuditCheck; updatedAsset: Asset | null; updatedSector?: Sector | null }> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/audit-sessions/${encodeURIComponent(sessionId)}/checks/${encodeURIComponent(assetId)}/validate`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
    return parseJson(res);
  },

  async deleteAuditCheck(
    workspaceId: string,
    sessionId: string,
    assetId: string,
  ): Promise<void> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/audit-sessions/${encodeURIComponent(sessionId)}/checks/${encodeURIComponent(assetId)}`,
      {
        method: 'DELETE',
      },
    );
    await parseJson(res);
  },

  async getUntaggedAssets(workspaceId: string, sessionId: string): Promise<UntaggedAsset[]> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/audit-sessions/${encodeURIComponent(sessionId)}/untagged-assets`,
    );
    const data = await parseJson<{ items: UntaggedAsset[] }>(res);
    return data.items;
  },

  async createUntaggedAsset(
    workspaceId: string,
    sessionId: string,
    payload: Record<string, unknown>,
  ): Promise<{ item: UntaggedAsset; updatedSector?: Sector | null }> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/audit-sessions/${encodeURIComponent(sessionId)}/untagged-assets`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
    return parseJson(res);
  },

  async linkUntaggedAsset(
    workspaceId: string,
    sessionId: string,
    untaggedId: string,
    payload: { assetId: string; conferidoPor?: string; observacao?: string },
  ): Promise<{
    item: UntaggedAsset;
    check: AuditCheck;
    updatedAsset: Asset;
    updatedSector?: Sector | null;
  }> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/audit-sessions/${encodeURIComponent(sessionId)}/untagged-assets/${encodeURIComponent(untaggedId)}/link`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
    return parseJson(res);
  },

  async deleteUntaggedAsset(
    workspaceId: string,
    sessionId: string,
    untaggedId: string,
  ): Promise<void> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/audit-sessions/${encodeURIComponent(sessionId)}/untagged-assets/${encodeURIComponent(untaggedId)}`,
      { method: 'DELETE' },
    );
    await parseJson(res);
  },

  async getWorkspaceUntaggedAssets(workspaceId: string): Promise<UntaggedAsset[]> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/untagged-assets`,
    );
    const data = await parseJson<{ items: UntaggedAsset[] }>(res);
    return data.items;
  },

  async setCommissionSectorStage2Waiver(
    workspaceId: string,
    commissionId: string,
    sectorId: string,
    payload: { waived: boolean; motivo?: string; waivedBy?: string },
  ): Promise<Commission> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/commissions/${encodeURIComponent(commissionId)}/sectors/${encodeURIComponent(sectorId)}/stage2-waiver`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
    return parseJson(res);
  },

  async openCommissionSectorAudit(
    workspaceId: string,
    commissionId: string,
    sectorId: string,
    responsavelNome: string,
    integrantesNomes?: string[],
  ): Promise<OpenCommissionSectorResponse> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/commissions/${encodeURIComponent(commissionId)}/sectors/${encodeURIComponent(sectorId)}/session`,
      {
        method: 'POST',
        body: JSON.stringify({ responsavelNome, integrantesNomes }),
      },
    );
    return parseJson(res);
  },

  // Public token-validated endpoints (incognito / unauthenticated link access)
  async getPublicCommissionBootstrap(params: {
    workspaceId: string;
    commissionId: string;
    token: string;
  }): Promise<PublicCommissionBootstrapResponse> {
    const sp = new URLSearchParams();
    sp.set('w', params.workspaceId);
    sp.set('comissao', params.commissionId);
    const res = await fetch(`/api/public/commission?${sp.toString()}`, {
      headers: { 'x-audit-token': params.token },
    });
    return parseJson(res);
  },

  async getPublicStage2Bootstrap(params: {
    workspaceId: string;
    commissionId: string;
    token: string;
  }): Promise<PublicCommissionBootstrapResponse> {
    const sp = new URLSearchParams();
    sp.set('w', params.workspaceId);
    sp.set('comissao', params.commissionId);
    const res = await fetch(`/api/public/commission-stage2?${sp.toString()}`, {
      headers: { 'x-audit-token': params.token },
    });
    return parseJson(res);
  },

  async publicOpenCommissionSectorAudit(params: {
    workspaceId: string;
    commissionId: string;
    sectorId: string;
    token: string;
    responsavelNome: string;
    integrantesNomes?: string[];
  }): Promise<OpenCommissionSectorResponse> {
    const res = await fetch(
      `/api/public/commission/${encodeURIComponent(params.workspaceId)}/${encodeURIComponent(params.commissionId)}/sectors/${encodeURIComponent(params.sectorId)}/session`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-audit-token': params.token,
        },
        body: JSON.stringify({
          responsavelNome: params.responsavelNome,
          integrantesNomes: params.integrantesNomes,
        }),
      },
    );
    return parseJson(res);
  },

  async getPublicAuditBootstrap(params: {
    workspaceId: string;
    auditId?: string | null;
    sectorId?: string | null;
    token: string;
  }): Promise<PublicAuditBootstrapResponse> {
    const sp = new URLSearchParams();
    sp.set('w', params.workspaceId);
    if (params.auditId) sp.set('audit', params.auditId);
    if (params.sectorId) sp.set('setor', params.sectorId);
    const res = await fetch(`/api/public/audit?${sp.toString()}`, {
      headers: { 'x-audit-token': params.token },
    });
    return parseJson(res);
  },

  async publicGetAuditChecks(
    workspaceId: string,
    sessionId: string,
    token: string,
  ): Promise<AuditCheck[]> {
    const res = await fetch(
      `/api/public/audit/${encodeURIComponent(workspaceId)}/sessions/${encodeURIComponent(sessionId)}/checks`,
      { headers: { 'x-audit-token': token } },
    );
    const data = await parseJson<{ checks: AuditCheck[] }>(res);
    return data.checks;
  },

  async publicUpsertAuditCheck(
    workspaceId: string,
    sessionId: string,
    assetId: string,
    token: string,
    payload: Record<string, unknown>,
  ): Promise<{ check: AuditCheck; updatedAsset: Asset; updatedSector?: Sector | null }> {
    const res = await fetch(
      `/api/public/audit/${encodeURIComponent(workspaceId)}/sessions/${encodeURIComponent(sessionId)}/checks/${encodeURIComponent(assetId)}`,
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-audit-token': token,
        },
        body: JSON.stringify(payload),
      },
    );
    return parseJson(res);
  },

  async publicValidateAuditCheckStage2(
    workspaceId: string,
    sessionId: string,
    assetId: string,
    token: string,
    payload: {
      validado: boolean;
      validadoPor?: string;
      observacaoEtapa2?: string;
      localizacaoEncontrada?: string;
      estadoBem?: string;
      statusBem?: string;
      resultado?: string;
    },
  ): Promise<{ check: AuditCheck; updatedAsset: Asset | null; updatedSector?: Sector | null }> {
    const res = await fetch(
      `/api/public/audit/${encodeURIComponent(workspaceId)}/sessions/${encodeURIComponent(sessionId)}/checks/${encodeURIComponent(assetId)}/validate`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-audit-token': token,
        },
        body: JSON.stringify(payload),
      },
    );
    return parseJson(res);
  },

  async publicDeleteAuditCheck(
    workspaceId: string,
    sessionId: string,
    assetId: string,
    token: string,
  ): Promise<void> {
    const res = await fetch(
      `/api/public/audit/${encodeURIComponent(workspaceId)}/sessions/${encodeURIComponent(sessionId)}/checks/${encodeURIComponent(assetId)}`,
      {
        method: 'DELETE',
        headers: { 'x-audit-token': token },
      },
    );
    await parseJson(res);
  },

  async publicAddSectorLocation(
    workspaceId: string,
    sectorId: string,
    token: string,
    nome: string,
    sessionId?: string,
  ): Promise<Sector> {
    const res = await fetch(
      `/api/public/audit/${encodeURIComponent(workspaceId)}/sectors/${encodeURIComponent(sectorId)}/locations`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-audit-token': token,
        },
        body: JSON.stringify({ nome, sessionId }),
      },
    );
    return parseJson(res);
  },

  async publicGetUntaggedAssets(
    workspaceId: string,
    sessionId: string,
    token: string,
  ): Promise<UntaggedAsset[]> {
    const res = await fetch(
      `/api/public/audit/${encodeURIComponent(workspaceId)}/sessions/${encodeURIComponent(sessionId)}/untagged-assets`,
      { headers: { 'x-audit-token': token } },
    );
    const data = await parseJson<{ items: UntaggedAsset[] }>(res);
    return data.items;
  },

  async publicCreateUntaggedAsset(
    workspaceId: string,
    sessionId: string,
    token: string,
    payload: Record<string, unknown>,
  ): Promise<{ item: UntaggedAsset; updatedSector?: Sector | null }> {
    const res = await fetch(
      `/api/public/audit/${encodeURIComponent(workspaceId)}/sessions/${encodeURIComponent(sessionId)}/untagged-assets`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-audit-token': token,
        },
        body: JSON.stringify(payload),
      },
    );
    return parseJson(res);
  },

  async publicLinkUntaggedAsset(
    workspaceId: string,
    sessionId: string,
    untaggedId: string,
    token: string,
    payload: { assetId: string; conferidoPor?: string; observacao?: string },
  ): Promise<{
    item: UntaggedAsset;
    check: AuditCheck;
    updatedAsset: Asset;
    updatedSector?: Sector | null;
  }> {
    const res = await fetch(
      `/api/public/audit/${encodeURIComponent(workspaceId)}/sessions/${encodeURIComponent(sessionId)}/untagged-assets/${encodeURIComponent(untaggedId)}/link`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-audit-token': token,
        },
        body: JSON.stringify(payload),
      },
    );
    return parseJson(res);
  },

  async publicDeleteUntaggedAsset(
    workspaceId: string,
    sessionId: string,
    untaggedId: string,
    token: string,
  ): Promise<void> {
    const res = await fetch(
      `/api/public/audit/${encodeURIComponent(workspaceId)}/sessions/${encodeURIComponent(sessionId)}/untagged-assets/${encodeURIComponent(untaggedId)}`,
      {
        method: 'DELETE',
        headers: { 'x-audit-token': token },
      },
    );
    await parseJson(res);
  },

  async lookupAssetCrossSector(
    workspaceId: string,
    params: { query: string; excludeSectorId?: string; excludeSectorName?: string },
  ): Promise<Asset[]> {
    const sp = new URLSearchParams();
    sp.set('q', params.query);
    if (params.excludeSectorId) sp.set('excludeSectorId', params.excludeSectorId);
    if (params.excludeSectorName) sp.set('excludeSectorName', params.excludeSectorName);
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/assets/cross-sector-lookup?${sp.toString()}`,
    );
    const data = await parseJson<{ items: Asset[] }>(res);
    return data.items;
  },

  async publicLookupAssetCrossSector(
    workspaceId: string,
    sessionId: string,
    token: string,
    query: string,
  ): Promise<Asset[]> {
    const sp = new URLSearchParams();
    sp.set('q', query);
    const res = await fetch(
      `/api/public/audit/${encodeURIComponent(workspaceId)}/sessions/${encodeURIComponent(sessionId)}/cross-sector-lookup?${sp.toString()}`,
      { headers: { 'x-audit-token': token } },
    );
    const data = await parseJson<{ items: Asset[] }>(res);
    return data.items;
  },

  async getWorkspaceTransfers(workspaceId: string): Promise<AssetTransfer[]> {
    const res = await authFetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/transfers`);
    const data = await parseJson<{ items: AssetTransfer[] }>(res);
    return data.items;
  },

  async getSessionTransfers(workspaceId: string, sessionId: string): Promise<AssetTransfer[]> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/audit-sessions/${encodeURIComponent(sessionId)}/transfers`,
    );
    const data = await parseJson<{ items: AssetTransfer[] }>(res);
    return data.items;
  },

  async publicGetSessionTransfers(
    workspaceId: string,
    sessionId: string,
    token: string,
  ): Promise<AssetTransfer[]> {
    const res = await fetch(
      `/api/public/audit/${encodeURIComponent(workspaceId)}/sessions/${encodeURIComponent(sessionId)}/transfers`,
      { headers: { 'x-audit-token': token } },
    );
    const data = await parseJson<{ items: AssetTransfer[] }>(res);
    return data.items;
  },

  async confirmCrossSectorTransfer(
    workspaceId: string,
    sessionId: string,
    payload: {
      assetId: string;
      localDestino: string;
      estadoBem?: string;
      statusBem?: string;
      conferidoPor?: string;
      observacao?: string;
    },
  ): Promise<ConfirmTransferResponse> {
    const res = await authFetch(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/audit-sessions/${encodeURIComponent(sessionId)}/transfers`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
    return parseJson(res);
  },

  async publicConfirmCrossSectorTransfer(
    workspaceId: string,
    sessionId: string,
    token: string,
    payload: {
      assetId: string;
      localDestino: string;
      estadoBem?: string;
      statusBem?: string;
      conferidoPor?: string;
      observacao?: string;
    },
  ): Promise<ConfirmTransferResponse> {
    const res = await fetch(
      `/api/public/audit/${encodeURIComponent(workspaceId)}/sessions/${encodeURIComponent(sessionId)}/transfers`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-audit-token': token,
        },
        body: JSON.stringify(payload),
      },
    );
    return parseJson(res);
  },

  async publicCreateReport(
    workspaceId: string,
    sessionId: string,
    token: string,
    payload: Record<string, unknown>,
  ): Promise<ActivityReport> {
    const res = await fetch(
      `/api/public/audit/${encodeURIComponent(workspaceId)}/sessions/${encodeURIComponent(sessionId)}/reports`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-audit-token': token,
        },
        body: JSON.stringify(payload),
      },
    );
    return parseJson(res);
  },
};
