import React from 'react';
import { Radio } from 'lucide-react';
import type { MatchState } from '../types.ts';

export default function MatchStrip({
  matches,
  activeMatchId,
  onSelect,
}: {
  matches: MatchState[];
  activeMatchId: string;
  onSelect: (id: string) => void;
}) {
  return (
    <nav aria-label="Matches strip" className="bg-brand-900 text-white border-b border-white/10">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 flex items-center gap-2 overflow-x-auto no-scrollbar py-2">
        <div className="flex items-center gap-1.5 pr-3 border-r border-white/15 shrink-0">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded bg-brand-500 font-black text-xs">
            KB
          </span>
          <span className="font-bold tracking-tight text-sm whitespace-nowrap">
            Krikbuzz <span className="text-brand-500 font-semibold">Live</span>
          </span>
        </div>

        {matches.map((m) => {
          const isActive = m.id === activeMatchId;
          const isLive = m.status === 'live';
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onSelect(m.id)}
              aria-pressed={isActive}
              className={`shrink-0 text-left px-3 py-1.5 rounded-lg border text-xs transition focus:outline-none focus:ring-2 focus:ring-brand-500 ${
                isActive
                  ? 'bg-white text-slate-900 border-white shadow-sm'
                  : 'bg-white/5 text-slate-100 border-white/10 hover:bg-white/15'
              }`}
            >
              <div className="flex items-center gap-1.5 font-semibold">
                {isLive && (
                  <Radio
                    className={`w-3 h-3 ${isActive ? 'text-rose-600' : 'text-emerald-400'} animate-pulse`}
                    aria-hidden="true"
                  />
                )}
                <span>{m.shortTitle}</span>
                <span
                  className={`text-[10px] uppercase px-1.5 py-0.5 rounded font-bold ${
                    isLive
                      ? isActive
                        ? 'bg-rose-100 text-rose-700'
                        : 'bg-emerald-500/20 text-emerald-300'
                      : isActive
                        ? 'bg-slate-200 text-slate-700'
                        : 'bg-white/10 text-slate-300'
                  }`}
                >
                  {isLive ? 'Live' : m.status === 'completed' ? 'Final' : m.format}
                </span>
              </div>
              <div className={`mt-0.5 tabular-nums text-[11px] ${isActive ? 'text-slate-600' : 'text-slate-300'}`}>
                {m.lastSeq > 0
                  ? `${m.score.battingTeam} ${m.score.runs}/${m.score.wickets} (${m.score.overs})`
                  : m.venue}
              </div>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
