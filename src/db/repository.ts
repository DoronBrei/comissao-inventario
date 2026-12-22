import crypto from 'node:crypto';
import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
import { ensureSchemaInitialized } from './schema-init.ts';
import {
  activityReports,
  assetTransfers,
  assets,
  auditChecks,
  auditLogs,
  auditSessions,
  commissions,
  commissionSchedules,
  sectors,
  servidores,
  untaggedAssets,
  users,
  workspaceMembers,
  workspaces,
} from './schema.ts';

export type WorkspaceRole = 'admin' | 'comissao' | 'auditor';

function makeId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
}

function makeToken(length = 24): string {
  const pool = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += pool[bytes[i] % pool.length];
  }
  return out;
}

function normalizeTombo(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, '');
}

function normalizeServidorNome(raw: string): string {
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

function normalizeServidorQra(raw?: string | null): string {
  return (raw || '').trim().replace(/\s+/g, ' ').toLocaleUpperCase('pt-BR');
}

export class AppHttpError extends Error {
  status: number;
  constructor(status: number, message: string, options?: ErrorOptions) {
    super(message, options);
    this.status = status;
  }
}

function describeDbError(error: unknown): string {
  const errObj = error as { code?: unknown; message?: unknown; cause?: { code?: unknown; message?: unknown } } | null;
  const code =
    typeof errObj?.cause?.code === 'string'
      ? errObj.cause.code
      : typeof errObj?.code === 'string'
        ? errObj.code
        : '';
  const msg =
    typeof errObj?.cause?.message === 'string'
      ? errObj.cause.message
      : typeof errObj?.message === 'string'
        ? errObj.message
        : '';

  if (code === '42P01') {
    return 'As tabelas ainda não existem no PostgreSQL. Tente novamente ou execute drizzle-kit push.';
  }
  if (code === '28P01') {
    return 'Falha de autenticação no PostgreSQL: verifique usuário e senha em DATABASE_URL.';
  }
  if (code === '3D000') {
    return 'O banco informado em DATABASE_URL não existe no servidor PostgreSQL.';
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    return 'Host PostgreSQL não encontrado: revise o endereço em DATABASE_URL.';
  }
  if (code === 'ECONNREFUSED' || code === 'ETIMEDOUT' || msg.toLowerCase().includes('timeout')) {
    return 'Não foi possível conectar ao servidor PostgreSQL (timeout/conexão recusada).';
  }
  return 'Falha ao sincronizar usuário no banco de dados.';
}

export async function upsertUser(uid: string, email: string, displayName: string) {
  try {
    await ensureSchemaInitialized();
    const cleanEmail = (email || 'usuario@local').slice(0, 180);
    const cleanName = (displayName || '').slice(0, 120);
    const [row] = await db
      .insert(users)
      .values({
        uid,
        email: cleanEmail,
        displayName: cleanName,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: cleanEmail,
          displayName: cleanName,
          updatedAt: new Date(),
        },
      })
      .returning();
    return row;
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new AppHttpError(500, describeDbError(error), { cause: error });
  }
}

export async function assertWorkspaceAccess(
  workspaceId: string,
  uid: string,
  requireWrite = false,
): Promise<{ workspace: typeof workspaces.$inferSelect; role: WorkspaceRole }> {
  try {
    const [ws] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId)).limit(1);
    if (!ws) {
      throw new AppHttpError(404, 'Base de dados não encontrada.');
    }

    const [member] = await db
      .select()
      .from(workspaceMembers)
      .where(and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.uid, uid)))
      .limit(1);

    let role: WorkspaceRole | null = null;
    if (ws.ownerId === uid) {
      role = 'admin';
    } else if (member) {
      role = (member.role as WorkspaceRole) || 'auditor';
    }

    if (!role) {
      throw new AppHttpError(403, 'Sem permissão para acessar esta base de dados.');
    }
    if (requireWrite && role !== 'admin' && role !== 'comissao') {
      throw new AppHttpError(403, 'Apenas administradores ou comissão podem alterar este registro.');
    }

    return { workspace: ws, role };
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('Workspace access verification failed:', error);
    throw new AppHttpError(500, 'Falha ao verificar acesso ao banco de dados.', { cause: error });
  }
}

export async function ensureUserWorkspace(params: {
  uid: string;
  email: string;
  displayName: string;
}) {
  const { uid, email, displayName } = params;
  const personalWsId = `ws_${uid.slice(0, 12)}`;

  try {
    await upsertUser(uid, email, displayName);

    const memberships = await db
      .select({
        workspaceId: workspaceMembers.workspaceId,
        role: workspaceMembers.role,
        workspaceName: workspaces.name,
        seededDemo: workspaces.seededDemo,
      })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
      .where(eq(workspaceMembers.uid, uid));

    if (memberships.length > 0) {
      const preferred =
        memberships.find((m) => m.workspaceId === personalWsId) ||
        memberships.find((m) => m.role === 'admin') ||
        memberships.find((m) => m.role === 'comissao') ||
        memberships[0];

      return {
        workspaceId: preferred.workspaceId,
        workspaceName: preferred.workspaceName,
        role: preferred.role as WorkspaceRole,
        seededDemo: preferred.seededDemo,
      };
    }

    // Recover owned workspace if membership row was missing
    const owned = await db
      .select()
      .from(workspaces)
      .where(eq(workspaces.ownerId, uid));

    if (owned.length > 0) {
      const target = owned.find((w) => w.id === personalWsId) || owned[0];
      await db
        .insert(workspaceMembers)
        .values({
          workspaceId: target.id,
          uid,
          email: (email || 'usuario@local').slice(0, 180),
          displayName: (displayName || email || 'Gestor').slice(0, 120),
          role: 'admin',
        })
        .onConflictDoNothing();

      return {
        workspaceId: target.id,
        workspaceName: target.name,
        role: 'admin' as WorkspaceRole,
        seededDemo: target.seededDemo,
      };
    }

    // Create default personal workspace atomically
    const firstName = (displayName || 'Gestão').split(' ')[0] || 'Gestão';
    const workspaceName = `Patrimônio — ${firstName}`.slice(0, 140);

    await db.transaction(async (tx) => {
      await tx
        .insert(workspaces)
        .values({
          id: personalWsId,
          name: workspaceName,
          ownerId: uid,
          seededDemo: false,
        })
        .onConflictDoNothing();

      await tx
        .insert(workspaceMembers)
        .values({
          workspaceId: personalWsId,
          uid,
          email: (email || 'usuario@local').slice(0, 180),
          displayName: (displayName || email || 'Gestor').slice(0, 120),
          role: 'admin',
        })
        .onConflictDoNothing();
    });

    return {
      workspaceId: personalWsId,
      workspaceName,
      role: 'admin' as WorkspaceRole,
      seededDemo: false,
    };
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('ensureUserWorkspace failed:', error);
    throw new AppHttpError(500, 'Erro ao inicializar base de dados do usuário.', { cause: error });
  }
}

export async function joinWorkspaceViaLink(params: {
  uid: string;
  email: string;
  displayName: string;
  workspaceId: string;
  inviteToken: string;
  auditId?: string | null;
  sectorId?: string | null;
  commissionId?: string | null;
}) {
  try {
    await upsertUser(params.uid, params.email, params.displayName);

    const [ws] = await db
      .select()
      .from(workspaces)
      .where(eq(workspaces.id, params.workspaceId))
      .limit(1);
    if (!ws) {
      throw new AppHttpError(404, 'Base patrimonial do link não encontrada.');
    }

    // Check existing membership first (preserve higher roles like admin/comissao)
    const [existing] = await db
      .select()
      .from(workspaceMembers)
      .where(
        and(
          eq(workspaceMembers.workspaceId, params.workspaceId),
          eq(workspaceMembers.uid, params.uid),
        ),
      )
      .limit(1);

    if (ws.ownerId === params.uid) {
      return { workspaceId: ws.id, workspaceName: ws.name, role: 'admin' as WorkspaceRole };
    }
    if (existing) {
      return {
        workspaceId: ws.id,
        workspaceName: ws.name,
        role: (existing.role as WorkspaceRole) || 'auditor',
      };
    }

    // Validate inviteToken against target commission, auditSession, or sector
    let validToken = false;
    if (params.commissionId) {
      const [comm] = await db
        .select()
        .from(commissions)
        .where(
          and(
            eq(commissions.id, params.commissionId),
            eq(commissions.workspaceId, params.workspaceId),
          ),
        )
        .limit(1);
      validToken = Boolean(
        comm &&
          (tokensMatch(comm.shareToken, params.inviteToken) ||
            tokensMatch(comm.stage2Token, params.inviteToken)),
      );
    } else if (params.auditId) {
      const [session] = await db
        .select()
        .from(auditSessions)
        .where(
          and(
            eq(auditSessions.id, params.auditId),
            eq(auditSessions.workspaceId, params.workspaceId),
            eq(auditSessions.shareToken, params.inviteToken),
          ),
        )
        .limit(1);
      validToken = Boolean(session);
    } else if (params.sectorId) {
      const [sec] = await db
        .select()
        .from(sectors)
        .where(
          and(
            eq(sectors.id, params.sectorId),
            eq(sectors.workspaceId, params.workspaceId),
            eq(sectors.qrToken, params.inviteToken),
          ),
        )
        .limit(1);
      validToken = Boolean(sec);
    }

    if (!validToken) {
      throw new AppHttpError(403, 'Link de auditoria ou QR Code inválido.');
    }

    await db
      .insert(workspaceMembers)
      .values({
        workspaceId: params.workspaceId,
        uid: params.uid,
        email: (params.email || 'auditor@local').slice(0, 180),
        displayName: (params.displayName || params.email || 'Auditor de Campo').slice(0, 120),
        role: 'auditor',
        inviteToken: params.inviteToken.slice(0, 64),
        auditId: (params.auditId || '').slice(0, 128),
        sectorId: (params.sectorId || '').slice(0, 128),
      })
      .onConflictDoNothing();

    return {
      workspaceId: ws.id,
      workspaceName: ws.name,
      role: 'auditor' as WorkspaceRole,
    };
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('joinWorkspaceViaLink failed:', error);
    throw new AppHttpError(500, 'Não foi possível ingressar na auditoria compartilhada.', {
      cause: error,
    });
  }
}

export async function getWorkspaceBootstrap(workspaceId: string, uid: string) {
  try {
    const { workspace, role } = await assertWorkspaceAccess(workspaceId, uid, false);

    const [
      sectorRows,
      servidorRows,
      commissionRows,
      scheduleRows,
      reportRows,
      auditSessionRows,
      countRows,
      locationBuckets,
      classificationBuckets,
      allChecksRows,
      transferRows,
    ] = await Promise.all([
      db.select().from(sectors).where(eq(sectors.workspaceId, workspaceId)).orderBy(asc(sectors.nome)),
      db.select().from(servidores).where(eq(servidores.workspaceId, workspaceId)).orderBy(asc(servidores.nome)),
      db.select().from(commissions).where(eq(commissions.workspaceId, workspaceId)).orderBy(desc(commissions.createdAt)),
      db
        .select()
        .from(commissionSchedules)
        .where(eq(commissionSchedules.workspaceId, workspaceId))
        .orderBy(asc(commissionSchedules.dataPrevista)),
      db
        .select()
        .from(activityReports)
        .where(eq(activityReports.workspaceId, workspaceId))
        .orderBy(desc(activityReports.dataRelatorio)),
      db
        .select()
        .from(auditSessions)
        .where(eq(auditSessions.workspaceId, workspaceId))
        .orderBy(desc(auditSessions.updatedAt)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(assets)
        .where(eq(assets.workspaceId, workspaceId)),
      db
        .select({
          setorId: sql<string>`coalesce(${assets.setorId}, '')`,
          setor: assets.setor,
          localizacaoFisica: sql<string>`coalesce(${assets.localizacaoFisica}, '')`,
          count: sql<number>`count(*)::int`,
        })
        .from(assets)
        .where(eq(assets.workspaceId, workspaceId))
        .groupBy(assets.setorId, assets.setor, assets.localizacaoFisica),
      db
        .select({
          setorId: sql<string>`coalesce(${assets.setorId}, '')`,
          setor: assets.setor,
          estadoBem: assets.estadoBem,
          statusBem: assets.statusBem,
          count: sql<number>`count(*)::int`,
        })
        .from(assets)
        .where(eq(assets.workspaceId, workspaceId))
        .groupBy(assets.setorId, assets.setor, assets.estadoBem, assets.statusBem),
      db
        .select()
        .from(auditChecks)
        .where(eq(auditChecks.workspaceId, workspaceId))
        .orderBy(desc(auditChecks.checkedAt)),
      db
        .select()
        .from(assetTransfers)
        .where(eq(assetTransfers.workspaceId, workspaceId))
        .orderBy(desc(assetTransfers.transferredAt)),
    ]);

    const ensuredCommissions = await Promise.all(
      commissionRows.map(async (c) => {
        const needsShare = !(c.shareToken && c.shareToken.trim());
        const needsStage2 = !(c.stage2Token && c.stage2Token.trim());
        if (!needsShare && !needsStage2) return c;
        const nextShare = needsShare ? makeToken(24) : c.shareToken || makeToken(24);
        const nextStage2 = needsStage2 ? makeToken(24) : c.stage2Token || makeToken(24);
        await db
          .update(commissions)
          .set({ shareToken: nextShare, stage2Token: nextStage2 })
          .where(and(eq(commissions.id, c.id), eq(commissions.workspaceId, workspaceId)));
        return { ...c, shareToken: nextShare, stage2Token: nextStage2 };
      }),
    );

    const checksBySession: Record<string, typeof allChecksRows> = {};
    for (const chk of allChecksRows) {
      if (!checksBySession[chk.sessionId]) checksBySession[chk.sessionId] = [];
      checksBySession[chk.sessionId].push(chk);
    }

    const assetCountsBySector: Record<string, number> = {};
    for (const row of locationBuckets) {
      assetCountsBySector[row.setor] = (assetCountsBySector[row.setor] || 0) + row.count;
    }

    return {
      workspace,
      role,
      sectors: sectorRows.map((sec) => ({
        ...sec,
        responsavelNome: sec.responsavelNome ? normalizeServidorNome(sec.responsavelNome) : '',
      })),
      servidores: servidorRows.map((s) => ({
        ...s,
        nome: normalizeServidorNome(s.nome),
        qra: normalizeServidorQra(s.qra),
      })),
      commissions: ensuredCommissions.map((c) => ({
        ...c,
        presidenteNome: normalizeServidorNome(c.presidenteNome),
        membrosNomes: Array.isArray(c.membrosNomes)
          ? c.membrosNomes.map((m) => normalizeServidorNome(m))
          : [],
      })),
      schedules: scheduleRows.map((sc) => ({
        ...sc,
        responsavelNome: normalizeServidorNome(sc.responsavelNome),
      })),
      activityReports: reportRows.map((r) => ({
        ...r,
        responsavelNome: normalizeServidorNome(r.responsavelNome),
      })),
      auditSessions: auditSessionRows,
      totalAssetsCount: countRows[0]?.count ?? 0,
      assets: [],
      assetCountsBySector,
      assetLocationBuckets: locationBuckets,
      assetClassificationBuckets: classificationBuckets,
      checksBySession,
      assetTransfers: transferRows.map((t) => ({
        ...t,
        conferidoPor: normalizeServidorNome(t.conferidoPor),
      })),
    };
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('getWorkspaceBootstrap failed:', error);
    throw new AppHttpError(500, 'Falha ao carregar os dados patrimoniais.', { cause: error });
  }
}

export async function queryAssets(
  workspaceId: string,
  uid: string,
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
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, false);

    const conditions = [eq(assets.workspaceId, workspaceId)];
    const cleanSearch = (params.search || '').trim();
    if (cleanSearch) {
      const pattern = `%${cleanSearch}%`;
      conditions.push(
        or(
          ilike(assets.tombo, pattern),
          ilike(assets.descricao, pattern),
          ilike(assets.localizacaoFisica, pattern),
        )!,
      );
    }

    const cleanSetor = (params.setor || '').trim();
    const cleanSetorId = (params.setorId || '').trim();
    if (cleanSetor && cleanSetor !== 'todos' && cleanSetorId) {
      conditions.push(
        or(
          eq(assets.setorId, cleanSetorId),
          sql`lower(trim(${assets.setor})) = lower(trim(${cleanSetor}))`,
        )!,
      );
    } else if (cleanSetorId) {
      conditions.push(eq(assets.setorId, cleanSetorId));
    } else if (cleanSetor && cleanSetor !== 'todos') {
      conditions.push(sql`lower(trim(${assets.setor})) = lower(trim(${cleanSetor}))`);
    }

    if (params.estado && params.estado !== 'todos') {
      conditions.push(eq(assets.estadoBem, params.estado));
    }
    if (params.statusBem && params.statusBem !== 'todos') {
      conditions.push(eq(assets.statusBem, params.statusBem));
    }

    const dirFn = params.sortDir === 'desc' ? desc : asc;
    let primaryOrder;
    switch (params.sortBy) {
      case 'descricao':
        primaryOrder = dirFn(assets.descricao);
        break;
      case 'setor':
        primaryOrder = dirFn(assets.setor);
        break;
      case 'localizacaoFisica':
        primaryOrder = dirFn(assets.localizacaoFisica);
        break;
      case 'status':
        primaryOrder = dirFn(assets.status);
        break;
      case 'estadoBem':
        primaryOrder = dirFn(assets.estadoBem);
        break;
      case 'statusBem':
        primaryOrder = dirFn(assets.statusBem);
        break;
      case 'tombo':
      default:
        primaryOrder = dirFn(assets.tombo);
        break;
    }

    const limitNum = Math.min(100000, Math.max(1, Number(params.limit || 50)));
    const offsetNum = Math.max(0, Number(params.offset || 0));

    const [items, countRows] = await Promise.all([
      db
        .select()
        .from(assets)
        .where(and(...conditions))
        .orderBy(primaryOrder, asc(assets.id))
        .limit(limitNum)
        .offset(offsetNum),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(assets)
        .where(and(...conditions)),
    ]);

    return {
      items,
      totalFiltered: countRows[0]?.count ?? items.length,
    };
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('queryAssets failed:', error);
    throw new AppHttpError(500, 'Erro ao consultar bens patrimoniais.', { cause: error });
  }
}

