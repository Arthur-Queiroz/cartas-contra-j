import { motion } from 'framer-motion';
import type { BlackCardInstance } from '@jcartas/shared';

interface BlackCardProps {
  card: BlackCardInstance;
  filledAnswers?: string[];
  compact?: boolean;
}

export function BlackCard({ card, filledAnswers = [], compact = false }: BlackCardProps) {
  const parts = card.text.split(/_{2,}/g);
  const hasBlanks = parts.length > 1;

  return (
    <motion.div
      key={card.id}
      initial={{ opacity: 0, y: 24, rotateX: -12, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, rotateX: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 260, damping: 22 }}
      data-testid="black-card"
      className={`relative flex flex-col justify-between overflow-hidden rounded-2xl border border-violet-400/35 bg-gradient-to-br from-[#12121e] via-[#0b0b12] to-[#161126] shadow-[0_25px_60px_-15px_rgba(124,58,237,0.35)] ${
        compact ? 'min-h-[210px] w-full max-w-[300px] p-5' : 'min-h-[260px] w-full max-w-[340px] p-6'
      }`}
    >
      {/* Subtle neon top accent */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-violet-500 via-fuchsia-400 to-cyan-400" />
      <div className="pointer-events-none absolute -right-12 -top-12 h-32 w-32 rounded-full bg-violet-500/15 blur-2xl" />

      <div className="relative z-10">
        <div className="mb-3 flex items-center justify-between gap-2">
          <span className="inline-flex items-center rounded-full border border-violet-400/30 bg-violet-500/15 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-violet-200">
            {card.deckName}
          </span>
          {card.pick > 1 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-2.5 py-0.5 text-[11px] font-bold text-amber-300 ring-1 ring-amber-400/40">
              Escolha {card.pick}
            </span>
          )}
        </div>

        <p className="font-display text-lg sm:text-xl font-bold leading-snug text-white">
          {hasBlanks
            ? parts.map((segment, i) => (
                <span key={i}>
                  {segment}
                  {i < parts.length - 1 && (
                    <span
                      className={`mx-1 inline-block rounded-md px-2 py-0.5 align-baseline text-base transition-all ${
                        filledAnswers[i]
                          ? 'bg-violet-500/25 text-cyan-200 ring-1 ring-cyan-400/40'
                          : 'border-b-2 border-violet-400/80 text-violet-300/60 min-w-[72px] text-center'
                      }`}
                    >
                      {filledAnswers[i] ? filledAnswers[i] : '______'}
                    </span>
                  )}
                </span>
              ))
            : card.text}
        </p>
      </div>

      <div className="relative z-10 mt-6 flex items-center justify-between border-t border-white/10 pt-3 text-[11px] font-medium text-zinc-400">
        <span className="tracking-widest uppercase">Cartas Contra J</span>
        <span className="font-mono text-violet-300">PICK {card.pick}</span>
      </div>
    </motion.div>
  );
}
