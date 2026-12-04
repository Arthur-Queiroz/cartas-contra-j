import fs from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { Server as SocketIOServer } from 'socket.io';
import {
  createRoomSchema,
  joinRoomSchema,
  submitCardsSchema,
  updateSettingsSchema,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@jcartas/shared';
import { config } from './config.js';
import { closeDatabase, seedDefaultDecksIfNeeded } from './db/index.js';
import { RoomManager } from './game/RoomManager.js';
import { registerApiRoutes } from './routes/api.js';

async function main() {
  seedDefaultDecksIfNeeded();

  const app = Fastify({
    logger: {
      level: config.nodeEnv === 'production' ? 'info' : 'warn',
    },
    trustProxy: true,
  });

  await app.register(cors, {
    origin: true,
    credentials: true,
  });

  await app.register(cookie);

  const io = new SocketIOServer<ClientToServerEvents, ServerToClientEvents>(app.server, {
    cors: {
      origin: true,
      credentials: true,
    },
  });

  const roomManager = new RoomManager(io);

  registerApiRoutes(app, roomManager);

  // Socket.IO event bindings
  io.on('connection', (socket) => {
    socket.on('room:create', (payload, ack) => {
      const parsed = createRoomSchema.safeParse(payload);
      if (!parsed.success) {
        ack?.({ ok: false, error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }
      const data = roomManager.createRoom(socket, parsed.data);
      ack?.({ ok: true, data });
    });

    socket.on('room:join', (payload, ack) => {
      const parsed = joinRoomSchema.safeParse(payload);
      if (!parsed.success) {
        ack?.({ ok: false, error: parsed.error.issues[0]?.message ?? 'Dados inválidos.' });
        return;
      }
      const res = roomManager.joinRoom(socket, parsed.data);
      if (!res.ok) {
        ack?.({ ok: false, error: res.error });
        return;
      }
      ack?.({
        ok: true,
        data: { code: res.code, sessionToken: res.sessionToken, playerId: res.playerId },
      });
    });

    socket.on('room:reconnect', (payload, ack) => {
      const res = roomManager.reconnectRoom(socket, payload.code, payload.sessionToken);
      if (!res.ok) {
        ack?.({ ok: false, error: res.error });
        return;
      }
      ack?.({ ok: true, data: { code: res.code, playerId: res.playerId } });
    });

    socket.on('room:leave', (ack) => {
      roomManager.leaveCurrentRoom(socket);
      ack?.({ ok: true });
    });

    socket.on('room:updateSettings', (payload, ack) => {
      const parsed = updateSettingsSchema.safeParse(payload);
      if (!parsed.success) {
        ack?.({ ok: false, error: parsed.error.issues[0]?.message ?? 'Configuração inválida.' });
        return;
      }
      const res = roomManager.updateSettings(socket, parsed.data);
      ack?.(res);
    });

    socket.on('room:startGame', (ack) => {
      const res = roomManager.startGame(socket);
      ack?.(res);
    });

    socket.on('game:submitCards', (payload, ack) => {
      const parsed = submitCardsSchema.safeParse(payload);
      if (!parsed.success) {
        ack?.({ ok: false, error: parsed.error.issues[0]?.message ?? 'Jogada inválida.' });
        return;
      }
      const res = roomManager.submitCards(socket, parsed.data.cards);
      ack?.(res);
    });

    socket.on('game:revealSubmission', (payload, ack) => {
      const res = roomManager.revealSubmission(socket, payload.submissionId);
      ack?.(res);
    });

    socket.on('game:pickWinner', (payload, ack) => {
      const res = roomManager.pickWinner(socket, payload.submissionId);
      ack?.(res);
    });

    socket.on('game:nextRound', (ack) => {
      const res = roomManager.nextRoundNow(socket);
      ack?.(res);
    });

    socket.on('game:playAgain', (ack) => {
      const res = roomManager.playAgain(socket);
      ack?.(res);
    });

    socket.on('room:react', (payload) => {
      roomManager.sendReaction(socket, payload.emoji);
    });

    socket.on('disconnect', () => {
      roomManager.handleDisconnect(socket);
    });
  });

  // Serve built frontend in production (or whenever dist exists)
  if (fs.existsSync(config.webDistDir)) {
    await app.register(fastifyStatic, {
      root: config.webDistDir,
      prefix: '/',
      wildcard: false,
    });

    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/') || req.url.startsWith('/socket.io')) {
        return reply.code(404).send({ error: 'Not found' });
      }
      return reply.sendFile('index.html', config.webDistDir);
    });
  }

  await app.listen({ port: config.port, host: config.host });
  console.log(`Cartas Contra J server listening on http://${config.host}:${config.port}`);

  const shutdown = async (signal: string) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    roomManager.notifyShutdown();
    await new Promise((r) => setTimeout(r, 400));
    await io.close();
    await app.close();
    closeDatabase();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
