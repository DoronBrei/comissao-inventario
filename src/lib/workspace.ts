import { WorkspaceRole } from '../types';
import { api } from './api';

export async function ensureUserWorkspace(): Promise<{
  workspaceId: string;
  role: WorkspaceRole;
  workspaceName: string;
}> {
  const res = await api.ensureWorkspace();
  return {
    workspaceId: res.workspaceId,
    role: res.role,
    workspaceName: res.workspaceName,
  };
}

export async function joinWorkspaceViaLink(params: {
  workspaceId: string;
  inviteToken: string;
  auditId?: string | null;
  sectorId?: string | null;
  commissionId?: string | null;
}): Promise<{ workspaceId: string; role: WorkspaceRole }> {
  const res = await api.joinWorkspace(params);
  return {
    workspaceId: res.workspaceId,
    role: res.role,
  };
}

export async function seedInitialDemoData(workspaceId: string): Promise<void> {
  await api.seedDemo(workspaceId);
}