export async function getWorkspaceTombos(workspaceId: string, uid: string) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, false);
    const rows = await db
      .select({ tomboNormalized: assets.tomboNormalized })
      .from(assets)
      .where(eq(assets.workspaceId, workspaceId));
    return rows.map((r) => r.tomboNormalized);
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('getWorkspaceTombos failed:', error);
    throw new AppHttpError(500, 'Erro ao consultar tombos cadastrados.', { cause: error });
  }
}

export async function createAsset(
  workspaceId: string,
  uid: string,
  input: {
    setor: string;
    setorId?: string;
    descricao: string;
    dataTombamento?: string;
    tombo: string;
    numeroNotaFiscal?: string;
    dataNf?: string;
    notaEmpenho?: string;
    status?: string;
    valorLiquido?: number;
    placa?: string;
    chassi?: string;
    localizacaoFisica?: string;
    estadoBem: string;
    statusBem: string;
    responsavelId?: string;
    responsavelNome?: string;
  },
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, true);
    const cleanTombo = input.tombo.trim().slice(0, 60);
    const normTombo = normalizeTombo(cleanTombo);
    if (!cleanTombo || !normTombo) {
      throw new AppHttpError(400, 'Número de tombo obrigatório.');
    }

    const [existing] = await db
      .select({ id: assets.id, descricao: assets.descricao })
      .from(assets)
      .where(and(eq(assets.workspaceId, workspaceId), eq(assets.tomboNormalized, normTombo)))
      .limit(1);

    if (existing) {
      throw new AppHttpError(
        409,
        `O tombo "${cleanTombo}" já está cadastrado no bem "${existing.descricao}". O número de tombo deve ser único.`,
      );
    }

    const [created] = await db
      .insert(assets)
      .values({
        id: makeId('bem'),
        workspaceId,
        setor: (input.setor || 'Sem Setor').trim().slice(0, 120),
        setorId: (input.setorId || '').slice(0, 128),
        descricao: input.descricao.trim().slice(0, 300),
        dataTombamento: (input.dataTombamento || '').slice(0, 20),
        tombo: cleanTombo,
        tomboNormalized: normTombo,
        numeroNotaFiscal: (input.numeroNotaFiscal || '').trim().slice(0, 60),
        dataNf: (input.dataNf || '').slice(0, 20),
        notaEmpenho: (input.notaEmpenho || '').trim().slice(0, 60),
        status: (input.status || 'Tombado').trim().slice(0, 40),
        valorLiquido: 0,
        placa: (input.placa || '').trim().toUpperCase().slice(0, 30),
        chassi: (input.chassi || '').trim().toUpperCase().slice(0, 50),
        localizacaoFisica: (input.localizacaoFisica || '').trim().slice(0, 160),
        estadoBem: input.estadoBem,
        statusBem: input.statusBem,
        responsavelId: '',
        responsavelNome: '',
        createdBy: uid,
      })
      .returning();

    return created;
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('createAsset failed:', error);
    throw new AppHttpError(500, 'Erro ao cadastrar bem patrimonial.', { cause: error });
  }
}

export async function updateAsset(
  workspaceId: string,
  uid: string,
  assetId: string,
  input: {
    setor: string;
    setorId?: string;
    descricao: string;
    dataTombamento?: string;
    tombo: string;
    numeroNotaFiscal?: string;
    dataNf?: string;
    notaEmpenho?: string;
    status?: string;
    valorLiquido?: number;
    placa?: string;
    chassi?: string;
    localizacaoFisica?: string;
    estadoBem: string;
    statusBem: string;
    responsavelId?: string;
    responsavelNome?: string;
  },
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, true);
    const cleanTombo = input.tombo.trim().slice(0, 60);
    const normTombo = normalizeTombo(cleanTombo);
    if (!cleanTombo || !normTombo) {
      throw new AppHttpError(400, 'Número de tombo obrigatório.');
    }

    const [dup] = await db
      .select({ id: assets.id, descricao: assets.descricao })
      .from(assets)
      .where(and(eq(assets.workspaceId, workspaceId), eq(assets.tomboNormalized, normTombo)))
      .limit(1);

    if (dup && dup.id !== assetId) {
      throw new AppHttpError(
        409,
        `O tombo "${cleanTombo}" já está cadastrado no bem "${dup.descricao}". O número de tombo deve ser único.`,
      );
    }

    const [updated] = await db
      .update(assets)
      .set({
        setor: (input.setor || 'Sem Setor').trim().slice(0, 120),
        setorId: (input.setorId || '').slice(0, 128),
        descricao: input.descricao.trim().slice(0, 300),
        dataTombamento: (input.dataTombamento || '').slice(0, 20),
        tombo: cleanTombo,
        tomboNormalized: normTombo,
        numeroNotaFiscal: (input.numeroNotaFiscal || '').trim().slice(0, 60),
        dataNf: (input.dataNf || '').slice(0, 20),
        notaEmpenho: (input.notaEmpenho || '').trim().slice(0, 60),
        status: (input.status || 'Tombado').trim().slice(0, 40),
        valorLiquido: 0,
        placa: (input.placa || '').trim().toUpperCase().slice(0, 30),
        chassi: (input.chassi || '').trim().toUpperCase().slice(0, 50),
        localizacaoFisica: (input.localizacaoFisica || '').trim().slice(0, 160),
        estadoBem: input.estadoBem,
        statusBem: input.statusBem,
        responsavelId: '',
        responsavelNome: '',
        updatedAt: new Date(),
      })
      .where(and(eq(assets.id, assetId), eq(assets.workspaceId, workspaceId)))
      .returning();

    if (!updated) throw new AppHttpError(404, 'Bem patrimonial não encontrado.');
    return updated;
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('updateAsset failed:', error);
    throw new AppHttpError(500, 'Erro ao atualizar bem patrimonial.', { cause: error });
  }
}

export async function deleteAsset(workspaceId: string, uid: string, assetId: string) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, true);
    await db
      .delete(assets)
      .where(and(eq(assets.id, assetId), eq(assets.workspaceId, workspaceId)));
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('deleteAsset failed:', error);
    throw new AppHttpError(500, 'Erro ao excluir bem patrimonial.', { cause: error });
  }
}

export interface BulkAssetImportRow {
  setor: string;
  descricao: string;
  dataTombamento?: string;
  tombo: string;
  numeroNotaFiscal?: string;
  dataNf?: string;
  notaEmpenho?: string;
  status?: string;
  valorLiquido?: number;
  placa?: string;
  chassi?: string;
  localizacaoFisica?: string;
  estadoBem: string;
  statusBem: string;
}

export async function importAssetsBulk(
  workspaceId: string,
  uid: string,
  rows: BulkAssetImportRow[],
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, true);
    if (!Array.isArray(rows) || rows.length === 0) {
      return { assetsCount: 0, sectorsCount: 0, skippedDuplicates: 0 };
    }

    const result = await db.transaction(async (tx) => {
      const existingSectors = await tx
        .select()
        .from(sectors)
        .where(eq(sectors.workspaceId, workspaceId));

      const existingKeys = new Set<string>();
      const sectorMap = new Map<
        string,
        { id: string; nome: string; responsavelId: string; responsavelNome: string }
      >();

      for (const s of existingSectors) {
        const info = {
          id: s.id,
          nome: s.nome,
          responsavelId: s.responsavelId || '',
          responsavelNome: s.responsavelNome || '',
        };
        if (s.nome) {
          const k = s.nome.trim().toLowerCase();
          existingKeys.add(k);
          sectorMap.set(k, info);
        }
        if (s.localizacaoPadrao) {
          const lk = s.localizacaoPadrao.trim().toLowerCase();
          existingKeys.add(lk);
          if (!sectorMap.has(lk)) sectorMap.set(lk, info);
        }
        for (const sub of s.subSetores || []) {
          const sk = sub.trim().toLowerCase();
          if (sk) {
            existingKeys.add(sk);
            if (!sectorMap.has(sk)) sectorMap.set(sk, info);
          }
        }
      }

      // Collect missing locais/setores
      const pendingLocals = new Map<string, { nome: string; localizacaoPadrao: string }>();
      for (const row of rows) {
        const setorName = (row.setor || '').trim();
        const localName = (row.localizacaoFisica || '').trim();
        const setorKey = setorName.toLowerCase();
        const localKey = localName.toLowerCase();

        if (setorName && !existingKeys.has(setorKey) && !pendingLocals.has(setorKey)) {
          pendingLocals.set(setorKey, {
            nome: setorName.slice(0, 120),
            localizacaoPadrao: localName.slice(0, 160),
          });
        }
        if (localName && !existingKeys.has(localKey) && !pendingLocals.has(localKey) && !setorName) {
          pendingLocals.set(localKey, {
            nome: localName.slice(0, 120),
            localizacaoPadrao: localName.slice(0, 160),
          });
        }
      }

      let writtenSectors = 0;
      if (pendingLocals.size > 0) {
        let codeSeq = existingSectors.length + 1;
        const newSectors = Array.from(pendingLocals.values()).map((loc) => {
          const id = makeId('set');
          const info = {
            id,
            nome: loc.nome,
            responsavelId: '',
            responsavelNome: '',
          };
          sectorMap.set(loc.nome.toLowerCase(), info);
          return {
            id,
            workspaceId,
            codigo: `LOC-${String(codeSeq++).padStart(3, '0')}`,
            nome: loc.nome,
            subSetores: loc.localizacaoPadrao ? [loc.localizacaoPadrao] : [],
            localizacaoPadrao: loc.localizacaoPadrao,
            descricao: 'Local cadastrado automaticamente via importação de planilha.',
            qrToken: makeToken(24),
            createdBy: uid,
          };
        });

        for (let i = 0; i < newSectors.length; i += 250) {
          await tx.insert(sectors).values(newSectors.slice(i, i + 250));
        }
        writtenSectors = newSectors.length;
      }

      // Deduplicate rows within incoming payload
      const existingAssets = await tx
        .select({ tomboNormalized: assets.tomboNormalized })
        .from(assets)
        .where(eq(assets.workspaceId, workspaceId));

      const existingTomboSet = new Set(existingAssets.map((a) => a.tomboNormalized));
      const seenInBatch = new Set<string>();
      const toInsert: (typeof assets.$inferInsert)[] = [];
      let skippedDuplicates = 0;

      for (const row of rows) {
        const cleanTombo = (row.tombo || '').trim().slice(0, 60);
        const norm = normalizeTombo(cleanTombo);
        if (!norm || existingTomboSet.has(norm) || seenInBatch.has(norm)) {
          skippedDuplicates += 1;
          continue;
        }
        seenInBatch.add(norm);

        const setorStr = (row.setor || 'Sem Setor').trim().slice(0, 120);
        const localStr = (row.localizacaoFisica || '').trim().slice(0, 160);
        const matchedSector =
          sectorMap.get(setorStr.toLowerCase()) ||
          (localStr ? sectorMap.get(localStr.toLowerCase()) : undefined);

        toInsert.push({
          id: makeId('bem'),
          workspaceId,
          setor: setorStr || 'Sem Setor',
          setorId: matchedSector?.id || '',
          descricao: (row.descricao || 'Bem sem descrição').trim().slice(0, 300),
          dataTombamento: (row.dataTombamento || '').slice(0, 20),
          tombo: cleanTombo,
          tomboNormalized: norm,
          numeroNotaFiscal: (row.numeroNotaFiscal || '').trim().slice(0, 60),
          dataNf: (row.dataNf || '').slice(0, 20),
          notaEmpenho: (row.notaEmpenho || '').trim().slice(0, 60),
          status: (row.status || 'Tombado').trim().slice(0, 40),
          valorLiquido: 0,
          placa: (row.placa || '').trim().toUpperCase().slice(0, 30),
          chassi: (row.chassi || '').trim().toUpperCase().slice(0, 50),
          localizacaoFisica: localStr,
          estadoBem: row.estadoBem || 'bom',
          statusBem: row.statusBem || 'em uso',
          responsavelId: '',
          responsavelNome: '',
          createdBy: uid,
        });
      }

      let insertedAssets = 0;
      for (let i = 0; i < toInsert.length; i += 400) {
        const chunk = toInsert.slice(i, i + 400);
        const inserted = await tx
          .insert(assets)
          .values(chunk)
          .onConflictDoNothing({
            target: [assets.workspaceId, assets.tomboNormalized],
          })
          .returning({ id: assets.id });
        insertedAssets += inserted.length;
      }

      return {
        assetsCount: insertedAssets,
        sectorsCount: writtenSectors,
        skippedDuplicates: skippedDuplicates + (toInsert.length - insertedAssets),
      };
    });

    return result;
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('importAssetsBulk failed:', error);
    throw new AppHttpError(500, 'Erro ao importar bens patrimoniais no banco de dados.', {
      cause: error,
    });
  }
}

export async function createSector(
  workspaceId: string,
  uid: string,
  input: {
    codigo: string;
    nome: string;
    subSetores: string[];
    localizacaoPadrao?: string;
    responsavelId?: string;
    responsavelNome?: string;
    responsavelMatricula?: string;
    descricao?: string;
  },
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, true);
    const subs = Array.isArray(input.subSetores) ? input.subSetores.slice(0, 50) : [];
    const [created] = await db
      .insert(sectors)
      .values({
        id: makeId('set'),
        workspaceId,
        codigo: input.codigo.trim().toUpperCase().slice(0, 30),
        nome: input.nome.trim().slice(0, 120),
        subSetores: subs,
        localizacaoPadrao: (subs[0] || input.localizacaoPadrao || '').slice(0, 160),
        responsavelId: (input.responsavelId || '').slice(0, 128),
        responsavelNome: input.responsavelNome ? normalizeServidorNome(input.responsavelNome).slice(0, 120) : '',
        responsavelMatricula: (input.responsavelMatricula || '').trim().slice(0, 40),
        descricao: (input.descricao || '').trim().slice(0, 400),
        qrToken: makeToken(24),
        createdBy: uid,
      })
      .returning();
    return created;
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('createSector failed:', error);
    throw new AppHttpError(500, 'Erro ao cadastrar setor.', { cause: error });
  }
}

export async function updateSector(
  workspaceId: string,
  uid: string,
  sectorId: string,
  input: {
    codigo: string;
    nome: string;
    subSetores: string[];
    localizacaoPadrao?: string;
    responsavelId?: string;
    responsavelNome?: string;
    responsavelMatricula?: string;
    descricao?: string;
  },
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, true);
    const subs = Array.isArray(input.subSetores) ? input.subSetores.slice(0, 50) : [];
    const [updated] = await db
      .update(sectors)
      .set({
        codigo: input.codigo.trim().toUpperCase().slice(0, 30),
        nome: input.nome.trim().slice(0, 120),
        subSetores: subs,
        localizacaoPadrao: (subs[0] || input.localizacaoPadrao || '').slice(0, 160),
        responsavelId: (input.responsavelId || '').slice(0, 128),
        responsavelNome: input.responsavelNome ? normalizeServidorNome(input.responsavelNome).slice(0, 120) : '',
        responsavelMatricula: (input.responsavelMatricula || '').trim().slice(0, 40),
        descricao: (input.descricao || '').trim().slice(0, 400),
        updatedAt: new Date(),
      })
      .where(and(eq(sectors.id, sectorId), eq(sectors.workspaceId, workspaceId)))
      .returning();
    if (!updated) throw new AppHttpError(404, 'Setor não encontrado.');
    return updated;
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('updateSector failed:', error);
    throw new AppHttpError(500, 'Erro ao atualizar setor.', { cause: error });
  }
}

export async function addSectorLocation(
  workspaceId: string,
  uid: string,
  sectorId: string,
  locationName: string,
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, false);
    const cleanLocation = (locationName || '').trim().replace(/\s+/g, ' ').slice(0, 160);
    if (!cleanLocation) {
      throw new AppHttpError(400, 'Informe o nome do local.');
    }

    const [existing] = await db
      .select()
      .from(sectors)
      .where(and(eq(sectors.id, sectorId), eq(sectors.workspaceId, workspaceId)))
      .limit(1);
    if (!existing) {
      throw new AppHttpError(404, 'Setor não encontrado.');
    }

    const currentSubs = Array.isArray(existing.subSetores) ? existing.subSetores : [];
    const alreadyExists = currentSubs.some(
      (s) => s.trim().toLowerCase() === cleanLocation.toLowerCase(),
    );
    if (alreadyExists) {
      return existing;
    }

    const nextSubs = [...currentSubs, cleanLocation].slice(0, 200);
    const [updated] = await db
      .update(sectors)
      .set({
        subSetores: nextSubs,
        localizacaoPadrao: existing.localizacaoPadrao || cleanLocation,
        updatedAt: new Date(),
      })
      .where(and(eq(sectors.id, sectorId), eq(sectors.workspaceId, workspaceId)))
      .returning();

    return updated;
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('addSectorLocation failed:', error);
    throw new AppHttpError(500, 'Erro ao salvar local do setor.', { cause: error });
  }
}

