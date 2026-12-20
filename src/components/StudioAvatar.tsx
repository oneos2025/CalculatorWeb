import {
  Award,
  Compass,
  Crosshair,
  Crown,
  Flame,
  Mountain,
  Navigation,
  Orbit,
  Shield,
  Sparkles,
  Sun,
  Zap,
} from 'lucide-react';
import {
  getStudioAvatarById,
  getStudioFrameById,
  StudioAvatarId,
  StudioAvatarMeta,
  StudioFrameId,
} from '../utils/progression';

interface StudioAvatarProps {
  avatarId: StudioAvatarId;
  frameId: StudioFrameId;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP = {
  xs: { box: 'w-6 h-6', icon: 'w-3.5 h-3.5', ring: 'border-[1.5px]' },
  sm: { box: 'w-8 h-8', icon: 'w-4 h-4', ring: 'border-2' },
  md: { box: 'w-11 h-11', icon: 'w-5 h-5', ring: 'border-2' },
  lg: { box: 'w-14 h-14', icon: 'w-7 h-7', ring: 'border-[2.5px]' },
} as const;

function AvatarGlyph({ glyph, className, color }: { glyph: StudioAvatarMeta['glyph']; className: string; color: string }) {
  const props = { className, style: { color }, 'aria-hidden': true as const };
  switch (glyph) {
    case 'compass':
      return <Compass {...props} />;
    case 'navigation':
      return <Navigation {...props} />;
    case 'flame':
      return <Flame {...props} />;
    case 'crosshair':
      return <Crosshair {...props} />;
    case 'crown':
      return <Crown {...props} />;
    case 'orbit':
      return <Orbit {...props} />;
    case 'sun':
      return <Sun {...props} />;
    case 'mountain':
      return <Mountain {...props} />;
    case 'sparkles':
      return <Sparkles {...props} />;
    case 'shield':
      return <Shield {...props} />;
    case 'zap':
      return <Zap {...props} />;
    case 'award':
      return <Award {...props} />;
  }
}

export function StudioAvatar({ avatarId, frameId, size = 'sm', className = '' }: StudioAvatarProps) {
  const avatar = getStudioAvatarById(avatarId);
  const frame = getStudioFrameById(frameId);
  const dims = SIZE_MAP[size];

  return (
    <span
      className={`inline-flex items-center justify-center rounded-full shrink-0 ${dims.box} ${dims.ring} ${className}`}
      style={{
        backgroundColor: avatar.bgHex,
        borderColor: frame.ringHex,
        boxShadow: frame.glowHex !== 'transparent' ? `0 0 12px ${frame.glowHex}` : undefined,
      }}
      title={`${avatar.name} · ${frame.name}`}
    >
      <AvatarGlyph glyph={avatar.glyph} className={dims.icon} color={avatar.accentHex} />
    </span>
  );
}
