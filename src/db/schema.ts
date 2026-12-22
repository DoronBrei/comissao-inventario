import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const workspaces = pgTable('workspaces', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  ownerId: text('owner_id').notNull(),
  seededDemo: boolean('seeded_demo').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const workspaceMembers = pgTable(
  'workspace_members',
  {
    id: serial('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    uid: text('uid').notNull(),
    email: text('email').notNull(),
    displayName: text('display_name').notNull(),
    role: text('role').notNull().default('auditor'),
    inviteToken: text('invite_token').default(''),
    auditId: text('audit_id').default(''),
    sectorId: text('sector_id').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('workspace_members_ws_uid_idx').on(table.workspaceId, table.uid),
    index('workspace_members_uid_idx').on(table.uid),
  ],
);

export const sectors = pgTable(
  'sectors',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    codigo: text('codigo').notNull(),
    nome: text('nome').notNull(),
    subSetores: jsonb('sub_setores').$type<string[]>().notNull().default([]),
    localizacaoPadrao: text('localizacao_padrao').default(''),
    responsavelId: text('responsavel_id').default(''),
    responsavelNome: text('responsavel_nome').default(''),
    responsavelMatricula: text('responsavel_matricula').default(''),
    descricao: text('descricao').default(''),
    qrToken: text('qr_token').notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('sectors_workspace_idx').on(table.workspaceId)],
);

export const servidores = pgTable(
  'servidores',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    matricula: text('matricula').notNull(),
    nome: text('nome').notNull(),
    qra: text('qra').default(''),
    telefone: text('telefone').default(''),
    unidade: text('unidade').default(''),
    cargo: text('cargo').default(''),
    setorId: text('setor_id').default(''),
    setorNome: text('setor_nome').default(''),
    ramal: text('ramal').default(''),
    ativo: boolean('ativo').notNull().default(true),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('servidores_workspace_idx').on(table.workspaceId)],
);

export const assets = pgTable(
  'assets',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    setor: text('setor').notNull(),
    setorId: text('setor_id').default(''),
    descricao: text('descricao').notNull(),
    dataTombamento: text('data_tombamento').default(''),
    tombo: text('tombo').notNull(),
    tomboNormalized: text('tombo_normalized').notNull(),
    numeroNotaFiscal: text('numero_nota_fiscal').default(''),
    dataNf: text('data_nf').default(''),
    notaEmpenho: text('nota_empenho').default(''),
    status: text('status').notNull().default('Tombado'),
    valorLiquido: doublePrecision('valor_liquido').notNull().default(0),
    placa: text('placa').default(''),
    chassi: text('chassi').default(''),
    localizacaoFisica: text('localizacao_fisica').default(''),
    estadoBem: text('estado_bem').notNull().default('bom'),
    statusBem: text('status_bem').notNull().default('em uso'),
    responsavelId: text('responsavel_id').default(''),
    responsavelNome: text('responsavel_nome').default(''),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('assets_ws_tombo_unique_idx').on(table.workspaceId, table.tomboNormalized),
    index('assets_ws_setor_idx').on(table.workspaceId, table.setor),
    index('assets_ws_tombo_idx').on(table.workspaceId, table.tombo),
  ],
);

export const commissions = pgTable(
  'commissions',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    ano: text('ano').default(''),
    nome: text('nome').notNull(),
    portaria: text('portaria').default(''),
    presidenteNome: text('presidente_nome').notNull(),
    presidenteId: text('presidente_id').default(''),
    membrosNomes: jsonb('membros_nomes').$type<string[]>().notNull().default([]),
    membrosIds: jsonb('membros_ids').$type<string[]>().notNull().default([]),
    dataInicio: text('data_inicio').default(''),
    dataFim: text('data_fim').default(''),
    objetivo: text('objetivo').default(''),
    status: text('status').notNull().default('ativa'),
    shareToken: text('share_token').default(''),
    stage2Token: text('stage2_token').default(''),
    stage2Waivers: jsonb('stage2_waivers')
      .$type<Record<string, { waived: boolean; motivo: string; waivedBy: string; waivedAt: string }>>()
      .notNull()
      .default({}),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('commissions_workspace_idx').on(table.workspaceId)],
);

export const commissionSchedules = pgTable(
  'commission_schedules',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    commissionId: text('commission_id').notNull(),
    titulo: text('titulo').notNull(),
    setorNome: text('setor_nome').default(''),
    responsavelNome: text('responsavel_nome').notNull(),
    dataInicio: text('data_inicio').default(''),
    dataFim: text('data_fim').default(''),
    dataPrevista: text('data_prevista').notNull(),
    dataConclusao: text('data_conclusao').default(''),
    status: text('status').notNull().default('pendente'),
    observacoes: text('observacoes').default(''),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('commission_schedules_ws_idx').on(table.workspaceId)],
);

