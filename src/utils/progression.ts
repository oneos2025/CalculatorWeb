import { ModuleId, ModuleRecords } from './metrics';

export type StudioThemeId =
  | 'classic-amber'
  | 'cyber-cyan'
  | 'emerald-grid'
  | 'crimson-apex'
  | 'royal-violet'
  | 'obsidian-gold'
  | 'alpine-brass'
  | 'copper-parlor';

export interface CabinetFinish {
  label: string;
  woodBaseHex: string;
  woodStreakHex: string;
  metalHex: number;
  glowHex: number;
  trimTintHex: number;
}

export interface StudioThemeMeta {
  id: StudioThemeId;
  name: string;
  unlockPoints: number;
  accentHex: string;
  hoverHex: string;
  contrastHex: string;
  lightTextHex: string;
  previewDescription: string;
  cabinetFinish: CabinetFinish;
}

export const STUDIO_THEMES: StudioThemeMeta[] = [
  {
    id: 'classic-amber',
    name: 'Amber Foundry',
    unlockPoints: 0,
    accentHex: '#F59E0B',
    hoverHex: '#FBBF24',
    contrastHex: '#0A0D13',
    lightTextHex: '#B45309',
    previewDescription: 'Warm brass instrumentation finish',
    cabinetFinish: {
      label: 'Walnut & Brass',
      woodBaseHex: '#683b1f',
      woodStreakHex: '#361c0d',
      metalHex: 0xe6bc6c,
      glowHex: 0xf59e0b,
      trimTintHex: 0xd8b498,
    },
  },
  {
    id: 'cyber-cyan',
    name: 'Electric Cyan',
    unlockPoints: 150,
    accentHex: '#06B6D4',
    hoverHex: '#22D3EE',
    contrastHex: '#04121A',
    lightTextHex: '#0E7490',
    previewDescription: 'Crisp orbital readout highlights',
    cabinetFinish: {
      label: 'Obsidian Ash & Titanium',
      woodBaseHex: '#28313e',
      woodStreakHex: '#151b24',
      metalHex: 0x94a3b8,
      glowHex: 0x22d3ee,
      trimTintHex: 0x9fb0c7,
    },
  },
  {
    id: 'emerald-grid',
    name: 'Emerald Circuit',
    unlockPoints: 350,
    accentHex: '#10B981',
    hoverHex: '#34D399',
    contrastHex: '#041711',
    lightTextHex: '#047857',
    previewDescription: 'Tactical console accent trim',
    cabinetFinish: {
      label: 'Smoked Cedar & Bronze',
      woodBaseHex: '#243a31',
      woodStreakHex: '#121f1a',
      metalHex: 0xc29a5b,
      glowHex: 0x34d399,
      trimTintHex: 0x8fb5a4,
    },
  },
  {
    id: 'crimson-apex',
    name: 'Crimson Apex',
    unlockPoints: 650,
    accentHex: '#F43F5E',
    hoverHex: '#FB7185',
    contrastHex: '#FFFFFF',
    lightTextHex: '#BE123C',
    previewDescription: 'High-contrast precision trim',
    cabinetFinish: {
      label: 'Rosewood & Copper',
      woodBaseHex: '#5b2226',
      woodStreakHex: '#2d0f12',
      metalHex: 0xd98a6c,
      glowHex: 0xfb7185,
      trimTintHex: 0xd6a0a4,
    },
  },
  {
    id: 'royal-violet',
    name: 'Cobalt Indigo',
    unlockPoints: 1000,
    accentHex: '#6366F1',
    hoverHex: '#818CF8',
    contrastHex: '#FFFFFF',
    lightTextHex: '#4338CA',
    previewDescription: 'Anodized studio lacquer finish',
    cabinetFinish: {
      label: 'Ebonized Oak & Platinum',
      woodBaseHex: '#25263e',
      woodStreakHex: '#131424',
      metalHex: 0xcbd5e1,
      glowHex: 0x818cf8,
      trimTintHex: 0xaab0d6,
    },
  },
  {
    id: 'obsidian-gold',
    name: 'Obsidian Gilded',
    unlockPoints: 1400,
    accentHex: '#EAB308',
    hoverHex: '#FACC15',
    contrastHex: '#0A0D13',
    lightTextHex: '#A16207',
    previewDescription: 'Deep ebony cabinet with gold leaf trim',
    cabinetFinish: {
      label: 'Ebony & 24k Gold',
      woodBaseHex: '#1e1c1a',
      woodStreakHex: '#0d0c0b',
      metalHex: 0xf5cb5c,
      glowHex: 0xfacc15,
      trimTintHex: 0xc8c0b4,
    },
  },
  {
    id: 'alpine-brass',
    name: 'Glacier Brass',
    unlockPoints: 1850,
    accentHex: '#38BDF8',
    hoverHex: '#7DD3FC',
    contrastHex: '#04121A',
    lightTextHex: '#0369A1',
    previewDescription: 'Nordic pale ash with champagne brass',
    cabinetFinish: {
      label: 'Nordic Ash & Champagne',
      woodBaseHex: '#7c6d5c',
      woodStreakHex: '#4b4135',
      metalHex: 0xe6d2a2,
      glowHex: 0x7dd3fc,
      trimTintHex: 0xe0d6c8,
    },
  },
  {
    id: 'copper-parlor',
    name: 'Copper Parlor',
    unlockPoints: 2400,
    accentHex: '#EA580C',
    hoverHex: '#FB923C',
    contrastHex: '#FFFFFF',
    lightTextHex: '#C2410C',
    previewDescription: 'Heirloom cherrywood and burnished copper',
    cabinetFinish: {
      label: 'Cherrywood & Copper',
      woodBaseHex: '#6b301b',
      woodStreakHex: '#381509',
      metalHex: 0xd98456,
      glowHex: 0xfb923c,
      trimTintHex: 0xdfb19b,
    },
  },
];

export interface DailyTaskTemplate {
  id: string;
  slot: 0 | 1 | 2;
  moduleId: ModuleId;
  moduleTitle: string;
  title: string;
  description: string;
  targetValue?: number;
  requireClear?: boolean;
  xpReward: number;
}

export interface DailyTaskStatus extends DailyTaskTemplate {
  completed: boolean;
}

export interface MilestoneDef {
  id: string;
  title: string;
  description: string;
  xpReward: number;
}

export type StudioModifierId =
  | 'standard'
  | 'overdrive'
  | 'precision'
  | 'high-stakes'
  | 'apex-protocol';

export interface StudioModifierMeta {
  id: StudioModifierId;
  name: string;
  unlockPoints: number;
  scoreMultiplier: number;
  xpMultiplier: number;
  tempoMultiplier: number;
  shortDesc: string;
  badgeLabel: string;
}

export const STUDIO_MODIFIERS: StudioModifierMeta[] = [
  {
    id: 'standard',
    name: 'Standard Spec',
    unlockPoints: 0,
    scoreMultiplier: 1.0,
    xpMultiplier: 1.0,
    tempoMultiplier: 1.0,
    shortDesc: '1.0× tempo · baseline index scaling',
    badgeLabel: '1.0×',
  },
  {
    id: 'overdrive',
    name: 'Overdrive',
    unlockPoints: 200,
    scoreMultiplier: 1.2,
    xpMultiplier: 1.25,
    tempoMultiplier: 1.1,
    shortDesc: '+10% tempo · +20% index · +25% pts',
    badgeLabel: '1.2×',
  },
  {
    id: 'precision',
    name: 'Precision Tier',
    unlockPoints: 450,
    scoreMultiplier: 1.35,
    xpMultiplier: 1.35,
    tempoMultiplier: 1.18,
    shortDesc: '+18% tempo · +35% index & pts',
    badgeLabel: '1.35×',
  },
  {
    id: 'high-stakes',
    name: 'High Stakes',
    unlockPoints: 800,
    scoreMultiplier: 1.5,
    xpMultiplier: 1.5,
    tempoMultiplier: 1.26,
    shortDesc: '+26% tempo · +50% index & pts',
    badgeLabel: '1.5×',
  },
  {
    id: 'apex-protocol',
    name: 'Apex Protocol',
    unlockPoints: 1300,
    scoreMultiplier: 1.75,
    xpMultiplier: 1.75,
    tempoMultiplier: 1.35,
    shortDesc: '+35% tempo · +75% index & pts',
    badgeLabel: '1.75×',
  },
];

