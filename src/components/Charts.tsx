import { useState } from 'react';
import type { BreakdownItem, TimelinePoint } from '../types';

interface TimelineChartProps {
  data: TimelinePoint[];
}

function formatAxisDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const d = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
  return d.toLocaleDateString('tr-TR', { day: '2-digit', month: 'short', timeZone: 'UTC' });
}

export function TimelineChart({ data }: TimelineChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const total = data.reduce((sum, p) => sum + p.count, 0);
  const maxVal = Math.max(1, ...data.map((p) => p.count));

  if (data.length === 0) {
    return (
      <div className="flex h-48 items-center justify-center text-sm text-slate-400">
        Görüntülenecek veri bulunmuyor.
      </div>
    );
  }

  const hovered = hoveredIdx !== null ? data[hoveredIdx] : null;
  const stepLabel = data.length > 10 ? Math.ceil(data.length / 6) : 1;

  return (
    <div>
      <div className="mb-3 flex h-5 items-center justify-between text-xs text-slate-500">
        <span>
          {hovered ? (
            <>
              <span className="font-medium text-slate-900">{formatAxisDate(hovered.date)}</span>
              <span className="mx-1.5 text-slate-300">·</span>
              <span className="font-mono font-medium text-[#2563EB] tabular-nums">
                {hovered.count.toLocaleString('tr-TR')} tıklama
              </span>
            </>
          ) : (
            <span>
              Dönem toplamı:{' '}
              <span className="font-mono font-medium text-slate-900 tabular-nums">
                {total.toLocaleString('tr-TR')}
              </span>{' '}
              tıklama
            </span>
          )}
        </span>
        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
          En yüksek: {Math.max(0, ...data.map((p) => p.count)).toLocaleString('tr-TR')}
        </span>
      </div>

      <div className="relative h-48 w-full">
        {/* Subtle horizontal reference gridlines */}
        <div className="pointer-events-none absolute inset-0 flex flex-col justify-between pb-6">
          <div className="border-t border-slate-100" />
          <div className="border-t border-slate-100" />
          <div className="border-t border-slate-100" />
          <div className="border-t border-slate-200/80" />
        </div>

        <div className="relative flex h-full items-end gap-1.5 pb-6">
          {data.map((point, idx) => {
            const heightPct = total === 0 ? 0 : Math.max(point.count > 0 ? 6 : 0, (point.count / maxVal) * 100);
            const isHovered = hoveredIdx === idx;
            return (
              <div
                key={point.date}
                className="group relative flex h-full flex-1 flex-col justify-end"
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              >
                <div className="flex h-full items-end">
                  <div
                    className={`w-full rounded-t-md transition-colors duration-150 ${
                      point.count === 0
                        ? 'h-[2px] bg-slate-200/70'
                        : isHovered
                        ? 'bg-[#1D4ED8]'
                        : 'bg-[#2563EB]/85'
                    }`}
                    style={point.count > 0 ? { height: `${heightPct}%` } : undefined}
                  />
                </div>
                {(idx % stepLabel === 0 || idx === data.length - 1) && (
                  <span className="absolute -bottom-5 left-1/2 -translate-x-1/2 whitespace-nowrap font-mono text-[10px] text-slate-400 tabular-nums">
                    {formatAxisDate(point.date)}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

interface BreakdownListProps {
  items: BreakdownItem[];
  emptyText?: string;
}

export function BreakdownList({ items, emptyText = 'Henüz tıklama kaydı yok.' }: BreakdownListProps) {
  if (!items || items.length === 0) {
    return <p className="py-6 text-sm text-slate-400">{emptyText}</p>;
  }

  const total = items.reduce((acc, item) => acc + item.count, 0);
  const maxCount = Math.max(1, ...items.map((i) => i.count));

  return (
    <div className="space-y-3">
      {items.map((item) => {
        const widthPct = Math.max(4, (item.count / maxCount) * 100);
        const sharePct = total > 0 ? Math.round((item.count / total) * 100) : 0;
        return (
          <div key={item.label} className="space-y-1">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="truncate font-medium text-slate-700" title={item.label}>
                {item.label}
              </span>
              <span className="shrink-0 font-mono text-xs text-slate-500 tabular-nums">
                <span className="font-semibold text-slate-900">{item.count.toLocaleString('tr-TR')}</span>
                <span className="ml-1.5 text-slate-400">%{sharePct}</span>
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-[#2563EB]/80 transition-transform duration-200"
                style={{ width: `${widthPct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