export async function getSectorLocationUsage(
  workspaceId: string,
  uid: string,
  sectorId: string,
  locationName: string,
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, false);
    const cleanLocation = (locationName || '').trim().replace(/\s+/g, ' ').slice(0, 160);
    if (!cleanLocation) {
      return { assetsCount: 0, checksCount: 0, untaggedCount: 0 };
    }

    const [sec] = await db
      .select()
      .from(sectors)
      .where(and(eq(sectors.id, sectorId), eq(sectors.workspaceId, workspaceId)))
      .limit(1);
    if (!sec) {
      throw new AppHttpError(404, 'Setor não encontrado.');
    }

    const [assetRows, checkRows, untaggedRows] = await Promise.all([
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(assets)
        .where(
          and(
            eq(assets.workspaceId, workspaceId),
            or(eq(assets.setorId, sec.id), ilike(assets.setor, sec.nome)),
            ilike(assets.localizacaoFisica, cleanLocation),
          ),
        ),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(auditChecks)
        .where(
          and(
            eq(auditChecks.workspaceId, workspaceId),
            ilike(auditChecks.setor, sec.nome),
            ilike(auditChecks.localizacaoEncontrada, cleanLocation),
          ),
        ),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(untaggedAssets)
        .where(
          and(
            eq(untaggedAssets.workspaceId, workspaceId),
            or(eq(untaggedAssets.setorId, sec.id), ilike(untaggedAssets.setorNome, sec.nome)),
            ilike(untaggedAssets.localizacaoFisica, cleanLocation),
          ),
        ),
    ]);

    return {
      assetsCount: assetRows[0]?.count ?? 0,
      checksCount: checkRows[0]?.count ?? 0,
      untaggedCount: untaggedRows[0]?.count ?? 0,
    };
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('getSectorLocationUsage failed:', error);
    throw new AppHttpError(500, 'Erro ao verificar bens vinculados ao local.', { cause: error });
  }
}

export async function mutateSectorLocation(
  workspaceId: string,
  uid: string,
  sectorId: string,
  input: {
    action: 'rename' | 'delete';
    oldLocation: string;
    newLocation?: string;
    applyToAssets?: boolean;
    actorEmail?: string;
  },
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, true);
    const cleanOld = (input.oldLocation || '').trim().replace(/\s+/g, ' ').slice(0, 160);
    const cleanNew = (input.newLocation || '').trim().replace(/\s+/g, ' ').slice(0, 160);
    if (!cleanOld) {
      throw new AppHttpError(400, 'Local original inválido.');
    }
    if (input.action === 'rename' && !cleanNew) {
      throw new AppHttpError(400, 'Informe o novo nome do local.');
    }

    const [sec] = await db
      .select()
      .from(sectors)
      .where(and(eq(sectors.id, sectorId), eq(sectors.workspaceId, workspaceId)))
      .limit(1);
    if (!sec) {
      throw new AppHttpError(404, 'Setor não encontrado.');
    }

    const currentSubs = Array.isArray(sec.subSetores) ? sec.subSetores : [];
    const oldLower = cleanOld.toLowerCase();

    let nextSubs: string[];
    if (input.action === 'delete') {
      nextSubs = currentSubs.filter((s) => s.trim().toLowerCase() !== oldLower);
    } else {
      const seen = new Set<string>();
      nextSubs = [];
      for (const s of currentSubs) {
        const val = s.trim().toLowerCase() === oldLower ? cleanNew : s.trim();
        if (!val) continue;
        const key = val.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          nextSubs.push(val);
        }
      }
      if (!seen.has(cleanNew.toLowerCase())) {
        nextSubs.push(cleanNew);
      }
    }

    const nextPadrao =
      (sec.localizacaoPadrao || '').trim().toLowerCase() === oldLower
        ? input.action === 'rename'
          ? cleanNew
          : nextSubs[0] || ''
        : sec.localizacaoPadrao || '';

    const targetValueForLinked =
      input.action === 'delete'
        ? ''
        : input.applyToAssets === false
          ? ''
          : cleanNew;

    const updated = await db.transaction(async (tx) => {
      const [updSector] = await tx
        .update(sectors)
        .set({
          subSetores: nextSubs.slice(0, 200),
          localizacaoPadrao: nextPadrao.slice(0, 160),
          updatedAt: new Date(),
        })
        .where(and(eq(sectors.id, sectorId), eq(sectors.workspaceId, workspaceId)))
        .returning();

      await tx
        .update(assets)
        .set({
          localizacaoFisica: targetValueForLinked,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(assets.workspaceId, workspaceId),
            or(eq(assets.setorId, sec.id), ilike(assets.setor, sec.nome)),
            ilike(assets.localizacaoFisica, cleanOld),
          ),
        );

      await tx
        .update(auditChecks)
        .set({
          localizacaoEncontrada: targetValueForLinked,
        })
        .where(
          and(
            eq(auditChecks.workspaceId, workspaceId),
            ilike(auditChecks.setor, sec.nome),
            ilike(auditChecks.localizacaoEncontrada, cleanOld),
          ),
        );

      await tx
        .update(untaggedAssets)
        .set({
          localizacaoFisica: targetValueForLinked,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(untaggedAssets.workspaceId, workspaceId),
            or(eq(untaggedAssets.setorId, sec.id), ilike(untaggedAssets.setorNome, sec.nome)),
            ilike(untaggedAssets.localizacaoFisica, cleanOld),
          ),
        );

      await tx.insert(auditLogs).values({
        id: makeId('audlog'),
        workspaceId,
        entityType: 'sector',
        entityId: sec.id,
        entityLabel: `${sec.codigo} — ${sec.nome}`,
        action: input.action === 'delete' ? 'DELETE_SECTOR_LOCATION' : 'RENAME_SECTOR_LOCATION',
        actorUid: uid,
        actorEmail: (input.actorEmail || '').trim().slice(0, 180),
        motivo:
          input.action === 'delete'
            ? `Local "${cleanOld}" excluído do setor "${sec.nome}".`
            : `Local "${cleanOld}" alterado para "${cleanNew}" no setor "${sec.nome}".`,
        details: {
          oldLocation: cleanOld,
          newLocation: input.action === 'rename' ? cleanNew : '',
          linkedLocalValue: targetValueForLinked,
        },
      });

      return updSector;
    });

    return updated;
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('mutateSectorLocation failed:', error);
    throw new AppHttpError(500, 'Erro ao atualizar local do setor.', { cause: error });
  }
}

export async function deleteSector(
  workspaceId: string,
  uid: string,
  sectorId: string,
  options?: { actorEmail?: string; motivo?: string },
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, true);
    const [existing] = await db
      .select()
      .from(sectors)
      .where(and(eq(sectors.id, sectorId), eq(sectors.workspaceId, workspaceId)))
      .limit(1);

    if (!existing) {
      throw new AppHttpError(404, 'Setor não encontrado.');
    }

    const cleanMotivo = (options?.motivo || '').trim().slice(0, 400);
    const cleanEmail = (options?.actorEmail || '').trim().slice(0, 180);

    const logRecord = await db.transaction(async (tx) => {
      const [insertedLog] = await tx
        .insert(auditLogs)
        .values({
          id: makeId('audlog'),
          workspaceId,
          entityType: 'sector',
          entityId: existing.id,
          entityLabel: `${existing.codigo} — ${existing.nome}`,
          action: 'DELETE_SECTOR',
          actorUid: uid,
          actorEmail: cleanEmail,
          motivo: cleanMotivo || 'Exclusão via edição de setor',
          details: {
            codigo: existing.codigo,
            nome: existing.nome,
            responsavelNome: existing.responsavelNome || '',
            subSetores: existing.subSetores || [],
          },
        })
        .returning();

      await tx
        .delete(sectors)
        .where(and(eq(sectors.id, sectorId), eq(sectors.workspaceId, workspaceId)));

      return insertedLog;
    });

    console.info(
      `[AUDIT] DELETE_SECTOR workspace=${workspaceId} sector=${existing.id} (${existing.codigo} - ${existing.nome}) actor=${cleanEmail || uid}`,
    );

    return logRecord;
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('deleteSector failed:', error);
    throw new AppHttpError(500, 'Erro ao excluir setor.', { cause: error });
  }
}

export async function getAuditLogs(workspaceId: string, uid: string, limit = 100) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, false);
    const safeLimit = Math.min(500, Math.max(1, limit));
    return await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.workspaceId, workspaceId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(safeLimit);
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('getAuditLogs failed:', error);
    throw new AppHttpError(500, 'Erro ao consultar logs de auditoria.', { cause: error });
  }
}

export async function createServidor(
  workspaceId: string,
  uid: string,
  input: {
    matricula: string;
    nome: string;
    qra?: string;
    telefone?: string;
    unidade?: string;
  },
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, true);
    const [created] = await db
      .insert(servidores)
      .values({
        id: makeId('srv'),
        workspaceId,
        matricula: input.matricula.trim().slice(0, 40),
        nome: normalizeServidorNome(input.nome).slice(0, 120),
        qra: normalizeServidorQra(input.qra).slice(0, 60),
        telefone: (input.telefone || '').trim().slice(0, 40),
        unidade: (input.unidade || '').trim().slice(0, 120),
        createdBy: uid,
      })
      .returning();
    return created;
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('createServidor failed:', error);
    throw new AppHttpError(500, 'Erro ao cadastrar servidor.', { cause: error });
  }
}

export async function updateServidor(
  workspaceId: string,
  uid: string,
  servidorId: string,
  input: {
    matricula: string;
    nome: string;
    qra?: string;
    telefone?: string;
    unidade?: string;
  },
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, true);
    const [updated] = await db
      .update(servidores)
      .set({
        matricula: input.matricula.trim().slice(0, 40),
        nome: normalizeServidorNome(input.nome).slice(0, 120),
        qra: normalizeServidorQra(input.qra).slice(0, 60),
        telefone: (input.telefone || '').trim().slice(0, 40),
        unidade: (input.unidade || '').trim().slice(0, 120),
        updatedAt: new Date(),
      })
      .where(and(eq(servidores.id, servidorId), eq(servidores.workspaceId, workspaceId)))
      .returning();
    if (!updated) throw new AppHttpError(404, 'Servidor não encontrado.');
    return updated;
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('updateServidor failed:', error);
    throw new AppHttpError(500, 'Erro ao atualizar servidor.', { cause: error });
  }
}

export async function deleteServidor(workspaceId: string, uid: string, servidorId: string) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, true);
    await db
      .delete(servidores)
      .where(and(eq(servidores.id, servidorId), eq(servidores.workspaceId, workspaceId)));
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('deleteServidor failed:', error);
    throw new AppHttpError(500, 'Erro ao excluir servidor.', { cause: error });
  }
}

export interface BulkServidorImportRow {
  matricula: string;
  nome: string;
  qra?: string;
  telefone?: string;
  unidade?: string;
}

export async function importServidoresBulk(
  workspaceId: string,
  uid: string,
  rows: BulkServidorImportRow[],
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, true);
    if (!Array.isArray(rows) || rows.length === 0) {
      return { insertedCount: 0, skippedDuplicates: 0, skippedInvalid: 0, created: [] };
    }
    if (rows.length > 5000) {
      throw new AppHttpError(400, 'Limite máximo de 5.000 servidores por importação.');
    }

    const result = await db.transaction(async (tx) => {
      const existing = await tx
        .select({ matricula: servidores.matricula })
        .from(servidores)
        .where(eq(servidores.workspaceId, workspaceId));

      const existingMatriculas = new Set(
        existing
          .map((s) => (s.matricula || '').trim().toLowerCase())
          .filter(Boolean),
      );
      const seenInBatch = new Set<string>();
      const toInsert: (typeof servidores.$inferInsert)[] = [];
      let skippedDuplicates = 0;
      let skippedInvalid = 0;

      for (const rawRow of rows) {
        if (!rawRow || typeof rawRow !== 'object') {
          skippedInvalid += 1;
          continue;
        }
        const row = rawRow as Partial<BulkServidorImportRow>;
        const cleanMatricula =
          typeof row.matricula === 'string' || typeof row.matricula === 'number'
            ? String(row.matricula).trim().slice(0, 40)
            : '';
        const cleanNome =
          typeof row.nome === 'string'
            ? normalizeServidorNome(row.nome).slice(0, 120)
            : '';

        if (!cleanMatricula || !cleanNome) {
          skippedInvalid += 1;
          continue;
        }

        const matKey = cleanMatricula.toLowerCase();
        if (existingMatriculas.has(matKey) || seenInBatch.has(matKey)) {
          skippedDuplicates += 1;
          continue;
        }
        seenInBatch.add(matKey);

        toInsert.push({
          id: makeId('srv'),
          workspaceId,
          matricula: cleanMatricula,
          nome: cleanNome,
          qra:
            typeof row.qra === 'string'
              ? normalizeServidorQra(row.qra).slice(0, 60)
              : '',
          telefone:
            typeof row.telefone === 'string' || typeof row.telefone === 'number'
              ? String(row.telefone).trim().slice(0, 40)
              : '',
          unidade:
            typeof row.unidade === 'string'
              ? row.unidade.trim().slice(0, 120)
              : '',
          createdBy: uid,
        });
      }

      const createdRows: (typeof servidores.$inferSelect)[] = [];
      for (let i = 0; i < toInsert.length; i += 400) {
        const chunk = toInsert.slice(i, i + 400);
        const inserted = await tx.insert(servidores).values(chunk).returning();
        createdRows.push(...inserted);
      }

      return {
        insertedCount: createdRows.length,
        skippedDuplicates,
        skippedInvalid,
        created: createdRows,
      };
    });

    return result;
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('importServidoresBulk failed:', error);
    throw new AppHttpError(500, 'Erro ao importar servidores no banco de dados.', {
      cause: error,
    });
  }
}

export async function createCommission(
  workspaceId: string,
  uid: string,
  input: {
    ano?: string;
    nome: string;
    portaria?: string;
    presidenteNome: string;
    presidenteId?: string;
    membrosNomes?: string[];
    membrosIds?: string[];
    dataInicio?: string;
    dataFim?: string;
    objetivo?: string;
    status: string;
  },
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, true);
    const cleanAno = (input.ano || '').slice(0, 10) || String(new Date().getFullYear());
    const cleanNome =
      (input.nome || '').trim().slice(0, 160) || `Comissão Patrimonial ${cleanAno}`;
    const [created] = await db
      .insert(commissions)
      .values({
        id: makeId('com'),
        workspaceId,
        ano: cleanAno,
        nome: cleanNome,
        portaria: (input.portaria || '').trim().slice(0, 80),
        presidenteNome: normalizeServidorNome(input.presidenteNome).slice(0, 120),
        presidenteId: (input.presidenteId || '').slice(0, 128),
        membrosNomes: Array.isArray(input.membrosNomes)
          ? input.membrosNomes.slice(0, 1000).map((m) => normalizeServidorNome(m))
          : [],
        membrosIds: Array.isArray(input.membrosIds) ? input.membrosIds.slice(0, 1000) : [],
        dataInicio: (input.dataInicio || '').slice(0, 20),
        dataFim: (input.dataFim || '').slice(0, 20),
        objetivo: (input.objetivo || '').trim().slice(0, 500),
        status: input.status || 'ativa',
        shareToken: makeToken(24),
        stage2Token: makeToken(24),
        stage2Waivers: {},
        createdBy: uid,
      })
      .returning();
    return created;
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('createCommission failed:', error);
    throw new AppHttpError(500, 'Erro ao criar comissão.', { cause: error });
  }
}

export async function updateCommission(
  workspaceId: string,
  uid: string,
  commissionId: string,
  input: Partial<{
    ano: string;
    nome: string;
    portaria: string;
    presidenteNome: string;
    presidenteId: string;
    membrosNomes: string[];
    membrosIds: string[];
    dataInicio: string;
    dataFim: string;
    objetivo: string;
    status: string;
  }>,
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, true);
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (input.ano !== undefined) patch.ano = input.ano.slice(0, 10);
    if (input.nome !== undefined) patch.nome = input.nome.trim().slice(0, 160);
    if (input.portaria !== undefined) patch.portaria = input.portaria.trim().slice(0, 80);
    if (input.presidenteNome !== undefined)
      patch.presidenteNome = normalizeServidorNome(input.presidenteNome).slice(0, 120);
    if (input.presidenteId !== undefined) patch.presidenteId = input.presidenteId.slice(0, 128);
    if (input.membrosNomes !== undefined)
      patch.membrosNomes = input.membrosNomes.slice(0, 1000).map((m) => normalizeServidorNome(m));
    if (input.membrosIds !== undefined) patch.membrosIds = input.membrosIds.slice(0, 1000);
    if (input.dataInicio !== undefined) patch.dataInicio = input.dataInicio.slice(0, 20);
    if (input.dataFim !== undefined) patch.dataFim = input.dataFim.slice(0, 20);
    if (input.objetivo !== undefined) patch.objetivo = input.objetivo.trim().slice(0, 500);
    if (input.status !== undefined) patch.status = input.status;

    const [updated] = await db
      .update(commissions)
      .set(patch)
      .where(and(eq(commissions.id, commissionId), eq(commissions.workspaceId, workspaceId)))
      .returning();
    if (!updated) throw new AppHttpError(404, 'Comissão não encontrada.');
    return updated;
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('updateCommission failed:', error);
    throw new AppHttpError(500, 'Erro ao atualizar comissão.', { cause: error });
  }
}

export async function deleteCommission(workspaceId: string, uid: string, commissionId: string) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, true);
    await db
      .delete(commissions)
      .where(and(eq(commissions.id, commissionId), eq(commissions.workspaceId, workspaceId)));
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('deleteCommission failed:', error);
    throw new AppHttpError(500, 'Erro ao excluir comissão.', { cause: error });
  }
}

export async function createSchedule(
  workspaceId: string,
  uid: string,
  input: {
    commissionId: string;
    titulo: string;
    setorNome?: string;
    responsavelNome?: string;
    dataInicio?: string;
    dataFim?: string;
    dataPrevista?: string;
    observacoes?: string;
  },
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, true);
    const dataInicio = (input.dataInicio || '').trim().slice(0, 20);
    const dataFim = (input.dataFim || input.dataPrevista || '').trim().slice(0, 20);
    if (dataInicio && dataFim && dataFim < dataInicio) {
      throw new AppHttpError(400, 'A data de término não pode ser anterior à data de início.');
    }
    const dataPrevista = dataFim || dataInicio;
    if (!dataPrevista) {
      throw new AppHttpError(400, 'Informe a data de início e/ou término da etapa.');
    }
    const [created] = await db
      .insert(commissionSchedules)
      .values({
        id: makeId('sch'),
        workspaceId,
        commissionId: input.commissionId,
        titulo: input.titulo.trim().slice(0, 160),
        setorNome: (input.setorNome || 'Todos os setores').trim().slice(0, 120),
        responsavelNome: (
          input.responsavelNome?.trim()
            ? normalizeServidorNome(input.responsavelNome)
            : 'Todos os integrantes da comissão'
        ).slice(0, 120),
        dataInicio,
        dataFim,
        dataPrevista,
        dataConclusao: '',
        status: 'pendente',
        observacoes: (input.observacoes || '').trim().slice(0, 500),
        createdBy: uid,
      })
      .returning();
    return created;
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('createSchedule failed:', error);
    throw new AppHttpError(500, 'Erro ao criar etapa do cronograma.', { cause: error });
  }
}

