import { useState } from 'react';
import { Award, Check, Coins, Flame, Gift, Lock, Sparkles, Trophy, X } from 'lucide-react';
import { soundEngine } from '../utils/audio';
import { ModuleRecords } from '../utils/metrics';
import {
  claimCollectionTrophy,
  claimDailyCheckInBonus,
  getClaimableCollectionCount,
  getCollectionTrophyProgress,
  getNextCheckInReward,
  getPlayStreakMultiplier,
  getStudioBannerById,
  getStudioMasterySummary,
  getStudioTitleById,
  ProgressionState,
  purchaseAvatar,
  purchaseBanner,
  purchaseFrame,
  purchaseOrToggleExtra,
  purchaseTitle,
  saveProgression,
  STUDIO_AVATARS,
  STUDIO_BANNERS,
  STUDIO_EXTRAS,
  STUDIO_FRAMES,
  STUDIO_TITLES,
  StudioAvatarId,
  StudioBannerId,
  StudioExtraId,
  StudioFrameId,
  StudioTitleId,
} from '../utils/progression';
import { StudioAvatar } from './StudioAvatar';

interface StudioVaultModalProps {
  open: boolean;
  progression: ProgressionState;
  records?: ModuleRecords;
  onClose: () => void;
  onUpdateProgression: (next: ProgressionState) => void;
}

type VaultTab = 'avatars' | 'frames' | 'identity' | 'extras' | 'trophies';

