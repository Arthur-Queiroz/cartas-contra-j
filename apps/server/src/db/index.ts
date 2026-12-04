import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { eq, inArray, sql } from 'drizzle-orm';
import {
  countBlanksInBlackCard,
  type CardDTO,
  type CardType,
  type DeckDetail,
  type DeckSummary,
} from '@jcartas/shared';
import { config } from '../config.js';
import { cards, decks } from './schema.js';
import { SEED_DECKS } from './seed-data.js';

fs.mkdirSync(path.dirname(config.databasePath), { recursive: true });

const sqlite = new Database(config.databasePath);
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('foreign_keys = ON');

sqlite.exec(`
  CREATE TABLE IF NOT EXISTS decks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    language TEXT NOT NULL DEFAULT 'pt-BR',
    tag TEXT NOT NULL DEFAULT 'Custom',
    is_default INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS cards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    deck_id INTEGER NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('black', 'white')),
    text TEXT NOT NULL,
    pick INTEGER NOT NULL DEFAULT 0
  );

  CREATE INDEX IF NOT EXISTS idx_cards_deck_id ON cards(deck_id);
  CREATE INDEX IF NOT EXISTS idx_cards_deck_type ON cards(deck_id, type);
`);

export const db = drizzle(sqlite, { schema: { decks, cards } });

function slugify(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || `deck-${Date.now()}`;
}