export async function updateScheduleStatus(
  workspaceId: string,
  uid: string,
  scheduleId: string,
  status: string,
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, true);
    const [updated] = await db
      .update(commissionSchedules)
      .set({
        status,
        dataConclusao: status === 'concluida' ? new Date().toISOString().slice(0, 10) : '',
        updatedAt: new Date(),
      })
      .where(
        and(eq(commissionSchedules.id, scheduleId), eq(commissionSchedules.workspaceId, workspaceId)),
      )
      .returning();
    if (!updated) throw new AppHttpError(404, 'Etapa não encontrada.');
    return updated;
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('updateScheduleStatus failed:', error);
    throw new AppHttpError(500, 'Erro ao atualizar status da etapa.', { cause: error });
  }
}

export async function deleteSchedule(workspaceId: string, uid: string, scheduleId: string) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, true);
    await db
      .delete(commissionSchedules)
      .where(
        and(eq(commissionSchedules.id, scheduleId), eq(commissionSchedules.workspaceId, workspaceId)),
      );
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('deleteSchedule failed:', error);
    throw new AppHttpError(500, 'Erro ao excluir etapa do cronograma.', { cause: error });
  }
}

export async function createActivityReport(
  workspaceId: string,
  uid: string,
  input: {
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
  },
) {
  try {
    if (input.auditSessionId) {
      await assertWorkspaceAccess(workspaceId, uid, false);
      const [sess] = await db
        .select({ id: auditSessions.id })
        .from(auditSessions)
        .where(
          and(
            eq(auditSessions.id, input.auditSessionId),
            eq(auditSessions.workspaceId, workspaceId),
          ),
        )
        .limit(1);
      if (!sess) {
        throw new AppHttpError(404, 'Sessão de auditoria não encontrada.');
      }
    } else {
      await assertWorkspaceAccess(workspaceId, uid, true);
    }
    const [created] = await db
      .insert(activityReports)
      .values({
        id: makeId('rep'),
        workspaceId,
        commissionId: input.commissionId,
        commissionNome: input.commissionNome.slice(0, 160),
        dataRelatorio: input.dataRelatorio.slice(0, 20),
        setorNome: input.setorNome.trim().slice(0, 120),
        responsavelNome: normalizeServidorNome(input.responsavelNome).slice(0, 120),
        atividadeExecutada: input.atividadeExecutada.trim().slice(0, 500),
        bensConferidos: Math.max(0, Number(input.bensConferidos) || 0),
        bensConferidosManual: Math.max(0, Number(input.bensConferidosManual) || 0),
        bensNaoLocalizados: Math.max(0, Number(input.bensNaoLocalizados) || 0),
        auditSessionId: (input.auditSessionId || '').trim().slice(0, 128),
        pendencias: (input.pendencias || '').trim().slice(0, 1000),
        parecer: input.parecer.trim().slice(0, 1000),
        createdBy: uid,
      })
      .returning();
    return created;
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('createActivityReport failed:', error);
    throw new AppHttpError(500, 'Erro ao registrar relatório de atividade.', { cause: error });
  }
}

export async function deleteActivityReport(workspaceId: string, uid: string, reportId: string) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, true);
    await db
      .delete(activityReports)
      .where(and(eq(activityReports.id, reportId), eq(activityReports.workspaceId, workspaceId)));
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('deleteActivityReport failed:', error);
    throw new AppHttpError(500, 'Erro ao excluir relatório.', { cause: error });
  }
}

function sanitizeMembersList(raw: unknown, exclude?: string): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const excludeNorm = exclude ? exclude.trim().toLowerCase() : '';
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().replace(/\s+/g, ' ').slice(0, 120);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (excludeNorm && key === excludeNorm) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
    if (result.length >= 1000) break;
  }
  return result;
}

export async function createAuditSession(
  workspaceId: string,
  uid: string,
  input: {
    titulo: string;
    commissionId?: string;
    commissionNome?: string;
    setorId?: string;
    setorNome: string;
    responsavelEquipe: string;
    integrantesNomes?: string[];
  },
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, true);
    const cleanResp = input.responsavelEquipe.trim().slice(0, 120);
    const integrantesNomes = sanitizeMembersList(input.integrantesNomes, cleanResp);
    const [created] = await db
      .insert(auditSessions)
      .values({
        id: makeId('aud'),
        workspaceId,
        titulo: input.titulo.trim().slice(0, 160),
        commissionId: (input.commissionId || '').slice(0, 128),
        commissionNome: (input.commissionNome || '').slice(0, 160),
        setorId: (input.setorId || '').slice(0, 128),
        setorNome: input.setorNome.slice(0, 120),
        responsavelEquipe: cleanResp,
        integrantesNomes,
        shareToken: makeToken(24),
        status: 'ativa',
        createdBy: uid,
      })
      .returning();
    return created;
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('createAuditSession failed:', error);
    throw new AppHttpError(500, 'Erro ao gerar sessão de auditoria.', { cause: error });
  }
}

export async function toggleAuditSessionStatus(
  workspaceId: string,
  uid: string,
  sessionId: string,
  status: string,
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, true);
    const [updated] = await db
      .update(auditSessions)
      .set({
        status,
        updatedAt: new Date(),
      })
      .where(and(eq(auditSessions.id, sessionId), eq(auditSessions.workspaceId, workspaceId)))
      .returning();
    if (!updated) throw new AppHttpError(404, 'Sessão de auditoria não encontrada.');
    return updated;
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('toggleAuditSessionStatus failed:', error);
    throw new AppHttpError(500, 'Erro ao atualizar sessão de auditoria.', { cause: error });
  }
}

export async function updateAuditSession(
  workspaceId: string,
  uid: string,
  sessionId: string,
  input: {
    status?: string;
    responsavelEquipe?: string;
    integrantesNomes?: string[];
  },
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, true);
    const [existing] = await db
      .select()
      .from(auditSessions)
      .where(and(eq(auditSessions.id, sessionId), eq(auditSessions.workspaceId, workspaceId)))
      .limit(1);
    if (!existing) throw new AppHttpError(404, 'Sessão de auditoria não encontrada.');

    const nextResp =
      typeof input.responsavelEquipe === 'string' && input.responsavelEquipe.trim()
        ? input.responsavelEquipe.trim().slice(0, 120)
        : existing.responsavelEquipe;
    const nextStatus =
      input.status === 'ativa' || input.status === 'encerrada' ? input.status : existing.status;
    const nextMembers = Array.isArray(input.integrantesNomes)
      ? sanitizeMembersList(input.integrantesNomes, nextResp)
      : existing.integrantesNomes;

    const [updated] = await db
      .update(auditSessions)
      .set({
        status: nextStatus,
        responsavelEquipe: nextResp,
        integrantesNomes: nextMembers,
        updatedAt: new Date(),
      })
      .where(and(eq(auditSessions.id, sessionId), eq(auditSessions.workspaceId, workspaceId)))
      .returning();
    return updated;
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('updateAuditSession failed:', error);
    throw new AppHttpError(500, 'Erro ao atualizar sessão de auditoria.', { cause: error });
  }
}

export async function getAuditChecksForSession(
  workspaceId: string,
  uid: string,
  sessionId: string,
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, false);
    return await db
      .select()
      .from(auditChecks)
      .where(and(eq(auditChecks.workspaceId, workspaceId), eq(auditChecks.sessionId, sessionId)))
      .orderBy(desc(auditChecks.checkedAt));
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('getAuditChecksForSession failed:', error);
    throw new AppHttpError(500, 'Erro ao carregar conferências de auditoria.', { cause: error });
  }
}

export async function upsertAuditCheck(
  workspaceId: string,
  uid: string,
  sessionId: string,
  assetId: string,
  input: {
    localizacaoEncontrada?: string;
    estadoBem: string;
    statusBem: string;
    resultado: string;
    conferidoPor: string;
    observacao?: string;
  },
) {
  try {
    // Members (including auditors) are allowed to submit field audit checks
    await assertWorkspaceAccess(workspaceId, uid, false);

    const [session] = await db
      .select()
      .from(auditSessions)
      .where(and(eq(auditSessions.id, sessionId), eq(auditSessions.workspaceId, workspaceId)))
      .limit(1);
    if (!session) throw new AppHttpError(404, 'Sessão de auditoria não encontrada.');
    if (session.status === 'encerrada') {
      throw new AppHttpError(400, 'Esta sessão de auditoria já foi encerrada.');
    }

    const [asset] = await db
      .select()
      .from(assets)
      .where(and(eq(assets.id, assetId), eq(assets.workspaceId, workspaceId)))
      .limit(1);
    if (!asset) throw new AppHttpError(404, 'Bem patrimonial não encontrado.');

    const allowedOutcomes = new Set([
      'conferido',
      'conferido_manual',
      'divergencia',
      'nao_localizado',
      'pendente',
    ]);
    const cleanResultado = allowedOutcomes.has(input.resultado) ? input.resultado : 'conferido';

    const checkId = `${sessionId}_${assetId}`;
    const cleanLocal = (input.localizacaoEncontrada ?? asset.localizacaoFisica ?? '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 160);

    const [savedCheck] = await db
      .insert(auditChecks)
      .values({
        id: checkId,
        workspaceId,
        sessionId,
        assetId,
        tombo: asset.tombo.slice(0, 60),
        descricao: asset.descricao.slice(0, 300),
        setor: asset.setor.slice(0, 120),
        localizacaoEncontrada: cleanLocal,
        estadoBem: input.estadoBem,
        statusBem: input.statusBem,
        resultado: cleanResultado,
        conferidoPor: (input.conferidoPor || 'Auditor').trim().slice(0, 120),
        conferidoUid: uid,
        observacao: (input.observacao || '').trim().slice(0, 400),
        checkedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [auditChecks.sessionId, auditChecks.assetId],
        set: {
          localizacaoEncontrada: cleanLocal,
          estadoBem: input.estadoBem,
          statusBem: input.statusBem,
          resultado: cleanResultado,
          conferidoPor: (input.conferidoPor || 'Auditor').trim().slice(0, 120),
          conferidoUid: uid,
          observacao: (input.observacao || '').trim().slice(0, 400),
          checkedAt: new Date(),
          validadoEtapa2: false,
          validadoPor: '',
          validadoUid: '',
          validadoEm: null,
          observacaoEtapa2: '',
        },
      })
      .returning();

    let updatedAsset = asset;
    if (
      cleanResultado !== 'nao_localizado' &&
      (cleanLocal !== (asset.localizacaoFisica || '') ||
        input.estadoBem !== asset.estadoBem ||
        input.statusBem !== asset.statusBem)
    ) {
      const [u] = await db
        .update(assets)
        .set({
          localizacaoFisica: cleanLocal,
          estadoBem: input.estadoBem,
          statusBem: input.statusBem,
          updatedAt: new Date(),
        })
        .where(and(eq(assets.id, assetId), eq(assets.workspaceId, workspaceId)))
        .returning();
      if (u) updatedAsset = u;
    }

    // Automatically save new room/location into the sector's saved locations list
    let updatedSector: typeof sectors.$inferSelect | null = null;
    if (cleanLocal && cleanResultado !== 'nao_localizado') {
      const targetSectorId = asset.setorId || session.setorId;
      const sectorQuery = targetSectorId
        ? await db
            .select()
            .from(sectors)
            .where(and(eq(sectors.id, targetSectorId), eq(sectors.workspaceId, workspaceId)))
            .limit(1)
        : await db
            .select()
            .from(sectors)
            .where(and(eq(sectors.workspaceId, workspaceId), eq(sectors.nome, asset.setor)))
            .limit(1);

      const matchedSector = sectorQuery[0];
      if (matchedSector) {
        const subs = Array.isArray(matchedSector.subSetores) ? matchedSector.subSetores : [];
        const exists = subs.some((s) => s.trim().toLowerCase() === cleanLocal.toLowerCase());
        if (!exists) {
          const [secUp] = await db
            .update(sectors)
            .set({
              subSetores: [...subs, cleanLocal].slice(0, 200),
              localizacaoPadrao: matchedSector.localizacaoPadrao || cleanLocal,
              updatedAt: new Date(),
            })
            .where(and(eq(sectors.id, matchedSector.id), eq(sectors.workspaceId, workspaceId)))
            .returning();
          if (secUp) updatedSector = secUp;
        }
      }
    }

    await db
      .update(auditSessions)
      .set({ updatedAt: new Date() })
      .where(eq(auditSessions.id, sessionId));

    return { check: savedCheck, updatedAsset, updatedSector };
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('upsertAuditCheck failed:', error);
    throw new AppHttpError(500, 'Erro ao registrar conferência em campo.', { cause: error });
  }
}

export async function deleteAuditCheck(
  workspaceId: string,
  uid: string,
  sessionId: string,
  assetId: string,
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, false);
    const [session] = await db
      .select()
      .from(auditSessions)
      .where(and(eq(auditSessions.id, sessionId), eq(auditSessions.workspaceId, workspaceId)))
      .limit(1);
    if (!session) throw new AppHttpError(404, 'Sessão de auditoria não encontrada.');
    if (session.status === 'encerrada') {
      throw new AppHttpError(400, 'Esta sessão de auditoria já foi encerrada.');
    }

    await db
      .delete(auditChecks)
      .where(
        and(
          eq(auditChecks.workspaceId, workspaceId),
          eq(auditChecks.sessionId, sessionId),
          eq(auditChecks.assetId, assetId),
        ),
      );

    await db
      .update(auditSessions)
      .set({ updatedAt: new Date() })
      .where(eq(auditSessions.id, sessionId));
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('deleteAuditCheck failed:', error);
    throw new AppHttpError(500, 'Erro ao remover conferência em campo.', { cause: error });
  }
}

export async function seedDemoData(workspaceId: string, uid: string) {
  try {
    const { workspace } = await assertWorkspaceAccess(workspaceId, uid, true);
    if (workspace.seededDemo) {
      return { alreadySeeded: true };
    }

    await db.transaction(async (tx) => {
      const setor1Id = makeId('set');
      const setor2Id = makeId('set');
      const serv1Id = makeId('srv');
      const serv2Id = makeId('srv');

      await tx.insert(sectors).values([
        {
          id: setor1Id,
          workspaceId,
          codigo: 'ADM-01',
          nome: 'Gerência Administrativa',
          subSetores: ['Sala Gerente', 'Sala Apoio', 'Recepção'],
          localizacaoPadrao: 'Sala Gerente',
          responsavelId: serv1Id,
          responsavelNome: normalizeServidorNome('Ana Paula Ferreira'),
          responsavelMatricula: 'MAT-1042',
          descricao: 'Coordenação administrativa, contratos e controle documental.',
          qrToken: makeToken(24),
          createdBy: uid,
        },
        {
          id: setor2Id,
          workspaceId,
          codigo: 'MAN-02',
          nome: 'Oficina e Logística',
          subSetores: ['Oficina Principal', 'Pátio 1', 'Almoxarifado'],
          localizacaoPadrao: 'Oficina Principal',
          responsavelId: serv2Id,
          responsavelNome: normalizeServidorNome('Carlos Eduardo Mendes'),
          responsavelMatricula: 'MAT-2087',
          descricao: 'Frota operacional, equipamentos de manutenção e almoxarifado.',
          qrToken: makeToken(24),
          createdBy: uid,
        },
      ]);

      await tx.insert(servidores).values([
        {
          id: serv1Id,
          workspaceId,
          matricula: 'MAT-1042',
          nome: normalizeServidorNome('Ana Paula Ferreira'),
          qra: 'FERREIRA',
          telefone: '(85) 99812-2104',
          unidade: 'Gerência Administrativa',
          createdBy: uid,
        },
        {
          id: serv2Id,
          workspaceId,
          matricula: 'MAT-2087',
          nome: normalizeServidorNome('Carlos Eduardo Mendes'),
          qra: 'MENDES',
          telefone: '(85) 99744-2218',
          unidade: 'Oficina e Logística',
          createdBy: uid,
        },
      ]);

      await tx
        .insert(assets)
        .values([
          {
            id: makeId('bem'),
            workspaceId,
            setor: 'Gerência Administrativa',
            setorId: setor1Id,
            descricao: 'Estação de Trabalho Dell Precision 3660 Intel i7 32GB',
            dataTombamento: '2025-03-14',
            tombo: 'PAT-2025-00142',
            tomboNormalized: normalizeTombo('PAT-2025-00142'),
            numeroNotaFiscal: 'NF-88412',
            dataNf: '2025-03-02',
            notaEmpenho: '2025NE000419',
            status: 'Tombado',
            valorLiquido: 0,
            placa: '',
            chassi: '',
            localizacaoFisica: 'Sala Gerente',
            estadoBem: 'ótimo',
            statusBem: 'em uso',
            responsavelId: '',
            responsavelNome: '',
            createdBy: uid,
          },
          {
            id: makeId('bem'),
            workspaceId,
            setor: 'Gerência Administrativa',
            setorId: setor1Id,
            descricao: 'Impressora Multifuncional Laser Corporativa HP M428fdw',
            dataTombamento: '2024-08-20',
            tombo: 'PAT-2024-00891',
            tomboNormalized: normalizeTombo('PAT-2024-00891'),
            numeroNotaFiscal: 'NF-51209',
            dataNf: '2024-08-10',
            notaEmpenho: '2024NE001102',
            status: 'Tombado',
            valorLiquido: 0,
            placa: '',
            chassi: '',
            localizacaoFisica: 'Sala Apoio',
            estadoBem: 'bom',
            statusBem: 'em uso',
            responsavelId: '',
            responsavelNome: '',
            createdBy: uid,
          },
          {
            id: makeId('bem'),
            workspaceId,
            setor: 'Oficina e Logística',
            setorId: setor2Id,
            descricao: 'Veículo Utilitário Fiat Strada Endurance 1.4 Flex',
            dataTombamento: '2023-05-11',
            tombo: 'PAT-2023-00315',
            tomboNormalized: normalizeTombo('PAT-2023-00315'),
            numeroNotaFiscal: 'NF-102944',
            dataNf: '2023-04-28',
            notaEmpenho: '2023NE000784',
            status: 'Tombado',
            valorLiquido: 0,
            placa: 'RTA4B29',
            chassi: '9BD57814FPY912044',
            localizacaoFisica: 'Oficina Principal',
            estadoBem: 'regular',
            statusBem: 'em manutenção',
            responsavelId: '',
            responsavelNome: '',
            createdBy: uid,
          },
          {
            id: makeId('bem'),
            workspaceId,
            setor: 'Oficina e Logística',
            setorId: setor2Id,
            descricao: 'Compressor de Ar Industrial 200L 20PCM Trifásico',
            dataTombamento: '2021-11-03',
            tombo: 'PAT-2021-00508',
            tomboNormalized: normalizeTombo('PAT-2021-00508'),
            numeroNotaFiscal: 'NF-33918',
            dataNf: '2021-10-21',
            notaEmpenho: '2021NE002015',
            status: 'Tombado',
            valorLiquido: 0,
            placa: '',
            chassi: '',
            localizacaoFisica: 'Oficina Principal',
            estadoBem: 'péssimo',
            statusBem: 'leilão',
            responsavelId: '',
            responsavelNome: '',
            createdBy: uid,
          },
        ])
        .onConflictDoNothing();

      await tx.insert(commissions).values({
        id: makeId('com'),
        workspaceId,
        ano: '2026',
        nome: 'Comissão Permanente de Inventário Patrimonial 2026',
        portaria: 'Portaria nº 142/2026',
        presidenteNome: 'Ana Paula Ferreira',
        presidenteId: serv1Id,
        membrosNomes: ['Ana Paula Ferreira', 'Carlos Eduardo Mendes'],
        membrosIds: [serv1Id, serv2Id],
        dataInicio: '2026-12-01',
        dataFim: '2026-12-30',
        objetivo: 'Levantamento anual e conferência física dos bens permanentes em todos os setores.',
        status: 'ativa',
        createdBy: uid,
      });

      await tx
        .update(workspaces)
        .set({ seededDemo: true, updatedAt: new Date() })
        .where(eq(workspaces.id, workspaceId));
    });

    return { alreadySeeded: false };
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('seedDemoData failed:', error);
    throw new AppHttpError(500, 'Erro ao carregar base inicial de exemplo.', { cause: error });
  }
}