export type StudioAvatarId =
  | 'amber-pilot'
  | 'cobalt-navigator'
  | 'crimson-racer'
  | 'emerald-archer'
  | 'obsidian-knight'
  | 'cyan-orbiter'
  | 'solar-architect'
  | 'glacier-carver'
  | 'violet-oracle'
  | 'brass-sentinel'
  | 'rose-vanguard'
  | 'gilded-crown';

export interface StudioAvatarMeta {
  id: StudioAvatarId;
  name: string;
  title: string;
  coinCost: number;
  bgHex: string;
  accentHex: string;
  glyph:
    | 'compass'
    | 'navigation'
    | 'flame'
    | 'crosshair'
    | 'crown'
    | 'orbit'
    | 'sun'
    | 'mountain'
    | 'sparkles'
    | 'shield'
    | 'zap'
    | 'award';
}

export const STUDIO_AVATARS: StudioAvatarMeta[] = [
  { id: 'amber-pilot', name: 'Brass Pilot', title: 'Foundry Starter', coinCost: 0, bgHex: '#3b2511', accentHex: '#f59e0b', glyph: 'compass' },
  { id: 'cobalt-navigator', name: 'Cobalt Scout', title: 'Studio Starter', coinCost: 0, bgHex: '#132642', accentHex: '#38bdf8', glyph: 'navigation' },
  { id: 'crimson-racer', name: 'Apex Driver', title: 'Circuit Racer', coinCost: 120, bgHex: '#3c141d', accentHex: '#fb7185', glyph: 'flame' },
  { id: 'emerald-archer', name: 'Dusk Marksman', title: 'Range Specialist', coinCost: 140, bgHex: '#0f2f24', accentHex: '#34d399', glyph: 'crosshair' },
  { id: 'obsidian-knight', name: 'Board Master', title: 'Grand Tactician', coinCost: 160, bgHex: '#1c1d24', accentHex: '#e2e8f0', glyph: 'shield' },
  { id: 'cyan-orbiter', name: 'Orbital Ace', title: 'Deep Space', coinCost: 180, bgHex: '#0c2b36', accentHex: '#22d3ee', glyph: 'orbit' },
  { id: 'solar-architect', name: 'Solar Engineer', title: 'Dynamo Works', coinCost: 220, bgHex: '#3d2a0d', accentHex: '#facc15', glyph: 'sun' },
  { id: 'glacier-carver', name: 'Alpine Carver', title: 'Peak Descent', coinCost: 240, bgHex: '#162b3d', accentHex: '#7dd3fc', glyph: 'mountain' },
  { id: 'violet-oracle', name: 'Signal Oracle', title: 'Aether Array', coinCost: 280, bgHex: '#271742', accentHex: '#a78bfa', glyph: 'sparkles' },
  { id: 'brass-sentinel', name: 'Citadel Warden', title: 'Armor Guard', coinCost: 320, bgHex: '#2b2416', accentHex: '#eab308', glyph: 'zap' },
  { id: 'rose-vanguard', name: 'Mech Vanguard', title: 'Heavy Division', coinCost: 380, bgHex: '#3a162a', accentHex: '#f472b6', glyph: 'award' },
  { id: 'gilded-crown', name: 'Pavilion Sovereign', title: 'Collector Icon', coinCost: 500, bgHex: '#2a1f0b', accentHex: '#fde047', glyph: 'crown' },
];

export type StudioFrameId =
  | 'standard'
  | 'brass-ring'
  | 'cyan-pulse'
  | 'emerald-laurel'
  | 'gilded-halo';

export interface StudioFrameMeta {
  id: StudioFrameId;
  name: string;
  coinCost: number;
  ringHex: string;
  glowHex: string;
}

export const STUDIO_FRAMES: StudioFrameMeta[] = [
  { id: 'standard', name: 'Standard Ring', coinCost: 0, ringHex: '#475569', glowHex: 'transparent' },
  { id: 'brass-ring', name: 'Brushed Brass', coinCost: 80, ringHex: '#d97706', glowHex: 'rgba(245, 158, 11, 0.35)' },
  { id: 'cyan-pulse', name: 'Electric Cyan', coinCost: 140, ringHex: '#06b6d4', glowHex: 'rgba(34, 211, 238, 0.4)' },
  { id: 'emerald-laurel', name: 'Emerald Laurel', coinCost: 200, ringHex: '#10b981', glowHex: 'rgba(52, 211, 153, 0.4)' },
  { id: 'gilded-halo', name: 'Sovereign Gold', coinCost: 350, ringHex: '#facc15', glowHex: 'rgba(250, 204, 21, 0.5)' },
];

export type StudioBannerId =
  | 'obsidian-wave'
  | 'amber-horizon'
  | 'aurora-borealis'
  | 'crimson-atelier'
  | 'emerald-vault'
  | 'sovereign-noir';

export interface StudioBannerMeta {
  id: StudioBannerId;
  name: string;
  subtitle: string;
  coinCost: number;
  gradientCss: string;
  accentHex: string;
}

export const STUDIO_BANNERS: StudioBannerMeta[] = [
  {
    id: 'obsidian-wave',
    name: 'Obsidian Wave',
    subtitle: 'Starter Slate',
    coinCost: 0,
    gradientCss: 'linear-gradient(135deg, #111827 0%, #1e293b 55%, #0f172a 100%)',
    accentHex: '#94a3b8',
  },
  {
    id: 'amber-horizon',
    name: 'Amber Horizon',
    subtitle: 'Foundry Dusk',
    coinCost: 110,
    gradientCss: 'linear-gradient(135deg, #271507 0%, #6b3410 52%, #1a120b 100%)',
    accentHex: '#f59e0b',
  },
  {
    id: 'aurora-borealis',
    name: 'Aurora Borealis',
    subtitle: 'Polar Cyan',
    coinCost: 160,
    gradientCss: 'linear-gradient(135deg, #071f2e 0%, #0e7490 48%, #312e81 100%)',
    accentHex: '#22d3ee',
  },
  {
    id: 'crimson-atelier',
    name: 'Crimson Atelier',
    subtitle: 'VIP Velvet',
    coinCost: 210,
    gradientCss: 'linear-gradient(135deg, #2b0a16 0%, #7f1d32 52%, #170910 100%)',
    accentHex: '#fb7185',
  },
  {
    id: 'emerald-vault',
    name: 'Emerald Vault',
    subtitle: 'Jade Circuit',
    coinCost: 260,
    gradientCss: 'linear-gradient(135deg, #062119 0%, #047857 52%, #0a1b16 100%)',
    accentHex: '#34d399',
  },
  {
    id: 'sovereign-noir',
    name: 'Sovereign Noir',
    subtitle: 'Gilded Edition',
    coinCost: 340,
    gradientCss: 'linear-gradient(135deg, #18140d 0%, #5c4314 48%, #0d0b08 100%)',
    accentHex: '#facc15',
  },
];