export function StudioVaultModal({
  open,
  progression,
  records,
  onClose,
  onUpdateProgression,
}: StudioVaultModalProps) {
  const [tab, setTab] = useState<VaultTab>('avatars');
  const [notice, setNotice] = useState<string | null>(null);

  if (!open) return null;

  const activeBanner = getStudioBannerById(progression.selectedBannerId);
  const activeTitle = getStudioTitleById(progression.selectedTitleId);
  const checkIn = getNextCheckInReward(progression);
  const streakMult = getPlayStreakMultiplier(progression.checkInStreak);
  const trophyProgress = getCollectionTrophyProgress(progression);
  const claimableTrophies = getClaimableCollectionCount(progression);
  const mastery = records ? getStudioMasterySummary(records) : null;

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((prev) => (prev === msg ? null : prev)), 2400);
  };

  const applyNext = (next: ProgressionState, msg: string, isUnlock: boolean, extraCueId?: string) => {
    saveProgression(next);
    onUpdateProgression(next);
    if (extraCueId) {
      soundEngine.playExtraCue(extraCueId);
    } else {
      soundEngine.play(isUnlock ? 'pickup' : 'click');
    }
    flashNotice(msg);
  };

  const handleClaimCheckIn = () => {
    const res = claimDailyCheckInBonus(progression);
    if (!res.claimed) return;
    applyNext(
      res.nextState,
      `Day ${res.streak} check-in: +${res.coinsAwarded} coins!`,
      true
    );
  };

  const handleClaimTrophy = (id: string, title: string) => {
    const res = claimCollectionTrophy(progression, id);
    if (!res.claimed) return;
    applyNext(res.nextState, `${title}: +${res.coinsAwarded} coins!`, true);
  };

  const handleAvatarAction = (id: StudioAvatarId, name: string, alreadyUnlocked: boolean) => {
    const next = purchaseAvatar(progression, id);
    if (!next) {
      flashNotice('Earn more coins by completing module sessions.');
      return;
    }
    applyNext(
      next,
      alreadyUnlocked ? `Equipped ${name}` : `Unlocked & equipped ${name}!`,
      !alreadyUnlocked
    );
  };

  const handleFrameAction = (id: StudioFrameId, name: string, alreadyUnlocked: boolean) => {
    const next = purchaseFrame(progression, id);
    if (!next) {
      flashNotice('Earn more coins by completing module sessions.');
      return;
    }
    applyNext(
      next,
      alreadyUnlocked ? `Equipped ${name}` : `Unlocked & equipped ${name}!`,
      !alreadyUnlocked
    );
  };

  const handleBannerAction = (id: StudioBannerId, name: string, alreadyUnlocked: boolean) => {
    const next = purchaseBanner(progression, id);
    if (!next) {
      flashNotice('Earn more coins by completing module sessions.');
      return;
    }
    applyNext(
      next,
      alreadyUnlocked ? `Equipped ${name}` : `Unlocked & equipped ${name}!`,
      !alreadyUnlocked
    );
  };

  const handleTitleAction = (id: StudioTitleId, label: string, alreadyUnlocked: boolean) => {
    const next = purchaseTitle(progression, id);
    if (!next) {
      flashNotice('Earn more coins by completing module sessions.');
      return;
    }
    applyNext(
      next,
      alreadyUnlocked ? `Equipped "${label}"` : `Unlocked "${label}"!`,
      !alreadyUnlocked
    );
  };

  const handleExtraAction = (id: StudioExtraId, name: string, alreadyUnlocked: boolean) => {
    const next = purchaseOrToggleExtra(progression, id);
    if (!next) {
      flashNotice('Earn more coins by completing module sessions.');
      return;
    }
    const nowOn = next.equippedExtraIds.includes(id);
    applyNext(
      next,
      alreadyUnlocked
        ? nowOn
          ? `Equipped ${name}`
          : `Unequipped ${name}`
        : `Unlocked & equipped ${name}!`,
      !alreadyUnlocked,
      nowOn ? id : undefined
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
        className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl bg-[#0F141F] border border-white/15 shadow-2xl text-slate-100 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Live Profile Banner Header */}
        <div
          className="relative flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-white/10"
          style={{ backgroundImage: activeBanner.gradientCss }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <StudioAvatar
              avatarId={progression.selectedAvatarId}
              frameId={progression.selectedFrameId}
              size="md"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-lg font-bold tracking-tight text-white">
                  Studio Vault
                </h2>
                <span
                  className="text-[11px] font-semibold px-2 py-0.5 rounded bg-black/35 border border-white/15"
                  style={{ color: activeTitle.toneHex }}
                >
                  {activeTitle.label}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-slate-200/85 mt-0.5">
                <span className="inline-flex items-center gap-1 font-mono">
                  <Flame className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                  {progression.checkInStreak > 0 ? `Day ${progression.checkInStreak}` : 'New Streak'} ·{' '}
                  {streakMult.toFixed(2).replace(/\.?0+$/, '')}× Coins
                </span>
                <span className="text-white/30">·</span>
                <span className="truncate">{activeBanner.name}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!checkIn.alreadyClaimed && (
              <button
                type="button"
                data-testid="vault-checkin-btn"
                onClick={handleClaimCheckIn}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#04140e] text-xs font-bold cursor-pointer transition-colors"
              >
                <Gift className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Claim +{checkIn.coinsReward}</span>
              </button>
            )}
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/45 border border-amber-400/45 text-amber-300 text-xs font-mono font-bold tabular-nums">
              <Coins className="w-4 h-4 text-amber-400" aria-hidden="true" />
              <span>{progression.coins.toLocaleString()}</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Studio Vault"
              className="p-2 rounded-lg text-slate-200/80 hover:text-white hover:bg-black/30 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-white/10 bg-[#0B0F18]">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-white/5 border border-white/10">
            {([
              { id: 'avatars', label: `Avatars (${progression.unlockedAvatarIds.length}/${STUDIO_AVATARS.length})`, badge: 0 },
              { id: 'frames', label: `Frames (${progression.unlockedFrameIds.length}/${STUDIO_FRAMES.length})`, badge: 0 },
              {
                id: 'identity',
                label: `Banners & Titles (${progression.unlockedBannerIds.length + progression.unlockedTitleIds.length}/${STUDIO_BANNERS.length + STUDIO_TITLES.length})`,
                badge: 0,
              },
              { id: 'extras', label: `Module Extras (${progression.unlockedExtraIds.length}/${STUDIO_EXTRAS.length})`, badge: 0 },
              { id: 'trophies', label: `Trophies (${trophyProgress.filter((x) => x.unlocked).length}/${trophyProgress.length})`, badge: claimableTrophies },
            ] as const).map((t) => (
              <button
                key={t.id}
                type="button"
                data-testid={`vault-tab-${t.id}`}
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                  tab === t.id
                    ? 'bg-amber-400 text-[#0A0D13]'
                    : 'text-slate-300 hover:text-white hover:bg-white/10'
                }`}
              >
                <span>{t.label}</span>
                {t.badge > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-emerald-400 text-[#04140e] text-[10px] font-mono font-bold tabular-nums">
                    {t.badge}
                  </span>
                )}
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

          {tab === 'identity' && (
            <div className="space-y-6">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                  Profile Card Banners
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {STUDIO_BANNERS.map((bn) => {
                    const unlocked = progression.unlockedBannerIds.includes(bn.id);
                    const equipped = progression.selectedBannerId === bn.id;
                    const canAfford = progression.coins >= bn.coinCost;
                    return (
                      <button
                        key={bn.id}
                        type="button"
                        disabled={!unlocked && !canAfford}
                        onClick={() => handleBannerAction(bn.id, bn.name, unlocked)}
                        className={`flex flex-col justify-between gap-3 p-3.5 rounded-xl border text-left transition overflow-hidden ${
                          equipped
                            ? 'border-amber-400/75 ring-1 ring-amber-400/40 cursor-pointer'
                            : unlocked
                            ? 'border-white/15 hover:border-white/35 cursor-pointer'
                            : canAfford
                            ? 'border-white/10 hover:border-amber-400/50 cursor-pointer'
                            : 'border-white/5 opacity-55 cursor-not-allowed'
                        }`}
                        style={{ backgroundImage: bn.gradientCss }}
                      >
                        <div>
                          <div className="text-sm font-bold text-white">{bn.name}</div>
                          <div className="text-[11px] text-slate-300/80">{bn.subtitle}</div>
                        </div>
                        <div className="flex items-center justify-between text-[11px] font-semibold">
                          {equipped ? (
                            <span className="inline-flex items-center gap-1 text-amber-300">
                              <Check className="w-3 h-3" aria-hidden="true" /> Equipped
                            </span>
                          ) : unlocked ? (
                            <span className="text-emerald-300">Equip Banner</span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-mono font-bold text-amber-300 tabular-nums">
                              {!canAfford && <Lock className="w-3 h-3 text-slate-300" aria-hidden="true" />}
                              <Coins className="w-3 h-3 text-amber-400" aria-hidden="true" />
                              {bn.coinCost}
                            </span>
                          )}
                          <span
                            className="w-2.5 h-2.5 rounded-full"
                            style={{ backgroundColor: bn.accentHex }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                  Profile Titles
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {STUDIO_TITLES.map((tl) => {
                    const unlocked = progression.unlockedTitleIds.includes(tl.id);
                    const equipped = progression.selectedTitleId === tl.id;
                    const canAfford = progression.coins >= tl.coinCost;
                    return (
                      <button
                        key={tl.id}
                        type="button"
                        disabled={!unlocked && !canAfford}
                        onClick={() => handleTitleAction(tl.id, tl.label, unlocked)}
                        className={`flex flex-col items-start gap-1.5 p-3 rounded-xl border text-left transition ${
                          equipped
                            ? 'bg-amber-400/12 border-amber-400/60 cursor-pointer'
                            : unlocked
                            ? 'bg-white/[0.03] border-white/10 hover:border-white/25 cursor-pointer'
                            : canAfford
                            ? 'bg-white/[0.02] border-white/10 hover:border-amber-400/50 cursor-pointer'
                            : 'bg-white/[0.01] border-white/5 opacity-55 cursor-not-allowed'
                        }`}
                      >
                        <span className="text-xs font-bold truncate w-full" style={{ color: tl.toneHex }}>
                          {tl.label}
                        </span>
                        {equipped ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-300 uppercase tracking-wider">
                            <Check className="w-3 h-3" aria-hidden="true" /> Active
                          </span>
                        ) : unlocked ? (
                          <span className="text-[10px] font-semibold text-emerald-300 uppercase tracking-wider">
                            Equip
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-mono font-bold text-amber-300 tabular-nums">
                            {!canAfford && <Lock className="w-3 h-3 text-slate-400" aria-hidden="true" />}
                            <Coins className="w-3 h-3 text-amber-400" aria-hidden="true" />
                            {tl.coinCost}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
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

          {tab === 'trophies' && (
            <div className="space-y-6">
              {mastery && (
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <div className="flex items-center gap-2">
                      <Trophy className="w-4 h-4 text-amber-400" aria-hidden="true" />
                      <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                        Suite Mastery ({mastery.total} Modules)
                      </h3>
                    </div>
                    <span className="font-mono text-xs font-bold text-amber-300 tabular-nums">
                      {mastery.masteredPct}% Weighted Progress
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden mb-3">
                    <div
                      className="h-full bg-gradient-to-r from-amber-500 via-yellow-400 to-emerald-400 transition-all"
                      style={{ width: `${Math.min(100, Math.max(2, mastery.masteredPct))}%` }}
                    />
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
                    {[
                      { label: 'Apex', value: mastery.apex, color: '#FACC15' },
                      { label: 'Gold', value: mastery.gold, color: '#F59E0B' },
                      { label: 'Silver', value: mastery.silver, color: '#CBD5E1' },
                      { label: 'Bronze', value: mastery.bronze, color: '#D97706' },
                      { label: 'Unranked', value: mastery.unplayed, color: '#64748B' },
                    ].map((tier) => (
                      <div
                        key={tier.label}
                        className="rounded-lg bg-black/25 border border-white/10 py-2 px-2"
                      >
                        <div
                          className="font-mono text-lg font-bold tabular-nums"
                          style={{ color: tier.color }}
                        >
                          {tier.value}
                        </div>
                        <div className="text-[10px] uppercase tracking-wider text-slate-400">
                          {tier.label}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3 flex items-center gap-1.5">
                  <Award className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                  <span>Collection Coin-Bonus Trophies</span>
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {trophyProgress.map((tr) => {
                    const pct = Math.min(100, Math.round((tr.current / tr.target) * 100));
                    return (
                      <div
                        key={tr.id}
                        className={`rounded-xl border p-4 flex flex-col justify-between gap-3 ${
                          tr.claimed
                            ? 'bg-emerald-500/[0.06] border-emerald-400/35'
                            : tr.unlocked
                            ? 'bg-amber-400/[0.08] border-amber-400/50'
                            : 'bg-white/[0.02] border-white/10'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="text-sm font-bold text-white flex items-center gap-2">
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: tr.accentHex }}
                              />
                              {tr.title}
                            </span>
                            <span className="font-mono text-[11px] font-bold text-amber-300 tabular-nums inline-flex items-center gap-1">
                              <Coins className="w-3 h-3 text-amber-400" aria-hidden="true" />+{tr.coinsReward}
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 leading-relaxed">{tr.description}</p>
                        </div>

                        <div>
                          <div className="flex items-center justify-between text-[11px] font-mono text-slate-300 mb-1.5 tabular-nums">
                            <span>
                              {tr.current}/{tr.target} collected
                            </span>
                            <span>{pct}%</span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{ width: `${pct}%`, backgroundColor: tr.accentHex }}
                            />
                          </div>
                        </div>

                        <div className="pt-2 border-t border-white/10 flex items-center justify-between">
                          {tr.claimed ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300">
                              <Check className="w-3.5 h-3.5" aria-hidden="true" /> Bonus Claimed
                            </span>
                          ) : tr.unlocked ? (
                            <button
                              type="button"
                              data-testid={`claim-trophy-${tr.id}`}
                              onClick={() => handleClaimTrophy(tr.id, tr.title)}
                              className="px-3 py-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-[#04140e] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <Gift className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Claim +{tr.coinsReward} Coins</span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-slate-400 inline-flex items-center gap-1">
                              <Lock className="w-3 h-3" aria-hidden="true" /> In Progress
                            </span>
                          )}
                          <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500">
                            {tr.category === 'extras' ? 'Extras' : 'Wardrobe'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-3">
                  Vault Collection Progress
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  {[
                    { label: 'Avatars', cur: progression.unlockedAvatarIds.length, max: STUDIO_AVATARS.length },
                    { label: 'Frames', cur: progression.unlockedFrameIds.length, max: STUDIO_FRAMES.length },
                    { label: 'Banners', cur: progression.unlockedBannerIds.length, max: STUDIO_BANNERS.length },
                    { label: 'Titles', cur: progression.unlockedTitleIds.length, max: STUDIO_TITLES.length },
                    { label: 'Extras', cur: progression.unlockedExtraIds.length, max: STUDIO_EXTRAS.length },
                  ].map((col) => (
                    <div
                      key={col.label}
                      className="rounded-lg bg-white/[0.03] border border-white/10 p-2.5 text-center"
                    >
                      <div className="font-mono text-sm font-bold text-white tabular-nums">
                        {col.cur}/{col.max}
                      </div>
                      <div className="text-[10px] uppercase tracking-wider text-slate-400 mt-0.5">
                        {col.label}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