// ---------------------------------------------------------------------------
// Untagged Assets ("Bens Sem Tombo") & Public Token-Validated Audit Access
// ---------------------------------------------------------------------------

const ALLOWED_ESTADOS = new Set(['ótimo', 'bom', 'regular', 'péssimo']);
const ALLOWED_STATUS_BEM = new Set(['em uso', 'defeito', 'em manutenção', 'ocioso', 'leilão']);
const ALLOWED_OUTCOMES = new Set([
  'conferido',
  'conferido_manual',
  'divergencia',
  'nao_localizado',
  'pendente',
]);

function sanitizeEstado(raw?: string): string {
  return raw && ALLOWED_ESTADOS.has(raw) ? raw : 'bom';
}

function sanitizeStatusBem(raw?: string): string {
  return raw && ALLOWED_STATUS_BEM.has(raw) ? raw : 'em uso';
}

function sanitizeOutcome(raw?: string): string {
  return raw && ALLOWED_OUTCOMES.has(raw) ? raw : 'conferido';
}

function tokensMatch(expected?: string | null, provided?: string | null): boolean {
  if (!expected || !provided) return false;
  const a = crypto.createHash('sha256').update(expected).digest();
  const b = crypto.createHash('sha256').update(provided).digest();
  return crypto.timingSafeEqual(a, b);
}

async function verifySessionToken(
  workspaceId: string,
  sessionId: string,
  token: string,
  requireOpen = false,
  allowStage2Token = false,
) {
  await ensureSchemaInitialized();
  const cleanToken = (token || '').trim();
  if (!cleanToken) {
    throw new AppHttpError(403, 'Token de auditoria ausente.');
  }
  const [session] = await db
    .select()
    .from(auditSessions)
    .where(and(eq(auditSessions.id, sessionId), eq(auditSessions.workspaceId, workspaceId)))
    .limit(1);
  if (!session) {
    throw new AppHttpError(403, 'Link de auditoria inválido ou não autorizado.');
  }

  let authorized = tokensMatch(session.shareToken, cleanToken);
  if (!authorized && session.commissionId) {
    const [comm] = await db
      .select({
        shareToken: commissions.shareToken,
        stage2Token: commissions.stage2Token,
      })
      .from(commissions)
      .where(
        and(
          eq(commissions.id, session.commissionId),
          eq(commissions.workspaceId, workspaceId),
        ),
      )
      .limit(1);
    if (comm) {
      if (tokensMatch(comm.shareToken, cleanToken)) {
        authorized = true;
      } else if (allowStage2Token && tokensMatch(comm.stage2Token, cleanToken)) {
        authorized = true;
      }
    }
  }

  if (!authorized) {
    throw new AppHttpError(403, 'Link de auditoria inválido ou não autorizado.');
  }
  if (requireOpen && session.status === 'encerrada') {
    throw new AppHttpError(400, 'Esta sessão de auditoria já foi encerrada.');
  }
  return session;
}

async function appendSectorLocationIfMissing(
  workspaceId: string,
  sectorId: string | null | undefined,
  sectorName: string | null | undefined,
  cleanLocal: string,
) {
  if (!cleanLocal) return null;
  const sectorRows = sectorId
    ? await db
        .select()
        .from(sectors)
        .where(and(eq(sectors.id, sectorId), eq(sectors.workspaceId, workspaceId)))
        .limit(1)
    : sectorName
      ? await db
          .select()
          .from(sectors)
          .where(and(eq(sectors.workspaceId, workspaceId), eq(sectors.nome, sectorName)))
          .limit(1)
      : [];

  const matched = sectorRows[0];
  if (!matched) return null;
  const subs = Array.isArray(matched.subSetores) ? matched.subSetores : [];
  const exists = subs.some((s) => s.trim().toLowerCase() === cleanLocal.toLowerCase());
  if (exists) return matched;

  const [updated] = await db
    .update(sectors)
    .set({
      subSetores: [...subs, cleanLocal].slice(0, 200),
      localizacaoPadrao: matched.localizacaoPadrao || cleanLocal,
      updatedAt: new Date(),
    })
    .where(and(eq(sectors.id, matched.id), eq(sectors.workspaceId, workspaceId)))
    .returning();
  return updated || null;
}

async function upsertAuditCheckInternal(params: {
  workspaceId: string;
  session: typeof auditSessions.$inferSelect;
  actorUid: string;
  assetId: string;
  input: {
    localizacaoEncontrada?: string;
    estadoBem?: string;
    statusBem?: string;
    resultado?: string;
    conferidoPor?: string;
    observacao?: string;
  };
}) {
  const { workspaceId, session, actorUid, assetId, input } = params;
  const [asset] = await db
    .select()
    .from(assets)
    .where(and(eq(assets.id, assetId), eq(assets.workspaceId, workspaceId)))
    .limit(1);
  if (!asset) throw new AppHttpError(404, 'Bem patrimonial não encontrado.');

  const cleanResultado = sanitizeOutcome(input.resultado);
  const cleanEstado = sanitizeEstado(input.estadoBem ?? asset.estadoBem);
  const cleanStatusBem = sanitizeStatusBem(input.statusBem ?? asset.statusBem);
  const cleanLocal = (input.localizacaoEncontrada ?? asset.localizacaoFisica ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 160);
  const checkId = `${session.id}_${assetId}`;

  const [savedCheck] = await db
    .insert(auditChecks)
    .values({
      id: checkId,
      workspaceId,
      sessionId: session.id,
      assetId,
      tombo: asset.tombo.slice(0, 60),
      descricao: asset.descricao.slice(0, 300),
      setor: asset.setor.slice(0, 120),
      localizacaoEncontrada: cleanLocal,
      estadoBem: cleanEstado,
      statusBem: cleanStatusBem,
      resultado: cleanResultado,
      conferidoPor: (input.conferidoPor || 'Auditor').trim().slice(0, 120),
      conferidoUid: actorUid,
      observacao: (input.observacao || '').trim().slice(0, 400),
      checkedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [auditChecks.sessionId, auditChecks.assetId],
      set: {
        localizacaoEncontrada: cleanLocal,
        estadoBem: cleanEstado,
        statusBem: cleanStatusBem,
        resultado: cleanResultado,
        conferidoPor: (input.conferidoPor || 'Auditor').trim().slice(0, 120),
        conferidoUid: actorUid,
        observacao: (input.observacao || '').trim().slice(0, 400),
        checkedAt: new Date(),
        validadoEtapa2: false,
        validadoPor: '',
        validadoUid: '',
        validadoEm: null,
        observacaoEtapa2: '',
      },
    })
    .returning();

  let updatedAsset = asset;
  if (
    cleanResultado !== 'nao_localizado' &&
    (cleanLocal !== (asset.localizacaoFisica || '') ||
      cleanEstado !== asset.estadoBem ||
      cleanStatusBem !== asset.statusBem)
  ) {
    const [u] = await db
      .update(assets)
      .set({
        localizacaoFisica: cleanLocal,
        estadoBem: cleanEstado,
        statusBem: cleanStatusBem,
        updatedAt: new Date(),
      })
      .where(and(eq(assets.id, assetId), eq(assets.workspaceId, workspaceId)))
      .returning();
    if (u) updatedAsset = u;
  }

  let updatedSector: typeof sectors.$inferSelect | null = null;
  if (cleanLocal && cleanResultado !== 'nao_localizado') {
    updatedSector = await appendSectorLocationIfMissing(
      workspaceId,
      asset.setorId || session.setorId,
      asset.setor,
      cleanLocal,
    );
  }

  await db
    .update(auditSessions)
    .set({ updatedAt: new Date() })
    .where(eq(auditSessions.id, session.id));

  return { check: savedCheck, updatedAsset, updatedSector };
}

async function createUntaggedAssetInternal(params: {
  workspaceId: string;
  session: typeof auditSessions.$inferSelect;
  input: {
    descricao: string;
    localizacaoFisica?: string;
    estadoBem?: string;
    statusBem?: string;
    observacao?: string;
    conferidoPor?: string;
  };
}) {
  const { workspaceId, session, input } = params;
  const descricao = (input.descricao || '').trim().replace(/\s+/g, ' ').slice(0, 300);
  if (!descricao) {
    throw new AppHttpError(400, 'Informe a descrição do bem sem tombo.');
  }
  const cleanLocal = (input.localizacaoFisica || '').trim().replace(/\s+/g, ' ').slice(0, 160);
  const [created] = await db
    .insert(untaggedAssets)
    .values({
      id: makeId('snt'),
      workspaceId,
      sessionId: session.id,
      setorId: session.setorId || '',
      setorNome: session.setorNome.slice(0, 120),
      descricao,
      localizacaoFisica: cleanLocal,
      estadoBem: sanitizeEstado(input.estadoBem),
      statusBem: sanitizeStatusBem(input.statusBem),
      observacao: (input.observacao || '').trim().slice(0, 400),
      conferidoPor: (input.conferidoPor || 'Auditor').trim().slice(0, 120),
      linkedAssetId: '',
      linkedTombo: '',
      status: 'pendente',
    })
    .returning();

  const updatedSector = cleanLocal
    ? await appendSectorLocationIfMissing(workspaceId, session.setorId, session.setorNome, cleanLocal)
    : null;

  await db
    .update(auditSessions)
    .set({ updatedAt: new Date() })
    .where(eq(auditSessions.id, session.id));

  return { item: created, updatedSector };
}

async function linkUntaggedAssetInternal(params: {
  workspaceId: string;
  session: typeof auditSessions.$inferSelect;
  untaggedId: string;
  assetId: string;
  actorUid: string;
  conferidoPor?: string;
  observacao?: string;
}) {
  const { workspaceId, session, untaggedId, assetId, actorUid, conferidoPor, observacao } = params;

  const [untagged] = await db
    .select()
    .from(untaggedAssets)
    .where(
      and(
        eq(untaggedAssets.id, untaggedId),
        eq(untaggedAssets.sessionId, session.id),
        eq(untaggedAssets.workspaceId, workspaceId),
      ),
    )
    .limit(1);
  if (!untagged) {
    throw new AppHttpError(404, 'Registro de bem sem tombo não encontrado.');
  }
  if (untagged.status === 'vinculado') {
    throw new AppHttpError(400, 'Este bem sem tombo já foi vinculado a um tombo.');
  }

  const [asset] = await db
    .select()
    .from(assets)
    .where(and(eq(assets.id, assetId), eq(assets.workspaceId, workspaceId)))
    .limit(1);
  if (!asset) {
    throw new AppHttpError(404, 'Bem tombado de destino não encontrado.');
  }

  const finalLocal = (untagged.localizacaoFisica || asset.localizacaoFisica || '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 160);
  const finalEstado = sanitizeEstado(untagged.estadoBem);
  const finalStatusBem = sanitizeStatusBem(untagged.statusBem);
  const finalObs = (
    observacao ||
    untagged.observacao ||
    `Cruzado com bem sem tombo: ${untagged.descricao}`
  )
    .trim()
    .slice(0, 400);
  const finalAuditor = (conferidoPor || untagged.conferidoPor || 'Auditor').trim().slice(0, 120);
  const checkId = `${session.id}_${asset.id}`;

  const result = await db.transaction(async (tx) => {
    const [updatedAsset] = await tx
      .update(assets)
      .set({
        localizacaoFisica: finalLocal,
        estadoBem: finalEstado,
        statusBem: finalStatusBem,
        updatedAt: new Date(),
      })
      .where(and(eq(assets.id, asset.id), eq(assets.workspaceId, workspaceId)))
      .returning();

    const [savedCheck] = await tx
      .insert(auditChecks)
      .values({
        id: checkId,
        workspaceId,
        sessionId: session.id,
        assetId: asset.id,
        tombo: asset.tombo.slice(0, 60),
        descricao: asset.descricao.slice(0, 300),
        setor: asset.setor.slice(0, 120),
        localizacaoEncontrada: finalLocal,
        estadoBem: finalEstado,
        statusBem: finalStatusBem,
        resultado: 'conferido_manual',
        conferidoPor: finalAuditor,
        conferidoUid: actorUid,
        observacao: finalObs,
        checkedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [auditChecks.sessionId, auditChecks.assetId],
        set: {
          localizacaoEncontrada: finalLocal,
          estadoBem: finalEstado,
          statusBem: finalStatusBem,
          resultado: 'conferido_manual',
          conferidoPor: finalAuditor,
          conferidoUid: actorUid,
          observacao: finalObs,
          checkedAt: new Date(),
          validadoEtapa2: false,
          validadoPor: '',
          validadoUid: '',
          validadoEm: null,
          observacaoEtapa2: '',
        },
      })
      .returning();

    const [updatedUntagged] = await tx
      .update(untaggedAssets)
      .set({
        status: 'vinculado',
        linkedAssetId: asset.id,
        linkedTombo: asset.tombo,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(untaggedAssets.id, untagged.id),
          eq(untaggedAssets.sessionId, session.id),
          eq(untaggedAssets.workspaceId, workspaceId),
        ),
      )
      .returning();

    await tx
      .update(auditSessions)
      .set({ updatedAt: new Date() })
      .where(eq(auditSessions.id, session.id));

    return { item: updatedUntagged, check: savedCheck, updatedAsset };
  });

  const updatedSector = finalLocal
    ? await appendSectorLocationIfMissing(
        workspaceId,
        asset.setorId || session.setorId,
        asset.setor,
        finalLocal,
      )
    : null;

  return { ...result, updatedSector };
}

export async function getUntaggedAssetsForSession(
  workspaceId: string,
  uid: string,
  sessionId: string,
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, false);
    return await db
      .select()
      .from(untaggedAssets)
      .where(
        and(
          eq(untaggedAssets.workspaceId, workspaceId),
          eq(untaggedAssets.sessionId, sessionId),
        ),
      )
      .orderBy(desc(untaggedAssets.createdAt));
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('getUntaggedAssetsForSession failed:', error);
    throw new AppHttpError(500, 'Erro ao carregar bens sem tombo.', { cause: error });
  }
}

export async function createUntaggedAsset(
  workspaceId: string,
  uid: string,
  sessionId: string,
  input: {
    descricao: string;
    localizacaoFisica?: string;
    estadoBem?: string;
    statusBem?: string;
    observacao?: string;
    conferidoPor?: string;
  },
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, false);
    const [session] = await db
      .select()
      .from(auditSessions)
      .where(and(eq(auditSessions.id, sessionId), eq(auditSessions.workspaceId, workspaceId)))
      .limit(1);
    if (!session) throw new AppHttpError(404, 'Sessão de auditoria não encontrada.');
    if (session.status === 'encerrada') {
      throw new AppHttpError(400, 'Esta sessão de auditoria já foi encerrada.');
    }
    return await createUntaggedAssetInternal({ workspaceId, session, input });
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('createUntaggedAsset failed:', error);
    throw new AppHttpError(500, 'Erro ao cadastrar bem sem tombo.', { cause: error });
  }
}

