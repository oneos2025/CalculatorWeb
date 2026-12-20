import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Calculator, LayoutGrid, Search, X } from 'lucide-react';
import { MODULES_CATALOG } from '../data/modulesCatalog';
import { ModuleId, ModuleRecords, TIMED_MODULES } from '../utils/metrics';
import { formatRaceTime } from '../engines/apex-circuit/engine';

interface QuickSwitcherModalProps {
  open: boolean;
  records: ModuleRecords;
  onClose: () => void;
  onLaunchModule: (id: ModuleId, autostart?: boolean) => void;
  onOpenHub: () => void;
  onOpenCalculator: () => void;
}

type QuickItem =
  | { kind: 'nav'; id: 'hub' | 'calc'; title: string; subtitle: string; badge: string }
  | { kind: 'module'; id: ModuleId; title: string; subtitle: string; badge: string; best: string };

export function QuickSwitcherModal({
  open,
  records,
  onClose,
  onLaunchModule,
  onOpenHub,
  onOpenCalculator,
}: QuickSwitcherModalProps) {
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const items = useMemo<QuickItem[]>(() => {
    const q = query.trim().toLowerCase();
    const navItems: QuickItem[] = [
      { kind: 'nav', id: 'hub', title: 'Studio Hub', subtitle: 'Browse all 29 modules, milestones & packs', badge: 'View' },
      { kind: 'nav', id: 'calc', title: 'Calculator', subtitle: 'Return to standard & scientific calculator', badge: 'View' },
    ];
    const moduleItems: QuickItem[] = MODULES_CATALOG.map((m) => {
      const rec = records[m.id];
      const best = TIMED_MODULES.has(m.id)
        ? rec?.bestTimeMs
          ? formatRaceTime(rec.bestTimeMs / 1000)
          : 'No time'
        : rec?.bestValue
        ? rec.bestValue.toLocaleString()
        : '—';
      return {
        kind: 'module',
        id: m.id,
        title: m.title,
        subtitle: m.tagline,
        badge: m.category,
        best,
      };
    });
    const all = [...navItems, ...moduleItems];
    if (!q) return all;
    return all.filter(
      (it) =>
        it.title.toLowerCase().includes(q) ||
        it.subtitle.toLowerCase().includes(q) ||
        it.badge.toLowerCase().includes(q)
    );
  }, [query, records]);

  useEffect(() => {
    setSelectedIdx((prev) => (items.length === 0 ? 0 : Math.min(prev, items.length - 1)));
  }, [items.length]);

  const activateItem = (item: QuickItem) => {
    onClose();
    if (item.kind === 'nav') {
      if (item.id === 'hub') onOpenHub();
      else onOpenCalculator();
    } else {
      onLaunchModule(item.id, false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-black/65"
      role="dialog"
      aria-modal="true"
      aria-label="Quick module switcher"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl bg-[#0F141F] border border-white/15 shadow-2xl overflow-hidden text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/10">
          <Search className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSelectedIdx((prev) => (items.length === 0 ? 0 : (prev + 1) % items.length));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSelectedIdx((prev) => (items.length === 0 ? 0 : (prev - 1 + items.length) % items.length));
              } else if (e.key === 'Enter' && items[selectedIdx]) {
                e.preventDefault();
                activateItem(items[selectedIdx]);
              }
            }}
            placeholder="Jump to any module, Studio Hub, or Calculator..."
            className="flex-1 bg-transparent text-sm text-white placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick switcher"
            className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2 space-y-0.5">
          {items.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-slate-400">
              No matching modules found.
            </div>
          ) : (
            items.map((item, idx) => {
              const active = idx === selectedIdx;
              return (
                <button
                  key={`${item.kind}-${item.id}`}
                  type="button"
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => activateItem(item)}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition cursor-pointer ${
                    active
                      ? 'bg-amber-400/18 border border-amber-400/40 text-white'
                      : 'border border-transparent text-slate-300 hover:bg-white/5'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        active ? 'bg-amber-400 text-[#0A0D13]' : 'bg-white/5 text-slate-400'
                      }`}
                    >
                      {item.kind === 'nav' ? (
                        item.id === 'hub' ? (
                          <LayoutGrid className="w-4 h-4" aria-hidden="true" />
                        ) : (
                          <Calculator className="w-4 h-4" aria-hidden="true" />
                        )
                      ) : (
                        <ArrowRight className="w-4 h-4" aria-hidden="true" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{item.title}</div>
                      <div className="text-[11px] text-slate-400 truncate">{item.subtitle}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-[10px] font-mono tabular-nums">
                    {item.kind === 'module' && item.best !== '—' && (
                      <span className="text-amber-300">{item.best}</span>
                    )}
                    <span className="px-2 py-0.5 rounded bg-white/8 text-slate-300 uppercase tracking-wide">
                      {item.badge}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-white/10 bg-[#0B0F18] flex items-center justify-between text-[10px] text-slate-400">
          <span>↑↓ Navigate · Enter Launch · Esc Close</span>
          <span className="font-mono text-amber-300/80">Ctrl+K / ⌘K</span>
        </div>
      </div>
    </div>
  );
}
