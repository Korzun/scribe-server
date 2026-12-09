import { redirectUriMatches } from '@modelcontextprotocol/sdk/server/auth/handlers/authorize.js';
import type { OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js';
import type { PrismaClient } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';

import { logger } from '../logger';
import { listAssistants, listCalls, renameAssistant } from '../mcp/activity';
import {
  clientDisplay,
  createAuthorizationCode,
  deleteGrant,
  listGrants,
  resolveGrantedScopes,
  upsertGrant,
} from '../mcp/tokens';
import { ownerAuth } from '../middleware/owner-auth';
import { getLibrary } from '../services/library';
import type { JwtSecret } from '../services/token';
import { sealedWrap } from './library';

const log = logger('McpAdminRoute');

export type McpAdminRouterDeps = {
  prisma: PrismaClient;
  jwtSecret: JwtSecret;
  now: () => number;
  /** Whether `/mcp` is served; consent is refused when it is not. */
  mcpEnabled: boolean;
};

/**
 * The consent decision (spec §10). The SDK's authorize endpoint already
 * validated the client and redirect URI once before sending the browser to
 * `/connect`, but the page hands the parameters back as a request body, and a
 * body is a claim: everything is re-checked here against the client's
 * registration before a code is written, and before a DENY redirect too, so
 * this route can never be used to bounce a browser to an unregistered URL.
 *
 * The browser mints the authorization code itself and sends only its hash
 * and the Library Key sealed under it; the vault never sees the code, so the
 * redirect URL it answers with carries `state` and nothing else, and the page
 * appends `code` before following it.
 */
const authorizeBody = z.object({
  clientId: z.string().min(1).max(200),
  redirectUri: z.url().max(2000),
  codeChallenge: z.string().min(1).max(128),
  state: z.string().max(2000).nullish(),
  scope: z.string().max(200).nullish(),
  resource: z.url().max(2000).nullish(),
  approve: z.boolean(),
  codeHash: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  wrap: sealedWrap().optional(),
});

/** A rename: up to 64 characters, trimmed; blank restores the registered name. */
const assistantRenameBody = z.object({ name: z.string().trim().max(64) });

export const MCP_NOT_ENABLED = 'MCP is not enabled';

/**
 * The owner's side of the remote MCP (spec §10): what the consent page needs
 * to know about a client, the consent decision, the list of connected
 * assistants, and Disconnect. Owner auth throughout, like the rest of the
 * admin API. Nothing here logs a hash, a wrap or a redirect URI: client and
 * grant ids only.
 */
export function createMcpAdminRouter({
  prisma,
  jwtSecret,
  now,
  mcpEnabled,
}: McpAdminRouterDeps): Router {
  const router = Router();
  const auth = ownerAuth({ prisma, jwtSecret, now });

  const getClient = async (clientId: string) => {
    const row = await prisma.mcpClient.findUnique({ where: { clientId } });
    if (row === null) return null;
    return {
      ...clientDisplay(row.metadata),
      registered: JSON.parse(row.metadata) as OAuthClientInformationFull,
    };
  };

  router.get('/mcp/clients/:clientId', auth, async (req, res, next) => {
    try {
      if (!mcpEnabled) {
        res.status(404).json({ error: MCP_NOT_ENABLED });
        return;
      }
      const clientId = String(req.params.clientId);
      const client = await getClient(clientId);
      if (client === null) {
        res.status(404).json({ error: 'Unknown client' });
        return;
      }
      res.json({ clientId, clientName: client.clientName, clientUri: client.clientUri });
    } catch (err) {
      next(err);
    }
  });

  router.post('/mcp/authorize', auth, async (req, res, next) => {
    try {
      if (!mcpEnabled) {
        res.status(404).json({ error: MCP_NOT_ENABLED });
        return;
      }
      const parsed = authorizeBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid request' });
        return;
      }
      const data = parsed.data;
      const library = await getLibrary(prisma);
      if (library === null) {
        res.status(404).json({ error: 'No library' });
        return;
      }
      const client = await getClient(data.clientId);
      if (client === null) {
        res.status(400).json({ error: 'Unknown client' });
        return;
      }
      if (
        !client.registered.redirect_uris.some((registered) =>
          redirectUriMatches(data.redirectUri, registered)
        )
      ) {
        res.status(400).json({ error: 'Unregistered redirect URI' });
        return;
      }

      const redirect = new URL(data.redirectUri);
      if (data.state != null) redirect.searchParams.set('state', data.state);

      if (!data.approve) {
        redirect.searchParams.set('error', 'access_denied');
        redirect.searchParams.set('error_description', 'The user denied the request');
        log.info(`MCP connection denied: client ${data.clientId}`);
        res.json({ redirectUrl: redirect.href });
        return;
      }

      if (data.codeHash === undefined || data.wrap === undefined) {
        res.status(400).json({ error: 'Invalid request' });
        return;
      }
      let scopes;
      try {
        scopes = resolveGrantedScopes(
          data.scope == null ? undefined : data.scope.split(' ').filter((s) => s !== '')
        );
      } catch {
        res.status(400).json({ error: 'No supported scope was requested' });
        return;
      }

      const { codeHash, wrap } = data;
      // The grant and its one-time code, or null when the code hash was seen before.
      const grantWithCode = async () => {
        const grant = await upsertGrant(
          prisma,
          { libraryId: library.id, clientId: data.clientId, scopes },
          now()
        );
        try {
          await createAuthorizationCode(
            prisma,
            {
              grantId: grant.id,
              redirectUri: data.redirectUri,
              codeChallenge: data.codeChallenge,
              resource: data.resource ?? null,
              codeHash,
              wrap,
            },
            now()
          );
        } catch {
          // A code hash this vault has already seen: the browser must mint
          // afresh, never reuse one.
          return null;
        }
        return grant;
      };
      const granted = await grantWithCode();
      if (granted === null) {
        res.status(400).json({ error: 'Invalid request' });
        return;
      }
      log.info(`MCP connection approved: client ${data.clientId}, grant ${granted.id}`);
      res.json({ redirectUrl: redirect.href });
    } catch (err) {
      next(err);
    }
  });

  router.get('/mcp/grants', auth, async (_req, res, next) => {
    try {
      res.json({ grants: await listGrants(prisma) });
    } catch (err) {
      next(err);
    }
  });

  // Assistant activity (design §2): who is or was connected, and each one's calls.
  router.get('/mcp/assistants', auth, async (_req, res, next) => {
    try {
      res.json({ assistants: await listAssistants(prisma, now()) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/mcp/assistants/:clientId/calls', auth, async (req, res, next) => {
    try {
      const before = typeof req.query.before === 'string' ? req.query.before : undefined;
      const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined;
      res.json(
        await listCalls(prisma, {
          clientId: String(req.params.clientId),
          before,
          limit: limit !== undefined && Number.isFinite(limit) ? limit : undefined,
          now: now(),
        })
      );
    } catch (err) {
      next(err);
    }
  });

  // Rename: the owner's name for an assistant; blank restores the registered one.
  router.patch('/mcp/assistants/:clientId', auth, async (req, res, next) => {
    try {
      const parsed = assistantRenameBody.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid request' });
        return;
      }
      const name = parsed.data.name === '' ? null : parsed.data.name;
      const clientId = String(req.params.clientId);
      if (!(await renameAssistant(prisma, clientId, name))) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      res.json({ clientId, name });
    } catch (err) {
      next(err);
    }
  });

  // Revoke: the grant goes, and every code, token and wrap with it. Idempotent.
  router.delete('/mcp/grants/:id', auth, async (req, res, next) => {
    try {
      const id = String(req.params.id);
      if (await deleteGrant(prisma, id)) log.info(`MCP connection disconnected: grant ${id}`);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  });

  return router;
}
