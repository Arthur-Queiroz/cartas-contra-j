import crypto from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import {
  REACTION_EMOJIS,
  type BlackCardInstance,
  type ClientToServerEvents,
  type GamePhase,
  type HandCard,
  type JudgingSubmission,
  type PlayerPublicState,
  type PublicRoomSummary,
  type RoomSettings,
  type RoomStatePayload,
  type RoundWinnerInfo,
  type ServerToClientEvents,
  type SubmittedCardItem,
} from '@jcartas/shared';
import { listDecks, loadCardsForDecks } from '../db/index.js';

interface InternalPlayer {
  id: string;
  sessionToken: string;
  socketId: string | null;
  nickname: string;
  avatarId: string;
  score: number;
  isConnected: boolean;
  isWaitingNextRound: boolean;
  hand: HandCard[];
  blankCardsRemaining: number;
  disconnectedAt: number | null;
}

interface InternalSubmission {
  submissionId: string;
  playerId: string;
  cards: SubmittedCardItem[];
  revealed: boolean;
}

interface InternalRoom {
  code: string;
  name: string;
  isPublic: boolean;
  password: string;
  hostId: string;
  phase: GamePhase;
  roundNumber: number;
  settings: RoomSettings;
  players: InternalPlayer[];
  czarIndex: number;
  czarId: string | null;
  blackDrawPile: Array<{ id: number; text: string; pick: number; deckName: string }>;
  blackDiscardPile: Array<{ id: number; text: string; pick: number; deckName: string }>;
  whiteDrawPile: Array<{ id: number; text: string; deckName: string }>;
  whiteDiscardPile: Array<{ id: number; text: string; deckName: string }>;
  currentBlackCard: BlackCardInstance | null;
  submissions: InternalSubmission[];
  submittedHandCardIds: Map<string, string[]>;
  roundWinner: RoundWinnerInfo | null;
  gameWinnerId: string | null;
  phaseEndsAt: number | null;
  phaseTimer: NodeJS.Timeout | null;
  lastActivityAt: number;
}

