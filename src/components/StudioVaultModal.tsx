import { useState } from 'react';
import { Check, Coins, Lock, Sparkles, X } from 'lucide-react';
import { soundEngine } from '../utils/audio';
import {
  ProgressionState,
  purchaseAvatar,
  purchaseFrame,
  purchaseOrToggleExtra,
  saveProgression,
  STUDIO_AVATARS,
  STUDIO_EXTRAS,
  STUDIO_FRAMES,
  StudioAvatarId,
  StudioExtraId,
  StudioFrameId,
} from '../utils/progression';
import { StudioAvatar } from './StudioAvatar';

interface StudioVaultModalProps {
  open: boolean;
  progression: ProgressionState;
  onClose: () => void;
  onUpdateProgression: (next: ProgressionState) => void;
}

type VaultTab = 'avatars' | 'frames' | 'extras';

export function StudioVaultModal({
  open,
  progression,
  onClose,
  onUpdateProgression,
}: StudioVaultModalProps) {
  const [tab, setTab] = useState<VaultTab>('avatars');
  const [notice, setNotice] = useState<string | null>(null);

  if (!open) return null;

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((prev) => (prev === msg ? null : prev)), 2200);
  };

  const handleAvatarAction = (id: StudioAvatarId, name: string, alreadyUnlocked: boolean) => {
    const next = purchaseAvatar(progression, id);
    if (!next) {
      flashNotice('Earn more coins by completing module sessions.');
      return;
    }
    saveProgression(next);
    onUpdateProgression(next);
    soundEngine.play(alreadyUnlocked ? 'click' : 'pickup');
    flashNotice(alreadyUnlocked ? `Equipped ${name}` : `Unlocked & equipped ${name}!`);
  };

  const handleFrameAction = (id: StudioFrameId, name: string, alreadyUnlocked: boolean) => {
    const next = purchaseFrame(progression, id);
    if (!next) {
      flashNotice('Earn more coins by completing module sessions.');
      return;
    }
    saveProgression(next);
    onUpdateProgression(next);
    soundEngine.play(alreadyUnlocked ? 'click' : 'pickup');
    flashNotice(alreadyUnlocked ? `Equipped ${name}` : `Unlocked & equipped ${name}!`);
  };

  const handleExtraAction = (id: StudioExtraId, name: string, alreadyUnlocked: boolean) => {
    const next = purchaseOrToggleExtra(progression, id);
    if (!next) {
      flashNotice('Earn more coins by completing module sessions.');
      return;
    }
    saveProgression(next);
    onUpdateProgression(next);
    const nowOn = next.equippedExtraIds.includes(id);
    soundEngine.play(alreadyUnlocked ? 'click' : 'pickup');
    flashNotice(
      alreadyUnlocked
        ? nowOn
          ? `Equipped ${name}`
          : `Unequipped ${name}`
        : `Unlocked & equipped ${name}!`
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70"
      role="dialog"
      aria-modal="true"
      aria-label="Studio Vault & Avatar Shop"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[86vh] flex flex-col rounded-2xl bg-[#0F141F] border border-white/15 shadow-2xl text-slate-100 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-white/10 bg-[#0B0F18]">
          <div className="flex items-center gap-3">
            <StudioAvatar
              avatarId={progression.selectedAvatarId}
              frameId={progression.selectedFrameId}
              size="md"
            />
            <div>
              <h2 className="font-display text-lg font-bold tracking-tight text-white">
                Studio Vault
              </h2>
              <p className="text-xs text-slate-400">
                Spend coins earned in modules on avatars, rings &amp; in-module extras.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-400/40 text-amber-300 text-xs font-mono font-bold tabular-nums">
              <Coins className="w-4 h-4 text-amber-400" aria-hidden="true" />
              <span>{progression.coins.toLocaleString()}</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Studio Vault"
              className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-white/10">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-white/5 border border-white/10">
            {([
              { id: 'avatars', label: `Avatars (${progression.unlockedAvatarIds.length}/${STUDIO_AVATARS.length})` },
              { id: 'frames', label: `Frames (${progression.unlockedFrameIds.length}/${STUDIO_FRAMES.length})` },
              { id: 'extras', label: `Module Extras (${progression.unlockedExtraIds.length}/${STUDIO_EXTRAS.length})` },
            ] as const).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer ${
                  tab === t.id
                    ? 'bg-amber-400 text-[#0A0D13]'
                    : 'text-slate-300 hover:text-white hover:bg-white/10'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {notice && (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{notice}</span>
            </span>
          )}
        </div>

        {/* Grid Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'avatars' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {STUDIO_AVATARS.map((av) => {
                const unlocked = progression.unlockedAvatarIds.includes(av.id);
                const equipped = progression.selectedAvatarId === av.id;
                const canAfford = progression.coins >= av.coinCost;
                return (
                  <button
                    key={av.id}
                    type="button"
                    disabled={!unlocked && !canAfford}
                    onClick={() => handleAvatarAction(av.id, av.name, unlocked)}
                    className={`flex flex-col items-center text-center gap-2.5 p-3.5 rounded-xl border transition ${
                      equipped
                        ? 'bg-amber-400/12 border-amber-400/60 cursor-pointer'
                        : unlocked
                        ? 'bg-white/[0.03] border-white/10 hover:border-white/25 cursor-pointer'
                        : canAfford
                        ? 'bg-white/[0.02] border-white/10 hover:border-amber-400/50 cursor-pointer'
                        : 'bg-white/[0.01] border-white/5 opacity-55 cursor-not-allowed'
                    }`}
                  >
                    <StudioAvatar avatarId={av.id} frameId={progression.selectedFrameId} size="lg" />
                    <div className="min-w-0 w-full">
                      <div className="text-xs font-bold text-white truncate">{av.name}</div>
                      <div className="text-[10px] text-slate-400 truncate">{av.title}</div>
                    </div>
                    {equipped ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-300 uppercase tracking-wider">
                        <Check className="w-3 h-3" aria-hidden="true" /> Equipped
                      </span>
                    ) : unlocked ? (
                      <span className="text-[10px] font-semibold text-emerald-300 uppercase tracking-wider">
                        Equip
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] font-mono font-bold text-amber-300 tabular-nums">
                        {!canAfford && <Lock className="w-3 h-3 text-slate-400" aria-hidden="true" />}
                        <Coins className="w-3 h-3 text-amber-400" aria-hidden="true" />
                        {av.coinCost}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {tab === 'frames' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {STUDIO_FRAMES.map((fr) => {
                const unlocked = progression.unlockedFrameIds.includes(fr.id);
                const equipped = progression.selectedFrameId === fr.id;
                const canAfford = progression.coins >= fr.coinCost;
                return (
                  <button
                    key={fr.id}
                    type="button"
                    disabled={!unlocked && !canAfford}
                    onClick={() => handleFrameAction(fr.id, fr.name, unlocked)}
                    className={`flex items-center gap-3 p-3.5 rounded-xl border text-left transition ${
                      equipped
                        ? 'bg-amber-400/12 border-amber-400/60 cursor-pointer'
                        : unlocked
                        ? 'bg-white/[0.03] border-white/10 hover:border-white/25 cursor-pointer'
                        : canAfford
                        ? 'bg-white/[0.02] border-white/10 hover:border-amber-400/50 cursor-pointer'
                        : 'bg-white/[0.01] border-white/5 opacity-55 cursor-not-allowed'
                    }`}
                  >
                    <StudioAvatar avatarId={progression.selectedAvatarId} frameId={fr.id} size="md" />
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-bold text-white truncate">{fr.name}</div>
                      {equipped ? (
                        <span className="text-[10px] font-semibold text-amber-300 uppercase tracking-wider">
                          Equipped
                        </span>
                      ) : unlocked ? (
                        <span className="text-[10px] font-semibold text-emerald-300 uppercase tracking-wider">
                          Equip Ring
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-mono font-bold text-amber-300 tabular-nums">
                          {!canAfford && <Lock className="w-3 h-3 text-slate-400" aria-hidden="true" />}
                          <Coins className="w-3 h-3 text-amber-400" aria-hidden="true" />
                          {fr.coinCost}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {tab === 'extras' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {STUDIO_EXTRAS.map((ex) => {
                const unlocked = progression.unlockedExtraIds.includes(ex.id);
                const equipped = unlocked && progression.equippedExtraIds.includes(ex.id);
                const canAfford = progression.coins >= ex.coinCost;
                return (
                  <button
                    key={ex.id}
                    type="button"
                    disabled={!unlocked && !canAfford}
                    onClick={() => handleExtraAction(ex.id, ex.name, unlocked)}
                    className={`flex flex-col justify-between gap-2.5 p-4 rounded-xl border text-left transition ${
                      equipped
                        ? 'bg-amber-400/12 border-amber-400/60 cursor-pointer'
                        : unlocked
                        ? 'bg-white/[0.03] border-white/10 hover:border-white/25 cursor-pointer'
                        : canAfford
                        ? 'bg-white/[0.02] border-white/10 hover:border-amber-400/50 cursor-pointer'
                        : 'bg-white/[0.01] border-white/5 opacity-55 cursor-not-allowed'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: ex.accentHex }}
                          />
                          <span className="text-sm font-bold text-white truncate">{ex.name}</span>
                        </div>
                        <span className="px-2 py-0.5 rounded bg-white/8 text-[10px] font-mono uppercase text-slate-300 shrink-0">
                          {ex.category}
                        </span>
                      </div>
                      <div className="text-[11px] text-amber-300/85 font-medium mb-1">{ex.moduleLabel}</div>
                      <p className="text-xs text-slate-400 leading-relaxed">{ex.description}</p>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-white/10">
                      {equipped ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300">
                          <Check className="w-3.5 h-3.5" aria-hidden="true" /> Active in Modules
                        </span>
                      ) : unlocked ? (
                        <span className="text-[11px] font-semibold text-emerald-300">
                          Tap to Equip
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-mono font-bold text-amber-300 tabular-nums">
                          {!canAfford && <Lock className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />}
                          <Coins className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                          {ex.coinCost} coins
                        </span>
                      )}
                      {unlocked && (
                        <span className="text-[10px] text-slate-400 uppercase tracking-wider">Owned</span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