export type StudioTitleId =
  | 'studio-fellow'
  | 'foundry-explorer'
  | 'circuit-ace'
  | 'range-captain'
  | 'grand-tactician'
  | 'prism-drifter'
  | 'crystal-architect'
  | 'pavilion-icon';

export interface StudioTitleMeta {
  id: StudioTitleId;
  label: string;
  coinCost: number;
  toneHex: string;
}

export const STUDIO_TITLES: StudioTitleMeta[] = [
  { id: 'studio-fellow', label: 'Studio Member', coinCost: 0, toneHex: '#cbd5e1' },
  { id: 'foundry-explorer', label: 'Foundry Explorer', coinCost: 0, toneHex: '#7dd3fc' },
  { id: 'circuit-ace', label: 'Circuit Ace', coinCost: 90, toneHex: '#fb7185' },
  { id: 'range-captain', label: 'Range Captain', coinCost: 120, toneHex: '#34d399' },
  { id: 'grand-tactician', label: 'Grand Tactician', coinCost: 150, toneHex: '#e2e8f0' },
  { id: 'prism-drifter', label: 'Prism Drifter', coinCost: 180, toneHex: '#22d3ee' },
  { id: 'crystal-architect', label: 'Crystal Architect', coinCost: 220, toneHex: '#a78bfa' },
  { id: 'pavilion-icon', label: 'Pavilion Sovereign', coinCost: 300, toneHex: '#facc15' },
];

export type StudioExtraId =
  | 'trail-aurora'
  | 'trail-solar'
  | 'felt-royal-blue'
  | 'arrow-gilded'
  | 'car-obsidian'
  | 'ball-meteor'
  | 'drift-prism-ice'
  | 'chess-marble-obsidian'
  | 'hexa-aurora-crystal'
  | 'sub-bathysphere-gold';

export interface StudioExtraMeta {
  id: StudioExtraId;
  name: string;
  moduleLabel: string;
  category: 'FX' | 'Gear' | 'Table';
  coinCost: number;
  description: string;
  accentHex: string;
}

export const STUDIO_EXTRAS: StudioExtraMeta[] = [
  {
    id: 'trail-aurora',
    name: 'Aurora Ribbon',
    moduleLabel: 'Apex · Dusk · Drift',
    category: 'FX',
    coinCost: 150,
    description: 'Prismatic cyan-violet trim, shimmer cue & energy aura across active 3D modules.',
    accentHex: '#22d3ee',
  },
  {
    id: 'trail-solar',
    name: 'Solar Flare',
    moduleLabel: 'Apex · Dusk · Drift',
    category: 'FX',
    coinCost: 220,
    description: 'Molten amber-gold flare highlights & warm harmonic cues for high-tempo runs.',
    accentHex: '#fb923c',
  },
  {
    id: 'felt-royal-blue',
    name: 'Sapphire Baize',
    moduleLabel: 'Billiards Club 3D',
    category: 'Table',
    coinCost: 200,
    description: 'Tournament-grade royal sapphire felt unlocked inside Billiards Club.',
    accentHex: '#3b82f6',
  },
  {
    id: 'arrow-gilded',
    name: 'Phoenix Arrows',
    moduleLabel: 'Dusk Archery 3D',
    category: 'Gear',
    coinCost: 240,
    description: 'Gilded gold arrow fletching, cream cresting & resonant bowstring release cue.',
    accentHex: '#facc15',
  },
  {
    id: 'car-obsidian',
    name: 'Stealth Carbon',
    moduleLabel: 'Apex Circuit',
    category: 'Gear',
    coinCost: 260,
    description: 'Matte carbon chassis with champagne-gold wing livery & turbine boost cue.',
    accentHex: '#94a3b8',
  },
  {
    id: 'ball-meteor',
    name: 'Meteor Core',
    moduleLabel: 'Bowling Alley 3D',
    category: 'Gear',
    coinCost: 220,
    description: 'Emissive molten-amber bowling ball that lights up the maple lane.',
    accentHex: '#f59e0b',
  },
  {
    id: 'drift-prism-ice',
    name: 'Prism Ice',
    moduleLabel: 'Drift Rink 3D',
    category: 'FX',
    coinCost: 230,
    description: 'Iridescent cyan-violet puck trail, rink rim glow & crystalline impact chime.',
    accentHex: '#38bdf8',
  },
  {
    id: 'chess-marble-obsidian',
    name: 'Marble & Obsidian',
    moduleLabel: 'Grand Board 3D',
    category: 'Table',
    coinCost: 250,
    description: 'Sculpted pearl-marble light pieces & volcanic obsidian dark pieces with gold sheen.',
    accentHex: '#e2e8f0',
  },
  {
    id: 'hexa-aurora-crystal',
    name: 'Aurora Crystal',
    moduleLabel: 'HexaStack 3D',
    category: 'FX',
    coinCost: 220,
    description: 'Translucent crystalline stack blocks with cool iridescent glass finish.',
    accentHex: '#5eead4',
  },
  {
    id: 'sub-bathysphere-gold',
    name: 'Gilded Bathysphere',
    moduleLabel: 'Abyssal Trench 3D',
    category: 'Gear',
    coinCost: 240,
    description: 'Brushed brass-gold pressure hull, sapphire viewport & golden sonar chime.',
    accentHex: '#facc15',
  },
];

export const DAILY_CHECKIN_REWARDS = [50, 75, 100, 125, 150, 175, 200] as const;
export const DAILY_BUNDLE_BONUS_COINS = 150;
export const GLACIER_NIGHT_POWDER_UNLOCK_PTS = 750;

export interface CollectionTrophyDef {
  id: string;
  title: string;
  description: string;
  category: 'extras' | 'wardrobe';
  target: number;
  coinsReward: number;
  accentHex: string;
}

export const COLLECTION_TROPHIES: CollectionTrophyDef[] = [
  {
    id: 'extras-1',
    title: 'First Custom',
    description: 'Unlock 1 live Module Extra from the Studio Vault.',
    category: 'extras',
    target: 1,
    coinsReward: 60,
    accentHex: '#38BDF8',
  },
  {
    id: 'extras-3',
    title: 'Studio Curator',
    description: 'Unlock 3 live Module Extras across the suite.',
    category: 'extras',
    target: 3,
    coinsReward: 120,
    accentHex: '#A78BFA',
  },
  {
    id: 'extras-6',
    title: 'Gallery Patron',
    description: 'Unlock 6 live Module Extras for 3D upgrades.',
    category: 'extras',
    target: 6,
    coinsReward: 200,
    accentHex: '#F59E0B',
  },
  {
    id: 'extras-all',
    title: 'Complete Atelier',
    description: 'Unlock all 10 live Module Extras in the Vault.',
    category: 'extras',
    target: STUDIO_EXTRAS.length,
    coinsReward: 350,
    accentHex: '#FACC15',
  },
  {
    id: 'wardrobe-8',
    title: 'Signature Look',
    description: 'Collect 8 Avatars, Frames, Banners, or Titles.',
    category: 'wardrobe',
    target: 8,
    coinsReward: 100,
    accentHex: '#34D399',
  },
  {
    id: 'wardrobe-16',
    title: 'Style Archivist',
    description: 'Collect 16 Avatars, Frames, Banners, or Titles.',
    category: 'wardrobe',
    target: 16,
    coinsReward: 180,
    accentHex: '#FB7185',
  },
];

export type MasteryTierId = 'none' | 'bronze' | 'silver' | 'gold' | 'apex';

export interface ModuleMasteryMeta {
  tier: MasteryTierId;
  label: string;
  colorHex: string;
  nextHint: string;
}

export interface StudioMasterySummary {
  apex: number;
  gold: number;
  silver: number;
  bronze: number;
  unplayed: number;
  total: number;
  masteredPct: number;
}