export function seedDefaultDecksIfNeeded(): void {
  const existing = db
    .select({ count: sql<number>`count(*)` })
    .from(decks)
    .get();

  if (existing && existing.count > 0) return;

  const now = new Date().toISOString();
  const tx = sqlite.transaction(() => {
    for (const seed of SEED_DECKS) {
      const inserted = db
        .insert(decks)
        .values({
          slug: seed.slug,
          name: seed.name,
          description: seed.description,
          language: seed.language,
          tag: seed.tag,
          isDefault: true,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();

      const cardRows = [
        ...seed.black.map((text) => ({
          deckId: inserted.id,
          type: 'black' as const,
          text,
          pick: countBlanksInBlackCard(text),
        })),
        ...seed.white.map((text) => ({
          deckId: inserted.id,
          type: 'white' as const,
          text,
          pick: 0,
        })),
      ];

      if (cardRows.length > 0) {
        db.insert(cards).values(cardRows).run();
      }
    }
  });
  tx();
}

export function listDecks(onlyActive = false): DeckSummary[] {
  const rows = onlyActive
    ? db.select().from(decks).where(eq(decks.isActive, true)).all()
    : db.select().from(decks).all();

  const counts = sqlite
    .prepare(
      `SELECT deck_id, type, COUNT(*) as cnt FROM cards GROUP BY deck_id, type`
    )
    .all() as Array<{ deck_id: number; type: CardType; cnt: number }>;

  const countMap = new Map<number, { black: number; white: number }>();
  for (const row of counts) {
    const entry = countMap.get(row.deck_id) ?? { black: 0, white: 0 };
    if (row.type === 'black') entry.black = row.cnt;
    else entry.white = row.cnt;
    countMap.set(row.deck_id, entry);
  }

  return rows.map((d) => {
    const c = countMap.get(d.id) ?? { black: 0, white: 0 };
    return {
      id: d.id,
      slug: d.slug,
      name: d.name,
      description: d.description,
      language: d.language,
      tag: d.tag,
      isDefault: Boolean(d.isDefault),
      isActive: Boolean(d.isActive),
      blackCount: c.black,
      whiteCount: c.white,
      createdAt: d.createdAt,
      updatedAt: d.updatedAt,
    };
  });
}

export function getDeckDetail(deckId: number): DeckDetail | null {
  const summary = listDecks(false).find((d) => d.id === deckId);
  if (!summary) return null;

  const deckCards = db
    .select()
    .from(cards)
    .where(eq(cards.deckId, deckId))
    .all()
    .map(
      (c): CardDTO => ({
        id: c.id,
        deckId: c.deckId,
        type: c.type,
        text: c.text,
        pick: c.pick,
      })
    );

  return {
    ...summary,
    cards: deckCards,
  };
}

export function createDeck(input: {
  name: string;
  description: string;
  language: string;
  tag: string;
  isActive: boolean;
}): DeckSummary {
  const now = new Date().toISOString();
  let slug = slugify(input.name);
  const exists = db.select().from(decks).where(eq(decks.slug, slug)).get();
  if (exists) {
    slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
  }

  const inserted = db
    .insert(decks)
    .values({
      slug,
      name: input.name,
      description: input.description,
      language: input.language,
      tag: input.tag,
      isDefault: false,
      isActive: input.isActive,
      createdAt: now,
      updatedAt: now,
    })
    .returning()
    .get();

  return {
    id: inserted.id,
    slug: inserted.slug,
    name: inserted.name,
    description: inserted.description,
    language: inserted.language,
    tag: inserted.tag,
    isDefault: false,
    isActive: Boolean(inserted.isActive),
    blackCount: 0,
    whiteCount: 0,
    createdAt: inserted.createdAt,
    updatedAt: inserted.updatedAt,
  };
}

export function updateDeck(
  deckId: number,
  input: {
    name: string;
    description: string;
    language: string;
    tag: string;
    isActive: boolean;
  }
): DeckSummary | null {
  const existing = db.select().from(decks).where(eq(decks.id, deckId)).get();
  if (!existing) return null;

  db.update(decks)
    .set({
      name: input.name,
      description: input.description,
      language: input.language,
      tag: input.tag,
      isActive: input.isActive,
      updatedAt: new Date().toISOString(),
    })
    .where(eq(decks.id, deckId))
    .run();

  return listDecks(false).find((d) => d.id === deckId) ?? null;
}

export function deleteDeck(deckId: number): boolean {
  const res = db.delete(decks).where(eq(decks.id, deckId)).run();
  return res.changes > 0;
}

export function addCardToDeck(
  deckId: number,
  input: { type: CardType; text: string; pick?: number }
): CardDTO | null {
  const deck = db.select().from(decks).where(eq(decks.id, deckId)).get();
  if (!deck) return null;

  const pick =
    input.type === 'black'
      ? input.pick && input.pick >= 1
        ? Math.min(3, input.pick)
        : countBlanksInBlackCard(input.text)
      : 0;

  const inserted = db
    .insert(cards)
    .values({
      deckId,
      type: input.type,
      text: input.text.trim(),
      pick,
    })
    .returning()
    .get();

  db.update(decks)
    .set({ updatedAt: new Date().toISOString() })
    .where(eq(decks.id, deckId))
    .run();

  return {
    id: inserted.id,
    deckId: inserted.deckId,
    type: inserted.type,
    text: inserted.text,
    pick: inserted.pick,
  };
}

export function addCardsBulk(
  deckId: number,
  items: Array<{ type: CardType; text: string; pick?: number }>
): number {
  const deck = db.select().from(decks).where(eq(decks.id, deckId)).get();
  if (!deck || items.length === 0) return 0;

  let added = 0;
  const tx = sqlite.transaction(() => {
    for (const item of items) {
      const trimmed = item.text.trim();
      if (!trimmed) continue;
      const pick =
        item.type === 'black'
          ? item.pick && item.pick >= 1
            ? Math.min(3, item.pick)
            : countBlanksInBlackCard(trimmed)
          : 0;
      db.insert(cards)
        .values({
          deckId,
          type: item.type,
          text: trimmed.slice(0, 260),
          pick,
        })
        .run();
      added += 1;
    }
    db.update(decks)
      .set({ updatedAt: new Date().toISOString() })
      .where(eq(decks.id, deckId))
      .run();
  });
  tx();
  return added;
}

export function updateCard(
  cardId: number,
  input: { type: CardType; text: string; pick?: number }
): CardDTO | null {
  const existing = db.select().from(cards).where(eq(cards.id, cardId)).get();
  if (!existing) return null;

  const pick =
    input.type === 'black'
      ? input.pick && input.pick >= 1
        ? Math.min(3, input.pick)
        : countBlanksInBlackCard(input.text)
      : 0;

  db.update(cards)
    .set({
      type: input.type,
      text: input.text.trim(),
      pick,
    })
    .where(eq(cards.id, cardId))
    .run();

  return {
    id: cardId,
    deckId: existing.deckId,
    type: input.type,
    text: input.text.trim(),
    pick,
  };
}

export function deleteCard(cardId: number): boolean {
  const res = db.delete(cards).where(eq(cards.id, cardId)).run();
  return res.changes > 0;
}

export function loadCardsForDecks(deckIds: number[]): {
  blackCards: Array<{ id: number; text: string; pick: number; deckName: string }>;
  whiteCards: Array<{ id: number; text: string; deckName: string }>;
} {
  if (deckIds.length === 0) return { blackCards: [], whiteCards: [] };

  const selectedDecks = db
    .select()
    .from(decks)
    .where(inArray(decks.id, deckIds))
    .all();
  const deckNameMap = new Map(selectedDecks.map((d) => [d.id, d.name]));

  const rows = db
    .select()
    .from(cards)
    .where(inArray(cards.deckId, deckIds))
    .all();

  const blackCards: Array<{ id: number; text: string; pick: number; deckName: string }> = [];
  const whiteCards: Array<{ id: number; text: string; deckName: string }> = [];

  for (const row of rows) {
    const deckName = deckNameMap.get(row.deckId) ?? 'Baralho';
    if (row.type === 'black') {
      blackCards.push({
        id: row.id,
        text: row.text,
        pick: Math.max(1, row.pick || countBlanksInBlackCard(row.text)),
        deckName,
      });
    } else {
      whiteCards.push({
        id: row.id,
        text: row.text,
        deckName,
      });
    }
  }

  return { blackCards, whiteCards };
}

export function closeDatabase(): void {
  sqlite.close();
}
