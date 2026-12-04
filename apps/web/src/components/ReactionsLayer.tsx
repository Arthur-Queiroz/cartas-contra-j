import { AnimatePresence, motion } from 'framer-motion';
import { REACTION_EMOJIS, type ReactionEventPayload } from '@jcartas/shared';

interface ReactionsLayerProps {
  reactions: ReactionEventPayload[];
  onSendReaction: (emoji: string) => void;
}

export function ReactionsLayer({ reactions, onSendReaction }: ReactionsLayerProps) {
  return (
    <>
      {/* Floating reactions overlay */}
      <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
        <AnimatePresence>
          {reactions.map((rx) => (
            <motion.div
              key={rx.id}
              initial={{ opacity: 0, y: 0, scale: 0.5 }}
              animate={{ opacity: [0, 1, 1, 0], y: -260, scale: [0.6, 1.25, 1.05] }}
              exit={{ opacity: 0 }}
              transition={{ duration: 2.3, ease: 'easeOut' }}
              style={{ left: `${rx.x}%` }}
              className="absolute bottom-20 flex flex-col items-center"
            >
              <span className="text-4xl drop-shadow-[0_6px_12px_rgba(0,0,0,0.65)]">
                {rx.emoji}
              </span>
              <span className="mt-0.5 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-zinc-200 backdrop-blur">
                {rx.playerNickname}
              </span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* Reaction quick bar */}
      <div className="fixed bottom-4 right-4 z-40 flex items-center gap-1 rounded-2xl border border-white/10 bg-[#0d0d16]/85 p-1.5 shadow-2xl backdrop-blur-xl">
        {REACTION_EMOJIS.map((emoji) => (
          <motion.button
            key={emoji}
            type="button"
            whileHover={{ scale: 1.25, y: -3 }}
            whileTap={{ scale: 0.9 }}
            onClick={() => onSendReaction(emoji)}
            className="flex h-9 w-9 items-center justify-center rounded-xl text-lg transition hover:bg-white/10 cursor-pointer"
            title={`Reagir com ${emoji}`}
            data-testid={`react-${emoji}`}
          >
            {emoji}
          </motion.button>
        ))}
      </div>
    </>
  );
}