export interface ProgressionState {
  xp: number;
  coins: number;
  selectedThemeId: StudioThemeId;
  selectedModifierId: StudioModifierId;
  selectedAvatarId: StudioAvatarId;
  unlockedAvatarIds: StudioAvatarId[];
  selectedFrameId: StudioFrameId;
  unlockedFrameIds: StudioFrameId[];
  selectedBannerId: StudioBannerId;
  unlockedBannerIds: StudioBannerId[];
  selectedTitleId: StudioTitleId;
  unlockedTitleIds: StudioTitleId[];
  unlockedExtraIds: StudioExtraId[];
  equippedExtraIds: StudioExtraId[];
  unlockedMilestoneIds: string[];
  claimedCollectionIds: string[];
  dailyDateKey: string;
  completedDailyIds: string[];
  checkInStreak: number;
  lastCheckInDateKey: string;
  dailyBundleClaimedDateKey: string;
}

export interface ProgressionUpdateResult {
  nextState: ProgressionState;
  xpGained: number;
  coinsGained: number;
  dailyBundleBonusCoins: number;
  streakMultiplier: number;
  newlyUnlockedMilestones: MilestoneDef[];
  newlyCompletedTasks: DailyTaskTemplate[];
  newlyUnlockedThemes: StudioThemeMeta[];
}

export const PROGRESSION_STORAGE_KEY = 'studio_progression_v1';
const PROGRESSION_EVENT = 'studio-progression-change';

const DAILY_SLOT_0: DailyTaskTemplate[] = [
  {
    id: 'd0-iron-orbit',
    slot: 0,
    moduleId: 'iron-orbit',
    moduleTitle: 'Iron Orbit',
    title: 'Orbital Drift',
    description: 'Reach 900+ index in Iron Orbit.',
    targetValue: 900,
    xpReward: 120,
  },
  {
    id: 'd0-sky-ace',
    slot: 0,
    moduleId: 'sky-ace',
    moduleTitle: 'Sky Vector 3D',
    title: 'Airspace Sweep',
    description: 'Reach 1,000+ index in Sky Vector 3D.',
    targetValue: 1000,
    xpReward: 120,
  },
  {
    id: 'd0-mech-arena',
    slot: 0,
    moduleId: 'mech-arena',
    moduleTitle: 'Titanium Vanguard 3D',
    title: 'Foundry Output',
    description: 'Reach 800+ index in Titanium Vanguard 3D.',
    targetValue: 800,
    xpReward: 120,
  },
  {
    id: 'd0-cinder-leap',
    slot: 0,
    moduleId: 'cinder-leap',
    moduleTitle: 'Cinder Leap',
    title: 'Roofline Stride',
    description: 'Reach 500+ index in Cinder Leap.',
    targetValue: 500,
    xpReward: 120,
  },
  {
    id: 'd0-dusk-archery',
    slot: 0,
    moduleId: 'dusk-archery',
    moduleTitle: 'Dusk Archery 3D',
    title: 'Twilight Grouping',
    description: 'Reach 600+ index in Dusk Archery 3D.',
    targetValue: 600,
    xpReward: 130,
  },
  {
    id: 'd0-abyssal-trench',
    slot: 0,
    moduleId: 'abyssal-trench',
    moduleTitle: 'Abyssal Trench 3D',
    title: 'Trench Survey',
    description: 'Reach 700+ index in Abyssal Trench 3D.',
    targetValue: 700,
    xpReward: 140,
  },
];

const DAILY_SLOT_1: DailyTaskTemplate[] = [
  {
    id: 'd1-apex-circuit',
    slot: 1,
    moduleId: 'apex-circuit',
    moduleTitle: 'Apex Circuit',
    title: 'Track Pass',
    description: 'Complete an Apex Circuit run.',
    requireClear: true,
    xpReward: 130,
  },
  {
    id: 'd1-dune-rally',
    slot: 1,
    moduleId: 'dune-rally',
    moduleTitle: 'Dune Circuit 3D',
    title: 'Canyon Pass',
    description: 'Complete a Dune Circuit 3D run.',
    requireClear: true,
    xpReward: 130,
  },
  {
    id: 'd1-alpine-slalom',
    slot: 1,
    moduleId: 'alpine-slalom',
    moduleTitle: 'Glacier Descent 3D',
    title: 'Slope Run',
    description: 'Finish a Glacier Descent 3D pass.',
    requireClear: true,
    xpReward: 130,
  },
  {
    id: 'd1-harbor-patrol',
    slot: 1,
    moduleId: 'harbor-patrol',
    moduleTitle: 'Crimson Wake 3D',
    title: 'Harbor Sprint',
    description: 'Complete a Crimson Wake 3D loop.',
    requireClear: true,
    xpReward: 130,
  },
  {
    id: 'd1-drift-rink',
    slot: 1,
    moduleId: 'drift-rink',
    moduleTitle: 'Drift Rink 3D',
    title: 'Airflow Match',
    description: 'Clear a match in Drift Rink 3D.',
    requireClear: true,
    xpReward: 130,
  },
];

const DAILY_SLOT_2: DailyTaskTemplate[] = [
  {
    id: 'd2-voxel-tower',
    slot: 2,
    moduleId: 'voxel-tower',
    moduleTitle: 'Citadel Array 3D',
    title: 'Perimeter Hold',
    description: 'Reach 900+ or clear Citadel Array 3D.',
    targetValue: 900,
    xpReward: 140,
  },
  {
    id: 'd2-grand-chess',
    slot: 2,
    moduleId: 'grand-chess',
    moduleTitle: 'Grand Board',
    title: 'Final Sequence',
    description: 'Complete a clear in Grand Board.',
    requireClear: true,
    xpReward: 140,
  },
  {
    id: 'd2-four-line',
    slot: 2,
    moduleId: 'four-line',
    moduleTitle: 'Four-Line',
    title: 'Diagonal Link',
    description: 'Clear a Four-Line session.',
    requireClear: true,
    xpReward: 140,
  },
  {
    id: 'd2-tilesmith',
    slot: 2,
    moduleId: 'tilesmith',
    moduleTitle: '2048 Matrix',
    title: 'Grid Architect',
    description: 'Reach 600+ in 2048 Matrix.',
    targetValue: 600,
    xpReward: 140,
  },
];

export const MILESTONES: MilestoneDef[] = [
  { id: 'first-run', title: 'Initial Calibration', description: 'Complete your first studio session.', xpReward: 50 },
  { id: 'first-clear', title: 'Clean Pass', description: 'Record your first module clear.', xpReward: 80 },
  { id: 'triple-clear', title: 'Consistent Run', description: 'Record 3 total clears across the studio.', xpReward: 110 },
  { id: 'explorer-5', title: 'Multi-Unit Check', description: 'Log sessions in 5 different modules.', xpReward: 100 },
  { id: 'explorer-12', title: 'Full Sweep', description: 'Log sessions in 12 different modules.', xpReward: 160 },
  { id: 'orbit-ace', title: 'Orbital Drift', description: 'Reach 1,500+ index or clear Iron Orbit.', xpReward: 130 },
  { id: 'apex-podium', title: 'Apex Pace', description: 'Complete a clear run in Apex Circuit.', xpReward: 130 },
  { id: 'citadel-warden', title: 'Array Warden', description: 'Reach 1,200+ or clear Citadel Array 3D.', xpReward: 130 },
  { id: 'board-tactician', title: 'Board Tactician', description: 'Clear a session in Grand Board.', xpReward: 140 },
  { id: 'daily-finisher', title: 'Daily Check', description: 'Complete any Daily Brief task.', xpReward: 90 },
  { id: 'daily-sweep', title: 'Full Brief', description: 'Complete all 3 Daily Brief tasks in one day.', xpReward: 180 },
  { id: 'veteran-15', title: 'Senior Operator', description: 'Complete 15 total studio sessions.', xpReward: 150 },
  { id: 'drift-master', title: 'Rink Precision', description: 'Record a clear match in Drift Rink 3D.', xpReward: 130 },
  { id: 'solaris-ace', title: 'Table Dynamo', description: 'Reach 2,000+ index or clear Solaris Table 3D.', xpReward: 140 },
  { id: 'strata-breaker', title: 'Strata Cleared', description: 'Reach 1,500+ index or clear Strata Breaker 3D.', xpReward: 130 },
  { id: 'aether-optic', title: 'Beam Alignment', description: 'Clear a session in Aether Relay 3D.', xpReward: 130 },
  { id: 'dusk-marksman', title: 'Golden Grouping', description: 'Reach 650+ index or clear Dusk Archery 3D.', xpReward: 140 },
  { id: 'abyss-navigator', title: 'Deep Trench', description: 'Reach 700+ index or clear Abyssal Trench 3D.', xpReward: 140 },
];

