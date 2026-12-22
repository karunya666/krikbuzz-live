import React from 'react';
import type { BallRecord } from '../types.ts';

export function getBallLabel(ball: BallRecord): string {
  if (ball.isWicket) return 'W';
  if (ball.extraType === 'wide') return 'WD';
  if (ball.extraType === 'noball') return `NB${ball.runsOffBat ? `+${ball.runsOffBat}` : ''}`;
  return String(ball.runsOffBat ?? 0);
}

export function getBallPillClasses(ball: BallRecord): string {
  if (ball.isWicket) {
    return 'bg-rose-600 text-white border-rose-700 shadow-sm';
  }
  if (ball.runsOffBat === 6) {
    return 'bg-indigo-600 text-white border-indigo-700 shadow-sm';
  }
  if (ball.runsOffBat === 4) {
    return 'bg-emerald-600 text-white border-emerald-700 shadow-sm';
  }
  if (ball.extraType === 'wide' || ball.extraType === 'noball') {
    return 'bg-amber-100 text-amber-900 border-amber-300';
  }
  if (ball.runsOffBat === 0) {
    return 'bg-slate-200 text-slate-700 border-slate-300';
  }
  return 'bg-white text-slate-900 border-slate-300';
}

export default function BallPills({ balls = [], maxCount = 12 }: { balls?: BallRecord[]; maxCount?: number }) {
  const recent = balls.slice(-maxCount);
  if (recent.length === 0) {
    return <span className="text-xs text-slate-400 italic">Waiting for first delivery...</span>;
  }

  return (
    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5" aria-label="Recent deliveries">
      {recent.map((ball) => {
        const label = getBallLabel(ball);
        const cls = getBallPillClasses(ball);
        return (
          <span
            key={ball.seq}
            title={`Innings ${ball.innings}, Over ${ball.over - 1}.${ball.ballInOver}: ${ball.bowler} to ${ball.batter} (${label})`}
            aria-label={`Over ${ball.over - 1}.${ball.ballInOver} ${label}`}
            className={`inline-flex items-center justify-center min-w-[28px] h-7 px-1.5 rounded-full border text-xs font-bold tabular-nums shrink-0 transition-transform ${cls}`}
          >
            {label}
          </span>
        );
      })}
    </div>
  );
}
