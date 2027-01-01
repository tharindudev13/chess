import { MOVE_QUALITY, normalizeMoveQuality } from '../../utils/constants';

export default function MoveQualityBadge({ quality, size = 'board' }) {
  const dimension = size === 'large' ? 'w-7 h-7' : 'w-4 h-4';
  const normalizedQuality = normalizeMoveQuality(quality);
  const shared = `${dimension} rounded-full flex items-center justify-center shadow-lg`;

  switch (normalizedQuality) {
    case MOVE_QUALITY.BRILLIANT:
      return (
        <span className={`${shared} bg-[#1baca6] text-white font-black text-[10px] border border-white/40 animate-bounce`}>
          !!
        </span>
      );
    case MOVE_QUALITY.GREAT:
      return (
        <span className={`${shared} bg-[#5c8bb0] text-white font-black text-[11px] border border-white/40`}>
          !
        </span>
      );
    case MOVE_QUALITY.BEST:
      return (
        <span className={`${shared} bg-[#4ade80] text-white font-bold text-[10px] border border-white/40`}>
          ★
        </span>
      );
    case MOVE_QUALITY.EXCELLENT:
      return (
        <span className={`${shared} bg-[#86efac] text-white font-bold text-[11px] border border-white/40`}>
          ✓
        </span>
      );
    case MOVE_QUALITY.GOOD:
      return (
        <span className={`${shared} bg-[#65a30d] text-slate-950 font-bold text-[11px] border border-black/30`}>
          ✓
        </span>
      );
    case MOVE_QUALITY.BOOK:
      return (
        <span className={`${shared} bg-[#a88865] text-white text-[10px] border border-white/40`}>
          ·
        </span>
      );
    case MOVE_QUALITY.INACCURACY:
      return (
        <span className={`${shared} bg-[#f7c631] text-slate-950 font-black text-[10px] border border-black/30`}>
          ?!
        </span>
      );
    case MOVE_QUALITY.MISTAKE:
      return (
        <span className={`${shared} bg-[#e68a2e] text-white font-black text-[11px] border border-white/40`}>
          ?
        </span>
      );
    case MOVE_QUALITY.MISS:
      return (
        <span className={`${shared} bg-[#ff7769] text-white font-bold text-[10px] border border-white/40`}>
          ✖
        </span>
      );
    case MOVE_QUALITY.BLUNDER:
      return (
        <span className={`${shared} bg-[#ca3431] text-white font-black text-[10px] border border-white/40`}>
          ??
        </span>
      );
    default:
      return null;
  }
}
