import { Lock, Sparkles } from 'lucide-react';

interface StagePackBarProps {
  defaultLabel: string;
  masterLabel: string;
  activePack: 'default' | 'master';
  unlocked: boolean;
  unlockPts: number;
  masterAccentClass?: string;
  onSelect: (pack: 'default' | 'master') => void;
}

export function StagePackBar({
  defaultLabel,
  masterLabel,
  activePack,
  unlocked,
  unlockPts,
  masterAccentClass = 'bg-amber-400 text-[#0A0D13]',
  onSelect,
}: StagePackBarProps) {
  return (
    <div
      className="pointer-events-auto inline-flex items-center gap-1 p-1 rounded-lg bg-[#0E131D]/90 border border-white/15 w-fit"
      role="group"
      aria-label="Stage pack selector"
    >
      <button
        type="button"
        onClick={() => onSelect('default')}
        className={`px-2.5 py-1 rounded text-[11px] font-semibold cursor-pointer transition-colors ${
          activePack === 'default'
            ? 'bg-slate-200 text-[#0A0D13]'
            : 'text-slate-300 hover:text-white'
        }`}
      >
        {defaultLabel}
      </button>
      <button
        type="button"
        disabled={!unlocked}
        title={
          unlocked
            ? `${masterLabel} Master Pack (+25% score bonus)`
            : `Unlocks at ${unlockPts.toLocaleString()} studio pts`
        }
        onClick={() => unlocked && onSelect('master')}
        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-semibold transition-colors ${
          activePack === 'master'
            ? `${masterAccentClass} cursor-pointer`
            : unlocked
            ? 'text-slate-300 hover:text-white cursor-pointer'
            : 'text-slate-500 cursor-not-allowed'
        }`}
      >
        {unlocked ? (
          <Sparkles className="w-3 h-3" aria-hidden="true" />
        ) : (
          <Lock className="w-3 h-3" aria-hidden="true" />
        )}
        <span>{unlocked ? masterLabel : `${masterLabel} (${unlockPts})`}</span>
      </button>
    </div>
  );
}