export async function linkUntaggedAssetToAsset(
  workspaceId: string,
  uid: string,
  sessionId: string,
  untaggedId: string,
  input: { assetId: string; conferidoPor?: string; observacao?: string },
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, false);
    const [session] = await db
      .select()
      .from(auditSessions)
      .where(and(eq(auditSessions.id, sessionId), eq(auditSessions.workspaceId, workspaceId)))
      .limit(1);
    if (!session) throw new AppHttpError(404, 'Sessão de auditoria não encontrada.');
    if (session.status === 'encerrada') {
      throw new AppHttpError(400, 'Esta sessão de auditoria já foi encerrada.');
    }
    return await linkUntaggedAssetInternal({
      workspaceId,
      session,
      untaggedId,
      assetId: input.assetId,
      actorUid: uid,
      conferidoPor: input.conferidoPor,
      observacao: input.observacao,
    });
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('linkUntaggedAssetToAsset failed:', error);
    throw new AppHttpError(500, 'Erro ao vincular bem sem tombo ao patrimônio.', { cause: error });
  }
}

export async function deleteUntaggedAsset(
  workspaceId: string,
  uid: string,
  sessionId: string,
  untaggedId: string,
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, false);
    const [session] = await db
      .select()
      .from(auditSessions)
      .where(and(eq(auditSessions.id, sessionId), eq(auditSessions.workspaceId, workspaceId)))
      .limit(1);
    if (!session) throw new AppHttpError(404, 'Sessão de auditoria não encontrada.');
    if (session.status === 'encerrada') {
      throw new AppHttpError(400, 'Esta sessão de auditoria já foi encerrada.');
    }
    await db
      .delete(untaggedAssets)
      .where(
        and(
          eq(untaggedAssets.id, untaggedId),
          eq(untaggedAssets.sessionId, sessionId),
          eq(untaggedAssets.workspaceId, workspaceId),
        ),
      );
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('deleteUntaggedAsset failed:', error);
    throw new AppHttpError(500, 'Erro ao remover bem sem tombo.', { cause: error });
  }
}

export async function getPublicAuditBootstrap(params: {
  workspaceId: string;
  auditId?: string | null;
  sectorId?: string | null;
  token: string;
}) {
  try {
    await ensureSchemaInitialized();
    const { workspaceId, auditId, sectorId, token } = params;
    if (!workspaceId || !token) {
      throw new AppHttpError(400, 'Parâmetros de link inválidos.');
    }

    const [ws] = await db
      .select({ id: workspaces.id, name: workspaces.name })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1);
    if (!ws) {
      throw new AppHttpError(404, 'Base patrimonial não encontrada.');
    }

    if (auditId) {
      const session = await verifySessionToken(workspaceId, auditId, token, false);
      const isAllSectors =
        !session.setorNome || session.setorNome.trim().toLowerCase() === 'todos os setores';

      const [sectorRows, commRows, srvRows, assetRows, checkRows, untaggedRows, transferRows] =
        await Promise.all([
          db.select().from(sectors).where(eq(sectors.workspaceId, workspaceId)).orderBy(asc(sectors.nome)),
          db
            .select({
              id: commissions.id,
              ano: commissions.ano,
              nome: commissions.nome,
              portaria: commissions.portaria,
              presidenteNome: commissions.presidenteNome,
              membrosNomes: commissions.membrosNomes,
              status: commissions.status,
              createdBy: commissions.createdBy,
            })
            .from(commissions)
            .where(eq(commissions.workspaceId, workspaceId))
            .orderBy(desc(commissions.createdAt)),
          db
            .select({
              id: servidores.id,
              matricula: servidores.matricula,
              nome: servidores.nome,
              qra: servidores.qra,
              unidade: servidores.unidade,
              createdBy: servidores.createdBy,
            })
            .from(servidores)
            .where(eq(servidores.workspaceId, workspaceId))
            .orderBy(asc(servidores.nome)),
          isAllSectors
            ? db
                .select()
                .from(assets)
                .where(eq(assets.workspaceId, workspaceId))
                .orderBy(asc(assets.tombo))
            : db
                .select()
                .from(assets)
                .where(
                  and(
                    eq(assets.workspaceId, workspaceId),
                    session.setorId
                      ? or(eq(assets.setorId, session.setorId), ilike(assets.setor, session.setorNome))
                      : ilike(assets.setor, session.setorNome),
                  ),
                )
                .orderBy(asc(assets.tombo)),
          db
            .select()
            .from(auditChecks)
            .where(
              and(eq(auditChecks.workspaceId, workspaceId), eq(auditChecks.sessionId, session.id)),
            )
            .orderBy(desc(auditChecks.checkedAt)),
          db
            .select()
            .from(untaggedAssets)
            .where(
              and(
                eq(untaggedAssets.workspaceId, workspaceId),
                eq(untaggedAssets.sessionId, session.id),
              ),
            )
            .orderBy(desc(untaggedAssets.createdAt)),
          db
            .select()
            .from(assetTransfers)
            .where(
              and(
                eq(assetTransfers.workspaceId, workspaceId),
                eq(assetTransfers.sessionId, session.id),
              ),
            )
            .orderBy(desc(assetTransfers.transferredAt)),
        ]);

      const matchedSector =
        sectorRows.find((s) => session.setorId && s.id === session.setorId) ||
        sectorRows.find((s) => s.nome.toLowerCase() === session.setorNome.toLowerCase()) ||
        null;

      return {
        workspaceId: ws.id,
        workspaceName: ws.name,
        mode: 'audit' as const,
        session: {
          ...session,
          shareToken: '',
        },
        sector: matchedSector ? { ...matchedSector, qrToken: '' } : null,
        sectors: sectorRows.map((s) => ({ ...s, qrToken: '' })),
        commissions: commRows,
        servidores: srvRows,
        assets: assetRows,
        checks: checkRows,
        untaggedAssets: untaggedRows,
        transfers: transferRows,
      };
    }

    if (sectorId) {
      const [sec] = await db
        .select()
        .from(sectors)
        .where(and(eq(sectors.id, sectorId), eq(sectors.workspaceId, workspaceId)))
        .limit(1);
      if (!sec || !tokensMatch(sec.qrToken, token.trim())) {
        throw new AppHttpError(403, 'QR Code de setor inválido ou não autorizado.');
      }

      const assetRows = await db
        .select()
        .from(assets)
        .where(
          and(
            eq(assets.workspaceId, workspaceId),
            or(eq(assets.setorId, sec.id), ilike(assets.setor, sec.nome)),
          ),
        )
        .orderBy(asc(assets.tombo));

      const safeSector = { ...sec, qrToken: '' };
      return {
        workspaceId: ws.id,
        workspaceName: ws.name,
        mode: 'sector' as const,
        session: null,
        sector: safeSector,
        sectors: [safeSector],
        commissions: [],
        servidores: [],
        assets: assetRows,
        checks: [],
        untaggedAssets: [],
      };
    }

    throw new AppHttpError(400, 'Informe o identificador da auditoria ou do setor.');
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('getPublicAuditBootstrap failed:', error);
    throw new AppHttpError(500, 'Erro ao carregar auditoria pelo link.', { cause: error });
  }
}

export async function publicGetAuditChecks(params: {
  workspaceId: string;
  sessionId: string;
  token: string;
}) {
  try {
    await verifySessionToken(params.workspaceId, params.sessionId, params.token, false, true);
    return await db
      .select()
      .from(auditChecks)
      .where(
        and(
          eq(auditChecks.workspaceId, params.workspaceId),
          eq(auditChecks.sessionId, params.sessionId),
        ),
      )
      .orderBy(desc(auditChecks.checkedAt));
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('publicGetAuditChecks failed:', error);
    throw new AppHttpError(500, 'Erro ao atualizar conferências.', { cause: error });
  }
}

export async function publicGetUntaggedAssets(params: {
  workspaceId: string;
  sessionId: string;
  token: string;
}) {
  try {
    await verifySessionToken(params.workspaceId, params.sessionId, params.token, false);
    return await db
      .select()
      .from(untaggedAssets)
      .where(
        and(
          eq(untaggedAssets.workspaceId, params.workspaceId),
          eq(untaggedAssets.sessionId, params.sessionId),
        ),
      )
      .orderBy(desc(untaggedAssets.createdAt));
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('publicGetUntaggedAssets failed:', error);
    throw new AppHttpError(500, 'Erro ao atualizar bens sem tombo.', { cause: error });
  }
}

export async function publicUpsertAuditCheck(params: {
  workspaceId: string;
  sessionId: string;
  token: string;
  assetId: string;
  input: {
    localizacaoEncontrada?: string;
    estadoBem?: string;
    statusBem?: string;
    resultado?: string;
    conferidoPor?: string;
    observacao?: string;
  };
}) {
  try {
    const session = await verifySessionToken(
      params.workspaceId,
      params.sessionId,
      params.token,
      true,
    );
    const res = await upsertAuditCheckInternal({
      workspaceId: params.workspaceId,
      session,
      actorUid: 'link-publico',
      assetId: params.assetId,
      input: params.input,
    });
    return {
      ...res,
      updatedSector: res.updatedSector ? { ...res.updatedSector, qrToken: '' } : null,
    };
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('publicUpsertAuditCheck failed:', error);
    throw new AppHttpError(500, 'Erro ao salvar conferência.', { cause: error });
  }
}

function normalizePersonKey(raw?: string | null): string {
  return (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

async function validateAuditCheckStage2Internal(params: {
  workspaceId: string;
  session: typeof auditSessions.$inferSelect;
  actorUid: string;
  assetId: string;
  input: {
    validado: boolean;
    validadoPor?: string;
    observacaoEtapa2?: string;
    localizacaoEncontrada?: string;
    estadoBem?: string;
    statusBem?: string;
    resultado?: string;
  };
}) {
  const { workspaceId, session, actorUid, assetId, input } = params;
  const [existing] = await db
    .select()
    .from(auditChecks)
    .where(
      and(
        eq(auditChecks.workspaceId, workspaceId),
        eq(auditChecks.sessionId, session.id),
        eq(auditChecks.assetId, assetId),
      ),
    )
    .limit(1);

  if (!existing || existing.resultado === 'pendente') {
    throw new AppHttpError(
      400,
      'Este bem ainda não foi conferido na 1ª etapa e não pode ser validado na 2ª etapa.',
    );
  }

  if (!input.validado) {
    const [unvalidated] = await db
      .update(auditChecks)
      .set({
        validadoEtapa2: false,
        validadoPor: '',
        validadoUid: '',
        validadoEm: null,
        observacaoEtapa2: '',
      })
      .where(and(eq(auditChecks.id, existing.id), eq(auditChecks.workspaceId, workspaceId)))
      .returning();
    await db
      .update(auditSessions)
      .set({ updatedAt: new Date() })
      .where(eq(auditSessions.id, session.id));
    return { check: unvalidated, updatedAsset: null, updatedSector: null };
  }

  const validatorName = (input.validadoPor || '').trim().replace(/\s+/g, ' ').slice(0, 120);
  if (!validatorName) {
    throw new AppHttpError(400, 'Informe o servidor responsável pela validação (2ª etapa).');
  }

  const stage1Key = normalizePersonKey(existing.conferidoPor);
  const stage2Key = normalizePersonKey(validatorName);
  if (!stage2Key || stage1Key === stage2Key) {
    throw new AppHttpError(
      400,
      'A 2ª etapa deve ser executada obrigatoriamente por um servidor diferente de quem realizou a 1ª etapa.',
    );
  }

  const nextResultado = input.resultado ? sanitizeOutcome(input.resultado) : existing.resultado;
  const nextEstado = input.estadoBem ? sanitizeEstado(input.estadoBem) : existing.estadoBem;
  const nextStatusBem = input.statusBem ? sanitizeStatusBem(input.statusBem) : existing.statusBem;
  const nextLocal =
    input.localizacaoEncontrada !== undefined
      ? input.localizacaoEncontrada.trim().replace(/\s+/g, ' ').slice(0, 160)
      : existing.localizacaoEncontrada || '';

  const [savedCheck] = await db
    .update(auditChecks)
    .set({
      localizacaoEncontrada: nextLocal,
      estadoBem: nextEstado,
      statusBem: nextStatusBem,
      resultado: nextResultado,
      validadoEtapa2: true,
      validadoPor: validatorName,
      validadoUid: actorUid,
      validadoEm: new Date(),
      observacaoEtapa2: (input.observacaoEtapa2 || '').trim().slice(0, 400),
    })
    .where(and(eq(auditChecks.id, existing.id), eq(auditChecks.workspaceId, workspaceId)))
    .returning();

  let updatedAsset: typeof assets.$inferSelect | null = null;
  const [asset] = await db
    .select()
    .from(assets)
    .where(and(eq(assets.id, assetId), eq(assets.workspaceId, workspaceId)))
    .limit(1);
  if (
    asset &&
    nextResultado !== 'nao_localizado' &&
    (nextLocal !== (asset.localizacaoFisica || '') ||
      nextEstado !== asset.estadoBem ||
      nextStatusBem !== asset.statusBem)
  ) {
    const [u] = await db
      .update(assets)
      .set({
        localizacaoFisica: nextLocal,
        estadoBem: nextEstado,
        statusBem: nextStatusBem,
        updatedAt: new Date(),
      })
      .where(and(eq(assets.id, assetId), eq(assets.workspaceId, workspaceId)))
      .returning();
    if (u) updatedAsset = u;
  }

  let updatedSector: typeof sectors.$inferSelect | null = null;
  if (asset && nextLocal && nextResultado !== 'nao_localizado') {
    updatedSector = await appendSectorLocationIfMissing(
      workspaceId,
      asset.setorId || session.setorId,
      asset.setor,
      nextLocal,
    );
  }

  await db
    .update(auditSessions)
    .set({ updatedAt: new Date() })
    .where(eq(auditSessions.id, session.id));

  return { check: savedCheck, updatedAsset, updatedSector };
}

export async function validateAuditCheckStage2(
  workspaceId: string,
  uid: string,
  sessionId: string,
  assetId: string,
  input: {
    validado: boolean;
    validadoPor?: string;
    observacaoEtapa2?: string;
    localizacaoEncontrada?: string;
    estadoBem?: string;
    statusBem?: string;
    resultado?: string;
  },
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, false);
    const [session] = await db
      .select()
      .from(auditSessions)
      .where(and(eq(auditSessions.id, sessionId), eq(auditSessions.workspaceId, workspaceId)))
      .limit(1);
    if (!session) throw new AppHttpError(404, 'Sessão de auditoria não encontrada.');
    if (session.status === 'encerrada') {
      throw new AppHttpError(400, 'Esta sessão de auditoria já foi encerrada.');
    }
    return await validateAuditCheckStage2Internal({
      workspaceId,
      session,
      actorUid: uid,
      assetId,
      input,
    });
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('validateAuditCheckStage2 failed:', error);
    throw new AppHttpError(500, 'Erro ao validar item na 2ª etapa.', { cause: error });
  }
}

export async function publicValidateAuditCheckStage2(params: {
  workspaceId: string;
  sessionId: string;
  token: string;
  assetId: string;
  input: {
    validado: boolean;
    validadoPor?: string;
    observacaoEtapa2?: string;
    localizacaoEncontrada?: string;
    estadoBem?: string;
    statusBem?: string;
    resultado?: string;
  };
}) {
  try {
    const session = await verifySessionToken(
      params.workspaceId,
      params.sessionId,
      params.token,
      true,
      true,
    );
    const res = await validateAuditCheckStage2Internal({
      workspaceId: params.workspaceId,
      session,
      actorUid: 'link-publico',
      assetId: params.assetId,
      input: params.input,
    });
    return {
      ...res,
      updatedSector: res.updatedSector ? { ...res.updatedSector, qrToken: '' } : null,
    };
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('publicValidateAuditCheckStage2 failed:', error);
    throw new AppHttpError(500, 'Erro ao validar item na 2ª etapa.', { cause: error });
  }
}

export async function publicDeleteAuditCheck(params: {
  workspaceId: string;
  sessionId: string;
  token: string;
  assetId: string;
}) {
  try {
    await verifySessionToken(params.workspaceId, params.sessionId, params.token, true);
    await db
      .delete(auditChecks)
      .where(
        and(
          eq(auditChecks.workspaceId, params.workspaceId),
          eq(auditChecks.sessionId, params.sessionId),
          eq(auditChecks.assetId, params.assetId),
        ),
      );
    await db
      .update(auditSessions)
      .set({ updatedAt: new Date() })
      .where(eq(auditSessions.id, params.sessionId));
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('publicDeleteAuditCheck failed:', error);
    throw new AppHttpError(500, 'Erro ao desmarcar item.', { cause: error });
  }
}

export async function publicAddSectorLocation(params: {
  workspaceId: string;
  sessionId?: string;
  sectorId: string;
  token: string;
  nome: string;
}) {
  try {
    await ensureSchemaInitialized();
    const cleanToken = (params.token || '').trim();
    if (!cleanToken) throw new AppHttpError(403, 'Token ausente.');

    if (params.sessionId) {
      await verifySessionToken(params.workspaceId, params.sessionId, cleanToken, true);
    } else {
      const [sec] = await db
        .select()
        .from(sectors)
        .where(and(eq(sectors.id, params.sectorId), eq(sectors.workspaceId, params.workspaceId)))
        .limit(1);
      if (!sec || !tokensMatch(sec.qrToken, cleanToken)) {
        throw new AppHttpError(403, 'Token de setor inválido.');
      }
    }

    const cleanLocation = (params.nome || '').trim().replace(/\s+/g, ' ').slice(0, 160);
    if (!cleanLocation) throw new AppHttpError(400, 'Informe o nome do local.');
    const updated = await appendSectorLocationIfMissing(
      params.workspaceId,
      params.sectorId,
      null,
      cleanLocation,
    );
    if (!updated) throw new AppHttpError(404, 'Setor não encontrado.');
    return { ...updated, qrToken: '' };
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('publicAddSectorLocation failed:', error);
    throw new AppHttpError(500, 'Erro ao salvar local do setor.', { cause: error });
  }
}

