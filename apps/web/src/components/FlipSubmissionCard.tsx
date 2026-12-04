import { motion } from 'framer-motion';
import { Crown, Eye, Sparkles } from 'lucide-react';
import { AVATARS, type JudgingSubmission } from '@jcartas/shared';

interface FlipSubmissionCardProps {
  submission: JudgingSubmission;
  isCzar: boolean;
  canPickWinner: boolean;
  onReveal: (submissionId: string) => void;
  onPickWinner: (submissionId: string) => void;
  index: number;
}

export function FlipSubmissionCard({
  submission,
  isCzar,
  canPickWinner,
  onReveal,
  onPickWinner,
  index,
}: FlipSubmissionCardProps) {
  const isRevealed = submission.revealed && submission.cards !== null;
  const authorAvatar = AVATARS.find((a) => a.id === submission.playerAvatarId);

  return (
    <motion.div
      initial={{ opacity: 0, y: 24, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ delay: index * 0.06, type: 'spring', stiffness: 260, damping: 22 }}
      onClick={() => {
        if (!isRevealed && isCzar) onReveal(submission.submissionId);
      }}
      className={`card-perspective w-full ${!isRevealed && isCzar ? 'cursor-pointer' : ''}`}
      data-testid="submission-card"
    >
      <motion.div
        initial={false}
        animate={{ rotateY: isRevealed ? 0 : 180 }}
        transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
        className="preserve-3d relative min-h-[210px] w-full"
      >
        {/* BACK FACE (unrevealed) */}
        <div
          data-testid="submission-back"
          className={`backface-hidden rotate-y-180 absolute inset-0 flex flex-col items-center justify-center rounded-2xl border border-violet-500/35 bg-gradient-to-br from-[#161329] via-[#0e0c1b] to-[#1d1332] p-5 text-center shadow-xl ${
            isRevealed ? 'pointer-events-none z-0' : 'pointer-events-auto z-10'
          } ${
            isCzar ? 'hover:border-cyan-400/70 hover:shadow-cyan-500/20' : ''
          }`}
        >
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-violet-400/30 bg-violet-500/15">
            {isCzar ? (
              <Eye className="h-5 w-5 text-cyan-300" />
            ) : (
              <Sparkles className="h-5 w-5 text-violet-300" />
            )}
          </div>
          <div className="font-display text-sm font-bold tracking-wide text-white">
            Resposta #{index + 1}
          </div>
          <div className="mt-1 text-xs text-zinc-400">
            {isCzar ? 'Clique para virar a carta' : 'Aguardando o Czar revelar...'}
          </div>
        </div>

        {/* FRONT FACE (revealed) */}
        <div
          data-testid="submission-front"
          className={`backface-hidden relative flex min-h-[210px] w-full flex-col justify-between rounded-2xl p-5 transition-all ${
            isRevealed ? 'pointer-events-auto z-10' : 'pointer-events-none z-0'
          } ${
            submission.isWinner
              ? 'border-2 border-amber-400 bg-[#fffdf7] text-zinc-900 shadow-[0_0_45px_-5px_rgba(251,191,36,0.65)]'
              : 'border border-zinc-200 bg-[#faf7f2] text-zinc-900 shadow-xl'
          }`}
        >
          <div className="space-y-3">
            {submission.isWinner && (
              <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/25 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-amber-800">
                <Crown className="h-3.5 w-3.5 text-amber-600" />
                Vencedora da Rodada!
              </div>
            )}

            {submission.cards?.map((item, idx) => (
              <div
                key={idx}
                className={
                  idx > 0 ? 'border-t border-zinc-900/10 pt-2.5' : ''
                }
              >
                {submission.cards && submission.cards.length > 1 && (
                  <span className="mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-zinc-900 text-[10px] font-bold text-white">
                    {idx + 1}
                  </span>
                )}
                <span className="font-display text-base font-bold leading-snug text-zinc-900">
                  {item.text}
                </span>
                {item.isBlank && (
                  <span className="ml-2 inline-block rounded bg-violet-600/15 px-1.5 py-0.5 text-[10px] font-bold uppercase text-violet-700">
                    Coringa
                  </span>
                )}
              </div>
            ))}
          </div>

          <div className="mt-4 flex items-center justify-between border-t border-zinc-900/10 pt-3">
            {submission.playerNickname ? (
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-700">
                <span className="text-base">{authorAvatar?.emoji ?? '🎴'}</span>
                <span>{submission.playerNickname}</span>
              </div>
            ) : (
              <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                Anônimo
              </span>
            )}

            {isCzar && canPickWinner && isRevealed && (
              <button
                type="button"
                onClick={() => onPickWinner(submission.submissionId)}
                data-testid="pick-winner-btn"
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 px-3 py-1.5 text-xs font-bold text-white shadow-md shadow-violet-600/30 transition hover:brightness-110 cursor-pointer"
              >
                <Crown className="h-3.5 w-3.5" />
                Escolher
              </button>
            )}
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