type TypedIO = Server<ClientToServerEvents, ServerToClientEvents>;
type TypedSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function randomId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export class RoomManager {
  private rooms = new Map<string, InternalRoom>();
  private socketToRoom = new Map<string, { code: string; playerId: string }>();
  private cleanupInterval: NodeJS.Timeout;

  constructor(private io: TypedIO) {
    this.cleanupInterval = setInterval(() => this.cleanupIdleRooms(), 60_000);
  }

  private generateCode(): string {
    for (let attempt = 0; attempt < 20; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    return crypto.randomBytes(3).toString('hex').toUpperCase();
  }

  public listPublicRooms(query?: string): PublicRoomSummary[] {
    const decks = listDecks(false);
    const deckNameMap = new Map(decks.map((d) => [d.id, d.name]));
    const q = query?.trim().toLowerCase() ?? '';

    const result: PublicRoomSummary[] = [];
    for (const room of this.rooms.values()) {
      const connectedCount = room.players.filter((p) => p.isConnected).length;
      if (connectedCount === 0) continue;

      const matchesCode = q !== '' && room.code.toLowerCase() === q;
      if (!room.isPublic && !matchesCode) continue;

      if (q) {
        const host = room.players.find((p) => p.id === room.hostId);
        const hay = `${room.name} ${room.code} ${host?.nickname ?? ''}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }

      const host = room.players.find((p) => p.id === room.hostId);
      result.push({
        code: room.code,
        name: room.name,
        hostNickname: host?.nickname ?? 'Host',
        playerCount: connectedCount,
        maxPlayers: room.settings.maxPlayers,
        phase: room.phase,
        hasPassword: room.password.length > 0,
        deckNames: room.settings.selectedDeckIds
          .map((id) => deckNameMap.get(id))
          .filter((n): n is string => Boolean(n)),
      });
    }

    return result.sort((a, b) => b.playerCount - a.playerCount);
  }

  public getRoomMeta(code: string): PublicRoomSummary | null {
    const room = this.rooms.get(code.toUpperCase());
    if (!room) return null;
    const decks = listDecks(false);
    const deckNameMap = new Map(decks.map((d) => [d.id, d.name]));
    const host = room.players.find((p) => p.id === room.hostId);
    return {
      code: room.code,
      name: room.name,
      hostNickname: host?.nickname ?? 'Host',
      playerCount: room.players.filter((p) => p.isConnected).length,
      maxPlayers: room.settings.maxPlayers,
      phase: room.phase,
      hasPassword: room.password.length > 0,
      deckNames: room.settings.selectedDeckIds
        .map((id) => deckNameMap.get(id))
        .filter((n): n is string => Boolean(n)),
    };
  }

  public createRoom(
    socket: TypedSocket,
    input: {
      roomName: string;
      isPublic: boolean;
      password: string;
      nickname: string;
      avatarId: string;
      sessionToken?: string;
    }
  ): { code: string; sessionToken: string; playerId: string } {
    this.leaveCurrentRoom(socket);

    const activeDecks = listDecks(true);
    const defaultDeckIds = activeDecks.slice(0, 1).map((d) => d.id);

    const code = this.generateCode();
    const playerId = randomId('p');
    const sessionToken = input.sessionToken || randomId('tok');

    const player: InternalPlayer = {
      id: playerId,
      sessionToken,
      socketId: socket.id,
      nickname: input.nickname,
      avatarId: input.avatarId,
      score: 0,
      isConnected: true,
      isWaitingNextRound: false,
      hand: [],
      blankCardsRemaining: 1,
      disconnectedAt: null,
    };

    const room: InternalRoom = {
      code,
      name: input.roomName,
      isPublic: input.isPublic,
      password: input.password ?? '',
      hostId: playerId,
      phase: 'LOBBY',
      roundNumber: 0,
      settings: {
        maxPlayers: 8,
        pointsToWin: 7,
        handSize: 10,
        roundTimerSeconds: 60,
        blankCardsPerPlayer: 1,
        selectedDeckIds: defaultDeckIds,
      },
      players: [player],
      czarIndex: -1,
      czarId: null,
      blackDrawPile: [],
      blackDiscardPile: [],
      whiteDrawPile: [],
      whiteDiscardPile: [],
      currentBlackCard: null,
      submissions: [],
      submittedHandCardIds: new Map(),
      roundWinner: null,
      gameWinnerId: null,
      phaseEndsAt: null,
      phaseTimer: null,
      lastActivityAt: Date.now(),
    };

    this.rooms.set(code, room);
    this.socketToRoom.set(socket.id, { code, playerId });
    socket.join(code);
    this.broadcastRoomState(room);

    return { code, sessionToken, playerId };
  }

  public joinRoom(
    socket: TypedSocket,
    input: {
      code: string;
      password: string;
      nickname: string;
      avatarId: string;
      sessionToken?: string;
    }
  ): { ok: true; code: string; sessionToken: string; playerId: string } | { ok: false; error: string } {
    const code = input.code.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: 'Sala não encontrada. Verifique o código.' };
    }

    // Check if reconnecting by sessionToken first
    if (input.sessionToken) {
      const existing = room.players.find((p) => p.sessionToken === input.sessionToken);
      if (existing) {
        const currentRef = this.socketToRoom.get(socket.id);
        if (!currentRef || currentRef.code !== code || currentRef.playerId !== existing.id) {
          this.leaveCurrentRoom(socket);
        }
        existing.socketId = socket.id;
        existing.isConnected = true;
        existing.disconnectedAt = null;
        existing.nickname = input.nickname || existing.nickname;
        existing.avatarId = input.avatarId || existing.avatarId;
        this.socketToRoom.set(socket.id, { code, playerId: existing.id });
        socket.join(code);
        room.lastActivityAt = Date.now();
        this.broadcastRoomState(room);
        return { ok: true, code, sessionToken: existing.sessionToken, playerId: existing.id };
      }
    }

    if (room.password && room.password !== (input.password ?? '')) {
      return { ok: false, error: 'Senha incorreta para entrar nesta sala.' };
    }

    const activeCount = room.players.filter((p) => p.isConnected).length;
    if (activeCount >= room.settings.maxPlayers) {
      return { ok: false, error: 'Esta sala já está cheia.' };
    }

    this.leaveCurrentRoom(socket);

    const playerId = randomId('p');
    const sessionToken = input.sessionToken || randomId('tok');
    const player: InternalPlayer = {
      id: playerId,
      sessionToken,
      socketId: socket.id,
      nickname: input.nickname,
      avatarId: input.avatarId,
      score: 0,
      isConnected: true,
      isWaitingNextRound: room.phase !== 'LOBBY' && room.phase !== 'GAME_OVER',
      hand: [],
      blankCardsRemaining: room.settings.blankCardsPerPlayer,
      disconnectedAt: null,
    };

    room.players.push(player);
    room.lastActivityAt = Date.now();
    this.socketToRoom.set(socket.id, { code, playerId });
    socket.join(code);

    this.io.to(code).emit('room:toast', {
      type: 'info',
      message: `${player.nickname} entrou na sala!`,
    });

    this.broadcastRoomState(room);
    return { ok: true, code, sessionToken, playerId };
  }

  public reconnectRoom(
    socket: TypedSocket,
    codeRaw: string,
    sessionToken: string
  ): { ok: true; code: string; playerId: string } | { ok: false; error: string } {
    const code = codeRaw.trim().toUpperCase();
    const room = this.rooms.get(code);
    if (!room) return { ok: false, error: 'Sala não encontrada.' };

    const player = room.players.find((p) => p.sessionToken === sessionToken);
    if (!player) return { ok: false, error: 'Sessão expirada.' };

    const currentRef = this.socketToRoom.get(socket.id);
    if (!currentRef || currentRef.code !== code || currentRef.playerId !== player.id) {
      this.leaveCurrentRoom(socket);
    }

    player.socketId = socket.id;
    player.isConnected = true;
    player.disconnectedAt = null;
    this.socketToRoom.set(socket.id, { code, playerId: player.id });
    socket.join(code);
    room.lastActivityAt = Date.now();
    this.broadcastRoomState(room);

    return { ok: true, code, playerId: player.id };
  }

  public handleDisconnect(socket: TypedSocket): void {
    const ref = this.socketToRoom.get(socket.id);
    if (!ref) return;
    this.socketToRoom.delete(socket.id);

    const room = this.rooms.get(ref.code);
    if (!room) return;

    const player = room.players.find((p) => p.id === ref.playerId);
    if (!player || player.socketId !== socket.id) return;

    player.isConnected = false;
    player.socketId = null;
    player.disconnectedAt = Date.now();

    this.ensureHost(room);
    this.broadcastRoomState(room);

    // In LOBBY, clean up disconnected players after 10s so ghosts don't linger
    if (room.phase === 'LOBBY') {
      setTimeout(() => {
        const current = this.rooms.get(ref.code);
        if (!current || current.phase !== 'LOBBY') return;
        const idx = current.players.findIndex((x) => x.id === player.id && !x.isConnected);
        if (idx !== -1) {
          current.players.splice(idx, 1);
          if (current.players.filter((x) => x.isConnected).length === 0) {
            this.clearTimer(current);
            this.rooms.delete(current.code);
            return;
          }
          this.ensureHost(current);
          this.broadcastRoomState(current);
        }
      }, 10_000);
    }

    // If Czar disconnected during JUDGING or SELECTING, give 15s grace then advance
    if (
      (room.phase === 'JUDGING' || room.phase === 'SELECTING') &&
      room.czarId === player.id
    ) {
      setTimeout(() => {
        const current = this.rooms.get(ref.code);
        if (!current) return;
        const p = current.players.find((x) => x.id === player.id);
        if (p && !p.isConnected && current.czarId === player.id) {
          this.io.to(current.code).emit('room:toast', {
            type: 'warning',
            message: `${p.nickname} (Czar) desconectou. Avançando para a próxima rodada.`,
          });
          this.startNextRound(current);
        }
      }, 15_000);
    }
  }

  public leaveCurrentRoom(socket: TypedSocket): void {
    const ref = this.socketToRoom.get(socket.id);
    if (!ref) return;
    this.socketToRoom.delete(socket.id);
    socket.leave(ref.code);

    const room = this.rooms.get(ref.code);
    if (!room) return;

    const idx = room.players.findIndex((p) => p.id === ref.playerId);
    if (idx === -1) return;
    const [removed] = room.players.splice(idx, 1);

    if (room.players.filter((p) => p.isConnected).length === 0) {
      this.clearTimer(room);
      this.rooms.delete(room.code);
      return;
    }

    this.ensureHost(room);
    this.io.to(room.code).emit('room:toast', {
      type: 'info',
      message: `${removed.nickname} saiu da sala.`,
    });

    if (room.phase === 'SELECTING' || room.phase === 'JUDGING') {
      if (room.czarId === removed.id) {
        this.startNextRound(room);
        return;
      }
      if (room.phase === 'SELECTING') {
        this.checkAllSubmitted(room);
      }
    }

    this.broadcastRoomState(room);
  }

  public updateSettings(
    socket: TypedSocket,
    patch: Partial<RoomSettings> & { isPublic?: boolean; password?: string }
  ): { ok: boolean; error?: string } {
    const ctx = this.getSocketRoomAndPlayer(socket);
    if (!ctx) return { ok: false, error: 'Você não está em uma sala.' };
    const { room, player } = ctx;

    if (room.hostId !== player.id) {
      return { ok: false, error: 'Apenas o criador da sala pode alterar configurações.' };
    }
    if (room.phase !== 'LOBBY' && room.phase !== 'GAME_OVER') {
      return { ok: false, error: 'Configurações só podem ser alteradas no lobby.' };
    }

    if (patch.maxPlayers !== undefined) room.settings.maxPlayers = patch.maxPlayers;
    if (patch.pointsToWin !== undefined) room.settings.pointsToWin = patch.pointsToWin;
    if (patch.roundTimerSeconds !== undefined)
      room.settings.roundTimerSeconds = patch.roundTimerSeconds;
    if (patch.blankCardsPerPlayer !== undefined)
      room.settings.blankCardsPerPlayer = patch.blankCardsPerPlayer;
    if (patch.selectedDeckIds !== undefined)
      room.settings.selectedDeckIds = patch.selectedDeckIds;
    if (patch.isPublic !== undefined) room.isPublic = patch.isPublic;
    if (patch.password !== undefined) room.password = patch.password;

    room.lastActivityAt = Date.now();
    this.broadcastRoomState(room);
    return { ok: true };
  }

  public startGame(socket: TypedSocket): { ok: boolean; error?: string } {
    const ctx = this.getSocketRoomAndPlayer(socket);
    if (!ctx) return { ok: false, error: 'Você não está em uma sala.' };
    const { room, player } = ctx;

    if (room.hostId !== player.id) {
      return { ok: false, error: 'Apenas o criador da sala pode iniciar a partida.' };
    }

    const connected = room.players.filter((p) => p.isConnected);
    if (connected.length < 2) {
      return { ok: false, error: 'São necessários pelo menos 2 jogadores para começar.' };
    }

    if (room.settings.selectedDeckIds.length === 0) {
      return { ok: false, error: 'Selecione pelo menos 1 baralho antes de iniciar.' };
    }

    const loaded = loadCardsForDecks(room.settings.selectedDeckIds);
    if (loaded.blackCards.length < 3) {
      return {
        ok: false,
        error: 'Os baralhos selecionados precisam ter pelo menos 3 cartas pretas.',
      };
    }
    if (loaded.whiteCards.length < connected.length * 5) {
      return {
        ok: false,
        error: 'Os baralhos selecionados não têm cartas brancas suficientes para todos os jogadores.',
      };
    }

    // Remove disconnected ghosts before starting
    room.players = connected;
    room.blackDrawPile = shuffle(loaded.blackCards);
    room.blackDiscardPile = [];
    room.whiteDrawPile = shuffle(loaded.whiteCards);
    room.whiteDiscardPile = [];
    room.roundNumber = 0;
    room.czarIndex = -1;
    room.gameWinnerId = null;

    for (const p of room.players) {
      p.score = 0;
      p.hand = [];
      p.isWaitingNextRound = false;
      p.blankCardsRemaining = room.settings.blankCardsPerPlayer;
    }

    this.startNextRound(room);
    return { ok: true };
  }

  public submitCards(
    socket: TypedSocket,
    cardsInput: Array<{ handCardId: string; customText?: string }>
  ): { ok: boolean; error?: string } {
    const ctx = this.getSocketRoomAndPlayer(socket);
    if (!ctx) return { ok: false, error: 'Sala não encontrada.' };
    const { room, player } = ctx;

    if (room.phase !== 'SELECTING' || !room.currentBlackCard) {
      return { ok: false, error: 'Não é o momento de enviar cartas.' };
    }
    if (room.czarId === player.id) {
      return { ok: false, error: 'O Czar não joga cartas nesta rodada.' };
    }
    if (player.isWaitingNextRound) {
      return { ok: false, error: 'Você entrará na próxima rodada.' };
    }
    if (room.submissions.some((s) => s.playerId === player.id)) {
      return { ok: false, error: 'Você já enviou sua resposta nesta rodada.' };
    }

    const requiredPick = room.currentBlackCard.pick;
    if (cardsInput.length !== requiredPick) {
      return {
        ok: false,
        error: `Selecione exatamente ${requiredPick} carta(s).`,
      };
    }

    const uniqueIds = new Set(cardsInput.map((c) => c.handCardId));
    if (uniqueIds.size !== cardsInput.length) {
      return { ok: false, error: 'Você não pode jogar a mesma carta duas vezes.' };
    }

    const chosenItems: SubmittedCardItem[] = [];
    const usedHandIds: string[] = [];

    for (const item of cardsInput) {
      const handCard = player.hand.find((h) => h.id === item.handCardId);
      if (!handCard) {
        return { ok: false, error: 'Carta inválida na sua mão.' };
      }

      if (handCard.isBlank) {
        const text = (item.customText ?? '').trim();
        if (text.length < 1) {
          return { ok: false, error: 'Escreva o texto da sua carta em branco.' };
        }
        chosenItems.push({ text: text.slice(0, 140), isBlank: true });
      } else {
        chosenItems.push({ text: handCard.text, isBlank: false });
      }
      usedHandIds.push(handCard.id);
    }

    // Remove used cards from hand & discard non-blank cards
    player.hand = player.hand.filter((h) => {
      if (!usedHandIds.includes(h.id)) return true;
      if (!h.isBlank && h.cardId !== null) {
        room.whiteDiscardPile.push({
          id: h.cardId,
          text: h.text,
          deckName: h.deckName ?? 'Baralho',
        });
      }
      return false;
    });

    room.submissions.push({
      submissionId: randomId('sub'),
      playerId: player.id,
      cards: chosenItems,
      revealed: false,
    });
    room.submittedHandCardIds.set(player.id, usedHandIds);
    room.lastActivityAt = Date.now();

    this.checkAllSubmitted(room);
    this.broadcastRoomState(room);
    return { ok: true };
  }

  public revealSubmission(
    socket: TypedSocket,
    submissionId: string
  ): { ok: boolean; error?: string } {
    const ctx = this.getSocketRoomAndPlayer(socket);
    if (!ctx) return { ok: false, error: 'Sala não encontrada.' };
    const { room, player } = ctx;

    if (room.phase !== 'JUDGING') {
      return { ok: false, error: 'Não estamos na fase de julgamento.' };
    }
    if (room.czarId !== player.id) {
      return { ok: false, error: 'Apenas o Czar pode revelar as cartas.' };
    }

    if (submissionId === '__ALL__') {
      for (const s of room.submissions) s.revealed = true;
    } else {
      const sub = room.submissions.find((s) => s.submissionId === submissionId);
      if (!sub) return { ok: false, error: 'Resposta não encontrada.' };
      sub.revealed = true;
    }

    room.lastActivityAt = Date.now();
    this.broadcastRoomState(room);
    return { ok: true };
  }

  public pickWinner(
    socket: TypedSocket,
    submissionId: string
  ): { ok: boolean; error?: string } {
    const ctx = this.getSocketRoomAndPlayer(socket);
    if (!ctx) return { ok: false, error: 'Sala não encontrada.' };
    const { room, player } = ctx;

    if (room.phase !== 'JUDGING') {
      return { ok: false, error: 'Não estamos na fase de julgamento.' };
    }
    if (room.czarId !== player.id) {
      return { ok: false, error: 'Apenas o Czar pode escolher o vencedor.' };
    }

    const sub = room.submissions.find((s) => s.submissionId === submissionId);
    if (!sub) return { ok: false, error: 'Resposta não encontrada.' };
    if (!sub.revealed) {
      sub.revealed = true;
    }

    // Reveal all submissions at round end
    for (const s of room.submissions) s.revealed = true;

    const isBot = sub.playerId === '__BOT__';
    const winner = isBot ? undefined : room.players.find((p) => p.id === sub.playerId);
    if (winner) {
      winner.score += 1;
    }

    room.roundWinner = {
      submissionId: sub.submissionId,
      playerId: sub.playerId,
      playerNickname: isBot ? 'Bot Caos' : (winner?.nickname ?? 'Jogador'),
      playerAvatarId: isBot ? 'robot' : (winner?.avatarId ?? 'fox'),
      cards: sub.cards,
    };

    this.clearTimer(room);

    if (winner && winner.score >= room.settings.pointsToWin) {
      room.phase = 'GAME_OVER';
      room.gameWinnerId = winner.id;
      room.phaseEndsAt = null;
      this.broadcastRoomState(room);
      return { ok: true };
    }

    room.phase = 'ROUND_END';
    const nextDelayMs = 6000;
    room.phaseEndsAt = Date.now() + nextDelayMs;
    room.phaseTimer = setTimeout(() => {
      if (room.phase === 'ROUND_END') {
        this.startNextRound(room);
      }
    }, nextDelayMs);

    room.lastActivityAt = Date.now();
    this.broadcastRoomState(room);
    return { ok: true };
  }

  public nextRoundNow(socket: TypedSocket): { ok: boolean; error?: string } {
    const ctx = this.getSocketRoomAndPlayer(socket);
    if (!ctx) return { ok: false, error: 'Sala não encontrada.' };
    const { room, player } = ctx;

    if (room.phase !== 'ROUND_END') {
      return { ok: false, error: 'A rodada ainda não terminou.' };
    }
    if (room.czarId !== player.id && room.hostId !== player.id) {
      return { ok: false, error: 'Apenas o Czar ou o criador da sala podem avançar.' };
    }

    this.startNextRound(room);
    return { ok: true };
  }

  public playAgain(socket: TypedSocket): { ok: boolean; error?: string } {
    const ctx = this.getSocketRoomAndPlayer(socket);
    if (!ctx) return { ok: false, error: 'Sala não encontrada.' };
    const { room, player } = ctx;

    if (room.hostId !== player.id) {
      return { ok: false, error: 'Apenas o criador da sala pode reiniciar.' };
    }

    this.clearTimer(room);
    room.phase = 'LOBBY';
    room.roundNumber = 0;
    room.currentBlackCard = null;
    room.submissions = [];
    room.submittedHandCardIds.clear();
    room.roundWinner = null;
    room.gameWinnerId = null;
    room.czarId = null;
    room.phaseEndsAt = null;

    for (const p of room.players) {
      p.score = 0;
      p.hand = [];
      p.isWaitingNextRound = false;
      p.blankCardsRemaining = room.settings.blankCardsPerPlayer;
    }

    this.broadcastRoomState(room);
    return { ok: true };
  }

  public sendReaction(socket: TypedSocket, emoji: string): void {
    const ctx = this.getSocketRoomAndPlayer(socket);
    if (!ctx) return;
    if (!(REACTION_EMOJIS as readonly string[]).includes(emoji)) return;

    this.io.to(ctx.room.code).emit('room:reaction', {
      id: randomId('rx'),
      emoji,
      playerId: ctx.player.id,
      playerNickname: ctx.player.nickname,
      x: 12 + Math.floor(Math.random() * 76),
    });
  }

  public notifyShutdown(): void {
    clearInterval(this.cleanupInterval);
    for (const room of this.rooms.values()) {
      this.clearTimer(room);
    }
    this.io.emit('server:shutdown', {
      message: 'O servidor está sendo atualizado. A sala será reiniciada em instantes.',
    });
  }

  // --- Internal Helpers ---

  private startNextRound(room: InternalRoom): void {
    this.clearTimer(room);

    const activePlayers = room.players.filter((p) => p.isConnected);
    if (activePlayers.length < 2) {
      room.phase = 'LOBBY';
      room.currentBlackCard = null;
      room.submissions = [];
      room.roundWinner = null;
      room.phaseEndsAt = null;
      this.io.to(room.code).emit('room:toast', {
        type: 'warning',
        message: 'Jogadores insuficientes (mínimo 2). Voltando ao lobby.',
      });
      this.broadcastRoomState(room);
      return;
    }

    // Activate anyone who joined mid-game
    for (const p of activePlayers) {
      p.isWaitingNextRound = false;
    }

    // Rotate Czar among active players
    room.czarIndex = (room.czarIndex + 1) % activePlayers.length;
    const czar = activePlayers[room.czarIndex];
    room.czarId = czar.id;
    room.roundNumber += 1;
    room.submissions = [];
    room.submittedHandCardIds.clear();
    room.roundWinner = null;

    // Draw black card
    if (room.blackDrawPile.length === 0) {
      room.blackDrawPile = shuffle(room.blackDiscardPile);
      room.blackDiscardPile = [];
    }
    const nextBlack = room.blackDrawPile.pop();
    if (!nextBlack) {
      room.phase = 'LOBBY';
      this.broadcastRoomState(room);
      return;
    }
    room.blackDiscardPile.push(nextBlack);
    room.currentBlackCard = {
      id: randomId('bc'),
      cardId: nextBlack.id,
      text: nextBlack.text,
      pick: nextBlack.pick,
      deckName: nextBlack.deckName,
    };

    // Refill hands
    for (const p of activePlayers) {
      this.refillPlayerHand(room, p);
    }

    room.phase = 'SELECTING';
    if (room.settings.roundTimerSeconds > 0) {
      const durationMs = room.settings.roundTimerSeconds * 1000;
      room.phaseEndsAt = Date.now() + durationMs;
      room.phaseTimer = setTimeout(() => {
        this.autoSubmitRemaining(room);
      }, durationMs);
    } else {
      room.phaseEndsAt = null;
    }

    room.lastActivityAt = Date.now();
    this.broadcastRoomState(room);
  }

  private refillPlayerHand(room: InternalRoom, player: InternalPlayer): void {
    // Ensure blank wildcards are dealt up to blankCardsRemaining
    while (player.blankCardsRemaining > 0 && player.hand.length < room.settings.handSize) {
      player.hand.push({
        id: randomId('blank'),
        cardId: null,
        text: '',
        isBlank: true,
        deckName: 'Coringa',
      });
      player.blankCardsRemaining -= 1;
    }

    while (player.hand.length < room.settings.handSize) {
      if (room.whiteDrawPile.length === 0) {
        if (room.whiteDiscardPile.length === 0) break;
        room.whiteDrawPile = shuffle(room.whiteDiscardPile);
        room.whiteDiscardPile = [];
      }
      const nextWhite = room.whiteDrawPile.pop();
      if (!nextWhite) break;
      player.hand.push({
        id: randomId('wc'),
        cardId: nextWhite.id,
        text: nextWhite.text,
        isBlank: false,
        deckName: nextWhite.deckName,
      });
    }
  }

  private checkAllSubmitted(room: InternalRoom): void {
    if (room.phase !== 'SELECTING') return;

    const eligible = room.players.filter(
      (p) => p.isConnected && !p.isWaitingNextRound && p.id !== room.czarId
    );
    const submittedIds = new Set(room.submissions.map((s) => s.playerId));
    const allDone = eligible.length > 0 && eligible.every((p) => submittedIds.has(p.id));

    if (allDone) {
      this.enterJudgingPhase(room);
    }
  }

  private autoSubmitRemaining(room: InternalRoom): void {
    if (room.phase !== 'SELECTING' || !room.currentBlackCard) return;

    const requiredPick = room.currentBlackCard.pick;
    const submittedIds = new Set(room.submissions.map((s) => s.playerId));
    const eligible = room.players.filter(
      (p) =>
        p.isConnected &&
        !p.isWaitingNextRound &&
        p.id !== room.czarId &&
        !submittedIds.has(p.id)
    );

    for (const p of eligible) {
      const nonBlanks = p.hand.filter((c) => !c.isBlank);
      const pool = nonBlanks.length >= requiredPick ? nonBlanks : p.hand;
      const picked = pool.slice(0, requiredPick);
      if (picked.length < requiredPick) continue;

      const items: SubmittedCardItem[] = picked.map((c) => ({
        text: c.isBlank ? 'Fiquei sem tempo e joguei qualquer coisa.' : c.text,
        isBlank: c.isBlank,
      }));
      const pickedIds = picked.map((c) => c.id);
      p.hand = p.hand.filter((c) => !pickedIds.includes(c.id));

      room.submissions.push({
        submissionId: randomId('sub'),
        playerId: p.id,
        cards: items,
        revealed: false,
      });
    }

    this.enterJudgingPhase(room);
    this.broadcastRoomState(room);
  }

  private enterJudgingPhase(room: InternalRoom): void {
    this.clearTimer(room);
    room.phase = 'JUDGING';
    room.phaseEndsAt = null;

    // In 2-player mode (only 1 human submission), add a random "Bot Caos" submission
    // so the Czar always has at least 2 cards to flip and choose between.
    if (room.submissions.length === 1 && room.currentBlackCard) {
      const botCards: SubmittedCardItem[] = [];
      for (let i = 0; i < room.currentBlackCard.pick; i++) {
        if (room.whiteDrawPile.length === 0 && room.whiteDiscardPile.length > 0) {
          room.whiteDrawPile = shuffle(room.whiteDiscardPile);
          room.whiteDiscardPile = [];
        }
        const drawn = room.whiteDrawPile.pop();
        if (drawn) {
          room.whiteDiscardPile.push(drawn);
          botCards.push({ text: drawn.text, isBlank: false });
        }
      }
      if (botCards.length === room.currentBlackCard.pick) {
        room.submissions.push({
          submissionId: randomId('sub'),
          playerId: '__BOT__',
          cards: botCards,
          revealed: false,
        });
      }
    }

    room.submissions = shuffle(room.submissions);

    if (room.submissions.length === 0) {
      this.startNextRound(room);
    }
  }

  private ensureHost(room: InternalRoom): void {
    const host = room.players.find((p) => p.id === room.hostId && p.isConnected);
    if (!host) {
      const next = room.players.find((p) => p.isConnected);
      if (next) {
        room.hostId = next.id;
        this.io.to(room.code).emit('room:toast', {
          type: 'info',
          message: `${next.nickname} agora é o anfitrião da sala.`,
        });
      }
    }
  }

  private clearTimer(room: InternalRoom): void {
    if (room.phaseTimer) {
      clearTimeout(room.phaseTimer);
      room.phaseTimer = null;
    }
  }

  private getSocketRoomAndPlayer(
    socket: TypedSocket
  ): { room: InternalRoom; player: InternalPlayer } | null {
    const ref = this.socketToRoom.get(socket.id);
    if (!ref) return null;
    const room = this.rooms.get(ref.code);
    if (!room) return null;
    const player = room.players.find((p) => p.id === ref.playerId);
    if (!player) return null;
    return { room, player };
  }

  private buildPayloadForPlayer(
    room: InternalRoom,
    viewer: InternalPlayer,
    availableDecks: ReturnType<typeof listDecks>
  ): RoomStatePayload {
    const submittedIds = new Set(room.submissions.map((s) => s.playerId));

    const players: PlayerPublicState[] = room.players.map((p) => ({
      id: p.id,
      nickname: p.nickname,
      avatarId: p.avatarId,
      score: p.score,
      isHost: p.id === room.hostId,
      isCzar: p.id === room.czarId,
      isConnected: p.isConnected,
      isWaitingNextRound: p.isWaitingNextRound,
      hasSubmitted: submittedIds.has(p.id),
    }));

    const submissions: JudgingSubmission[] = room.submissions.map((s) => {
      const showCards =
        room.phase === 'ROUND_END' ||
        room.phase === 'GAME_OVER' ||
        (room.phase === 'JUDGING' && s.revealed);

      const showAuthor = room.phase === 'ROUND_END' || room.phase === 'GAME_OVER';
      const isBot = s.playerId === '__BOT__';
      const author = showAuthor && !isBot
        ? room.players.find((p) => p.id === s.playerId)
        : undefined;

      return {
        submissionId: s.submissionId,
        revealed: s.revealed,
        cards: showCards ? s.cards : null,
        playerId: showAuthor ? s.playerId : undefined,
        playerNickname: showAuthor ? (isBot ? 'Bot Caos' : author?.nickname) : undefined,
        playerAvatarId: showAuthor ? (isBot ? 'robot' : author?.avatarId) : undefined,
        isWinner: room.roundWinner?.submissionId === s.submissionId,
      };
    });

    return {
      code: room.code,
      name: room.name,
      isPublic: room.isPublic,
      hasPassword: room.password.length > 0,
      phase: room.phase,
      roundNumber: room.roundNumber,
      settings: room.settings,
      players,
      czarId: room.czarId,
      currentBlackCard: room.currentBlackCard,
      submissions,
      roundWinner: room.roundWinner,
      gameWinnerId: room.gameWinnerId,
      phaseEndsAt: room.phaseEndsAt,
      myPlayerId: viewer.id,
      myHand: viewer.hand,
      mySubmittedCardIds: room.submittedHandCardIds.get(viewer.id) ?? [],
      myBlankCardsRemaining: viewer.blankCardsRemaining,
      availableDecks,
    };
  }

  private broadcastRoomState(room: InternalRoom): void {
    const availableDecks = listDecks(true);
    for (const p of room.players) {
      if (!p.socketId || !p.isConnected) continue;
      const targetSocket = this.io.sockets.sockets.get(p.socketId);
      if (!targetSocket) continue;
      targetSocket.emit('room:state', this.buildPayloadForPlayer(room, p, availableDecks));
    }
  }

  private cleanupIdleRooms(): void {
    const now = Date.now();
    for (const [code, room] of this.rooms.entries()) {
      const anyConnected = room.players.some((p) => p.isConnected);
      const idleMs = now - room.lastActivityAt;
      if ((!anyConnected && idleMs > 5 * 60_000) || idleMs > 4 * 60 * 60_000) {
        this.clearTimer(room);
        this.rooms.delete(code);
      }
    }
  }
}