export async function publicCreateUntaggedAsset(params: {
  workspaceId: string;
  sessionId: string;
  token: string;
  input: {
    descricao: string;
    localizacaoFisica?: string;
    estadoBem?: string;
    statusBem?: string;
    observacao?: string;
    conferidoPor?: string;
  };
}) {
  try {
    const session = await verifySessionToken(
      params.workspaceId,
      params.sessionId,
      params.token,
      true,
    );
    const res = await createUntaggedAssetInternal({
      workspaceId: params.workspaceId,
      session,
      input: params.input,
    });
    return {
      item: res.item,
      updatedSector: res.updatedSector ? { ...res.updatedSector, qrToken: '' } : null,
    };
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('publicCreateUntaggedAsset failed:', error);
    throw new AppHttpError(500, 'Erro ao cadastrar bem sem tombo.', { cause: error });
  }
}

export async function publicLinkUntaggedAsset(params: {
  workspaceId: string;
  sessionId: string;
  token: string;
  untaggedId: string;
  input: { assetId: string; conferidoPor?: string; observacao?: string };
}) {
  try {
    const session = await verifySessionToken(
      params.workspaceId,
      params.sessionId,
      params.token,
      true,
    );
    const res = await linkUntaggedAssetInternal({
      workspaceId: params.workspaceId,
      session,
      untaggedId: params.untaggedId,
      assetId: params.input.assetId,
      actorUid: 'link-publico',
      conferidoPor: params.input.conferidoPor,
      observacao: params.input.observacao,
    });
    return {
      ...res,
      updatedSector: res.updatedSector ? { ...res.updatedSector, qrToken: '' } : null,
    };
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('publicLinkUntaggedAsset failed:', error);
    throw new AppHttpError(500, 'Erro ao vincular bem sem tombo.', { cause: error });
  }
}

export async function publicDeleteUntaggedAsset(params: {
  workspaceId: string;
  sessionId: string;
  token: string;
  untaggedId: string;
}) {
  try {
    await verifySessionToken(params.workspaceId, params.sessionId, params.token, true);
    await db
      .delete(untaggedAssets)
      .where(
        and(
          eq(untaggedAssets.id, params.untaggedId),
          eq(untaggedAssets.sessionId, params.sessionId),
          eq(untaggedAssets.workspaceId, params.workspaceId),
        ),
      );
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('publicDeleteUntaggedAsset failed:', error);
    throw new AppHttpError(500, 'Erro ao remover bem sem tombo.', { cause: error });
  }
}

export async function publicCreateActivityReport(params: {
  workspaceId: string;
  sessionId: string;
  token: string;
  input: {
    commissionId: string;
    commissionNome: string;
    dataRelatorio: string;
    setorNome: string;
    responsavelNome: string;
    atividadeExecutada: string;
    bensConferidos: number;
    bensConferidosManual?: number;
    bensNaoLocalizados?: number;
    pendencias?: string;
    parecer: string;
  };
}) {
  try {
    const session = await verifySessionToken(
      params.workspaceId,
      params.sessionId,
      params.token,
      false,
    );
    const { input } = params;
    const parecer = (input.parecer || '').trim().slice(0, 1000);
    if (!parecer) {
      throw new AppHttpError(400, 'Preencha o parecer conclusivo do relatório.');
    }
    const [created] = await db
      .insert(activityReports)
      .values({
        id: makeId('rep'),
        workspaceId: params.workspaceId,
        commissionId: (input.commissionId || session.commissionId || '').slice(0, 128),
        commissionNome: (input.commissionNome || session.commissionNome || 'Comissão').slice(0, 160),
        dataRelatorio: (input.dataRelatorio || new Date().toISOString().slice(0, 10)).slice(0, 20),
        setorNome: (input.setorNome || session.setorNome || 'Setor Auditado').trim().slice(0, 120),
        responsavelNome: normalizeServidorNome(input.responsavelNome || 'Relator').slice(0, 120),
        atividadeExecutada: (input.atividadeExecutada || 'Conferência in loco').trim().slice(0, 500),
        bensConferidos: Math.max(0, Number(input.bensConferidos) || 0),
        bensConferidosManual: Math.max(0, Number(input.bensConferidosManual) || 0),
        bensNaoLocalizados: Math.max(0, Number(input.bensNaoLocalizados) || 0),
        auditSessionId: session.id,
        pendencias: (input.pendencias || '').trim().slice(0, 1000),
        parecer,
        createdBy: 'link-publico',
      })
      .returning();
    return created;
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('publicCreateActivityReport failed:', error);
    throw new AppHttpError(500, 'Erro ao enviar relatório de atividades.', { cause: error });
  }
}

async function verifyCommissionToken(
  workspaceId: string,
  commissionId: string,
  token: string,
) {
  await ensureSchemaInitialized();
  const cleanToken = (token || '').trim();
  if (!cleanToken) {
    throw new AppHttpError(403, 'Token da comissão ausente.');
  }
  const [comm] = await db
    .select()
    .from(commissions)
    .where(and(eq(commissions.id, commissionId), eq(commissions.workspaceId, workspaceId)))
    .limit(1);
  if (!comm || !tokensMatch(comm.shareToken, cleanToken)) {
    throw new AppHttpError(403, 'Link da comissão inválido ou não autorizado.');
  }
  return comm;
}

async function verifyCommissionStage2Token(
  workspaceId: string,
  commissionId: string,
  token: string,
) {
  await ensureSchemaInitialized();
  const cleanToken = (token || '').trim();
  if (!cleanToken) {
    throw new AppHttpError(403, 'Token da 2ª etapa ausente.');
  }
  const [comm] = await db
    .select()
    .from(commissions)
    .where(and(eq(commissions.id, commissionId), eq(commissions.workspaceId, workspaceId)))
    .limit(1);
  if (!comm || !tokensMatch(comm.stage2Token, cleanToken)) {
    throw new AppHttpError(403, 'Link da 2ª etapa inválido ou não autorizado.');
  }
  return comm;
}

export async function getPublicCommissionBootstrap(params: {
  workspaceId: string;
  commissionId: string;
  token: string;
}) {
  try {
    const comm = await verifyCommissionToken(
      params.workspaceId,
      params.commissionId,
      params.token,
    );
    const [ws] = await db
      .select({ id: workspaces.id, name: workspaces.name })
      .from(workspaces)
      .where(eq(workspaces.id, params.workspaceId))
      .limit(1);
    if (!ws) throw new AppHttpError(404, 'Base patrimonial não encontrada.');

    const [sectorRows, srvRows, locationBuckets, sessionRows, allChecksRows] = await Promise.all([
      db
        .select()
        .from(sectors)
        .where(eq(sectors.workspaceId, params.workspaceId))
        .orderBy(asc(sectors.nome)),
      db
        .select({
          id: servidores.id,
          matricula: servidores.matricula,
          nome: servidores.nome,
          qra: servidores.qra,
          unidade: servidores.unidade,
          createdBy: servidores.createdBy,
        })
        .from(servidores)
        .where(eq(servidores.workspaceId, params.workspaceId))
        .orderBy(asc(servidores.nome)),
      db
        .select({
          setorId: sql<string>`coalesce(${assets.setorId}, '')`,
          setor: assets.setor,
          localizacaoFisica: sql<string>`coalesce(${assets.localizacaoFisica}, '')`,
          count: sql<number>`count(*)::int`,
        })
        .from(assets)
        .where(eq(assets.workspaceId, params.workspaceId))
        .groupBy(assets.setorId, assets.setor, assets.localizacaoFisica),
      db
        .select()
        .from(auditSessions)
        .where(
          and(
            eq(auditSessions.workspaceId, params.workspaceId),
            eq(auditSessions.commissionId, comm.id),
          ),
        )
        .orderBy(desc(auditSessions.updatedAt)),
      db
        .select()
        .from(auditChecks)
        .where(eq(auditChecks.workspaceId, params.workspaceId))
        .orderBy(desc(auditChecks.checkedAt)),
    ]);

    const checksBySession: Record<string, typeof allChecksRows> = {};
    for (const chk of allChecksRows) {
      if (!checksBySession[chk.sessionId]) checksBySession[chk.sessionId] = [];
      checksBySession[chk.sessionId].push(chk);
    }

    return {
      workspaceId: ws.id,
      workspaceName: ws.name,
      commission: {
        ...comm,
        shareToken: '',
        stage2Token: '',
        presidenteNome: normalizeServidorNome(comm.presidenteNome),
        membrosNomes: Array.isArray(comm.membrosNomes)
          ? comm.membrosNomes.map((m) => normalizeServidorNome(m))
          : [],
      },
      sectors: sectorRows.map((s) => ({ ...s, qrToken: '' })),
      servidores: srvRows.map((s) => ({
        ...s,
        nome: normalizeServidorNome(s.nome),
        qra: normalizeServidorQra(s.qra),
      })),
      assetLocationBuckets: locationBuckets,
      auditSessions: sessionRows.map((s) => ({ ...s, shareToken: '' })),
      checksBySession,
    };
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('getPublicCommissionBootstrap failed:', error);
    throw new AppHttpError(500, 'Erro ao carregar portal da comissão.', { cause: error });
  }
}

export async function getPublicStage2Bootstrap(params: {
  workspaceId: string;
  commissionId: string;
  token: string;
}) {
  try {
    const comm = await verifyCommissionStage2Token(
      params.workspaceId,
      params.commissionId,
      params.token,
    );
    const [ws] = await db
      .select({ id: workspaces.id, name: workspaces.name })
      .from(workspaces)
      .where(eq(workspaces.id, params.workspaceId))
      .limit(1);
    if (!ws) throw new AppHttpError(404, 'Base patrimonial não encontrada.');

    const [sectorRows, srvRows, locationBuckets, sessionRows, allChecksRows] = await Promise.all([
      db
        .select()
        .from(sectors)
        .where(eq(sectors.workspaceId, params.workspaceId))
        .orderBy(asc(sectors.nome)),
      db
        .select({
          id: servidores.id,
          matricula: servidores.matricula,
          nome: servidores.nome,
          qra: servidores.qra,
          unidade: servidores.unidade,
          createdBy: servidores.createdBy,
        })
        .from(servidores)
        .where(eq(servidores.workspaceId, params.workspaceId))
        .orderBy(asc(servidores.nome)),
      db
        .select({
          setorId: sql<string>`coalesce(${assets.setorId}, '')`,
          setor: assets.setor,
          localizacaoFisica: sql<string>`coalesce(${assets.localizacaoFisica}, '')`,
          count: sql<number>`count(*)::int`,
        })
        .from(assets)
        .where(eq(assets.workspaceId, params.workspaceId))
        .groupBy(assets.setorId, assets.setor, assets.localizacaoFisica),
      db
        .select()
        .from(auditSessions)
        .where(
          and(
            eq(auditSessions.workspaceId, params.workspaceId),
            eq(auditSessions.commissionId, comm.id),
          ),
        )
        .orderBy(desc(auditSessions.updatedAt)),
      db
        .select()
        .from(auditChecks)
        .where(eq(auditChecks.workspaceId, params.workspaceId))
        .orderBy(desc(auditChecks.checkedAt)),
    ]);

    const checksBySession: Record<string, typeof allChecksRows> = {};
    for (const chk of allChecksRows) {
      if (!checksBySession[chk.sessionId]) checksBySession[chk.sessionId] = [];
      checksBySession[chk.sessionId].push(chk);
    }

    return {
      workspaceId: ws.id,
      workspaceName: ws.name,
      commission: {
        ...comm,
        shareToken: '',
        stage2Token: '',
        presidenteNome: normalizeServidorNome(comm.presidenteNome),
        membrosNomes: Array.isArray(comm.membrosNomes)
          ? comm.membrosNomes.map((m) => normalizeServidorNome(m))
          : [],
      },
      sectors: sectorRows.map((s) => ({ ...s, qrToken: '' })),
      servidores: srvRows.map((s) => ({
        ...s,
        nome: normalizeServidorNome(s.nome),
        qra: normalizeServidorQra(s.qra),
      })),
      assetLocationBuckets: locationBuckets,
      auditSessions: sessionRows.map((s) => ({ ...s, shareToken: '' })),
      checksBySession,
    };
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('getPublicStage2Bootstrap failed:', error);
    throw new AppHttpError(500, 'Erro ao carregar portal da 2ª etapa.', { cause: error });
  }
}

export async function setCommissionSectorStage2Waiver(params: {
  workspaceId: string;
  uid: string;
  actorEmail?: string;
  commissionId: string;
  sectorId: string;
  waived: boolean;
  motivo?: string;
  waivedBy?: string;
}) {
  try {
    await assertWorkspaceAccess(params.workspaceId, params.uid, true);
    const [comm] = await db
      .select()
      .from(commissions)
      .where(
        and(
          eq(commissions.id, params.commissionId),
          eq(commissions.workspaceId, params.workspaceId),
        ),
      )
      .limit(1);
    if (!comm) throw new AppHttpError(404, 'Comissão não encontrada.');

    const [sec] = await db
      .select()
      .from(sectors)
      .where(and(eq(sectors.id, params.sectorId), eq(sectors.workspaceId, params.workspaceId)))
      .limit(1);
    if (!sec) throw new AppHttpError(404, 'Setor não encontrado.');

    const currentWaivers =
      comm.stage2Waivers && typeof comm.stage2Waivers === 'object' ? { ...comm.stage2Waivers } : {};

    const cleanMotivo = (params.motivo || '').trim().slice(0, 400);
    const cleanWaivedBy = normalizeServidorNome(params.waivedBy || params.actorEmail || 'Gestor').slice(
      0,
      120,
    );

    if (params.waived) {
      currentWaivers[sec.id] = {
        waived: true,
        motivo: cleanMotivo || 'Dispensa da 2ª etapa registrada pelo gestor.',
        waivedBy: cleanWaivedBy,
        waivedAt: new Date().toISOString(),
      };
    } else {
      delete currentWaivers[sec.id];
    }

    const updated = await db.transaction(async (tx) => {
      const [upd] = await tx
        .update(commissions)
        .set({
          stage2Waivers: currentWaivers,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(commissions.id, comm.id),
            eq(commissions.workspaceId, params.workspaceId),
          ),
        )
        .returning();

      await tx.insert(auditLogs).values({
        id: makeId('audlog'),
        workspaceId: params.workspaceId,
        entityType: 'commission',
        entityId: comm.id,
        entityLabel: `${comm.ano || ''} — ${sec.nome}`.trim(),
        action: params.waived ? 'WAIVE_STAGE2' : 'RESTORE_STAGE2',
        actorUid: params.uid,
        actorEmail: (params.actorEmail || '').trim().slice(0, 180),
        motivo: params.waived
          ? cleanMotivo || `2ª etapa dispensada para o setor ${sec.nome}.`
          : `2ª etapa reativada para o setor ${sec.nome}.`,
        details: {
          commissionId: comm.id,
          sectorId: sec.id,
          sectorNome: sec.nome,
          waived: params.waived,
        },
      });

      return upd;
    });

    return updated;
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('setCommissionSectorStage2Waiver failed:', error);
    throw new AppHttpError(500, 'Erro ao atualizar dispensa da 2ª etapa.', { cause: error });
  }
}

async function openCommissionSectorAuditInternal(params: {
  workspaceId: string;
  commission: typeof commissions.$inferSelect;
  sectorId: string;
  responsavelNome: string;
  integrantesNomes?: string[];
  actorUid: string;
}) {
  const { workspaceId, commission, sectorId, responsavelNome, integrantesNomes, actorUid } = params;
  const [sec] = await db
    .select()
    .from(sectors)
    .where(and(eq(sectors.id, sectorId), eq(sectors.workspaceId, workspaceId)))
    .limit(1);
  if (!sec) {
    throw new AppHttpError(404, 'Setor não encontrado.');
  }

  const cleanResp = normalizeServidorNome(responsavelNome || commission.presidenteNome || 'Comissão').slice(
    0,
    120,
  );
  const cleanTeam = sanitizeMembersList(integrantesNomes || [], cleanResp).map((n) =>
    normalizeServidorNome(n),
  );

  // Find existing session for this commission + sector (prefer active, fallback most recent)
  const existingSessions = await db
    .select()
    .from(auditSessions)
    .where(
      and(
        eq(auditSessions.workspaceId, workspaceId),
        eq(auditSessions.commissionId, commission.id),
        or(eq(auditSessions.setorId, sec.id), ilike(auditSessions.setorNome, sec.nome)),
      ),
    )
    .orderBy(desc(auditSessions.updatedAt));

  let session =
    existingSessions.find((s) => s.status === 'ativa') || existingSessions[0] || null;

  if (!session) {
    const [created] = await db
      .insert(auditSessions)
      .values({
        id: makeId('aud'),
        workspaceId,
        titulo: `Auditoria — ${sec.nome}`.slice(0, 160),
        commissionId: commission.id,
        commissionNome: commission.nome.slice(0, 160),
        setorId: sec.id,
        setorNome: sec.nome.slice(0, 120),
        responsavelEquipe: cleanResp,
        integrantesNomes: cleanTeam,
        shareToken: makeToken(24),
        status: 'ativa',
        createdBy: actorUid,
      })
      .returning();
    session = created;
  } else {
    const existingMembers = Array.isArray(session.integrantesNomes) ? session.integrantesNomes : [];
    const extraCandidates = [...existingMembers, ...cleanTeam];
    if (cleanResp.toLowerCase() !== (session.responsavelEquipe || '').trim().toLowerCase()) {
      extraCandidates.push(cleanResp);
    }
    const mergedTeam = sanitizeMembersList(extraCandidates, session.responsavelEquipe).map((n) =>
      normalizeServidorNome(n),
    );
    if (JSON.stringify(mergedTeam) !== JSON.stringify(existingMembers)) {
      const [updatedSess] = await db
        .update(auditSessions)
        .set({
          integrantesNomes: mergedTeam,
          updatedAt: new Date(),
        })
        .where(eq(auditSessions.id, session.id))
        .returning();
      if (updatedSess) session = updatedSess;
    }
  }

  const [assetRows, checkRows, untaggedRows, transferRows] = await Promise.all([
    db
      .select()
      .from(assets)
      .where(
        and(
          eq(assets.workspaceId, workspaceId),
          or(eq(assets.setorId, sec.id), ilike(assets.setor, sec.nome)),
        ),
      )
      .orderBy(asc(assets.tombo)),
    db
      .select()
      .from(auditChecks)
      .where(and(eq(auditChecks.workspaceId, workspaceId), eq(auditChecks.sessionId, session.id)))
      .orderBy(desc(auditChecks.checkedAt)),
    db
      .select()
      .from(untaggedAssets)
      .where(and(eq(untaggedAssets.workspaceId, workspaceId), eq(untaggedAssets.sessionId, session.id)))
      .orderBy(desc(untaggedAssets.createdAt)),
    db
      .select()
      .from(assetTransfers)
      .where(and(eq(assetTransfers.workspaceId, workspaceId), eq(assetTransfers.sessionId, session.id)))
      .orderBy(desc(assetTransfers.transferredAt)),
  ]);

  return {
    session,
    sector: sec,
    assets: assetRows,
    checks: checkRows,
    untaggedAssets: untaggedRows,
    transfers: transferRows,
  };
}

