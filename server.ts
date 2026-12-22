import 'dotenv/config';
import express, { type Response } from 'express';
import { createServer } from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import { isSqlConfigured } from './src/db/index.ts';
import {
  AppHttpError,
  addSectorLocation,
  confirmCrossSectorTransfer,
  createActivityReport,
  createAsset,
  createAuditSession,
  createCommission,
  createSchedule,
  createSector,
  createServidor,
  createUntaggedAsset,
  deleteActivityReport,
  deleteAsset,
  deleteAuditCheck,
  deleteCommission,
  deleteSchedule,
  deleteSector,
  deleteServidor,
  deleteUntaggedAsset,
  ensureUserWorkspace,
  getAuditChecksForSession,
  getAuditLogs,
  getPublicAuditBootstrap,
  getPublicCommissionBootstrap,
  getPublicStage2Bootstrap,
  getSectorLocationUsage,
  getSessionTransfers,
  getUntaggedAssetsForSession,
  getWorkspaceBootstrap,
  getWorkspaceTombos,
  getWorkspaceTransfers,
  getWorkspaceUntaggedAssets,
  importAssetsBulk,
  importServidoresBulk,
  joinWorkspaceViaLink,
  linkUntaggedAssetToAsset,
  lookupAssetCrossSector,
  mutateSectorLocation,
  openCommissionSectorAudit,
  publicAddSectorLocation,
  publicConfirmCrossSectorTransfer,
  publicCreateActivityReport,
  publicCreateUntaggedAsset,
  publicDeleteAuditCheck,
  publicDeleteUntaggedAsset,
  publicGetAuditChecks,
  publicGetSessionTransfers,
  publicGetUntaggedAssets,
  publicLinkUntaggedAsset,
  publicLookupAssetCrossSector,
  publicOpenCommissionSectorAudit,
  publicUpsertAuditCheck,
  publicValidateAuditCheckStage2,
  queryAssets,
  seedDemoData,
  setCommissionSectorStage2Waiver,
  updateAsset,
  updateAuditSession,
  updateCommission,
  updateScheduleStatus,
  updateSector,
  updateServidor,
  upsertAuditCheck,
  validateAuditCheckStage2,
} from './src/db/repository.ts';
import { type AuthRequest, requireAuth } from './src/middleware/auth.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY não configurada no painel de Secrets do servidor.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function sendError(res: Response, error: unknown, fallback = 'Erro interno no servidor.') {
  if (error instanceof AppHttpError) {
    res.status(error.status).json({ error: error.message });
    return;
  }
  console.error('Unhandled API error:', error);
  res.status(500).json({ error: fallback });
}

