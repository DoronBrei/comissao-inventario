import { sql } from 'drizzle-orm';
import { db, isSqlConfigured } from './index.ts';

let schemaInitPromise: Promise<void> | null = null;
let schemaReady = false;

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS "users" (
    "id" serial PRIMARY KEY NOT NULL,
    "uid" text NOT NULL UNIQUE,
    "email" text NOT NULL,
    "display_name" text DEFAULT '' NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL,
    "updated_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS "workspaces" (
    "id" text PRIMARY KEY NOT NULL,
    "name" text NOT NULL,
    "owner_id" text NOT NULL,
    "seeded_demo" boolean DEFAULT false NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL,
    "updated_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS "workspace_members" (
    "id" serial PRIMARY KEY NOT NULL,
    "workspace_id" text NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
    "uid" text NOT NULL,
    "email" text NOT NULL,
    "display_name" text NOT NULL,
    "role" text DEFAULT 'auditor' NOT NULL,
    "invite_token" text DEFAULT '',
    "audit_id" text DEFAULT '',
    "sector_id" text DEFAULT '',
    "created_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "workspace_members_ws_uid_idx" ON "workspace_members" ("workspace_id", "uid")`,
  `CREATE INDEX IF NOT EXISTS "workspace_members_uid_idx" ON "workspace_members" ("uid")`,
  `CREATE TABLE IF NOT EXISTS "sectors" (
    "id" text PRIMARY KEY NOT NULL,
    "workspace_id" text NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
    "codigo" text NOT NULL,
    "nome" text NOT NULL,
    "sub_setores" jsonb DEFAULT '[]'::jsonb NOT NULL,
    "localizacao_padrao" text DEFAULT '',
    "responsavel_id" text DEFAULT '',
    "responsavel_nome" text DEFAULT '',
    "responsavel_matricula" text DEFAULT '',
    "descricao" text DEFAULT '',
    "qr_token" text NOT NULL,
    "created_by" text NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL,
    "updated_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS "sectors_workspace_idx" ON "sectors" ("workspace_id")`,
  `CREATE TABLE IF NOT EXISTS "servidores" (
    "id" text PRIMARY KEY NOT NULL,
    "workspace_id" text NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
    "matricula" text NOT NULL,
    "nome" text NOT NULL,
    "qra" text DEFAULT '',
    "telefone" text DEFAULT '',
    "unidade" text DEFAULT '',
    "cargo" text DEFAULT '',
    "setor_id" text DEFAULT '',
    "setor_nome" text DEFAULT '',
    "ramal" text DEFAULT '',
    "ativo" boolean DEFAULT true NOT NULL,
    "created_by" text NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL,
    "updated_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS "servidores_workspace_idx" ON "servidores" ("workspace_id")`,
  `CREATE TABLE IF NOT EXISTS "assets" (
    "id" text PRIMARY KEY NOT NULL,
    "workspace_id" text NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
    "setor" text NOT NULL,
    "setor_id" text DEFAULT '',
    "descricao" text NOT NULL,
    "data_tombamento" text DEFAULT '',
    "tombo" text NOT NULL,
    "tombo_normalized" text NOT NULL,
    "numero_nota_fiscal" text DEFAULT '',
    "data_nf" text DEFAULT '',
    "nota_empenho" text DEFAULT '',
    "status" text DEFAULT 'Tombado' NOT NULL,
    "valor_liquido" double precision DEFAULT 0 NOT NULL,
    "placa" text DEFAULT '',
    "chassi" text DEFAULT '',
    "localizacao_fisica" text DEFAULT '',
    "estado_bem" text DEFAULT 'bom' NOT NULL,
    "status_bem" text DEFAULT 'em uso' NOT NULL,
    "responsavel_id" text DEFAULT '',
    "responsavel_nome" text DEFAULT '',
    "created_by" text NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL,
    "updated_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "assets_ws_tombo_unique_idx" ON "assets" ("workspace_id", "tombo_normalized")`,
  `CREATE INDEX IF NOT EXISTS "assets_ws_setor_idx" ON "assets" ("workspace_id", "setor")`,
  `CREATE INDEX IF NOT EXISTS "assets_ws_tombo_idx" ON "assets" ("workspace_id", "tombo")`,
  `CREATE TABLE IF NOT EXISTS "commissions" (
    "id" text PRIMARY KEY NOT NULL,
    "workspace_id" text NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
    "ano" text DEFAULT '',
    "nome" text NOT NULL,
    "portaria" text DEFAULT '',
    "presidente_nome" text NOT NULL,
    "presidente_id" text DEFAULT '',
    "membros_nomes" jsonb DEFAULT '[]'::jsonb NOT NULL,
    "membros_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
    "data_inicio" text DEFAULT '',
    "data_fim" text DEFAULT '',
    "objetivo" text DEFAULT '',
    "status" text DEFAULT 'ativa' NOT NULL,
    "created_by" text NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL,
    "updated_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS "commissions_workspace_idx" ON "commissions" ("workspace_id")`,
  `CREATE TABLE IF NOT EXISTS "commission_schedules" (
    "id" text PRIMARY KEY NOT NULL,
    "workspace_id" text NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
    "commission_id" text NOT NULL,
    "titulo" text NOT NULL,
    "setor_nome" text DEFAULT '',
    "responsavel_nome" text NOT NULL,
    "data_prevista" text NOT NULL,
    "data_conclusao" text DEFAULT '',
    "status" text DEFAULT 'pendente' NOT NULL,
    "observacoes" text DEFAULT '',
    "created_by" text NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL,
    "updated_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS "commission_schedules_ws_idx" ON "commission_schedules" ("workspace_id")`,
  `CREATE TABLE IF NOT EXISTS "activity_reports" (
    "id" text PRIMARY KEY NOT NULL,
    "workspace_id" text NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
    "commission_id" text NOT NULL,
    "commission_nome" text NOT NULL,
    "data_relatorio" text NOT NULL,
    "setor_nome" text NOT NULL,
    "responsavel_nome" text NOT NULL,
    "atividade_executada" text NOT NULL,
    "bens_conferidos" integer DEFAULT 0 NOT NULL,
    "bens_conferidos_manual" integer DEFAULT 0 NOT NULL,
    "bens_nao_localizados" integer DEFAULT 0 NOT NULL,
    "audit_session_id" text DEFAULT '',
    "pendencias" text DEFAULT '',
    "parecer" text NOT NULL,
    "created_by" text NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS "activity_reports_ws_idx" ON "activity_reports" ("workspace_id")`,
  `CREATE TABLE IF NOT EXISTS "audit_sessions" (
    "id" text PRIMARY KEY NOT NULL,
    "workspace_id" text NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
    "titulo" text NOT NULL,
    "commission_id" text DEFAULT '',
    "commission_nome" text DEFAULT '',
    "setor_id" text DEFAULT '',
    "setor_nome" text NOT NULL,
    "responsavel_equipe" text NOT NULL,
    "share_token" text NOT NULL,
    "status" text DEFAULT 'ativa' NOT NULL,
    "created_by" text NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL,
    "updated_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS "audit_sessions_ws_idx" ON "audit_sessions" ("workspace_id")`,
  `CREATE TABLE IF NOT EXISTS "audit_checks" (
    "id" text PRIMARY KEY NOT NULL,
    "workspace_id" text NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
    "session_id" text NOT NULL REFERENCES "audit_sessions"("id") ON DELETE cascade,
    "asset_id" text NOT NULL,
    "tombo" text NOT NULL,
    "descricao" text NOT NULL,
    "setor" text NOT NULL,
    "localizacao_encontrada" text DEFAULT '',
    "estado_bem" text NOT NULL,
    "status_bem" text NOT NULL,
    "resultado" text NOT NULL,
    "conferido_por" text NOT NULL,
    "conferido_uid" text NOT NULL,
    "observacao" text DEFAULT '',
    "checked_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "audit_checks_session_asset_idx" ON "audit_checks" ("session_id", "asset_id")`,
  `CREATE INDEX IF NOT EXISTS "audit_checks_ws_session_idx" ON "audit_checks" ("workspace_id", "session_id")`,
  `CREATE TABLE IF NOT EXISTS "audit_logs" (
    "id" text PRIMARY KEY NOT NULL,
    "workspace_id" text NOT NULL REFERENCES "workspaces"("id") ON DELETE cascade,
    "entity_type" text NOT NULL,
    "entity_id" text NOT NULL,
    "entity_label" text DEFAULT '' NOT NULL,
    "action" text NOT NULL,
    "actor_uid" text NOT NULL,
    "actor_email" text DEFAULT '' NOT NULL,
    "motivo" text DEFAULT '' NOT NULL,
    "details" jsonb DEFAULT '{}'::jsonb NOT NULL,
    "created_at" timestamp DEFAULT now() NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS "audit_logs_ws_created_idx" ON "audit_logs" ("workspace_id", "created_at")`,
];

export async function ensureSchemaInitialized(): Promise<void> {
  if (!isSqlConfigured || schemaReady) return;
  if (!schemaInitPromise) {
    schemaInitPromise = (async () => {
      for (const stmt of SCHEMA_STATEMENTS) {
        await db.execute(sql.raw(stmt));
      }
      schemaReady = true;
    })().catch((err) => {
      schemaInitPromise = null;
      throw err;
    });
  }
  await schemaInitPromise;
}
