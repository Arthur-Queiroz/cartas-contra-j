import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  cardCreateSchema,
  deckUpsertSchema,
  type CardType,
} from '@jcartas/shared';
import {
  clearAdminCookie,
  getAdminSession,
  requireAdmin,
  setAdminCookie,
  verifyAdminCredentials,
} from '../auth/adminAuth.js';
import {
  addCardsBulk,
  addCardToDeck,
  createDeck,
  deleteCard,
  deleteDeck,
  getDeckDetail,
  listDecks,
  updateCard,
  updateDeck,
} from '../db/index.js';
import type { RoomManager } from '../game/RoomManager.js';

const loginSchema = z.object({
  username: z.string().min(1),
  password: z.string().min(1),
});

const importSchema = z.object({
  format: z.enum(['json', 'csv']),
  content: z.string().min(1),
});

function parseCsvCards(content: string): Array<{ type: CardType; text: string }> {
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const items: Array<{ type: CardType; text: string }> = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (i === 0 && /^type[,;]/i.test(line)) continue;
    const sep = line.includes(';') && !line.includes(',') ? ';' : ',';
    const firstSep = line.indexOf(sep);
    if (firstSep === -1) continue;

    const rawType = line.slice(0, firstSep).trim().replace(/^"|"$/g, '').toLowerCase();
    const rawText = line
      .slice(firstSep + 1)
      .trim()
      .replace(/^"|"$/g, '')
      .replace(/""/g, '"');

    if ((rawType === 'black' || rawType === 'preta') && rawText) {
      items.push({ type: 'black', text: rawText });
    } else if ((rawType === 'white' || rawType === 'branca') && rawText) {
      items.push({ type: 'white', text: rawText });
    }
  }
  return items;
}

