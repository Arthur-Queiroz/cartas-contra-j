import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Check, Volume2, VolumeX, Shield, LogOut, Sparkles } from 'lucide-react';
import { sound } from '../lib/sound';

interface HeaderProps {
  roomCode?: string;
  roomName?: string;
  onLeaveRoom?: () => void;
}

export function Header({ roomCode, roomName, onLeaveRoom }: HeaderProps) {
  const [muted, setMuted] = useState(() => sound.isMuted());
  const [copied, setCopied] = useState(false);

  const handleCopyInvite = async () => {
    if (!roomCode) return;
    const url = `${window.location.origin}/sala/${roomCode}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // fallback
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-white/10 bg-[#07070c]/80 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3">
        <Link to="/" className="group flex items-center gap-2.5">
          <div className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 via-fuchsia-600 to-cyan-500 p-[1px] shadow-lg shadow-violet-500/25">
            <div className="flex h-full w-full items-center justify-center rounded-[11px] bg-[#0b0b14]">
              <Sparkles className="h-4 w-4 text-violet-300 transition-transform duration-300 group-hover:rotate-12 group-hover:scale-110" />
            </div>
          </div>
          <div>
            <div className="font-display text-base font-bold tracking-tight text-white leading-none">
              Cartas Contra <span className="bg-gradient-to-r from-violet-400 to-cyan-300 bg-clip-text text-transparent">J</span>
            </div>
            {roomName && (
              <div className="mt-0.5 text-[11px] text-zinc-400 truncate max-w-[180px] sm:max-w-[260px]">
                {roomName}
              </div>
            )}
          </div>
        </Link>

        <div className="flex items-center gap-2">
          {roomCode && (
            <button
              type="button"
              onClick={handleCopyInvite}
              data-testid="copy-invite-btn"
              className="flex items-center gap-2 rounded-xl border border-violet-500/30 bg-violet-500/10 px-3 py-1.5 text-xs font-medium text-violet-200 transition hover:bg-violet-500/20 cursor-pointer"
              title="Copiar link de convite"
            >
              <span className="font-mono font-bold tracking-wider text-white">{roomCode}</span>
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-violet-300" />
              )}
              <span className="hidden sm:inline">{copied ? 'Copiado!' : 'Convidar'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setMuted(sound.toggleMute())}
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-zinc-300 transition hover:bg-white/10 hover:text-white cursor-pointer"
            title={muted ? 'Ativar sons' : 'Silenciar sons'}
            aria-label={muted ? 'Ativar sons' : 'Silenciar sons'}
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>

          {!roomCode && (
            <Link
              to="/admin"
              className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-violet-400/40 hover:bg-white/10 hover:text-white"
            >
              <Shield className="h-3.5 w-3.5 text-violet-400" />
              <span>Admin</span>
            </Link>
          )}

          {roomCode && onLeaveRoom && (
            <button
              type="button"
              onClick={onLeaveRoom}
              className="flex items-center gap-1.5 rounded-xl border border-rose-500/25 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sair</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
