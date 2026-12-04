import { z } from 'zod';

// --- Avatars & Reactions ---

export const AVATARS = [
  { id: 'fox', emoji: '🦊', color: '#f97316', label: 'Raposa' },
  { id: 'alien', emoji: '👾', color: '#a855f7', label: 'Alien' },
  { id: 'cat', emoji: '😼', color: '#ec4899', label: 'Gato' },
  { id: 'skull', emoji: '💀', color: '#06b6d4', label: 'Caveira' },
  { id: 'devil', emoji: '😈', color: '#ef4444', label: 'Diabinho' },
  { id: 'robot', emoji: '🤖', color: '#3b82f6', label: 'Robô' },
  { id: 'crown', emoji: '👑', color: '#eab308', label: 'Coroa' },
  { id: 'ghost', emoji: '👻', color: '#14b8a6', label: 'Fantasma' },
  { id: 'fire', emoji: '🔥', color: '#f43f5e', label: 'Fogo' },
  { id: 'unicorn', emoji: '🦄', color: '#8b5cf6', label: 'Unicórnio' },
  { id: 'octopus', emoji: '🐙', color: '#d946ef', label: 'Polvo' },
  { id: 'frog', emoji: '🐸', color: '#22c55e', label: 'Sapo' },
] as const;

export const REACTION_EMOJIS = ['😂', '💀', '🔥', '😱', '👏', '🤮', '👑', '🤯'] as const;

export type AvatarId = (typeof AVATARS)[number]['id'];
export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];

// --- Decks & Cards ---

export type CardType = 'black' | 'white';

export interface DeckSummary {
  id: number;
  slug: string;
  name: string;
  description: string;
  language: string;
  tag: string;
  isDefault: boolean;
  isActive: boolean;
  blackCount: number;
  whiteCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CardDTO {
  id: number;
  deckId: number;
  type: CardType;
  text: string;
  pick: number; // >= 1 for black cards, 0 for white cards
}

export interface DeckDetail extends DeckSummary {
  cards: CardDTO[];
}

export interface HandCard {
  id: string; // unique instance id in match
  cardId: number | null; // null if blank wildcard
  text: string;
  isBlank: boolean;
  deckName?: string;
}

export interface BlackCardInstance {
  id: string;
  cardId: number;
  text: string;
  pick: number;
  deckName: string;
}

// --- Room & Game State ---

export type GamePhase = 'LOBBY' | 'SELECTING' | 'JUDGING' | 'ROUND_END' | 'GAME_OVER';

export interface RoomSettings {
  maxPlayers: number; // 3..12
  pointsToWin: number; // 5 | 7 | 10 | 15
  handSize: number; // default 10
  roundTimerSeconds: number; // 0 = disabled, default 60
  blankCardsPerPlayer: number; // 0..3
  selectedDeckIds: number[];
}

export interface PlayerPublicState {
  id: string;
  nickname: string;
  avatarId: string;
  score: number;
  isHost: boolean;
  isCzar: boolean;
  isConnected: boolean;
  isWaitingNextRound: boolean;
  hasSubmitted: boolean;
}

export interface SubmittedCardItem {
  text: string;
  isBlank: boolean;
}

export interface JudgingSubmission {
  submissionId: string;
  revealed: boolean;
  cards: SubmittedCardItem[] | null; // null until revealed (or hidden during SELECTING)
  playerId?: string; // only sent in ROUND_END
  playerNickname?: string; // only sent in ROUND_END
  playerAvatarId?: string; // only sent in ROUND_END
  isWinner?: boolean;
}

export interface RoundWinnerInfo {
  submissionId: string;
  playerId: string;
  playerNickname: string;
  playerAvatarId: string;
  cards: SubmittedCardItem[];
}

export interface RoomStatePayload {
  code: string;
  name: string;
  isPublic: boolean;
  hasPassword: boolean;
  phase: GamePhase;
  roundNumber: number;
  settings: RoomSettings;
  players: PlayerPublicState[];
  czarId: string | null;
  currentBlackCard: BlackCardInstance | null;
  submissions: JudgingSubmission[];
  roundWinner: RoundWinnerInfo | null;
  gameWinnerId: string | null;
  phaseEndsAt: number | null; // epoch ms
  myPlayerId: string;
  myHand: HandCard[];
  mySubmittedCardIds: string[];
  myBlankCardsRemaining: number;
  availableDecks: DeckSummary[];
}

export interface PublicRoomSummary {
  code: string;
  name: string;
  hostNickname: string;
  playerCount: number;
  maxPlayers: number;
  phase: GamePhase;
  hasPassword: boolean;
  deckNames: string[];
}

export interface ReactionEventPayload {
  id: string;
  emoji: string;
  playerId: string;
  playerNickname: string;
  x: number; // 10..90 percentage
}

// --- Zod Validation Schemas ---

export const nicknameSchema = z
  .string()
  .trim()
  .min(2, 'Apelido deve ter pelo menos 2 caracteres')
  .max(20, 'Apelido deve ter no máximo 20 caracteres');

export const createRoomSchema = z.object({
  roomName: z.string().trim().min(2, 'Nome da sala muito curto').max(40, 'Nome muito longo'),
  isPublic: z.boolean().default(true),
  password: z.string().max(32).optional().default(''),
  nickname: nicknameSchema,
  avatarId: z.string().min(1).max(20).default('fox'),
  sessionToken: z.string().optional(),
});

export const joinRoomSchema = z.object({
  code: z.string().trim().min(4).max(12),
  password: z.string().max(32).optional().default(''),
  nickname: nicknameSchema,
  avatarId: z.string().min(1).max(20).default('fox'),
  sessionToken: z.string().optional(),
});

export const updateSettingsSchema = z.object({
  maxPlayers: z.number().int().min(3).max(12).optional(),
  pointsToWin: z.union([z.literal(5), z.literal(7), z.literal(10), z.literal(15)]).optional(),
  roundTimerSeconds: z.union([z.literal(0), z.literal(30), z.literal(45), z.literal(60), z.literal(90)]).optional(),
  blankCardsPerPlayer: z.number().int().min(0).max(3).optional(),
  selectedDeckIds: z.array(z.number().int().positive()).min(1).optional(),
  isPublic: z.boolean().optional(),
  password: z.string().max(32).optional(),
});

export const submitCardsSchema = z.object({
  cards: z
    .array(
      z.object({
        handCardId: z.string().min(1),
        customText: z.string().trim().max(140).optional(),
      })
    )
    .min(1)
    .max(3),
});

export const deckUpsertSchema = z.object({
  name: z.string().trim().min(2, 'Nome obrigatório').max(60),
  description: z.string().trim().max(240).default(''),
  language: z.string().trim().min(2).max(12).default('pt-BR'),
  tag: z.string().trim().max(24).default('Custom'),
  isActive: z.boolean().default(true),
});

export const cardCreateSchema = z.object({
  type: z.enum(['black', 'white']),
  text: z.string().trim().min(1, 'Texto obrigatório').max(260),
  pick: z.number().int().min(0).max(3).optional(),
});

export function countBlanksInBlackCard(text: string): number {
  const matches = text.match(/_{2,}/g);
  if (!matches || matches.length === 0) return 1;
  return Math.min(3, Math.max(1, matches.length));
}

// --- Socket.IO Event Maps ---

export interface SocketAck<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}