export function registerApiRoutes(app: FastifyInstance, roomManager: RoomManager): void {
  app.get('/healthz', async () => ({ ok: true, service: 'jcartas' }));

  // Public decks & rooms
  app.get('/api/decks', async () => {
    return { decks: listDecks(true) };
  });

  app.get<{ Querystring: { q?: string } }>('/api/rooms', async (req) => {
    return { rooms: roomManager.listPublicRooms(req.query.q) };
  });

  app.get<{ Params: { code: string } }>('/api/rooms/:code', async (req, reply) => {
    const meta = roomManager.getRoomMeta(req.params.code);
    if (!meta) return reply.code(404).send({ error: 'Sala não encontrada' });
    return { room: meta };
  });

  // Admin auth
  app.get('/api/admin/me', async (req) => {
    const session = getAdminSession(req);
    return { authenticated: Boolean(session), username: session?.username ?? null };
  });

  app.post('/api/admin/login', async (req, reply) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Usuário e senha são obrigatórios.' });
    }
    if (!verifyAdminCredentials(parsed.data.username, parsed.data.password)) {
      return reply.code(401).send({ error: 'Credenciais inválidas.' });
    }
    setAdminCookie(reply, parsed.data.username.trim());
    return { ok: true, username: parsed.data.username.trim() };
  });

  app.post('/api/admin/logout', async (_req, reply) => {
    clearAdminCookie(reply);
    return { ok: true };
  });

  // Admin decks CRUD
  app.get('/api/admin/decks', async (req, reply) => {
    if (!(await requireAdmin(req, reply))) return;
    return { decks: listDecks(false) };
  });

  app.get<{ Params: { id: string } }>('/api/admin/decks/:id', async (req, reply) => {
    if (!(await requireAdmin(req, reply))) return;
    const detail = getDeckDetail(Number(req.params.id));
    if (!detail) return reply.code(404).send({ error: 'Baralho não encontrado.' });
    return { deck: detail };
  });

  app.post('/api/admin/decks', async (req, reply) => {
    if (!(await requireAdmin(req, reply))) return;
    const parsed = deckUpsertSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
    }
    const created = createDeck(parsed.data);
    return reply.code(201).send({ deck: created });
  });

  app.put<{ Params: { id: string } }>('/api/admin/decks/:id', async (req, reply) => {
    if (!(await requireAdmin(req, reply))) return;
    const parsed = deckUpsertSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
    }
    const updated = updateDeck(Number(req.params.id), parsed.data);
    if (!updated) return reply.code(404).send({ error: 'Baralho não encontrado.' });
    return { deck: updated };
  });

  app.delete<{ Params: { id: string } }>('/api/admin/decks/:id', async (req, reply) => {
    if (!(await requireAdmin(req, reply))) return;
    const ok = deleteDeck(Number(req.params.id));
    if (!ok) return reply.code(404).send({ error: 'Baralho não encontrado.' });
    return { ok: true };
  });

  // Admin cards CRUD
  app.post<{ Params: { id: string } }>('/api/admin/decks/:id/cards', async (req, reply) => {
    if (!(await requireAdmin(req, reply))) return;
    const parsed = cardCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Carta inválida.' });
    }
    const card = addCardToDeck(Number(req.params.id), parsed.data);
    if (!card) return reply.code(404).send({ error: 'Baralho não encontrado.' });
    return reply.code(201).send({ card });
  });

  app.put<{ Params: { cardId: string } }>('/api/admin/cards/:cardId', async (req, reply) => {
    if (!(await requireAdmin(req, reply))) return;
    const parsed = cardCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Carta inválida.' });
    }
    const card = updateCard(Number(req.params.cardId), parsed.data);
    if (!card) return reply.code(404).send({ error: 'Carta não encontrada.' });
    return { card };
  });

  app.delete<{ Params: { cardId: string } }>('/api/admin/cards/:cardId', async (req, reply) => {
    if (!(await requireAdmin(req, reply))) return;
    const ok = deleteCard(Number(req.params.cardId));
    if (!ok) return reply.code(404).send({ error: 'Carta não encontrada.' });
    return { ok: true };
  });

  // Bulk import & export
  app.post<{ Params: { id: string } }>('/api/admin/decks/:id/import', async (req, reply) => {
    if (!(await requireAdmin(req, reply))) return;
    const parsed = importSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Formato de importação inválido.' });
    }

    let items: Array<{ type: CardType; text: string; pick?: number }> = [];
    if (parsed.data.format === 'csv') {
      items = parseCsvCards(parsed.data.content);
    } else {
      try {
        const json = JSON.parse(parsed.data.content) as unknown;
        if (Array.isArray(json)) {
          items = json
            .filter(
              (x): x is { type: CardType; text: string; pick?: number } =>
                typeof x === 'object' &&
                x !== null &&
                ((x as { type?: string }).type === 'black' ||
                  (x as { type?: string }).type === 'white') &&
                typeof (x as { text?: string }).text === 'string'
            );
        } else if (typeof json === 'object' && json !== null) {
          const obj = json as { black?: string[]; white?: string[] };
          if (Array.isArray(obj.black)) {
            items.push(
              ...obj.black
                .filter((t): t is string => typeof t === 'string')
                .map((text) => ({ type: 'black' as const, text }))
            );
          }
          if (Array.isArray(obj.white)) {
            items.push(
              ...obj.white
                .filter((t): t is string => typeof t === 'string')
                .map((text) => ({ type: 'white' as const, text }))
            );
          }
        }
      } catch {
        return reply.code(400).send({ error: 'JSON inválido.' });
      }
    }

    if (items.length === 0) {
      return reply.code(400).send({ error: 'Nenhuma carta válida encontrada para importar.' });
    }

    const added = addCardsBulk(Number(req.params.id), items);
    return { ok: true, added };
  });

  app.get<{ Params: { id: string } }>('/api/admin/decks/:id/export', async (req, reply) => {
    if (!(await requireAdmin(req, reply))) return;
    const detail = getDeckDetail(Number(req.params.id));
    if (!detail) return reply.code(404).send({ error: 'Baralho não encontrado.' });

    return {
      name: detail.name,
      description: detail.description,
      language: detail.language,
      tag: detail.tag,
      black: detail.cards.filter((c) => c.type === 'black').map((c) => c.text),
      white: detail.cards.filter((c) => c.type === 'white').map((c) => c.text),
    };
  });
}
