import React from 'react';
import { Sparkles, Trophy } from 'lucide-react';
import { getBallLabel, getBallPillClasses } from './BallPills.tsx';
import type { BallRecord, InningsSummary } from '../types.ts';

export default function CommentaryTab({
  balls,
  summaries,
  loading,
}: {
  balls: BallRecord[];
  summaries: InningsSummary[];
  loading: boolean;
}) {
  const ordered = [...balls].sort((a, b) => b.seq - a.seq);

  if (loading && ordered.length === 0) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-6 text-center text-sm text-slate-500">
        Loading live commentary feed...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {summaries && summaries.length > 0 && (
        <div className="space-y-3">
          {summaries.map((sum) => (
            <section
              key={sum.innings}
              aria-label={`Innings ${sum.innings} AI summary`}
              className="bg-gradient-to-br from-brand-900 to-slate-900 text-white rounded-xl p-4 shadow-sm border border-brand-700/40"
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-brand-100">
                  <Trophy className="w-4 h-4 text-amber-400" aria-hidden="true" />
                  <span>Innings {sum.innings} Summary</span>
                </div>
                <span className="text-[10px] uppercase font-semibold px-2 py-0.5 rounded-full bg-white/10 text-sky-200">
                  {sum.source}
                </span>
              </div>
              <p className="text-sm font-semibold text-white mb-2.5">{sum.summary}</p>
              <ul className="space-y-1.5 text-xs text-slate-200 list-disc pl-4">
                {(sum.highlights || []).map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50 flex items-center justify-between">
          <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
            Ball-by-Ball Commentary
          </h2>
          <span className="text-[11px] font-semibold text-slate-500 tabular-nums">
            {ordered.length} {ordered.length === 1 ? 'ball' : 'balls'}
          </span>
        </div>

        {ordered.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm font-semibold text-slate-700">No deliveries bowled yet</p>
            <p className="text-xs text-slate-500 mt-1">
              Live balls will stream here automatically via WebSocket.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100" aria-live="polite">
            {ordered.map((ball) => {
              const label = getBallLabel(ball);
              const pillCls = getBallPillClasses(ball);
              const overText = `${ball.over - 1}.${ball.ballInOver}`;
              return (
                <li
                  key={ball.seq}
                  className="px-4 py-3 flex items-start gap-3 hover:bg-slate-50/70 transition"
                >
                  <div className="flex flex-col items-center gap-1 shrink-0 w-12">
                    <span className="text-xs font-bold text-slate-500 tabular-nums">{overText}</span>
                    <span
                      className={`inline-flex items-center justify-center min-w-[30px] h-7 px-1.5 rounded-full border text-xs font-extrabold tabular-nums ${pillCls}`}
                    >
                      {label}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <p className="text-xs font-bold text-slate-800">
                        {ball.bowler} to {ball.batter}
                        <span className="ml-2 text-[10px] font-semibold text-slate-400 tabular-nums">
                          #{ball.seq} • Inn {ball.innings}
                        </span>
                      </p>
                      {ball.commentary && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-brand-700 bg-brand-50 px-1.5 py-0.5 rounded">
                          <Sparkles className="w-2.5 h-2.5" aria-hidden="true" />
                          {ball.commentarySource === 'deterministic' ? 'Live' : ball.commentarySource}
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-slate-700 mt-0.5 leading-snug">
                      {ball.commentary ? (
                        ball.commentary
                      ) : (
                        <span className="text-slate-400 italic text-xs">Generating commentary...</span>
                      )}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
