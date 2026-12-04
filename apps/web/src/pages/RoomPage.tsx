import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import confetti from 'canvas-confetti';
import {
  Check,
  Clock,
  Crown,
  Eye,
  Layers,
  Lock,
  Play,
  RotateCcw,
  Send,
  Sparkles,
  Trophy,
  Users,
  Wand2,
} from 'lucide-react';
import {
  AVATARS,
  type HandCard,
  type PublicRoomSummary,
  type ReactionEventPayload,
  type RoomStatePayload,
} from '@jcartas/shared';
import { Header } from '../components/Header';
import { BlackCard } from '../components/BlackCard';
import { WhiteCard } from '../components/WhiteCard';
import { FlipSubmissionCard } from '../components/FlipSubmissionCard';
import { ReactionsLayer } from '../components/ReactionsLayer';
import { api } from '../lib/api';
import {
  clearRoomSession,
  getSocket,
  loadProfile,
  loadRoomSession,
  saveProfile,
  saveRoomSession,
} from '../lib/socket';
import { sound } from '../lib/sound';

export function RoomPage() {
  const { code = '' } = useParams();
  const roomCode = code.toUpperCase();
  const navigate = useNavigate();

  const [roomState, setRoomState] = useState<RoomStatePayload | null>(null);
  const [roomMeta, setRoomMeta] = useState<PublicRoomSummary | null>(null);
  const [needsJoin, setNeedsJoin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Direct link join form
  const initialProfile = loadProfile();
  const [nickname, setNickname] = useState(initialProfile.nickname);
  const [avatarId, setAvatarId] = useState(initialProfile.avatarId);
  const [joinPassword, setJoinPassword] = useState('');
  const [joining, setJoining] = useState(false);

  // In-game selection state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [blankTexts, setBlankTexts] = useState<Record<string, string>>({});
  const [editingBlankCard, setEditingBlankCard] = useState<HandCard | null>(null);
  const [blankDraft, setBlankDraft] = useState('');

  // Live timer & reactions
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [reactions, setReactions] = useState<ReactionEventPayload[]>([]);

  const prevRevealedCountRef = useRef(0);
  const prevPhaseRef = useRef<string | null>(null);

  // Socket connection & reconnect flow
  useEffect(() => {
    const socket = getSocket();

    const handleState = (state: RoomStatePayload) => {
      if (state.code !== roomCode) return;
      setRoomState(state);
      setNeedsJoin(false);
      setLoading(false);
      setError(null);
    };

    const handleReaction = (rx: ReactionEventPayload) => {
      sound.playReaction();
      setReactions((prev) => [...prev.slice(-18), rx]);
      setTimeout(() => {
        setReactions((prev) => prev.filter((item) => item.id !== rx.id));
      }, 2400);
    };

    const handleToast = (payload: { message: string }) => {
      setToast(payload.message);
      setTimeout(() => {
        setToast((cur) => (cur === payload.message ? null : cur));
      }, 3500);
    };

    const handleShutdown = (payload: { message: string }) => {
      setError(payload.message);
    };

    socket.on('room:state', handleState);
    socket.on('room:reaction', handleReaction);
    socket.on('room:toast', handleToast);
    socket.on('server:shutdown', handleShutdown);

    const tryReconnect = () => {
      const savedToken = loadRoomSession(roomCode);
      if (savedToken) {
        socket.emit('room:reconnect', { code: roomCode, sessionToken: savedToken }, (res) => {
          if (!res.ok) {
            clearRoomSession(roomCode);
            void loadMetaForJoin();
          }
        });
      } else {
        void loadMetaForJoin();
      }
    };

    const loadMetaForJoin = async () => {
      try {
        const res = await api.getRoomMeta(roomCode);
        setRoomMeta(res.room);
        setNeedsJoin(true);
      } catch {
        setError('Esta sala não existe ou já foi encerrada.');
      } finally {
        setLoading(false);
      }
    };

    tryReconnect();
    socket.on('connect', tryReconnect);

    return () => {
      socket.off('room:state', handleState);
      socket.off('room:reaction', handleReaction);
      socket.off('room:toast', handleToast);
      socket.off('server:shutdown', handleShutdown);
      socket.off('connect', tryReconnect);
    };
  }, [roomCode]);

  // Reset card selection on new round
  useEffect(() => {
    setSelectedIds([]);
  }, [roomState?.roundNumber, roomState?.phase]);

  // Sound & confetti cues
  useEffect(() => {
    if (!roomState) return;
    const revealedCount = roomState.submissions.filter((s) => s.revealed).length;
    if (
      roomState.phase === 'JUDGING' &&
      revealedCount > prevRevealedCountRef.current
    ) {
      sound.playCardFlip();
    }
    prevRevealedCountRef.current = revealedCount;

    if (
      (roomState.phase === 'ROUND_END' || roomState.phase === 'GAME_OVER') &&
      prevPhaseRef.current !== roomState.phase
    ) {
      sound.playWin();
      confetti({
        particleCount: roomState.phase === 'GAME_OVER' ? 140 : 65,
        spread: roomState.phase === 'GAME_OVER' ? 95 : 70,
        origin: { y: 0.65 },
        colors: ['#a855f7', '#22d3ee', '#fbbf24', '#f472b6'],
      });
    }
    prevPhaseRef.current = roomState.phase;
  }, [roomState]);

  // Countdown timer
  useEffect(() => {
    if (!roomState?.phaseEndsAt) {
      setSecondsLeft(null);
      return;
    }
    const update = () => {
      const diff = Math.max(0, Math.ceil((roomState.phaseEndsAt! - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    update();
    const id = setInterval(update, 300);
    return () => clearInterval(id);
  }, [roomState?.phaseEndsAt]);

  const me = useMemo(
    () => roomState?.players.find((p) => p.id === roomState.myPlayerId) ?? null,
    [roomState]
  );

  const requiredPick = roomState?.currentBlackCard?.pick ?? 1;

  const filledPreviewAnswers = useMemo(() => {
    if (!roomState) return [];
    if (roomState.phase === 'ROUND_END' && roomState.roundWinner) {
      return roomState.roundWinner.cards.map((c) => c.text);
    }
    return selectedIds
      .map((id) => {
        const card = roomState.myHand.find((c) => c.id === id);
        if (!card) return '';
        return card.isBlank ? blankTexts[card.id] ?? '' : card.text;
      })
      .filter(Boolean);
  }, [roomState, selectedIds, blankTexts]);

  const handleDirectJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const nick = nickname.trim();
    if (nick.length < 2) {
      setError('Digite um apelido com pelo menos 2 caracteres.');
      return;
    }
    saveProfile({ nickname: nick, avatarId });
    setJoining(true);
    setError(null);

    getSocket().emit(
      'room:join',
      {
        code: roomCode,
        password: joinPassword.trim(),
        nickname: nick,
        avatarId,
      },
      (res) => {
        setJoining(false);
        if (!res.ok || !res.data) {
          setError(res.error ?? 'Não foi possível entrar na sala.');
          return;
        }
        saveRoomSession(res.data.code, res.data.sessionToken);
      }
    );
  };

  const handleLeave = () => {
    getSocket().emit('room:leave');
    clearRoomSession(roomCode);
    navigate('/');
  };

  const handleCardClick = (card: HandCard) => {
    if (!roomState || roomState.phase !== 'SELECTING' || me?.isCzar || me?.hasSubmitted) return;

    if (selectedIds.includes(card.id)) {
      setSelectedIds((prev) => prev.filter((id) => id !== card.id));
      sound.playCardSelect();
      return;
    }

    if (card.isBlank && !blankTexts[card.id]) {
      setEditingBlankCard(card);
      setBlankDraft(blankTexts[card.id] ?? '');
      return;
    }

    sound.playCardSelect();
    setSelectedIds((prev) => {
      if (prev.length >= requiredPick) {
        return [...prev.slice(1), card.id];
      }
      return [...prev, card.id];
    });
  };

  const handleSaveBlankText = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBlankCard) return;
    const text = blankDraft.trim();
    if (!text) return;
    setBlankTexts((prev) => ({ ...prev, [editingBlankCard.id]: text }));
    setSelectedIds((prev) => {
      if (prev.includes(editingBlankCard.id)) return prev;
      if (prev.length >= requiredPick) return [...prev.slice(1), editingBlankCard.id];
      return [...prev, editingBlankCard.id];
    });
    sound.playCardSelect();
    setEditingBlankCard(null);
    setBlankDraft('');
  };

  const handleSubmitCards = () => {
    if (!roomState || selectedIds.length !== requiredPick) return;
    const payload = selectedIds.map((id) => {
      const card = roomState.myHand.find((c) => c.id === id);
      return {
        handCardId: id,
        customText: card?.isBlank ? blankTexts[id] : undefined,
      };
    });
    getSocket().emit('game:submitCards', { cards: payload }, (res) => {
      if (!res?.ok) {
        setError(res?.error ?? 'Erro ao enviar cartas.');
      } else {
        sound.playCardSubmit();
      }
    });
  };

  const updateSetting = (patch: Parameters<ReturnType<typeof getSocket>['emit']>[1]) => {
    getSocket().emit('room:updateSettings', patch as never, (res) => {
      if (res && !res.ok && res.error) setError(res.error);
    });
  };

  const toggleDeck = (deckId: number) => {
    if (!roomState || !me?.isHost) return;
    const current = roomState.settings.selectedDeckIds;
    const exists = current.includes(deckId);
    if (exists && current.length === 1) return; // keep at least 1 deck
    const next = exists ? current.filter((id) => id !== deckId) : [...current, deckId];
    updateSetting({ selectedDeckIds: next });
  };

  // --- Loading / Join Gate ---

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col">
        <Header />
        <div className="flex flex-1 items-center justify-center">
          <div className="text-center">
            <div className="mx-auto h-10 w-10 animate-spin rounded-full border-2 border-violet-500 border-t-transparent" />
            <p className="mt-4 text-sm text-zinc-400">Conectando à sala {roomCode}...</p>
          </div>
        </div>
      </div>
    );
  }

  if (needsJoin || !roomState) {
    return (
      <div className="min-h-screen flex flex-col">
        <Header />
        <main className="mx-auto flex w-full max-w-md flex-1 items-center px-4 py-10">
          <div className="glass-panel w-full rounded-3xl p-6">
            {roomMeta ? (
              <>
                <div className="inline-flex items-center gap-2 rounded-full bg-violet-500/15 px-3 py-1 font-mono text-xs font-bold text-violet-200">
                  SALA {roomMeta.code}
                </div>
                <h1 className="mt-3 font-display text-2xl font-bold text-white">
                  {roomMeta.name}
                </h1>
                <p className="mt-1 text-xs text-zinc-400">
                  {roomMeta.playerCount}/{roomMeta.maxPlayers} jogadores • Host:{' '}
                  {roomMeta.hostNickname}
                </p>

                {error && (
                  <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
                    {error}
                  </div>
                )}

                <form onSubmit={handleDirectJoin} className="mt-5 space-y-4">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Seu Apelido
                    </label>
                    <input
                      type="text"
                      value={nickname}
                      onChange={(e) => setNickname(e.target.value)}
                      maxLength={20}
                      autoFocus
                      placeholder="Como devemos te chamar?"
                      data-testid="direct-join-nickname"
                      className="w-full rounded-xl border border-white/10 bg-black/40 px-4 py-2.5 text-sm text-white outline-none focus:border-violet-400"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-400">
                      Avatar
                    </label>
                    <div className="grid grid-cols-6 gap-2">
                      {AVATARS.map((av) => (
                        <button
                          key={av.id}
                          type="button"
                          onClick={() => setAvatarId(av.id)}
                          className={`flex h-10 items-center justify-center rounded-xl text-lg transition cursor-pointer ${
                            avatarId === av.id
                              ? 'bg-violet-500/25 ring-2 ring-cyan-400'
                              : 'border border-white/10 bg-white/5 hover:bg-white/10'
                          }`}
                        >
                          {av.emoji}
                        </button>
                      ))}
                    </div>
                  </div>

                  {roomMeta.hasPassword && (
                    <div>
                      <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-amber-300">
                        <Lock className="h-3.5 w-3.5" />
                        Senha da Sala
                      </label>
                      <input
                        type="password"
                        value={joinPassword}
                        onChange={(e) => setJoinPassword(e.target.value)}
                        placeholder="Digite a senha"
                        data-testid="direct-join-password"
                        className="w-full rounded-xl border border-amber-400/30 bg-black/40 px-4 py-2.5 text-sm text-white outline-none focus:border-amber-400"
                      />
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={joining}
                    data-testid="direct-join-submit"
                    className="w-full rounded-xl bg-gradient-to-r from-violet-600 to-cyan-500 py-3 font-display text-sm font-bold text-white shadow-lg transition hover:brightness-110 cursor-pointer"
                  >
                    {joining ? 'Entrando...' : 'Entrar na Mesa'}
                  </button>
                </form>
              </>
            ) : (
              <div className="text-center py-6">
                <p className="font-display text-lg font-bold text-white">
                  {error ?? 'Sala não encontrada'}
                </p>
                <button
                  type="button"
                  onClick={() => navigate('/')}
                  className="mt-5 rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-violet-500 cursor-pointer"
                >
                  Voltar ao Menu Principal
                </button>
              </div>
            )}
          </div>
        </main>
      </div>
    );
  }

  const connectedPlayers = roomState.players.filter((p) => p.isConnected);
  const sortedLeaderboard = [...roomState.players].sort((a, b) => b.score - a.score);
  const czar = roomState.players.find((p) => p.id === roomState.czarId);
  const gameWinner = roomState.players.find((p) => p.id === roomState.gameWinnerId);

  return (
    <div className="min-h-screen flex flex-col pb-24">
      <Header
        roomCode={roomState.code}
        roomName={roomState.name}
        onLeaveRoom={handleLeave}
      />

      {/* Toast notification */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            className="fixed left-1/2 top-16 z-50 -translate-x-1/2 rounded-full border border-violet-400/40 bg-[#121220]/95 px-4 py-2 text-xs font-semibold text-violet-100 shadow-2xl backdrop-blur"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">
        {error && (
          <div className="mb-4 flex items-center justify-between rounded-2xl border border-rose-500/40 bg-rose-500/15 px-4 py-3 text-sm text-rose-200">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-xs font-bold uppercase opacity-80 hover:opacity-100 cursor-pointer"
            >
              Fechar
            </button>
          </div>
        )}

        {/* ==================== LOBBY PHASE ==================== */}
        {roomState.phase === 'LOBBY' && (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Players List */}
            <section className="glass-panel rounded-3xl p-6 lg:col-span-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Users className="h-5 w-5 text-cyan-400" />
                  <h2 className="font-display text-lg font-bold text-white">
                    Jogadores ({connectedPlayers.length}/{roomState.settings.maxPlayers})
                  </h2>
                </div>
              </div>

              <div className="mt-4 space-y-2.5" data-testid="lobby-players">
                {roomState.players.map((p) => {
                  const av = AVATARS.find((a) => a.id === p.avatarId);
                  return (
                    <motion.div
                      key={p.id}
                      layout
                      initial={{ opacity: 0, x: -12 }}
                      animate={{ opacity: 1, x: 0 }}
                      className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-xl">
                          {av?.emoji ?? '🎴'}
                        </span>
                        <div>
                          <div className="flex items-center gap-1.5 text-sm font-semibold text-white">
                            {p.nickname}
                            {p.id === roomState.myPlayerId && (
                              <span className="text-[10px] font-bold uppercase text-cyan-300">
                                (você)
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-zinc-400">
                            {!p.isConnected
                              ? 'Desconectado...'
                              : p.isHost
                                ? 'Criador da sala'
                                : 'Pronto para jogar'}
                          </div>
                        </div>
                      </div>
                      {p.isHost && <Crown className="h-4 w-4 text-amber-400" />}
                    </motion.div>
                  );
                })}
              </div>

              {me?.isHost ? (
                <div className="mt-6">
                  <button
                    type="button"
                    disabled={connectedPlayers.length < 2}
                    onClick={() =>
                      getSocket().emit('room:startGame', (res) => {
                        if (res && !res.ok && res.error) setError(res.error);
                      })
                    }
                    data-testid="start-game-btn"
                    className="flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 via-fuchsia-600 to-cyan-500 py-3.5 font-display text-sm font-bold text-white shadow-lg shadow-violet-600/30 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    {connectedPlayers.length < 2
                      ? `Aguardando jogadores (${connectedPlayers.length}/2 mín.)`
                      : 'Iniciar Partida'}
                  </button>
                </div>
              ) : (
                <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.02] p-3.5 text-center text-xs text-zinc-400">
                  Aguardando o anfitrião escolher os baralhos e iniciar a partida...
                </div>
              )}
            </section>

            {/* Deck Selection + Settings */}
            <section className="glass-panel rounded-3xl p-6 lg:col-span-8 space-y-6">
              <div>
                <div className="flex items-center gap-2">
                  <Layers className="h-5 w-5 text-violet-400" />
                  <h2 className="font-display text-lg font-bold text-white">
                    Escolha os Baralhos da Partida
                  </h2>
                </div>
                <p className="mt-1 text-xs text-zinc-400">
                  As cartas pretas e brancas de todos os baralhos selecionados serão misturadas.
                </p>

                <div className="mt-4 grid gap-3 sm:grid-cols-2" data-testid="deck-selector">
                  {roomState.availableDecks.map((deck) => {
                    const selected = roomState.settings.selectedDeckIds.includes(deck.id);
                    return (
                      <button
                        key={deck.id}
                        type="button"
                        disabled={!me?.isHost}
                        onClick={() => toggleDeck(deck.id)}
                        data-testid={`deck-option-${deck.slug}`}
                        className={`relative flex flex-col justify-between rounded-2xl border p-4 text-left transition ${
                          me?.isHost ? 'cursor-pointer' : 'cursor-default'
                        } ${
                          selected
                            ? 'border-cyan-400/70 bg-violet-500/15 shadow-lg shadow-violet-500/15'
                            : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.05]'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-display text-base font-bold text-white">
                              {deck.name}
                            </span>
                            <span
                              className={`flex h-5 w-5 items-center justify-center rounded-full ${
                                selected
                                  ? 'bg-cyan-400 text-zinc-950'
                                  : 'border border-white/20'
                              }`}
                            >
                              {selected && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                            </span>
                          </div>
                          <p className="mt-1.5 text-xs text-zinc-400 line-clamp-2">
                            {deck.description || 'Baralho customizado'}
                          </p>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                          <span className="rounded-md bg-black/50 px-2 py-0.5 text-zinc-200">
                            {deck.blackCount} Pretas
                          </span>
                          <span className="rounded-md bg-white/15 px-2 py-0.5 text-white">
                            {deck.whiteCount} Brancas
                          </span>
                          <span className="rounded-md bg-violet-500/20 px-2 py-0.5 text-violet-200">
                            {deck.tag}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Room Settings Controls */}
              <div className="border-t border-white/10 pt-5">
                <h3 className="font-display text-sm font-bold uppercase tracking-wider text-zinc-300">
                  Regras da Mesa
                </h3>
                <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="mb-1.5 block text-xs text-zinc-400">Pontos p/ vencer</label>
                    <select
                      disabled={!me?.isHost}
                      value={roomState.settings.pointsToWin}
                      onChange={(e) =>
                        updateSetting({ pointsToWin: Number(e.target.value) as 5 | 7 | 10 | 15 })
                      }
                      data-testid="setting-points"
                      className="w-full rounded-xl border border-white/10 bg-black/50 px-3 py-2 text-sm text-white outline-none disabled:opacity-60"
                    >
                      {[5, 7, 10, 15].map((pts) => (
                        <option key={pts} value={pts}>
                          {pts} pontos
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs text-zinc-400">Timer por rodada</label>
                    <select
                      disabled={!me?.isHost}
                      value={roomState.settings.roundTimerSeconds}
                      onChange={(e) =>
                        updateSetting({
                          roundTimerSeconds: Number(e.target.value) as 0 | 30 | 45 | 60 | 90,
                        })
                      }
                      className="w-full rounded-xl border border-white/10 bg-black/50 px-3 py-2 text-sm text-white outline-none disabled:opacity-60"
                    >
                      <option value={0}>Sem limite</option>
                      <option value={30}>30 segundos</option>
                      <option value={45}>45 segundos</option>
                      <option value={60}>60 segundos</option>
                      <option value={90}>90 segundos</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs text-zinc-400">Coringas editáveis</label>
                    <select
                      disabled={!me?.isHost}
                      value={roomState.settings.blankCardsPerPlayer}
                      onChange={(e) =>
                        updateSetting({ blankCardsPerPlayer: Number(e.target.value) })
                      }
                      className="w-full rounded-xl border border-white/10 bg-black/50 px-3 py-2 text-sm text-white outline-none disabled:opacity-60"
                    >
                      {[0, 1, 2, 3].map((n) => (
                        <option key={n} value={n}>
                          {n} por jogador
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs text-zinc-400">Máx. jogadores</label>
                    <select
                      disabled={!me?.isHost}
                      value={roomState.settings.maxPlayers}
                      onChange={(e) => updateSetting({ maxPlayers: Number(e.target.value) })}
                      className="w-full rounded-xl border border-white/10 bg-black/50 px-3 py-2 text-sm text-white outline-none disabled:opacity-60"
                    >
                      {[4, 6, 8, 10, 12].map((n) => (
                        <option key={n} value={n}>
                          {n} jogadores
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            </section>
          </div>
        )}

        {/* ==================== GAME OVER PODIUM ==================== */}
        {roomState.phase === 'GAME_OVER' && (
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            className="glass-panel mx-auto max-w-2xl rounded-3xl p-8 text-center"
            data-testid="game-over-screen"
          >
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-400/20 text-amber-300 ring-2 ring-amber-400/40">
              <Trophy className="h-8 w-8" />
            </div>
            <h1 className="mt-4 font-display text-3xl font-bold text-white">
              {gameWinner?.nickname ?? 'Campeão'} venceu a partida!
            </h1>
            <p className="mt-1 text-sm text-zinc-400">
              Placar final após {roomState.roundNumber} rodadas de puro caos.
            </p>

            <div className="mt-6 space-y-2 text-left">
              {sortedLeaderboard.map((p, i) => {
                const av = AVATARS.find((a) => a.id === p.avatarId);
                return (
                  <div
                    key={p.id}
                    className={`flex items-center justify-between rounded-2xl border px-4 py-3 ${
                      i === 0
                        ? 'border-amber-400/50 bg-amber-400/10'
                        : 'border-white/10 bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-sm font-bold text-zinc-400">
                        #{i + 1}
                      </span>
                      <span className="text-xl">{av?.emoji ?? '🎴'}</span>
                      <span className="font-semibold text-white">{p.nickname}</span>
                    </div>
                    <span className="rounded-xl bg-white/10 px-3 py-1 font-mono text-sm font-bold text-amber-300">
                      {p.score} pts
                    </span>
                  </div>
                );
              })}
            </div>

            {me?.isHost && (
              <button
                type="button"
                onClick={() => getSocket().emit('game:playAgain')}
                data-testid="play-again-btn"
                className="mt-6 inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 to-cyan-500 px-6 py-3 font-display text-sm font-bold text-white shadow-lg hover:brightness-110 cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
                Voltar ao Lobby e Jogar Novamente
              </button>
            )}
          </motion.div>
        )}

        {/* ==================== ACTIVE GAME TABLE ==================== */}
        {(roomState.phase === 'SELECTING' ||
          roomState.phase === 'JUDGING' ||
          roomState.phase === 'ROUND_END') && (
          <div className="space-y-6">
            {/* Top Status & Scoreboard Bar */}
            <div className="glass-panel flex flex-wrap items-center justify-between gap-4 rounded-2xl px-4 py-3">
              <div className="flex flex-wrap items-center gap-3">
                <span className="rounded-xl bg-violet-500/20 px-3 py-1 font-mono text-xs font-bold text-violet-200">
                  RODADA {roomState.roundNumber}
                </span>
                <span className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                  <Crown className="h-4 w-4" />
                  Czar: {czar?.nickname}
                </span>
                <span className="text-xs text-zinc-400">
                  Meta: {roomState.settings.pointsToWin} pts
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {secondsLeft !== null && (
                  <div
                    className={`flex items-center gap-1.5 rounded-xl px-3 py-1 font-mono text-xs font-bold ${
                      secondsLeft <= 10
                        ? 'bg-rose-500/20 text-rose-300 ring-1 ring-rose-400/40'
                        : 'bg-cyan-500/15 text-cyan-200'
                    }`}
                  >
                    <Clock className="h-3.5 w-3.5" />
                    {secondsLeft}s
                  </div>
                )}

                {sortedLeaderboard.map((p) => {
                  const av = AVATARS.find((a) => a.id === p.avatarId);
                  return (
                    <div
                      key={p.id}
                      className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs ${
                        p.isCzar
                          ? 'border-amber-400/50 bg-amber-400/10 text-amber-100'
                          : p.hasSubmitted && roomState.phase === 'SELECTING'
                            ? 'border-emerald-400/40 bg-emerald-500/10 text-emerald-100'
                            : 'border-white/10 bg-white/5 text-zinc-200'
                      }`}
                    >
                      <span>{av?.emoji ?? '🎴'}</span>
                      <span className="max-w-[80px] truncate font-medium">{p.nickname}</span>
                      <span className="font-mono font-bold text-cyan-300">{p.score}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Table Area: Black Card + Submissions / Status */}
            <div className="grid items-start gap-6 lg:grid-cols-12">
              <div className="flex flex-col items-center lg:col-span-4">
                {roomState.currentBlackCard && (
                  <BlackCard
                    card={roomState.currentBlackCard}
                    filledAnswers={filledPreviewAnswers}
                  />
                )}

                {/* Phase helper banner */}
                <div className="mt-4 w-full max-w-[340px] rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-center text-xs text-zinc-300">
                  {roomState.phase === 'SELECTING' &&
                    (me?.isCzar
                      ? 'Você é o Czar desta rodada! Aguarde os jogadores escolherem suas cartas.'
                      : me?.isWaitingNextRound
                        ? 'Você entrou no meio da rodada. Na próxima já recebe cartas!'
                        : me?.hasSubmitted
                          ? 'Carta enviada! Aguardando os demais jogadores...'
                          : `Escolha ${requiredPick} carta(s) da sua mão abaixo.`)}

                  {roomState.phase === 'JUDGING' &&
                    (me?.isCzar
                      ? 'Clique nas cartas viradas para revelar com flip 3D e escolha a melhor!'
                      : `${czar?.nickname} está revelando e julgando as respostas...`)}

                  {roomState.phase === 'ROUND_END' && (
                    <div className="space-y-2">
                      <p className="font-display text-sm font-bold text-amber-300">
                        {roomState.roundWinner?.playerNickname} marcou 1 ponto!
                      </p>
                      {(me?.isCzar || me?.isHost) && (
                        <button
                          type="button"
                          onClick={() => getSocket().emit('game:nextRound')}
                          data-testid="next-round-btn"
                          className="rounded-xl bg-violet-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-violet-500 cursor-pointer"
                        >
                          Próxima Rodada Agora
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Right Table Area */}
              <div className="lg:col-span-8">
                {roomState.phase === 'SELECTING' && (
                  <div className="glass-panel rounded-3xl p-6">
                    <h3 className="font-display text-base font-bold text-white">
                      Status da Mesa
                    </h3>
                    <p className="mt-1 text-xs text-zinc-400">
                      Cartas chegam viradas para baixo para manter o anonimato até o Czar julgar.
                    </p>
                    <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                      {roomState.players
                        .filter((p) => !p.isCzar && !p.isWaitingNextRound && p.isConnected)
                        .map((p) => {
                          const av = AVATARS.find((a) => a.id === p.avatarId);
                          return (
                            <motion.div
                              key={p.id}
                              animate={p.hasSubmitted ? { scale: [1, 1.04, 1] } : undefined}
                              className={`flex flex-col items-center justify-center rounded-2xl border p-4 text-center ${
                                p.hasSubmitted
                                  ? 'border-emerald-400/40 bg-emerald-500/10'
                                  : 'border-white/10 bg-white/[0.02]'
                              }`}
                            >
                              <span className="text-2xl">{av?.emoji ?? '🎴'}</span>
                              <span className="mt-1.5 text-xs font-semibold text-white truncate max-w-full">
                                {p.nickname}
                              </span>
                              <span
                                className={`mt-1 text-[11px] font-medium ${
                                  p.hasSubmitted ? 'text-emerald-300' : 'text-zinc-500'
                                }`}
                              >
                                {p.hasSubmitted ? 'Enviou!' : 'Escolhendo...'}
                              </span>
                            </motion.div>
                          );
                        })}
                    </div>
                  </div>
                )}

                {(roomState.phase === 'JUDGING' || roomState.phase === 'ROUND_END') && (
                  <div>
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="font-display text-base font-bold text-white">
                        Respostas na Mesa ({roomState.submissions.length})
                      </h3>
                      {roomState.phase === 'JUDGING' &&
                        me?.isCzar &&
                        roomState.submissions.some((s) => !s.revealed) && (
                          <button
                            type="button"
                            onClick={() =>
                              getSocket().emit('game:revealSubmission', {
                                submissionId: '__ALL__',
                              })
                            }
                            data-testid="reveal-all-btn"
                            className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/25 cursor-pointer"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Revelar Todas
                          </button>
                        )}
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                      {roomState.submissions.map((sub, idx) => (
                        <FlipSubmissionCard
                          key={sub.submissionId}
                          submission={sub}
                          isCzar={Boolean(me?.isCzar)}
                          canPickWinner={roomState.phase === 'JUDGING'}
                          index={idx}
                          onReveal={(submissionId) =>
                            getSocket().emit('game:revealSubmission', { submissionId })
                          }
                          onPickWinner={(submissionId) =>
                            getSocket().emit('game:pickWinner', { submissionId })
                          }
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Player Hand (visible during SELECTING for non-Czar active players) */}
            {roomState.phase === 'SELECTING' && !me?.isCzar && !me?.isWaitingNextRound && (
              <section className="glass-panel rounded-3xl p-5 sm:p-6">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-bold text-white">
                      Sua Mão ({roomState.myHand.length} cartas)
                    </h3>
                    <p className="text-xs text-zinc-400">
                      {me?.hasSubmitted
                        ? 'Sua jogada já está na mesa!'
                        : `Selecionadas: ${selectedIds.length}/${requiredPick}`}
                    </p>
                  </div>

                  {!me?.hasSubmitted && (
                    <button
                      type="button"
                      disabled={selectedIds.length !== requiredPick}
                      onClick={handleSubmitCards}
                      data-testid="submit-cards-btn"
                      className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-violet-600 via-fuchsia-600 to-cyan-500 px-6 py-2.5 font-display text-sm font-bold text-white shadow-lg shadow-violet-600/30 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                    >
                      <Send className="h-4 w-4" />
                      Confirmar Jogada
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                  {roomState.myHand.map((card, idx) => {
                    const orderIdx = selectedIds.indexOf(card.id);
                    return (
                      <WhiteCard
                        key={card.id}
                        card={card}
                        index={idx}
                        customText={blankTexts[card.id]}
                        selectedOrder={orderIdx >= 0 ? orderIdx + 1 : undefined}
                        disabled={Boolean(me?.hasSubmitted)}
                        onClick={() => handleCardClick(card)}
                      />
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        )}
      </main>

      {/* Reactions overlay & bar */}
      <ReactionsLayer
        reactions={reactions}
        onSendReaction={(emoji) => getSocket().emit('room:react', { emoji })}
      />

      {/* Editable Blank Wildcard Modal */}
      <AnimatePresence>
        {editingBlankCard && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.92 }}
              className="glass-panel w-full max-w-md rounded-3xl p-6"
            >
              <div className="flex items-center gap-2 text-violet-300">
                <Wand2 className="h-5 w-5" />
                <h3 className="font-display text-lg font-bold text-white">
                  Escreva sua Carta Coringa
                </h3>
              </div>
              <p className="mt-1 text-xs text-zinc-400">
                Crie uma resposta personalizada para destruir a rodada.
              </p>

              <form onSubmit={handleSaveBlankText} className="mt-4 space-y-4">
                <textarea
                  rows={3}
                  autoFocus
                  maxLength={140}
                  value={blankDraft}
                  onChange={(e) => setBlankDraft(e.target.value)}
                  placeholder="Digite o texto da sua carta..."
                  data-testid="blank-card-input"
                  className="w-full rounded-2xl border border-violet-400/40 bg-black/50 p-3.5 text-sm text-white outline-none focus:border-cyan-400"
                />
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-zinc-500">
                    {blankDraft.length}/140 caracteres
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingBlankCard(null)}
                      className="rounded-xl border border-white/10 px-4 py-2 text-xs font-semibold text-zinc-300 hover:bg-white/10 cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      data-testid="blank-card-save"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-violet-600 px-5 py-2 text-xs font-bold text-white hover:bg-violet-500 cursor-pointer"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Usar Carta
                    </button>
                  </div>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