export async function openCommissionSectorAudit(params: {
  workspaceId: string;
  uid: string;
  commissionId: string;
  sectorId: string;
  responsavelNome: string;
  integrantesNomes?: string[];
}) {
  try {
    await assertWorkspaceAccess(params.workspaceId, params.uid, false);
    const [comm] = await db
      .select()
      .from(commissions)
      .where(
        and(eq(commissions.id, params.commissionId), eq(commissions.workspaceId, params.workspaceId)),
      )
      .limit(1);
    if (!comm) throw new AppHttpError(404, 'Comissão não encontrada.');

    return await openCommissionSectorAuditInternal({
      workspaceId: params.workspaceId,
      commission: comm,
      sectorId: params.sectorId,
      responsavelNome: params.responsavelNome,
      integrantesNomes: params.integrantesNomes,
      actorUid: params.uid,
    });
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('openCommissionSectorAudit failed:', error);
    throw new AppHttpError(500, 'Erro ao abrir auditoria do setor.', { cause: error });
  }
}

export async function publicOpenCommissionSectorAudit(params: {
  workspaceId: string;
  commissionId: string;
  sectorId: string;
  token: string;
  responsavelNome: string;
  integrantesNomes?: string[];
}) {
  try {
    const comm = await verifyCommissionToken(
      params.workspaceId,
      params.commissionId,
      params.token,
    );
    const res = await openCommissionSectorAuditInternal({
      workspaceId: params.workspaceId,
      commission: comm,
      sectorId: params.sectorId,
      responsavelNome: params.responsavelNome,
      integrantesNomes: params.integrantesNomes,
      actorUid: 'link-publico',
    });
    return {
      session: { ...res.session, shareToken: '' },
      sector: { ...res.sector, qrToken: '' },
      assets: res.assets,
      checks: res.checks,
      untaggedAssets: res.untaggedAssets,
      transfers: res.transfers,
    };
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('publicOpenCommissionSectorAudit failed:', error);
    throw new AppHttpError(500, 'Erro ao iniciar auditoria do setor pelo link.', { cause: error });
  }
}

export async function getWorkspaceUntaggedAssets(workspaceId: string, uid: string) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, false);
    return await db
      .select()
      .from(untaggedAssets)
      .where(eq(untaggedAssets.workspaceId, workspaceId))
      .orderBy(desc(untaggedAssets.createdAt));
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('getWorkspaceUntaggedAssets failed:', error);
    throw new AppHttpError(500, 'Erro ao consultar bens sem tombo do sistema.', { cause: error });
  }
}

// ---------------------------------------------------------------------------
// Cross-Sector Tombo Lookup & Atomic Transfer During Field Audit
// ---------------------------------------------------------------------------

async function lookupAssetCrossSectorInternal(params: {
  workspaceId: string;
  query: string;
  excludeSectorId?: string;
  excludeSectorName?: string;
}) {
  const clean = (params.query || '').trim().slice(0, 60);
  const norm = normalizeTombo(clean);
  if (!clean || norm.length < 2) return [];

  const rows = await db
    .select()
    .from(assets)
    .where(
      and(
        eq(assets.workspaceId, params.workspaceId),
        or(
          eq(assets.tomboNormalized, norm),
          ilike(assets.tombo, `%${clean}%`),
          ilike(assets.tomboNormalized, `%${norm}%`),
        ),
      ),
    )
    .limit(40);

  const exclId = (params.excludeSectorId || '').trim();
  const exclNameLower = (params.excludeSectorName || '').trim().toLowerCase();

  const filtered = rows.filter((a) => {
    if (exclId && a.setorId === exclId) return false;
    if (exclNameLower && exclNameLower !== 'todos os setores') {
      if ((a.setor || '').trim().toLowerCase() === exclNameLower) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    const aExact = a.tomboNormalized === norm ? 0 : 1;
    const bExact = b.tomboNormalized === norm ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;
    return a.tombo.localeCompare(b.tombo, 'pt-BR');
  });

  return filtered.slice(0, 15);
}

export async function lookupAssetCrossSector(params: {
  workspaceId: string;
  uid: string;
  query: string;
  excludeSectorId?: string;
  excludeSectorName?: string;
}) {
  try {
    await assertWorkspaceAccess(params.workspaceId, params.uid, false);
    return await lookupAssetCrossSectorInternal({
      workspaceId: params.workspaceId,
      query: params.query,
      excludeSectorId: params.excludeSectorId,
      excludeSectorName: params.excludeSectorName,
    });
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('lookupAssetCrossSector failed:', error);
    throw new AppHttpError(500, 'Erro ao pesquisar tombo em outros setores.', { cause: error });
  }
}

export async function publicLookupAssetCrossSector(params: {
  workspaceId: string;
  sessionId: string;
  token: string;
  query: string;
}) {
  try {
    const session = await verifySessionToken(
      params.workspaceId,
      params.sessionId,
      params.token,
      false,
    );
    return await lookupAssetCrossSectorInternal({
      workspaceId: params.workspaceId,
      query: params.query,
      excludeSectorId: session.setorId || '',
      excludeSectorName: session.setorNome || '',
    });
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('publicLookupAssetCrossSector failed:', error);
    throw new AppHttpError(500, 'Erro ao pesquisar tombo em outros setores.', { cause: error });
  }
}

async function confirmCrossSectorTransferInternal(params: {
  workspaceId: string;
  session: typeof auditSessions.$inferSelect;
  actorUid: string;
  actorEmail?: string;
  input: {
    assetId: string;
    localDestino: string;
    estadoBem?: string;
    statusBem?: string;
    conferidoPor?: string;
    observacao?: string;
  };
}) {
  const { workspaceId, session, actorUid, actorEmail, input } = params;
  const cleanAssetId = (input.assetId || '').trim();
  const cleanLocalDestino = (input.localDestino || '').trim().replace(/\s+/g, ' ').slice(0, 160);
  if (!cleanAssetId) {
    throw new AppHttpError(400, 'Informe o bem patrimonial a ser transferido.');
  }
  if (!cleanLocalDestino) {
    throw new AppHttpError(
      400,
      'Selecione ou crie a sublocalização (local/sala) de destino antes de confirmar a transferência.',
    );
  }

  const [asset] = await db
    .select()
    .from(assets)
    .where(and(eq(assets.id, cleanAssetId), eq(assets.workspaceId, workspaceId)))
    .limit(1);
  if (!asset) {
    throw new AppHttpError(404, 'Bem patrimonial não encontrado no banco de dados.');
  }

  const sectorRows = session.setorId
    ? await db
        .select()
        .from(sectors)
        .where(and(eq(sectors.id, session.setorId), eq(sectors.workspaceId, workspaceId)))
        .limit(1)
    : await db
        .select()
        .from(sectors)
        .where(and(eq(sectors.workspaceId, workspaceId), ilike(sectors.nome, session.setorNome)))
        .limit(1);

  const targetSector = sectorRows[0] || null;
  const targetSectorId = targetSector?.id || session.setorId || '';
  const targetSectorName = (targetSector?.nome || session.setorNome || '').trim().slice(0, 120);
  if (!targetSectorName || targetSectorName.toLowerCase() === 'todos os setores') {
    throw new AppHttpError(400, 'Setor de destino da conferência não definido.');
  }

  const sameSectorById = Boolean(targetSectorId && asset.setorId && asset.setorId === targetSectorId);
  const sameSectorByName =
    (asset.setor || '').trim().toLowerCase() === targetSectorName.toLowerCase();
  if (sameSectorById || sameSectorByName) {
    throw new AppHttpError(400, 'Este bem já pertence ao setor atualmente auditado.');
  }

  const cleanEstado = sanitizeEstado(input.estadoBem ?? asset.estadoBem);
  const cleanStatusBem = sanitizeStatusBem(input.statusBem ?? asset.statusBem);
  const cleanAuditor = normalizeServidorNome(input.conferidoPor || session.responsavelEquipe || 'Auditor').slice(
    0,
    120,
  );
  const userObs = (input.observacao || '').trim().slice(0, 260);
  const originLabel = `${asset.setor}${asset.localizacaoFisica ? ` (${asset.localizacaoFisica})` : ''}`;
  const destLabel = `${targetSectorName} (${cleanLocalDestino})`;
  const transferCheckObs = (
    userObs
      ? `Transferido de ${originLabel} para ${destLabel}. Obs.: ${userObs}`
      : `Transferido na conferência in loco de ${originLabel} para ${destLabel}.`
  ).slice(0, 400);

  const checkId = `${session.id}_${asset.id}`;
  const transferId = makeId('trf');

  const txRes = await db.transaction(async (tx) => {
    const [updatedAsset] = await tx
      .update(assets)
      .set({
        setor: targetSectorName,
        setorId: targetSectorId,
        localizacaoFisica: cleanLocalDestino,
        estadoBem: cleanEstado,
        statusBem: cleanStatusBem,
        updatedAt: new Date(),
      })
      .where(and(eq(assets.id, asset.id), eq(assets.workspaceId, workspaceId)))
      .returning();

    const [savedCheck] = await tx
      .insert(auditChecks)
      .values({
        id: checkId,
        workspaceId,
        sessionId: session.id,
        assetId: asset.id,
        tombo: asset.tombo.slice(0, 60),
        descricao: asset.descricao.slice(0, 300),
        setor: targetSectorName,
        localizacaoEncontrada: cleanLocalDestino,
        estadoBem: cleanEstado,
        statusBem: cleanStatusBem,
        resultado: 'conferido',
        conferidoPor: cleanAuditor,
        conferidoUid: actorUid,
        observacao: transferCheckObs,
        checkedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [auditChecks.sessionId, auditChecks.assetId],
        set: {
          setor: targetSectorName,
          localizacaoEncontrada: cleanLocalDestino,
          estadoBem: cleanEstado,
          statusBem: cleanStatusBem,
          resultado: 'conferido',
          conferidoPor: cleanAuditor,
          conferidoUid: actorUid,
          observacao: transferCheckObs,
          checkedAt: new Date(),
          validadoEtapa2: false,
          validadoPor: '',
          validadoUid: '',
          validadoEm: null,
          observacaoEtapa2: '',
        },
      })
      .returning();

    const [transferRecord] = await tx
      .insert(assetTransfers)
      .values({
        id: transferId,
        workspaceId,
        sessionId: session.id,
        commissionId: session.commissionId || '',
        commissionNome: session.commissionNome || '',
        assetId: asset.id,
        tombo: asset.tombo.slice(0, 60),
        descricao: asset.descricao.slice(0, 300),
        setorOrigemId: asset.setorId || '',
        setorOrigemNome: asset.setor.slice(0, 120),
        localOrigem: (asset.localizacaoFisica || '').slice(0, 160),
        setorDestinoId: targetSectorId,
        setorDestinoNome: targetSectorName,
        localDestino: cleanLocalDestino,
        estadoBem: cleanEstado,
        statusBem: cleanStatusBem,
        conferidoPor: cleanAuditor,
        conferidoUid: actorUid,
        observacao: userObs || 'Localizado fisicamente durante conferência in loco.',
      })
      .returning();

    await tx.insert(auditLogs).values({
      id: makeId('audlog'),
      workspaceId,
      entityType: 'asset',
      entityId: asset.id,
      entityLabel: `${asset.tombo} — ${asset.descricao.slice(0, 80)}`,
      action: 'TRANSFER_ASSET',
      actorUid,
      actorEmail: (actorEmail || cleanAuditor).slice(0, 180),
      motivo: transferCheckObs,
      details: {
        transferId,
        tombo: asset.tombo,
        setorOrigem: asset.setor,
        localOrigem: asset.localizacaoFisica || '',
        setorDestino: targetSectorName,
        localDestino: cleanLocalDestino,
        commissionId: session.commissionId || '',
        sessionId: session.id,
      },
    });

    await tx
      .update(auditSessions)
      .set({ updatedAt: new Date() })
      .where(eq(auditSessions.id, session.id));

    return { transfer: transferRecord, check: savedCheck, updatedAsset };
  });

  const updatedSector = await appendSectorLocationIfMissing(
    workspaceId,
    targetSectorId,
    targetSectorName,
    cleanLocalDestino,
  );

  return {
    transfer: txRes.transfer,
    check: txRes.check,
    updatedAsset: txRes.updatedAsset,
    updatedSector,
  };
}

export async function confirmCrossSectorTransfer(params: {
  workspaceId: string;
  uid: string;
  actorEmail?: string;
  sessionId: string;
  input: {
    assetId: string;
    localDestino: string;
    estadoBem?: string;
    statusBem?: string;
    conferidoPor?: string;
    observacao?: string;
  };
}) {
  try {
    await assertWorkspaceAccess(params.workspaceId, params.uid, false);
    const [session] = await db
      .select()
      .from(auditSessions)
      .where(
        and(
          eq(auditSessions.id, params.sessionId),
          eq(auditSessions.workspaceId, params.workspaceId),
        ),
      )
      .limit(1);
    if (!session) throw new AppHttpError(404, 'Sessão de auditoria não encontrada.');
    if (session.status === 'encerrada') {
      throw new AppHttpError(400, 'Esta sessão de auditoria já foi encerrada.');
    }
    return await confirmCrossSectorTransferInternal({
      workspaceId: params.workspaceId,
      session,
      actorUid: params.uid,
      actorEmail: params.actorEmail,
      input: params.input,
    });
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('confirmCrossSectorTransfer failed:', error);
    throw new AppHttpError(500, 'Erro ao transferir bem patrimonial para o setor auditado.', {
      cause: error,
    });
  }
}

export async function publicConfirmCrossSectorTransfer(params: {
  workspaceId: string;
  sessionId: string;
  token: string;
  input: {
    assetId: string;
    localDestino: string;
    estadoBem?: string;
    statusBem?: string;
    conferidoPor?: string;
    observacao?: string;
  };
}) {
  try {
    const session = await verifySessionToken(
      params.workspaceId,
      params.sessionId,
      params.token,
      true,
    );
    const res = await confirmCrossSectorTransferInternal({
      workspaceId: params.workspaceId,
      session,
      actorUid: 'link-publico',
      actorEmail: 'link-publico',
      input: params.input,
    });
    return {
      ...res,
      updatedSector: res.updatedSector ? { ...res.updatedSector, qrToken: '' } : null,
    };
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('publicConfirmCrossSectorTransfer failed:', error);
    throw new AppHttpError(500, 'Erro ao transferir bem patrimonial pelo link.', { cause: error });
  }
}

export async function getWorkspaceTransfers(workspaceId: string, uid: string) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, false);
    const rows = await db
      .select()
      .from(assetTransfers)
      .where(eq(assetTransfers.workspaceId, workspaceId))
      .orderBy(desc(assetTransfers.transferredAt));
    return rows.map((t) => ({
      ...t,
      conferidoPor: normalizeServidorNome(t.conferidoPor),
    }));
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('getWorkspaceTransfers failed:', error);
    throw new AppHttpError(500, 'Erro ao consultar transferências de bens.', { cause: error });
  }
}

export async function getSessionTransfers(
  workspaceId: string,
  uid: string,
  sessionId: string,
) {
  try {
    await assertWorkspaceAccess(workspaceId, uid, false);
    const rows = await db
      .select()
      .from(assetTransfers)
      .where(
        and(
          eq(assetTransfers.workspaceId, workspaceId),
          eq(assetTransfers.sessionId, sessionId),
        ),
      )
      .orderBy(desc(assetTransfers.transferredAt));
    return rows.map((t) => ({
      ...t,
      conferidoPor: normalizeServidorNome(t.conferidoPor),
    }));
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('getSessionTransfers failed:', error);
    throw new AppHttpError(500, 'Erro ao consultar transferências da sessão.', { cause: error });
  }
}

export async function publicGetSessionTransfers(params: {
  workspaceId: string;
  sessionId: string;
  token: string;
}) {
  try {
    await verifySessionToken(params.workspaceId, params.sessionId, params.token, false);
    const rows = await db
      .select()
      .from(assetTransfers)
      .where(
        and(
          eq(assetTransfers.workspaceId, params.workspaceId),
          eq(assetTransfers.sessionId, params.sessionId),
        ),
      )
      .orderBy(desc(assetTransfers.transferredAt));
    return rows.map((t) => ({
      ...t,
      conferidoPor: normalizeServidorNome(t.conferidoPor),
    }));
  } catch (error) {
    if (error instanceof AppHttpError) throw error;
    console.error('publicGetSessionTransfers failed:', error);
    throw new AppHttpError(500, 'Erro ao consultar transferências da sessão.', { cause: error });
  }
}