export function getTodayDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function hashDateKey(dateKey: string): number {
  let h = 2166136261;
  for (let i = 0; i < dateKey.length; i++) {
    h ^= dateKey.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function getDailyTasksForDate(dateKey: string = getTodayDateKey()): DailyTaskTemplate[] {
  const seed = hashDateKey(dateKey);
  return [
    DAILY_SLOT_0[seed % DAILY_SLOT_0.length],
    DAILY_SLOT_1[Math.floor(seed / 7) % DAILY_SLOT_1.length],
    DAILY_SLOT_2[Math.floor(seed / 31) % DAILY_SLOT_2.length],
  ];
}

export function createInitialProgression(dateKey: string = getTodayDateKey()): ProgressionState {
  return {
    xp: 0,
    coins: 100,
    selectedThemeId: 'classic-amber',
    selectedModifierId: 'standard',
    selectedAvatarId: 'amber-pilot',
    unlockedAvatarIds: ['amber-pilot', 'cobalt-navigator'],
    selectedFrameId: 'standard',
    unlockedFrameIds: ['standard'],
    selectedBannerId: 'obsidian-wave',
    unlockedBannerIds: ['obsidian-wave'],
    selectedTitleId: 'studio-fellow',
    unlockedTitleIds: ['studio-fellow', 'foundry-explorer'],
    unlockedExtraIds: [],
    equippedExtraIds: [],
    unlockedMilestoneIds: [],
    claimedCollectionIds: [],
    dailyDateKey: dateKey,
    completedDailyIds: [],
    checkInStreak: 0,
    lastCheckInDateKey: '',
    dailyBundleClaimedDateKey: '',
  };
}

export function normalizeProgressionForDate(
  state: ProgressionState,
  dateKey: string = getTodayDateKey()
): ProgressionState {
  const safeModifier: StudioModifierId = STUDIO_MODIFIERS.some((m) => m.id === state.selectedModifierId)
    ? state.selectedModifierId
    : 'standard';
  if (state.dailyDateKey === dateKey && state.selectedModifierId === safeModifier) return state;
  return {
    ...state,
    selectedModifierId: safeModifier,
    dailyDateKey: dateKey,
    completedDailyIds: state.dailyDateKey === dateKey ? state.completedDailyIds : [],
  };
}

export function loadProgression(dateKey: string = getTodayDateKey()): ProgressionState {
  const fallback = createInitialProgression(dateKey);
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(PROGRESSION_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ProgressionState>;
    const validTheme = STUDIO_THEMES.some((t) => t.id === parsed.selectedThemeId)
      ? (parsed.selectedThemeId as StudioThemeId)
      : 'classic-amber';
    const validModifier = STUDIO_MODIFIERS.some((m) => m.id === parsed.selectedModifierId)
      ? (parsed.selectedModifierId as StudioModifierId)
      : 'standard';
    const validXp = Math.max(0, Math.round(Number(parsed.xp) || 0));
    const hasCoinsField = typeof parsed.coins === 'number' && Number.isFinite(parsed.coins);
    const validCoins = hasCoinsField
      ? Math.max(0, Math.round(parsed.coins!))
      : Math.max(100, Math.round(validXp * 0.5));
    const validAvatarIds = Array.isArray(parsed.unlockedAvatarIds)
      ? parsed.unlockedAvatarIds.filter((id): id is StudioAvatarId =>
          STUDIO_AVATARS.some((a) => a.id === id)
        )
      : [];
    if (!validAvatarIds.includes('amber-pilot')) validAvatarIds.unshift('amber-pilot');
    if (!validAvatarIds.includes('cobalt-navigator')) validAvatarIds.push('cobalt-navigator');
    const selectedAvatar: StudioAvatarId =
      validAvatarIds.includes(parsed.selectedAvatarId as StudioAvatarId)
        ? (parsed.selectedAvatarId as StudioAvatarId)
        : 'amber-pilot';

    const validFrameIds = Array.isArray(parsed.unlockedFrameIds)
      ? parsed.unlockedFrameIds.filter((id): id is StudioFrameId =>
          STUDIO_FRAMES.some((f) => f.id === id)
        )
      : [];
    if (!validFrameIds.includes('standard')) validFrameIds.unshift('standard');
    const selectedFrame: StudioFrameId =
      validFrameIds.includes(parsed.selectedFrameId as StudioFrameId)
        ? (parsed.selectedFrameId as StudioFrameId)
        : 'standard';

    const validExtraIds = Array.isArray(parsed.unlockedExtraIds)
      ? parsed.unlockedExtraIds.filter((id): id is StudioExtraId =>
          STUDIO_EXTRAS.some((e) => e.id === id)
        )
      : [];
    const validEquippedExtras = Array.isArray(parsed.equippedExtraIds)
      ? parsed.equippedExtraIds.filter(
          (id): id is StudioExtraId =>
            STUDIO_EXTRAS.some((e) => e.id === id) && validExtraIds.includes(id as StudioExtraId)
        )
      : [];

    const validBannerIds = Array.isArray(parsed.unlockedBannerIds)
      ? parsed.unlockedBannerIds.filter((id): id is StudioBannerId =>
          STUDIO_BANNERS.some((b) => b.id === id)
        )
      : [];
    if (!validBannerIds.includes('obsidian-wave')) validBannerIds.unshift('obsidian-wave');
    const selectedBanner: StudioBannerId =
      validBannerIds.includes(parsed.selectedBannerId as StudioBannerId)
        ? (parsed.selectedBannerId as StudioBannerId)
        : 'obsidian-wave';

    const validTitleIds = Array.isArray(parsed.unlockedTitleIds)
      ? parsed.unlockedTitleIds.filter((id): id is StudioTitleId =>
          STUDIO_TITLES.some((t) => t.id === id)
        )
      : [];
    if (!validTitleIds.includes('studio-fellow')) validTitleIds.unshift('studio-fellow');
    if (!validTitleIds.includes('foundry-explorer')) validTitleIds.push('foundry-explorer');
    const selectedTitle: StudioTitleId =
      validTitleIds.includes(parsed.selectedTitleId as StudioTitleId)
        ? (parsed.selectedTitleId as StudioTitleId)
        : 'studio-fellow';

    const loaded: ProgressionState = {
      xp: validXp,
      coins: validCoins,
      selectedThemeId: validTheme,
      selectedModifierId: validModifier,
      selectedAvatarId: selectedAvatar,
      unlockedAvatarIds: Array.from(new Set(validAvatarIds)),
      selectedFrameId: selectedFrame,
      unlockedFrameIds: Array.from(new Set(validFrameIds)),
      selectedBannerId: selectedBanner,
      unlockedBannerIds: Array.from(new Set(validBannerIds)),
      selectedTitleId: selectedTitle,
      unlockedTitleIds: Array.from(new Set(validTitleIds)),
      unlockedExtraIds: Array.from(new Set(validExtraIds)),
      equippedExtraIds: Array.from(new Set(validEquippedExtras)),
      unlockedMilestoneIds: Array.isArray(parsed.unlockedMilestoneIds)
        ? parsed.unlockedMilestoneIds.filter((id): id is string => typeof id === 'string')
        : [],
      claimedCollectionIds: Array.isArray(parsed.claimedCollectionIds)
        ? parsed.claimedCollectionIds.filter((id): id is string =>
            COLLECTION_TROPHIES.some((t) => t.id === id)
          )
        : [],
      dailyDateKey: typeof parsed.dailyDateKey === 'string' ? parsed.dailyDateKey : dateKey,
      completedDailyIds: Array.isArray(parsed.completedDailyIds)
        ? parsed.completedDailyIds.filter((id): id is string => typeof id === 'string')
        : [],
      checkInStreak: Math.max(0, Math.round(Number(parsed.checkInStreak) || 0)),
      lastCheckInDateKey:
        typeof parsed.lastCheckInDateKey === 'string' ? parsed.lastCheckInDateKey : '',
      dailyBundleClaimedDateKey:
        typeof parsed.dailyBundleClaimedDateKey === 'string' ? parsed.dailyBundleClaimedDateKey : '',
    };
    return normalizeProgressionForDate(loaded, dateKey);
  } catch {
    return fallback;
  }
}

export function saveProgression(state: ProgressionState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PROGRESSION_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors
  }
  window.dispatchEvent(new CustomEvent<ProgressionState>(PROGRESSION_EVENT, { detail: state }));
}

export function isThemeUnlocked(themeId: StudioThemeId, xp: number): boolean {
  const found = STUDIO_THEMES.find((t) => t.id === themeId);
  if (!found) return false;
  return xp >= found.unlockPoints;
}

export function getUnlockedThemes(xp: number): StudioThemeMeta[] {
  return STUDIO_THEMES.filter((t) => xp >= t.unlockPoints);
}

export function getStudioThemeById(themeId: StudioThemeId): StudioThemeMeta {
  return STUDIO_THEMES.find((t) => t.id === themeId) ?? STUDIO_THEMES[0];
}

export function getCabinetFinish(themeId: StudioThemeId): CabinetFinish {
  return getStudioThemeById(themeId).cabinetFinish;
}

export function isModifierUnlocked(modifierId: StudioModifierId, xp: number): boolean {
  const found = STUDIO_MODIFIERS.find((m) => m.id === modifierId);
  if (!found) return false;
  return xp >= found.unlockPoints;
}

export function getStudioModifierById(modifierId: StudioModifierId): StudioModifierMeta {
  return STUDIO_MODIFIERS.find((m) => m.id === modifierId) ?? STUDIO_MODIFIERS[0];
}

export function getUnlockedModifiers(xp: number): StudioModifierMeta[] {
  return STUDIO_MODIFIERS.filter((m) => xp >= m.unlockPoints);
}

export function getActiveModifierTempoScale(state: ProgressionState = loadProgression()): number {
  const active = isModifierUnlocked(state.selectedModifierId, state.xp)
    ? getStudioModifierById(state.selectedModifierId)
    : STUDIO_MODIFIERS[0];
  return active.tempoMultiplier;
}

export function getStudioAvatarById(id: StudioAvatarId): StudioAvatarMeta {
  return STUDIO_AVATARS.find((a) => a.id === id) ?? STUDIO_AVATARS[0];
}

export function getStudioFrameById(id: StudioFrameId): StudioFrameMeta {
  return STUDIO_FRAMES.find((f) => f.id === id) ?? STUDIO_FRAMES[0];
}

export function getStudioBannerById(id: StudioBannerId): StudioBannerMeta {
  return STUDIO_BANNERS.find((b) => b.id === id) ?? STUDIO_BANNERS[0];
}

export function getStudioTitleById(id: StudioTitleId): StudioTitleMeta {
  return STUDIO_TITLES.find((t) => t.id === id) ?? STUDIO_TITLES[0];
}

export function getPreviousDateKey(dateKey: string): string {
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return '';
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  dt.setDate(dt.getDate() - 1);
  return getTodayDateKey(dt);
}

export function getPlayStreakMultiplier(checkInStreak: number): number {
  const safe = Math.max(1, Math.round(checkInStreak || 1));
  const step = Math.min(safe - 1, 6);
  return Math.round((1 + step / 6) * 100) / 100;
}

export function canClaimDailyCheckIn(
  state: ProgressionState,
  dateKey: string = getTodayDateKey()
): boolean {
  return state.lastCheckInDateKey !== dateKey;
}

export function getNextCheckInReward(
  state: ProgressionState,
  dateKey: string = getTodayDateKey()
): { nextStreak: number; coinsReward: number; alreadyClaimed: boolean } {
  const alreadyClaimed = state.lastCheckInDateKey === dateKey;
  if (alreadyClaimed) {
    const safeStreak = Math.max(1, state.checkInStreak || 1);
    const idx = Math.min(safeStreak - 1, DAILY_CHECKIN_REWARDS.length - 1);
    return { nextStreak: safeStreak, coinsReward: DAILY_CHECKIN_REWARDS[idx], alreadyClaimed: true };
  }
  const prevKey = getPreviousDateKey(dateKey);
  const continued = state.lastCheckInDateKey === prevKey;
  const nextStreak = continued ? Math.max(1, state.checkInStreak) + 1 : 1;
  const idx = Math.min(nextStreak - 1, DAILY_CHECKIN_REWARDS.length - 1);
  return { nextStreak, coinsReward: DAILY_CHECKIN_REWARDS[idx], alreadyClaimed: false };
}

export function claimDailyCheckInBonus(
  state: ProgressionState,
  dateKey: string = getTodayDateKey()
): { nextState: ProgressionState; claimed: boolean; coinsAwarded: number; streak: number } {
  const preview = getNextCheckInReward(state, dateKey);
  if (preview.alreadyClaimed) {
    return { nextState: state, claimed: false, coinsAwarded: 0, streak: preview.nextStreak };
  }
  return {
    nextState: {
      ...state,
      coins: (state.coins ?? 0) + preview.coinsReward,
      checkInStreak: preview.nextStreak,
      lastCheckInDateKey: dateKey,
    },
    claimed: true,
    coinsAwarded: preview.coinsReward,
    streak: preview.nextStreak,
  };
}

export function purchaseBanner(state: ProgressionState, id: StudioBannerId): ProgressionState | null {
  const meta = STUDIO_BANNERS.find((b) => b.id === id);
  if (!meta) return null;
  if (state.unlockedBannerIds.includes(id)) {
    return { ...state, selectedBannerId: id };
  }
  if (state.coins < meta.coinCost) return null;
  return {
    ...state,
    coins: state.coins - meta.coinCost,
    unlockedBannerIds: [...state.unlockedBannerIds, id],
    selectedBannerId: id,
  };
}

export function purchaseTitle(state: ProgressionState, id: StudioTitleId): ProgressionState | null {
  const meta = STUDIO_TITLES.find((t) => t.id === id);
  if (!meta) return null;
  if (state.unlockedTitleIds.includes(id)) {
    return { ...state, selectedTitleId: id };
  }
  if (state.coins < meta.coinCost) return null;
  return {
    ...state,
    coins: state.coins - meta.coinCost,
    unlockedTitleIds: [...state.unlockedTitleIds, id],
    selectedTitleId: id,
  };
}

export function hasUnlockedExtra(state: ProgressionState, id: StudioExtraId): boolean {
  return state.unlockedExtraIds.includes(id);
}

export function isExtraEquipped(state: ProgressionState, id: StudioExtraId): boolean {
  return state.unlockedExtraIds.includes(id) && state.equippedExtraIds.includes(id);
}

export function purchaseAvatar(state: ProgressionState, id: StudioAvatarId): ProgressionState | null {
  const meta = STUDIO_AVATARS.find((a) => a.id === id);
  if (!meta) return null;
  if (state.unlockedAvatarIds.includes(id)) {
    return { ...state, selectedAvatarId: id };
  }
  if (state.coins < meta.coinCost) return null;
  return {
    ...state,
    coins: state.coins - meta.coinCost,
    unlockedAvatarIds: [...state.unlockedAvatarIds, id],
    selectedAvatarId: id,
  };
}

export function purchaseFrame(state: ProgressionState, id: StudioFrameId): ProgressionState | null {
  const meta = STUDIO_FRAMES.find((f) => f.id === id);
  if (!meta) return null;
  if (state.unlockedFrameIds.includes(id)) {
    return { ...state, selectedFrameId: id };
  }
  if (state.coins < meta.coinCost) return null;
  return {
    ...state,
    coins: state.coins - meta.coinCost,
    unlockedFrameIds: [...state.unlockedFrameIds, id],
    selectedFrameId: id,
  };
}

export function purchaseOrToggleExtra(state: ProgressionState, id: StudioExtraId): ProgressionState | null {
  const meta = STUDIO_EXTRAS.find((e) => e.id === id);
  if (!meta) return null;
  if (state.unlockedExtraIds.includes(id)) {
    const equipped = state.equippedExtraIds.includes(id);
    // Mutual exclusivity for trail FX
    let nextEquipped = equipped
      ? state.equippedExtraIds.filter((x) => x !== id)
      : [...state.equippedExtraIds, id];
    if (!equipped && (id === 'trail-aurora' || id === 'trail-solar')) {
      const other = id === 'trail-aurora' ? 'trail-solar' : 'trail-aurora';
      nextEquipped = nextEquipped.filter((x) => x !== other);
    }
    return { ...state, equippedExtraIds: nextEquipped };
  }
  if (state.coins < meta.coinCost) return null;
  let nextEquipped = [...state.equippedExtraIds, id];
  if (id === 'trail-aurora' || id === 'trail-solar') {
    const other = id === 'trail-aurora' ? 'trail-solar' : 'trail-aurora';
    nextEquipped = nextEquipped.filter((x) => x !== other);
  }
  return {
    ...state,
    coins: state.coins - meta.coinCost,
    unlockedExtraIds: [...state.unlockedExtraIds, id],
    equippedExtraIds: nextEquipped,
  };
}

export function getTierForPoints(xp: number): { level: number; title: string; nextLevelXp: number | null } {
  if (xp >= 1200) return { level: 6, title: 'Principal', nextLevelXp: null };
  if (xp >= 800) return { level: 5, title: 'Fellow', nextLevelXp: 1200 };
  if (xp >= 500) return { level: 4, title: 'Lead', nextLevelXp: 800 };
  if (xp >= 280) return { level: 3, title: 'Specialist', nextLevelXp: 500 };
  if (xp >= 120) return { level: 2, title: 'Associate', nextLevelXp: 280 };
  return { level: 1, title: 'Apprentice', nextLevelXp: 120 };
}

export function applyStudioAccentTheme(themeId: StudioThemeId): void {
  if (typeof document === 'undefined') return;
  const theme = getStudioThemeById(themeId);
  const root = document.documentElement;
  root.style.setProperty('--studio-accent', theme.accentHex);
  root.style.setProperty('--studio-accent-hover', theme.hoverHex);
  root.style.setProperty('--studio-accent-contrast', theme.contrastHex);
  root.style.setProperty('--studio-accent-text-light', theme.lightTextHex);
}

export function evaluateProgressionRun(
  prevRaw: ProgressionState,
  records: ModuleRecords,
  run: { moduleId: ModuleId; value: number; cleared: boolean },
  dateKey: string = getTodayDateKey()
): ProgressionUpdateResult {
  const prev = normalizeProgressionForDate(prevRaw, dateKey);
  const prevThemes = new Set(getUnlockedThemes(prev.xp).map((t) => t.id));
  const unlockedSet = new Set(prev.unlockedMilestoneIds);
  const dailyDoneSet = new Set(prev.completedDailyIds);

  let xpGained = run.cleared ? 85 : 40;
  const newlyCompletedTasks: DailyTaskTemplate[] = [];
  const newlyUnlockedMilestones: MilestoneDef[] = [];

  const todaysTasks = getDailyTasksForDate(dateKey);
  for (const ch of todaysTasks) {
    if (dailyDoneSet.has(ch.id)) continue;
    if (ch.moduleId !== run.moduleId) continue;
    const valueHit = ch.targetValue !== undefined && run.value >= ch.targetValue;
    const clearHit = ch.requireClear === true && run.cleared;
    if (valueHit || clearHit || (ch.targetValue !== undefined && run.cleared && run.value > 0)) {
      dailyDoneSet.add(ch.id);
      newlyCompletedTasks.push(ch);
      xpGained += ch.xpReward;
    }
  }

  let totalRuns = 0;
  let totalClears = 0;
  let distinctModulesRun = 0;
  for (const r of Object.values(records)) {
    totalRuns += r.runs;
    totalClears += r.clears;
    if (r.runs > 0) distinctModulesRun++;
  }

  const checkMilestone = (id: string, condition: boolean) => {
    if (!condition || unlockedSet.has(id)) return;
    const def = MILESTONES.find((a) => a.id === id);
    if (!def) return;
    unlockedSet.add(id);
    newlyUnlockedMilestones.push(def);
    xpGained += def.xpReward;
  };

  checkMilestone('first-run', totalRuns >= 1);
  checkMilestone('first-clear', totalClears >= 1);
  checkMilestone('triple-clear', totalClears >= 3);
  checkMilestone('explorer-5', distinctModulesRun >= 5);
  checkMilestone('explorer-12', distinctModulesRun >= 12);
  checkMilestone(
    'orbit-ace',
    (run.moduleId === 'iron-orbit' && (run.value >= 1500 || run.cleared)) ||
      records['iron-orbit'].bestValue >= 1500 ||
      records['iron-orbit'].clears >= 1
  );
  checkMilestone(
    'apex-podium',
    (run.moduleId === 'apex-circuit' && run.cleared) || records['apex-circuit'].clears >= 1
  );
  checkMilestone(
    'citadel-warden',
    (run.moduleId === 'voxel-tower' && (run.value >= 1200 || run.cleared)) ||
      records['voxel-tower'].bestValue >= 1200 ||
      records['voxel-tower'].clears >= 1
  );
  checkMilestone(
    'board-tactician',
    (run.moduleId === 'grand-chess' && run.cleared) || records['grand-chess'].clears >= 1
  );
  checkMilestone('daily-finisher', dailyDoneSet.size >= 1);
  checkMilestone('daily-sweep', dailyDoneSet.size >= 3);
  checkMilestone('veteran-15', totalRuns >= 15);
  checkMilestone(
    'drift-master',
    (run.moduleId === 'drift-rink' && run.cleared) || records['drift-rink'].clears >= 1
  );
  checkMilestone(
    'solaris-ace',
    (run.moduleId === 'solaris-table' && (run.value >= 2000 || run.cleared)) ||
      records['solaris-table'].bestValue >= 2000 ||
      records['solaris-table'].clears >= 1
  );
  checkMilestone(
    'strata-breaker',
    (run.moduleId === 'strata-breaker' && (run.value >= 1500 || run.cleared)) ||
      records['strata-breaker'].bestValue >= 1500 ||
      records['strata-breaker'].clears >= 1
  );
  checkMilestone(
    'aether-optic',
    (run.moduleId === 'aether-relay' && run.cleared) || records['aether-relay'].clears >= 1
  );
  checkMilestone(
    'dusk-marksman',
    (run.moduleId === 'dusk-archery' && (run.value >= 650 || run.cleared)) ||
      records['dusk-archery'].bestValue >= 650 ||
      records['dusk-archery'].clears >= 1
  );
  checkMilestone(
    'abyss-navigator',
    (run.moduleId === 'abyssal-trench' && (run.value >= 700 || run.cleared)) ||
      records['abyssal-trench'].bestValue >= 700 ||
      records['abyssal-trench'].clears >= 1
  );

  const activeMod = isModifierUnlocked(prev.selectedModifierId, prev.xp)
    ? getStudioModifierById(prev.selectedModifierId)
    : STUDIO_MODIFIERS[0];
  xpGained = Math.round(xpGained * activeMod.xpMultiplier);

  const streakMultiplier = getPlayStreakMultiplier(prev.checkInStreak);
  const dailyBundleBonusCoins =
    dailyDoneSet.size >= 3 && prev.dailyBundleClaimedDateKey !== dateKey
      ? DAILY_BUNDLE_BONUS_COINS
      : 0;

  const scoreBonusCoins = Math.min(60, Math.floor(Math.max(0, run.value) / 200) * 10);
  const rawCoins =
    (run.cleared ? 55 : 25) +
    scoreBonusCoins +
    newlyCompletedTasks.length * 45 +
    newlyUnlockedMilestones.length * 35;
  const coinsGained = Math.round(rawCoins * activeMod.xpMultiplier * streakMultiplier) + dailyBundleBonusCoins;

  const nextXp = prev.xp + xpGained;
  const nextState: ProgressionState = {
    ...prev,
    xp: nextXp,
    coins: (prev.coins ?? 0) + coinsGained,
    selectedThemeId: isThemeUnlocked(prev.selectedThemeId, nextXp) ? prev.selectedThemeId : 'classic-amber',
    selectedModifierId: isModifierUnlocked(prev.selectedModifierId, nextXp) ? prev.selectedModifierId : 'standard',
    unlockedMilestoneIds: Array.from(unlockedSet),
    dailyDateKey: dateKey,
    completedDailyIds: Array.from(dailyDoneSet),
    dailyBundleClaimedDateKey:
      dailyBundleBonusCoins > 0 ? dateKey : prev.dailyBundleClaimedDateKey,
  };

  const newlyUnlockedThemes = getUnlockedThemes(nextXp).filter((t) => !prevThemes.has(t.id));

  return {
    nextState,
    xpGained,
    coinsGained,
    dailyBundleBonusCoins,
    streakMultiplier,
    newlyUnlockedMilestones,
    newlyCompletedTasks,
    newlyUnlockedThemes,
  };
}

export function getWardrobeUnlockedCount(state: ProgressionState): number {
  return (
    state.unlockedAvatarIds.length +
    state.unlockedFrameIds.length +
    state.unlockedBannerIds.length +
    state.unlockedTitleIds.length
  );
}

export function getCollectionTrophyProgress(state: ProgressionState): Array<
  CollectionTrophyDef & {
    current: number;
    unlocked: boolean;
    claimed: boolean;
  }
> {
  const extrasCount = state.unlockedExtraIds.length;
  const wardrobeCount = getWardrobeUnlockedCount(state);
  const claimedSet = new Set(state.claimedCollectionIds ?? []);

  return COLLECTION_TROPHIES.map((def) => {
    const current = def.category === 'extras' ? extrasCount : wardrobeCount;
    const unlocked = current >= def.target;
    return {
      ...def,
      current: Math.min(def.target, current),
      unlocked,
      claimed: claimedSet.has(def.id),
    };
  });
}

export function getClaimableCollectionCount(state: ProgressionState): number {
  return getCollectionTrophyProgress(state).filter((t) => t.unlocked && !t.claimed).length;
}

export function claimCollectionTrophy(
  state: ProgressionState,
  trophyId: string
): { nextState: ProgressionState; claimed: boolean; coinsAwarded: number } {
  const status = getCollectionTrophyProgress(state).find((t) => t.id === trophyId);
  if (!status || !status.unlocked || status.claimed) {
    return { nextState: state, claimed: false, coinsAwarded: 0 };
  }
  return {
    nextState: {
      ...state,
      coins: (state.coins ?? 0) + status.coinsReward,
      claimedCollectionIds: [...(state.claimedCollectionIds ?? []), trophyId],
    },
    claimed: true,
    coinsAwarded: status.coinsReward,
  };
}

export function getModuleMasteryTier(stat: {
  runs: number;
  clears: number;
  bestValue: number;
  bestTimeMs?: number | null;
}): ModuleMasteryMeta {
  const hasTime = typeof stat.bestTimeMs === 'number' && stat.bestTimeMs > 0;
  if (stat.clears >= 5 || stat.bestValue >= 2000 || (hasTime && stat.clears >= 3)) {
    return { tier: 'apex', label: 'Apex', colorHex: '#FACC15', nextHint: 'Peak mastery' };
  }
  if (stat.clears >= 3 || stat.bestValue >= 1200 || (hasTime && stat.clears >= 2)) {
    return { tier: 'gold', label: 'Gold', colorHex: '#F59E0B', nextHint: '5 clears or 2,000+ for Apex' };
  }
  if (stat.clears >= 1 || stat.bestValue >= 600) {
    return { tier: 'silver', label: 'Silver', colorHex: '#CBD5E1', nextHint: '3 clears or 1,200+ for Gold' };
  }
  if (stat.runs >= 1) {
    return { tier: 'bronze', label: 'Bronze', colorHex: '#D97706', nextHint: '1 clear or 600+ for Silver' };
  }
  return { tier: 'none', label: 'Unranked', colorHex: '#64748B', nextHint: 'Log 1 run for Bronze' };
}

export function getStudioMasterySummary(records: ModuleRecords): StudioMasterySummary {
  let apex = 0;
  let gold = 0;
  let silver = 0;
  let bronze = 0;
  let unplayed = 0;
  const entries = Object.values(records);
  for (const r of entries) {
    const m = getModuleMasteryTier(r);
    if (m.tier === 'apex') apex++;
    else if (m.tier === 'gold') gold++;
    else if (m.tier === 'silver') silver++;
    else if (m.tier === 'bronze') bronze++;
    else unplayed++;
  }
  const total = entries.length || 30;
  const weighted = apex * 1 + gold * 0.75 + silver * 0.5 + bronze * 0.25;
  return {
    apex,
    gold,
    silver,
    bronze,
    unplayed,
    total,
    masteredPct: Math.round((weighted / total) * 100),
  };
}

export function getMasteryRankValue(stat: {
  runs: number;
  clears: number;
  bestValue: number;
  bestTimeMs?: number | null;
}): number {
  const t = getModuleMasteryTier(stat).tier;
  if (t === 'apex') return 4;
  if (t === 'gold') return 3;
  if (t === 'silver') return 2;
  if (t === 'bronze') return 1;
  return 0;
}

export function subscribeProgression(cb: (state: ProgressionState) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (e: Event) => {
    const detail = (e as CustomEvent<ProgressionState>).detail;
    if (detail) cb(detail);
  };
  window.addEventListener(PROGRESSION_EVENT, handler);
  return () => window.removeEventListener(PROGRESSION_EVENT, handler);
}