async function startServer() {
  const app = express();
  const httpServer = createServer(app);
  app.use(express.json({ limit: '25mb' }));
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    next();
  });

  app.use(['/api/workspace', '/api/workspaces', '/api/public'], (_req, res, next) => {
    if (!isSqlConfigured) {
      res.status(503).json({
        error:
          'Banco de dados PostgreSQL não configurado. Defina DATABASE_URL (ou SQL_HOST, SQL_DB_NAME, SQL_USER e SQL_PASSWORD) no ambiente do servidor.',
      });
      return;
    }
    next();
  });

  // ---------------------------------------------------------------------------
  // Workspace & Auth Bootstrap
  // ---------------------------------------------------------------------------
  app.post('/api/workspace/ensure', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email || 'usuario@local';
      const displayName =
        typeof req.user!.name === 'string' && req.user!.name.trim()
          ? req.user!.name
          : email;

      const result = await ensureUserWorkspace({ uid, email, displayName });
      res.json(result);
    } catch (err) {
      sendError(res, err, 'Falha ao inicializar base de dados.');
    }
  });

  app.post('/api/workspace/join', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email || 'auditor@local';
      const displayName =
        typeof req.user!.name === 'string' && req.user!.name.trim()
          ? req.user!.name
          : email;

      const body = req.body as {
        workspaceId?: string;
        inviteToken?: string;
        auditId?: string | null;
        sectorId?: string | null;
        commissionId?: string | null;
      };
      if (!body.workspaceId || !body.inviteToken) {
        res.status(400).json({ error: 'Parâmetros de convite inválidos.' });
        return;
      }

      const result = await joinWorkspaceViaLink({
        uid,
        email,
        displayName,
        workspaceId: body.workspaceId,
        inviteToken: body.inviteToken,
        auditId: body.auditId,
        sectorId: body.sectorId,
        commissionId: body.commissionId,
      });
      res.json(result);
    } catch (err) {
      sendError(res, err, 'Falha ao acessar auditoria compartilhada.');
    }
  });

  app.get('/api/workspaces/:workspaceId/bootstrap', requireAuth, async (req: AuthRequest, res) => {
    try {
      const data = await getWorkspaceBootstrap(req.params.workspaceId, req.user!.uid);
      res.json(data);
    } catch (err) {
      sendError(res, err, 'Falha ao carregar dados do painel.');
    }
  });

  app.post('/api/workspaces/:workspaceId/seed-demo', requireAuth, async (req: AuthRequest, res) => {
    try {
      const data = await seedDemoData(req.params.workspaceId, req.user!.uid);
      res.json(data);
    } catch (err) {
      sendError(res, err, 'Falha ao carregar dados de exemplo.');
    }
  });

  // ---------------------------------------------------------------------------
  // Assets (Patrimônio)
  // ---------------------------------------------------------------------------
  app.get('/api/workspaces/:workspaceId/assets', requireAuth, async (req: AuthRequest, res) => {
    try {
      const result = await queryAssets(req.params.workspaceId, req.user!.uid, {
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        setor: typeof req.query.setor === 'string' ? req.query.setor : undefined,
        setorId: typeof req.query.setorId === 'string' ? req.query.setorId : undefined,
        estado: typeof req.query.estado === 'string' ? req.query.estado : undefined,
        statusBem: typeof req.query.statusBem === 'string' ? req.query.statusBem : undefined,
        sortBy: typeof req.query.sortBy === 'string' ? req.query.sortBy : undefined,
        sortDir: typeof req.query.sortDir === 'string' ? req.query.sortDir : undefined,
        limit: req.query.limit ? Number(req.query.limit) : undefined,
        offset: req.query.offset ? Number(req.query.offset) : undefined,
      });
      res.json(result);
    } catch (err) {
      sendError(res, err, 'Falha ao consultar bens patrimoniais.');
    }
  });

  app.get('/api/workspaces/:workspaceId/assets/tombos', requireAuth, async (req: AuthRequest, res) => {
    try {
      const tombos = await getWorkspaceTombos(req.params.workspaceId, req.user!.uid);
      res.json({ tombos });
    } catch (err) {
      sendError(res, err, 'Falha ao consultar tombos cadastrados.');
    }
  });

  app.post('/api/workspaces/:workspaceId/assets', requireAuth, async (req: AuthRequest, res) => {
    try {
      const created = await createAsset(req.params.workspaceId, req.user!.uid, req.body);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 'Falha ao cadastrar bem.');
    }
  });

  app.put('/api/workspaces/:workspaceId/assets/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const updated = await updateAsset(
        req.params.workspaceId,
        req.user!.uid,
        req.params.id,
        req.body,
      );
      res.json(updated);
    } catch (err) {
      sendError(res, err, 'Falha ao atualizar bem.');
    }
  });

  app.delete('/api/workspaces/:workspaceId/assets/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      await deleteAsset(req.params.workspaceId, req.user!.uid, req.params.id);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 'Falha ao excluir bem.');
    }
  });

  app.post('/api/workspaces/:workspaceId/assets/import', requireAuth, async (req: AuthRequest, res) => {
    try {
      const body = req.body as { rows?: unknown };
      if (!body || !Array.isArray(body.rows)) {
        res.status(400).json({ error: 'Lista de registros inválida para importação.' });
        return;
      }
      const result = await importAssetsBulk(req.params.workspaceId, req.user!.uid, body.rows);
      res.json(result);
    } catch (err) {
      sendError(res, err, 'Falha ao importar planilha.');
    }
  });

  app.get(
    '/api/workspaces/:workspaceId/assets/cross-sector-lookup',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const query = typeof req.query.q === 'string' ? req.query.q : '';
        const excludeSectorId =
          typeof req.query.excludeSectorId === 'string' ? req.query.excludeSectorId : undefined;
        const excludeSectorName =
          typeof req.query.excludeSectorName === 'string'
            ? req.query.excludeSectorName
            : undefined;
        const items = await lookupAssetCrossSector({
          workspaceId: req.params.workspaceId,
          uid: req.user!.uid,
          query,
          excludeSectorId,
          excludeSectorName,
        });
        res.json({ items });
      } catch (err) {
        sendError(res, err, 'Falha ao buscar tombo em outros setores.');
      }
    },
  );

  app.get(
    '/api/workspaces/:workspaceId/transfers',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const items = await getWorkspaceTransfers(req.params.workspaceId, req.user!.uid);
        res.json({ items });
      } catch (err) {
        sendError(res, err, 'Falha ao carregar relatório de transferências.');
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Sectors (Setores)
  // ---------------------------------------------------------------------------
  app.post('/api/workspaces/:workspaceId/sectors', requireAuth, async (req: AuthRequest, res) => {
    try {
      const created = await createSector(req.params.workspaceId, req.user!.uid, req.body);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 'Falha ao cadastrar setor.');
    }
  });

  app.put('/api/workspaces/:workspaceId/sectors/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const updated = await updateSector(
        req.params.workspaceId,
        req.user!.uid,
        req.params.id,
        req.body,
      );
      res.json(updated);
    } catch (err) {
      sendError(res, err, 'Falha ao atualizar setor.');
    }
  });

  app.delete('/api/workspaces/:workspaceId/sectors/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const motivo =
        typeof req.body?.motivo === 'string'
          ? req.body.motivo
          : typeof req.query.motivo === 'string'
            ? req.query.motivo
            : undefined;
      const auditLog = await deleteSector(req.params.workspaceId, req.user!.uid, req.params.id, {
        actorEmail: req.user!.email || '',
        motivo,
      });
      res.json({ ok: true, auditLog });
    } catch (err) {
      sendError(res, err, 'Falha ao excluir setor.');
    }
  });

  app.get('/api/workspaces/:workspaceId/audit-logs', requireAuth, async (req: AuthRequest, res) => {
    try {
      const logs = await getAuditLogs(req.params.workspaceId, req.user!.uid);
      res.json({ logs });
    } catch (err) {
      sendError(res, err, 'Falha ao consultar logs de auditoria.');
    }
  });

  // ---------------------------------------------------------------------------
  // Servidores
  // ---------------------------------------------------------------------------
  app.post('/api/workspaces/:workspaceId/servidores', requireAuth, async (req: AuthRequest, res) => {
    try {
      const created = await createServidor(req.params.workspaceId, req.user!.uid, req.body);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 'Falha ao cadastrar servidor.');
    }
  });

  app.put('/api/workspaces/:workspaceId/servidores/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const updated = await updateServidor(
        req.params.workspaceId,
        req.user!.uid,
        req.params.id,
        req.body,
      );
      res.json(updated);
    } catch (err) {
      sendError(res, err, 'Falha ao atualizar servidor.');
    }
  });

  app.delete('/api/workspaces/:workspaceId/servidores/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      await deleteServidor(req.params.workspaceId, req.user!.uid, req.params.id);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 'Falha ao excluir servidor.');
    }
  });

  app.post('/api/workspaces/:workspaceId/servidores/import', requireAuth, async (req: AuthRequest, res) => {
    try {
      const body = req.body as { rows?: unknown };
      if (!body || !Array.isArray(body.rows)) {
        res.status(400).json({ error: 'Lista de servidores inválida para importação.' });
        return;
      }
      const result = await importServidoresBulk(req.params.workspaceId, req.user!.uid, body.rows);
      res.json(result);
    } catch (err) {
      sendError(res, err, 'Falha ao importar servidores.');
    }
  });

  // ---------------------------------------------------------------------------
  // Commissions, Schedules, Reports & Audit Sessions
  // ---------------------------------------------------------------------------
  app.post('/api/workspaces/:workspaceId/commissions', requireAuth, async (req: AuthRequest, res) => {
    try {
      const created = await createCommission(req.params.workspaceId, req.user!.uid, req.body);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 'Falha ao criar comissão.');
    }
  });

  app.put('/api/workspaces/:workspaceId/commissions/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const updated = await updateCommission(
        req.params.workspaceId,
        req.user!.uid,
        req.params.id,
        req.body,
      );
      res.json(updated);
    } catch (err) {
      sendError(res, err, 'Falha ao atualizar comissão.');
    }
  });

  app.delete('/api/workspaces/:workspaceId/commissions/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      await deleteCommission(req.params.workspaceId, req.user!.uid, req.params.id);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 'Falha ao excluir comissão.');
    }
  });

  app.post('/api/workspaces/:workspaceId/schedules', requireAuth, async (req: AuthRequest, res) => {
    try {
      const created = await createSchedule(req.params.workspaceId, req.user!.uid, req.body);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 'Falha ao criar etapa do cronograma.');
    }
  });

  app.patch('/api/workspaces/:workspaceId/schedules/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const body = req.body as { status?: string };
      const updated = await updateScheduleStatus(
        req.params.workspaceId,
        req.user!.uid,
        req.params.id,
        body.status || 'pendente',
      );
      res.json(updated);
    } catch (err) {
      sendError(res, err, 'Falha ao atualizar status da etapa.');
    }
  });

  app.delete('/api/workspaces/:workspaceId/schedules/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      await deleteSchedule(req.params.workspaceId, req.user!.uid, req.params.id);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 'Falha ao excluir etapa do cronograma.');
    }
  });

  app.post('/api/workspaces/:workspaceId/reports', requireAuth, async (req: AuthRequest, res) => {
    try {
      const created = await createActivityReport(req.params.workspaceId, req.user!.uid, req.body);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 'Falha ao registrar relatório.');
    }
  });

  app.delete('/api/workspaces/:workspaceId/reports/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      await deleteActivityReport(req.params.workspaceId, req.user!.uid, req.params.id);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, err, 'Falha ao excluir relatório.');
    }
  });

  app.post('/api/workspaces/:workspaceId/audit-sessions', requireAuth, async (req: AuthRequest, res) => {
    try {
      const created = await createAuditSession(req.params.workspaceId, req.user!.uid, req.body);
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 'Falha ao gerar sessão de auditoria.');
    }
  });

  app.patch('/api/workspaces/:workspaceId/audit-sessions/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const body = req.body as {
        status?: string;
        responsavelEquipe?: string;
        integrantesNomes?: string[];
      };
      const updated = await updateAuditSession(
        req.params.workspaceId,
        req.user!.uid,
        req.params.id,
        {
          status: body?.status,
          responsavelEquipe: body?.responsavelEquipe,
          integrantesNomes: body?.integrantesNomes,
        },
      );
      res.json(updated);
    } catch (err) {
      sendError(res, err, 'Falha ao atualizar sessão de auditoria.');
    }
  });

  app.get(
    '/api/workspaces/:workspaceId/audit-sessions/:sessionId/checks',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const checks = await getAuditChecksForSession(
          req.params.workspaceId,
          req.user!.uid,
          req.params.sessionId,
        );
        res.json({ checks });
      } catch (err) {
        sendError(res, err, 'Falha ao carregar conferências.');
      }
    },
  );

  app.post(
    '/api/workspaces/:workspaceId/sectors/:sectorId/locations',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const body = req.body as { nome?: string };
        const updated = await addSectorLocation(
          req.params.workspaceId,
          req.user!.uid,
          req.params.sectorId,
          body?.nome || '',
        );
        res.json(updated);
      } catch (err) {
        sendError(res, err, 'Falha ao salvar local do setor.');
      }
    },
  );

  app.get(
    '/api/workspaces/:workspaceId/sectors/:sectorId/location-usage',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const location = typeof req.query.location === 'string' ? req.query.location : '';
        const usage = await getSectorLocationUsage(
          req.params.workspaceId,
          req.user!.uid,
          req.params.sectorId,
          location,
        );
        res.json(usage);
      } catch (err) {
        sendError(res, err, 'Falha ao verificar uso do local.');
      }
    },
  );

  app.post(
    '/api/workspaces/:workspaceId/sectors/:sectorId/location-action',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const body = req.body as {
          action?: unknown;
          oldLocation?: unknown;
          newLocation?: unknown;
          applyToAssets?: unknown;
        };
        const action = body?.action === 'delete' ? 'delete' : body?.action === 'rename' ? 'rename' : null;
        if (!action) {
          res.status(400).json({ error: 'Ação inválida para local do setor.' });
          return;
        }
        const updated = await mutateSectorLocation(
          req.params.workspaceId,
          req.user!.uid,
          req.params.sectorId,
          {
            action,
            oldLocation: typeof body?.oldLocation === 'string' ? body.oldLocation : '',
            newLocation: typeof body?.newLocation === 'string' ? body.newLocation : '',
            applyToAssets: typeof body?.applyToAssets === 'boolean' ? body.applyToAssets : true,
            actorEmail: req.user!.email || '',
          },
        );
        res.json(updated);
      } catch (err) {
        sendError(res, err, 'Falha ao atualizar local do setor.');
      }
    },
  );

  app.put(
    '/api/workspaces/:workspaceId/audit-sessions/:sessionId/checks/:assetId',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const result = await upsertAuditCheck(
          req.params.workspaceId,
          req.user!.uid,
          req.params.sessionId,
          req.params.assetId,
          req.body,
        );
        res.json(result);
      } catch (err) {
        sendError(res, err, 'Falha ao registrar conferência em campo.');
      }
    },
  );

  app.post(
    '/api/workspaces/:workspaceId/audit-sessions/:sessionId/checks/:assetId/validate',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const result = await validateAuditCheckStage2(
          req.params.workspaceId,
          req.user!.uid,
          req.params.sessionId,
          req.params.assetId,
          req.body,
        );
        res.json(result);
      } catch (err) {
        sendError(res, err, 'Falha ao validar conferência na 2ª etapa.');
      }
    },
  );

  app.delete(
    '/api/workspaces/:workspaceId/audit-sessions/:sessionId/checks/:assetId',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        await deleteAuditCheck(
          req.params.workspaceId,
          req.user!.uid,
          req.params.sessionId,
          req.params.assetId,
        );
        res.json({ ok: true });
      } catch (err) {
        sendError(res, err, 'Falha ao remover conferência em campo.');
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Untagged Assets ("Bens Sem Tombo") — Authenticated
  // ---------------------------------------------------------------------------
  app.get(
    '/api/workspaces/:workspaceId/audit-sessions/:sessionId/untagged-assets',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const items = await getUntaggedAssetsForSession(
          req.params.workspaceId,
          req.user!.uid,
          req.params.sessionId,
        );
        res.json({ items });
      } catch (err) {
        sendError(res, err, 'Falha ao carregar bens sem tombo.');
      }
    },
  );

  app.post(
    '/api/workspaces/:workspaceId/audit-sessions/:sessionId/untagged-assets',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const result = await createUntaggedAsset(
          req.params.workspaceId,
          req.user!.uid,
          req.params.sessionId,
          req.body,
        );
        res.status(201).json(result);
      } catch (err) {
        sendError(res, err, 'Falha ao cadastrar bem sem tombo.');
      }
    },
  );

  app.post(
    '/api/workspaces/:workspaceId/audit-sessions/:sessionId/untagged-assets/:id/link',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const body = req.body as { assetId?: string; conferidoPor?: string; observacao?: string };
        if (!body?.assetId || typeof body.assetId !== 'string') {
          res.status(400).json({ error: 'Selecione o bem tombado para vinculação.' });
          return;
        }
        const result = await linkUntaggedAssetToAsset(
          req.params.workspaceId,
          req.user!.uid,
          req.params.sessionId,
          req.params.id,
          {
            assetId: body.assetId,
            conferidoPor: body.conferidoPor,
            observacao: body.observacao,
          },
        );
        res.json(result);
      } catch (err) {
        sendError(res, err, 'Falha ao vincular bem sem tombo.');
      }
    },
  );

  app.get(
    '/api/workspaces/:workspaceId/untagged-assets',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const items = await getWorkspaceUntaggedAssets(req.params.workspaceId, req.user!.uid);
        res.json({ items });
      } catch (err) {
        sendError(res, err, 'Falha ao carregar bens sem tombo do sistema.');
      }
    },
  );

  app.delete(
    '/api/workspaces/:workspaceId/audit-sessions/:sessionId/untagged-assets/:id',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        await deleteUntaggedAsset(
          req.params.workspaceId,
          req.user!.uid,
          req.params.sessionId,
          req.params.id,
        );
        res.json({ ok: true });
      } catch (err) {
        sendError(res, err, 'Falha ao remover bem sem tombo.');
      }
    },
  );

  app.get(
    '/api/workspaces/:workspaceId/audit-sessions/:sessionId/transfers',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const items = await getSessionTransfers(
          req.params.workspaceId,
          req.user!.uid,
          req.params.sessionId,
        );
        res.json({ items });
      } catch (err) {
        sendError(res, err, 'Falha ao carregar transferências da sessão.');
      }
    },
  );

  app.post(
    '/api/workspaces/:workspaceId/audit-sessions/:sessionId/transfers',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const body = req.body as {
          assetId?: unknown;
          localDestino?: unknown;
          estadoBem?: unknown;
          statusBem?: unknown;
          conferidoPor?: unknown;
          observacao?: unknown;
        };
        const result = await confirmCrossSectorTransfer({
          workspaceId: req.params.workspaceId,
          uid: req.user!.uid,
          actorEmail: req.user!.email || '',
          sessionId: req.params.sessionId,
          input: {
            assetId: typeof body?.assetId === 'string' ? body.assetId : '',
            localDestino: typeof body?.localDestino === 'string' ? body.localDestino : '',
            estadoBem: typeof body?.estadoBem === 'string' ? body.estadoBem : undefined,
            statusBem: typeof body?.statusBem === 'string' ? body.statusBem : undefined,
            conferidoPor: typeof body?.conferidoPor === 'string' ? body.conferidoPor : undefined,
            observacao: typeof body?.observacao === 'string' ? body.observacao : undefined,
          },
        });
        res.status(201).json(result);
      } catch (err) {
        sendError(res, err, 'Falha ao confirmar transferência de bem.');
      }
    },
  );

  app.post(
    '/api/workspaces/:workspaceId/commissions/:commissionId/sectors/:sectorId/stage2-waiver',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const body = req.body as {
          waived?: unknown;
          motivo?: unknown;
          waivedBy?: unknown;
        };
        const updated = await setCommissionSectorStage2Waiver({
          workspaceId: req.params.workspaceId,
          uid: req.user!.uid,
          actorEmail: req.user!.email || '',
          commissionId: req.params.commissionId,
          sectorId: req.params.sectorId,
          waived: Boolean(body?.waived),
          motivo: typeof body?.motivo === 'string' ? body.motivo : '',
          waivedBy: typeof body?.waivedBy === 'string' ? body.waivedBy : '',
        });
        res.json(updated);
      } catch (err) {
        sendError(res, err, 'Falha ao atualizar dispensa da 2ª etapa.');
      }
    },
  );

  app.post(
    '/api/workspaces/:workspaceId/commissions/:commissionId/sectors/:sectorId/session',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const body = req.body as { responsavelNome?: string; integrantesNomes?: unknown };
        const result = await openCommissionSectorAudit({
          workspaceId: req.params.workspaceId,
          uid: req.user!.uid,
          commissionId: req.params.commissionId,
          sectorId: req.params.sectorId,
          responsavelNome: typeof body?.responsavelNome === 'string' ? body.responsavelNome : '',
          integrantesNomes: Array.isArray(body?.integrantesNomes)
            ? body.integrantesNomes.filter((n): n is string => typeof n === 'string')
            : undefined,
        });
        res.json(result);
      } catch (err) {
        sendError(res, err, 'Falha ao abrir sessão de auditoria do setor.');
      }
    },
  );

  // ---------------------------------------------------------------------------
  // Public Token-Validated Audit Link Routes (incognito / multi-device access)
  // ---------------------------------------------------------------------------
  const readAuditToken = (req: express.Request): string => {
    const headerVal = req.headers['x-audit-token'];
    if (typeof headerVal === 'string' && headerVal.trim()) return headerVal.trim();
    if (typeof req.query.token === 'string' && req.query.token.trim()) return req.query.token.trim();
    return '';
  };

  app.get('/api/public/commission', async (req, res) => {
    try {
      const workspaceId = typeof req.query.w === 'string' ? req.query.w.trim() : '';
      const commissionId = typeof req.query.comissao === 'string' ? req.query.comissao.trim() : '';
      const token = readAuditToken(req);
      const data = await getPublicCommissionBootstrap({
        workspaceId,
        commissionId,
        token,
      });
      res.json(data);
    } catch (err) {
      sendError(res, err, 'Falha ao abrir portal da comissão.');
    }
  });

  app.get('/api/public/commission-stage2', async (req, res) => {
    try {
      const workspaceId = typeof req.query.w === 'string' ? req.query.w.trim() : '';
      const commissionId = typeof req.query.comissao === 'string' ? req.query.comissao.trim() : '';
      const token = readAuditToken(req);
      const data = await getPublicStage2Bootstrap({
        workspaceId,
        commissionId,
        token,
      });
      res.json(data);
    } catch (err) {
      sendError(res, err, 'Falha ao abrir portal da 2ª etapa.');
    }
  });

  app.post(
    '/api/public/commission/:workspaceId/:commissionId/sectors/:sectorId/session',
    async (req, res) => {
      try {
        const body = req.body as { responsavelNome?: string; integrantesNomes?: unknown };
        const result = await publicOpenCommissionSectorAudit({
          workspaceId: req.params.workspaceId,
          commissionId: req.params.commissionId,
          sectorId: req.params.sectorId,
          token: readAuditToken(req),
          responsavelNome: typeof body?.responsavelNome === 'string' ? body.responsavelNome : '',
          integrantesNomes: Array.isArray(body?.integrantesNomes)
            ? body.integrantesNomes.filter((n): n is string => typeof n === 'string')
            : undefined,
        });
        res.json(result);
      } catch (err) {
        sendError(res, err, 'Falha ao abrir auditoria do setor pelo link.');
      }
    },
  );

  app.get('/api/public/audit', async (req, res) => {
    try {
      const workspaceId = typeof req.query.w === 'string' ? req.query.w.trim() : '';
      const auditId = typeof req.query.audit === 'string' ? req.query.audit.trim() : null;
      const sectorId = typeof req.query.setor === 'string' ? req.query.setor.trim() : null;
      const token = readAuditToken(req);
      const data = await getPublicAuditBootstrap({
        workspaceId,
        auditId,
        sectorId,
        token,
      });
      res.json(data);
    } catch (err) {
      sendError(res, err, 'Falha ao abrir link de auditoria.');
    }
  });

  app.get('/api/public/audit/:workspaceId/sessions/:sessionId/checks', async (req, res) => {
    try {
      const checks = await publicGetAuditChecks({
        workspaceId: req.params.workspaceId,
        sessionId: req.params.sessionId,
        token: readAuditToken(req),
      });
      res.json({ checks });
    } catch (err) {
      sendError(res, err, 'Falha ao atualizar conferências.');
    }
  });

  app.put(
    '/api/public/audit/:workspaceId/sessions/:sessionId/checks/:assetId',
    async (req, res) => {
      try {
        const result = await publicUpsertAuditCheck({
          workspaceId: req.params.workspaceId,
          sessionId: req.params.sessionId,
          token: readAuditToken(req),
          assetId: req.params.assetId,
          input: req.body,
        });
        res.json(result);
      } catch (err) {
        sendError(res, err, 'Falha ao salvar conferência.');
      }
    },
  );

  app.post(
    '/api/public/audit/:workspaceId/sessions/:sessionId/checks/:assetId/validate',
    async (req, res) => {
      try {
        const result = await publicValidateAuditCheckStage2({
          workspaceId: req.params.workspaceId,
          sessionId: req.params.sessionId,
          token: readAuditToken(req),
          assetId: req.params.assetId,
          input: req.body,
        });
        res.json(result);
      } catch (err) {
        sendError(res, err, 'Falha ao validar conferência na 2ª etapa.');
      }
    },
  );

  app.delete(
    '/api/public/audit/:workspaceId/sessions/:sessionId/checks/:assetId',
    async (req, res) => {
      try {
        await publicDeleteAuditCheck({
          workspaceId: req.params.workspaceId,
          sessionId: req.params.sessionId,
          token: readAuditToken(req),
          assetId: req.params.assetId,
        });
        res.json({ ok: true });
      } catch (err) {
        sendError(res, err, 'Falha ao desmarcar conferência.');
      }
    },
  );

  app.post('/api/public/audit/:workspaceId/sectors/:sectorId/locations', async (req, res) => {
    try {
      const body = req.body as { nome?: string; sessionId?: string };
      const updated = await publicAddSectorLocation({
        workspaceId: req.params.workspaceId,
        sessionId: typeof body?.sessionId === 'string' ? body.sessionId : undefined,
        sectorId: req.params.sectorId,
        token: readAuditToken(req),
        nome: body?.nome || '',
      });
      res.json(updated);
    } catch (err) {
      sendError(res, err, 'Falha ao salvar local do setor.');
    }
  });

  app.get(
    '/api/public/audit/:workspaceId/sessions/:sessionId/untagged-assets',
    async (req, res) => {
      try {
        const items = await publicGetUntaggedAssets({
          workspaceId: req.params.workspaceId,
          sessionId: req.params.sessionId,
          token: readAuditToken(req),
        });
        res.json({ items });
      } catch (err) {
        sendError(res, err, 'Falha ao atualizar bens sem tombo.');
      }
    },
  );

  app.post(
    '/api/public/audit/:workspaceId/sessions/:sessionId/untagged-assets',
    async (req, res) => {
      try {
        const result = await publicCreateUntaggedAsset({
          workspaceId: req.params.workspaceId,
          sessionId: req.params.sessionId,
          token: readAuditToken(req),
          input: req.body,
        });
        res.status(201).json(result);
      } catch (err) {
        sendError(res, err, 'Falha ao cadastrar bem sem tombo.');
      }
    },
  );

  app.post(
    '/api/public/audit/:workspaceId/sessions/:sessionId/untagged-assets/:id/link',
    async (req, res) => {
      try {
        const body = req.body as { assetId?: string; conferidoPor?: string; observacao?: string };
        if (!body?.assetId || typeof body.assetId !== 'string') {
          res.status(400).json({ error: 'Selecione o bem tombado para vinculação.' });
          return;
        }
        const result = await publicLinkUntaggedAsset({
          workspaceId: req.params.workspaceId,
          sessionId: req.params.sessionId,
          token: readAuditToken(req),
          untaggedId: req.params.id,
          input: {
            assetId: body.assetId,
            conferidoPor: body.conferidoPor,
            observacao: body.observacao,
          },
        });
        res.json(result);
      } catch (err) {
        sendError(res, err, 'Falha ao vincular bem sem tombo.');
      }
    },
  );

  app.delete(
    '/api/public/audit/:workspaceId/sessions/:sessionId/untagged-assets/:id',
    async (req, res) => {
      try {
        await publicDeleteUntaggedAsset({
          workspaceId: req.params.workspaceId,
          sessionId: req.params.sessionId,
          token: readAuditToken(req),
          untaggedId: req.params.id,
        });
        res.json({ ok: true });
      } catch (err) {
        sendError(res, err, 'Falha ao remover bem sem tombo.');
      }
    },
  );

  app.get(
    '/api/public/audit/:workspaceId/sessions/:sessionId/cross-sector-lookup',
    async (req, res) => {
      try {
        const query = typeof req.query.q === 'string' ? req.query.q : '';
        const items = await publicLookupAssetCrossSector({
          workspaceId: req.params.workspaceId,
          sessionId: req.params.sessionId,
          token: readAuditToken(req),
          query,
        });
        res.json({ items });
      } catch (err) {
        sendError(res, err, 'Falha ao buscar tombo em outros setores.');
      }
    },
  );

  app.get(
    '/api/public/audit/:workspaceId/sessions/:sessionId/transfers',
    async (req, res) => {
      try {
        const items = await publicGetSessionTransfers({
          workspaceId: req.params.workspaceId,
          sessionId: req.params.sessionId,
          token: readAuditToken(req),
        });
        res.json({ items });
      } catch (err) {
        sendError(res, err, 'Falha ao carregar transferências da sessão.');
      }
    },
  );

  app.post(
    '/api/public/audit/:workspaceId/sessions/:sessionId/transfers',
    async (req, res) => {
      try {
        const body = req.body as {
          assetId?: unknown;
          localDestino?: unknown;
          estadoBem?: unknown;
          statusBem?: unknown;
          conferidoPor?: unknown;
          observacao?: unknown;
        };
        const result = await publicConfirmCrossSectorTransfer({
          workspaceId: req.params.workspaceId,
          sessionId: req.params.sessionId,
          token: readAuditToken(req),
          input: {
            assetId: typeof body?.assetId === 'string' ? body.assetId : '',
            localDestino: typeof body?.localDestino === 'string' ? body.localDestino : '',
            estadoBem: typeof body?.estadoBem === 'string' ? body.estadoBem : undefined,
            statusBem: typeof body?.statusBem === 'string' ? body.statusBem : undefined,
            conferidoPor: typeof body?.conferidoPor === 'string' ? body.conferidoPor : undefined,
            observacao: typeof body?.observacao === 'string' ? body.observacao : undefined,
          },
        });
        res.status(201).json(result);
      } catch (err) {
        sendError(res, err, 'Falha ao transferir bem patrimonial pelo link.');
      }
    },
  );

  app.post('/api/public/audit/:workspaceId/sessions/:sessionId/reports', async (req, res) => {
    try {
      const created = await publicCreateActivityReport({
        workspaceId: req.params.workspaceId,
        sessionId: req.params.sessionId,
        token: readAuditToken(req),
        input: req.body,
      });
      res.status(201).json(created);
    } catch (err) {
      sendError(res, err, 'Falha ao enviar relatório de atividades.');
    }
  });

  // ---------------------------------------------------------------------------
  // PDF Member Extraction (Gemini)
  // ---------------------------------------------------------------------------
  app.post('/api/extract-members-pdf', requireAuth, async (req: AuthRequest, res) => {
    try {
      const body = req.body as { pdfBase64?: unknown; fileName?: unknown };
      if (!body || typeof body.pdfBase64 !== 'string' || body.pdfBase64.trim().length === 0) {
        res.status(400).json({ error: 'Arquivo PDF inválido ou ausente.' });
        return;
      }

      const cleanedBase64 = body.pdfBase64.replace(/^data:application\/pdf;base64,/i, '').trim();
      if (cleanedBase64.length > 14 * 1024 * 1024) {
        res.status(413).json({ error: 'O PDF excede o limite de 10 MB para extração.' });
        return;
      }

      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        store: false,
        system_instruction:
          'Você é um extrator preciso de dados de portarias, atas e documentos administrativos públicos brasileiros. ' +
          'Extraia todas as pessoas / servidores mencionados como membros, integrantes, presidente, secretário ou participantes da comissão no PDF. ' +
          'Retorne apenas dados explicitamente presentes no documento, sem inventar matrículas ou nomes.',
        input: [
          {
            type: 'document',
            mime_type: 'application/pdf',
            data: cleanedBase64,
          },
          {
            type: 'text',
            text:
              'Analise este PDF e extraia a lista de servidores/membros mencionados (nome completo, matrícula se houver, QRA/sigla se houver, telefone se houver, unidade/setor se houver, e função na comissão como Presidente ou Membro).',
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              portariaNumero: {
                type: 'string',
                description: 'Número ou identificação da portaria/ato, se presente no PDF.',
              },
              members: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    nome: { type: 'string', description: 'Nome completo do servidor.' },
                    matricula: { type: 'string', description: 'Número da matrícula funcional, se constar.' },
                    qra: { type: 'string', description: 'QRA ou nome de guerra/identificação, se constar.' },
                    telefone: { type: 'string', description: 'Telefone de contato, se constar.' },
                    unidade: { type: 'string', description: 'Unidade ou lotação, se constar.' },
                    funcao: { type: 'string', description: 'Papel citado no documento (ex: Presidente, Membro, Secretário).' },
                  },
                  required: ['nome'],
                },
              },
            },
            required: ['members'],
          },
        },
      });

      const rawJson = interaction.output_text?.trim() || '{"members":[]}';
      const parsed = JSON.parse(rawJson) as {
        portariaNumero?: string;
        members?: Array<{
          nome?: string;
          matricula?: string;
          qra?: string;
          telefone?: string;
          unidade?: string;
          funcao?: string;
        }>;
      };

      const members = Array.isArray(parsed.members)
        ? parsed.members
            .filter((m) => typeof m?.nome === 'string' && m.nome.trim().length > 0)
            .map((m) => ({
              nome: (m.nome || '')
                .trim()
                .replace(/\s+/g, ' ')
                .split(' ')
                .filter(Boolean)
                .map(
                  (part) =>
                    part.charAt(0).toLocaleUpperCase('pt-BR') +
                    part.slice(1).toLocaleLowerCase('pt-BR'),
                )
                .join(' '),
              matricula: (m.matricula || '').trim(),
              qra: (m.qra || '').trim().replace(/\s+/g, ' ').toLocaleUpperCase('pt-BR'),
              telefone: (m.telefone || '').trim(),
              unidade: (m.unidade || '').trim(),
              funcao: (m.funcao || '').trim(),
            }))
        : [];

      res.json({
        portariaNumero: typeof parsed.portariaNumero === 'string' ? parsed.portariaNumero.trim() : '',
        members,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Falha ao processar o PDF.';
      const status = message.includes('GEMINI_API_KEY') ? 500 : 502;
      res.status(status).json({ error: message });
    }
  });

  if (!isProduction) {
    const hmrEnabled = process.env.DISABLE_HMR !== 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: hmrEnabled ? { server: httpServer } : false,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const noCacheFiles = new Set([
      'index.html',
      'sw.js',
      'registerSW.js',
      'manifest.webmanifest',
    ]);
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          const baseName = path.basename(filePath);
          if (noCacheFiles.has(baseName)) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Rota de API não encontrada.' });
        return;
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Patrimônius server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
