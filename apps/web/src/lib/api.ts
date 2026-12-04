import type {
  CardDTO,
  CardType,
  DeckDetail,
  DeckSummary,
  PublicRoomSummary,
} from '@jcartas/shared';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {};
  if (init?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      ...headers,
      ...(init?.headers as Record<string, string> | undefined),
    },
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error ?? `Erro HTTP ${res.status}`);
  }
  return data;
}

export const api = {
  getPublicRooms: (q = '') =>
    request<{ rooms: PublicRoomSummary[] }>(
      `/api/rooms${q ? `?q=${encodeURIComponent(q)}` : ''}`
    ),
  getRoomMeta: (code: string) =>
    request<{ room: PublicRoomSummary }>(`/api/rooms/${encodeURIComponent(code)}`),
  getPublicDecks: () => request<{ decks: DeckSummary[] }>('/api/decks'),

  // Admin
  adminMe: () =>
    request<{ authenticated: boolean; username: string | null }>('/api/admin/me'),
  adminLogin: (username: string, password: string) =>
    request<{ ok: boolean; username: string }>('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  adminLogout: () =>
    request<{ ok: boolean }>('/api/admin/logout', { method: 'POST' }),
  adminListDecks: () => request<{ decks: DeckSummary[] }>('/api/admin/decks'),
  adminGetDeck: (id: number) =>
    request<{ deck: DeckDetail }>(`/api/admin/decks/${id}`),
  adminCreateDeck: (body: {
    name: string;
    description: string;
    language: string;
    tag: string;
    isActive: boolean;
  }) =>
    request<{ deck: DeckSummary }>('/api/admin/decks', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  adminUpdateDeck: (
    id: number,
    body: {
      name: string;
      description: string;
      language: string;
      tag: string;
      isActive: boolean;
    }
  ) =>
    request<{ deck: DeckSummary }>(`/api/admin/decks/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  adminDeleteDeck: (id: number) =>
    request<{ ok: boolean }>(`/api/admin/decks/${id}`, { method: 'DELETE' }),
  adminAddCard: (
    deckId: number,
    body: { type: CardType; text: string; pick?: number }
  ) =>
    request<{ card: CardDTO }>(`/api/admin/decks/${deckId}/cards`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  adminDeleteCard: (cardId: number) =>
    request<{ ok: boolean }>(`/api/admin/cards/${cardId}`, { method: 'DELETE' }),
  adminImportCards: (deckId: number, format: 'json' | 'csv', content: string) =>
    request<{ ok: boolean; added: number }>(`/api/admin/decks/${deckId}/import`, {
      method: 'POST',
      body: JSON.stringify({ format, content }),
    }),
  adminExportDeck: (deckId: number) =>
    request<{
      name: string;
      description: string;
      language: string;
      tag: string;
      black: string[];
      white: string[];
    }>(`/api/admin/decks/${deckId}/export`),
};