export interface ServerToClientEvents {
  'room:state': (state: RoomStatePayload) => void;
  'room:reaction': (reaction: ReactionEventPayload) => void;
  'room:toast': (payload: { type: 'info' | 'warning' | 'error' | 'success'; message: string }) => void;
  'server:shutdown': (payload: { message: string }) => void;
}

export interface ClientToServerEvents {
  'room:create': (
    payload: z.infer<typeof createRoomSchema>,
    ack: (res: SocketAck<{ code: string; sessionToken: string; playerId: string }>) => void
  ) => void;
  'room:join': (
    payload: z.infer<typeof joinRoomSchema>,
    ack: (res: SocketAck<{ code: string; sessionToken: string; playerId: string }>) => void
  ) => void;
  'room:reconnect': (
    payload: { code: string; sessionToken: string },
    ack: (res: SocketAck<{ code: string; playerId: string }>) => void
  ) => void;
  'room:leave': (ack?: (res: SocketAck) => void) => void;
  'room:updateSettings': (
    payload: z.infer<typeof updateSettingsSchema>,
    ack?: (res: SocketAck) => void
  ) => void;
  'room:startGame': (ack?: (res: SocketAck) => void) => void;
  'game:submitCards': (
    payload: z.infer<typeof submitCardsSchema>,
    ack?: (res: SocketAck) => void
  ) => void;
  'game:revealSubmission': (
    payload: { submissionId: string },
    ack?: (res: SocketAck) => void
  ) => void;
  'game:pickWinner': (
    payload: { submissionId: string },
    ack?: (res: SocketAck) => void
  ) => void;
  'game:nextRound': (ack?: (res: SocketAck) => void) => void;
  'game:playAgain': (ack?: (res: SocketAck) => void) => void;
  'room:react': (payload: { emoji: string }) => void;
}