export const activityReports = pgTable(
  'activity_reports',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    commissionId: text('commission_id').notNull(),
    commissionNome: text('commission_nome').notNull(),
    dataRelatorio: text('data_relatorio').notNull(),
    setorNome: text('setor_nome').notNull(),
    responsavelNome: text('responsavel_nome').notNull(),
    atividadeExecutada: text('atividade_executada').notNull(),
    bensConferidos: integer('bens_conferidos').notNull().default(0),
    bensConferidosManual: integer('bens_conferidos_manual').notNull().default(0),
    bensNaoLocalizados: integer('bens_nao_localizados').notNull().default(0),
    auditSessionId: text('audit_session_id').default(''),
    pendencias: text('pendencias').default(''),
    parecer: text('parecer').notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('activity_reports_ws_idx').on(table.workspaceId)],
);

export const auditSessions = pgTable(
  'audit_sessions',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    titulo: text('titulo').notNull(),
    commissionId: text('commission_id').default(''),
    commissionNome: text('commission_nome').default(''),
    setorId: text('setor_id').default(''),
    setorNome: text('setor_nome').notNull(),
    responsavelEquipe: text('responsavel_equipe').notNull(),
    integrantesNomes: jsonb('integrantes_nomes').$type<string[]>().notNull().default([]),
    shareToken: text('share_token').notNull(),
    status: text('status').notNull().default('ativa'),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('audit_sessions_ws_idx').on(table.workspaceId)],
);

export const auditChecks = pgTable(
  'audit_checks',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    sessionId: text('session_id')
      .notNull()
      .references(() => auditSessions.id, { onDelete: 'cascade' }),
    assetId: text('asset_id').notNull(),
    tombo: text('tombo').notNull(),
    descricao: text('descricao').notNull(),
    setor: text('setor').notNull(),
    localizacaoEncontrada: text('localizacao_encontrada').default(''),
    estadoBem: text('estado_bem').notNull(),
    statusBem: text('status_bem').notNull(),
    resultado: text('resultado').notNull(),
    conferidoPor: text('conferido_por').notNull(),
    conferidoUid: text('conferido_uid').notNull(),
    observacao: text('observacao').default(''),
    checkedAt: timestamp('checked_at').defaultNow().notNull(),
    validadoEtapa2: boolean('validado_etapa2').notNull().default(false),
    validadoPor: text('validado_por').default(''),
    validadoUid: text('validado_uid').default(''),
    validadoEm: timestamp('validado_em'),
    observacaoEtapa2: text('observacao_etapa2').default(''),
  },
  (table) => [
    uniqueIndex('audit_checks_session_asset_idx').on(table.sessionId, table.assetId),
    index('audit_checks_ws_session_idx').on(table.workspaceId, table.sessionId),
  ],
);

export const untaggedAssets = pgTable(
  'untagged_assets',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    sessionId: text('session_id')
      .notNull()
      .references(() => auditSessions.id, { onDelete: 'cascade' }),
    setorId: text('setor_id').default(''),
    setorNome: text('setor_nome').notNull(),
    descricao: text('descricao').notNull(),
    localizacaoFisica: text('localizacao_fisica').default(''),
    estadoBem: text('estado_bem').notNull().default('bom'),
    statusBem: text('status_bem').notNull().default('em uso'),
    observacao: text('observacao').default(''),
    conferidoPor: text('conferido_por').notNull().default('Auditor'),
    linkedAssetId: text('linked_asset_id').default(''),
    linkedTombo: text('linked_tombo').default(''),
    status: text('status').notNull().default('pendente'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('untagged_assets_ws_session_idx').on(table.workspaceId, table.sessionId)],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    entityLabel: text('entity_label').notNull().default(''),
    action: text('action').notNull(),
    actorUid: text('actor_uid').notNull(),
    actorEmail: text('actor_email').notNull().default(''),
    motivo: text('motivo').notNull().default(''),
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('audit_logs_ws_created_idx').on(table.workspaceId, table.createdAt)],
);

export const assetTransfers = pgTable(
  'asset_transfers',
  {
    id: text('id').primaryKey(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id, { onDelete: 'cascade' }),
    sessionId: text('session_id').default(''),
    commissionId: text('commission_id').default(''),
    commissionNome: text('commission_nome').default(''),
    assetId: text('asset_id').notNull(),
    tombo: text('tombo').notNull(),
    descricao: text('descricao').notNull(),
    setorOrigemId: text('setor_origem_id').default(''),
    setorOrigemNome: text('setor_origem_nome').notNull(),
    localOrigem: text('local_origem').default(''),
    setorDestinoId: text('setor_destino_id').default(''),
    setorDestinoNome: text('setor_destino_nome').notNull(),
    localDestino: text('local_destino').default(''),
    estadoBem: text('estado_bem').notNull().default('bom'),
    statusBem: text('status_bem').notNull().default('em uso'),
    conferidoPor: text('conferido_por').notNull().default('Auditor'),
    conferidoUid: text('conferido_uid').notNull().default(''),
    observacao: text('observacao').default(''),
    transferredAt: timestamp('transferred_at').defaultNow().notNull(),
  },
  (table) => [
    index('asset_transfers_ws_idx').on(table.workspaceId, table.transferredAt),
  ],
);


