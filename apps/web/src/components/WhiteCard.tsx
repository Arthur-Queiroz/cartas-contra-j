import { motion } from 'framer-motion';
import { Pencil, Sparkles } from 'lucide-react';
import type { HandCard } from '@jcartas/shared';

interface WhiteCardProps {
  card: HandCard;
  selectedOrder?: number; // 1-based if selected
  disabled?: boolean;
  customText?: string;
  onClick?: () => void;
  index?: number;
}

export function WhiteCard({
  card,
  selectedOrder,
  disabled = false,
  customText,
  onClick,
  index = 0,
}: WhiteCardProps) {
  const isSelected = Boolean(selectedOrder);

  return (
    <motion.button
      type="button"
      layout
      initial={{ opacity: 0, y: 30, scale: 0.92 }}
      animate={{
        opacity: 1,
        y: isSelected ? -14 : 0,
        scale: isSelected ? 1.03 : 1,
      }}
      whileHover={disabled ? undefined : { y: isSelected ? -18 : -10, rotate: index % 2 === 0 ? -0.8 : 0.8 }}
      whileTap={disabled ? undefined : { scale: 0.97 }}
      transition={{ type: 'spring', stiffness: 360, damping: 24, delay: Math.min(index * 0.03, 0.25) }}
      disabled={disabled}
      onClick={onClick}
      data-testid={card.isBlank ? 'hand-card-blank' : 'hand-card'}
      className={`group relative flex min-h-[175px] w-full flex-col justify-between rounded-2xl p-4 text-left transition-shadow ${
        disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
      } ${
        card.isBlank
          ? 'border-2 border-dashed border-violet-400/70 bg-gradient-to-br from-[#faf5ff] via-[#f5f0ff] to-[#ede9fe] text-zinc-900 shadow-lg shadow-violet-500/20'
          : 'border border-zinc-200/80 bg-[#faf7f2] text-zinc-900 shadow-[0_14px_30px_-12px_rgba(0,0,0,0.65)]'
      } ${
        isSelected
          ? 'ring-3 ring-cyan-400 shadow-[0_20px_40px_-10px_rgba(34,211,238,0.45)]'
          : 'hover:shadow-[0_22px_40px_-12px_rgba(139,92,246,0.35)]'
      }`}
    >
      {isSelected && (
        <motion.div
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          className="absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-cyan-400 to-violet-600 font-mono text-xs font-bold text-white shadow-lg"
        >
          {selectedOrder}
        </motion.div>
      )}

      <div>
        {card.isBlank ? (
          <div>
            <div className="mb-2 inline-flex items-center gap-1 rounded-full bg-violet-600/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-violet-700">
              <Sparkles className="h-3 w-3" />
              Coringa Editável
            </div>
            <p className="font-display text-[15px] font-bold leading-snug text-zinc-900">
              {customText ? customText : 'Clique para escrever sua própria carta...'}
            </p>
          </div>
        ) : (
          <p className="font-display text-[15px] font-bold leading-snug text-zinc-900">
            {card.text}
          </p>
        )}
      </div>

      <div className="mt-4 flex items-center justify-between border-t border-zinc-900/10 pt-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
        <span className="truncate max-w-[120px]">{card.deckName ?? 'Cartas Contra J'}</span>
        {card.isBlank && <Pencil className="h-3 w-3 text-violet-600" />}
      </div>
    </motion.button>
  );
}
