import React, { useState } from 'react';
import { Award, CheckCircle2, Lock, Target } from 'lucide-react';
import { api } from '../api.ts';
import type { LeaderboardEntry, MatchState, PredictionBucket, PredictionRecord, UserPublic } from '../types.ts';

const BUCKETS: { id: PredictionBucket; label: string; hint: string }[] = [
  { id: '0-5', label: '0–5 runs', hint: 'Tight over' },
  { id: '6-10', label: '6–10 runs', hint: 'Balanced' },
  { id: '11+', label: '11+ runs', hint: 'Big over' },
];

export default function PredictionsPanel({
  match,
  user,
  token,
  myPredictions,
  leaderboard,
  onPredictionCreated,
  onOpenAuth,
}: {
  match: MatchState | null;
  user: UserPublic | null;
  token: string | null;
  myPredictions: PredictionRecord[];
  leaderboard: LeaderboardEntry[];
  onPredictionCreated?: (p: PredictionRecord) => void;
  onOpenAuth: () => void;
}) {
  const [selectedBucket, setSelectedBucket] = useState<PredictionBucket>('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const innings = match?.currentInnings || 1;
  const targetOver = match?.nextPredictableOver || null;
  const existingForTarget = targetOver
    ? myPredictions.find((p) => Number(p.innings) === Number(innings) && Number(p.over_num) === Number(targetOver))
    : null;

  const handleSubmit = async () => {
    if (!user || !token) {
      onOpenAuth();
      return;
    }
    if (!targetOver || !match) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const data = await api.submitPrediction(
        match.id,
        { innings, over: targetOver, bucket: selectedBucket },
        token
      );
      setFeedback({ type: 'ok', text: `Locked in "${selectedBucket}" for Inn ${innings}, Over ${targetOver}!` });
      onPredictionCreated?.(data.prediction);
    } catch (err: any) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to submit prediction' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-4">
        <div className="flex items-center justify-between gap-2 mb-2">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
            <Target className="w-4 h-4 text-brand-600" aria-hidden="true" />
            Next-Over Prediction
          </h3>
          {targetOver ? (
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 tabular-nums">
              Inn {innings} • Over {targetOver} Open
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
              <Lock className="w-3 h-3" aria-hidden="true" /> Closed
            </span>
          )}
        </div>

        <p className="text-xs text-slate-500 mb-3">
          Predict runs in the upcoming over before its first ball is bowled.{' '}
          <strong className="text-slate-700">10 pts</strong> exact •{' '}
          <strong className="text-slate-700">3 pts</strong> adjacent •{' '}
          <strong className="text-slate-700">0 pts</strong> miss.
        </p>

        {!targetOver ? (
          <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-3">
            No upcoming over available to predict right now. Wait for the next innings or match reset.
          </p>
        ) : existingForTarget ? (
          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg p-3">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
            <span>
              Prediction locked for Inn {innings}, Over {targetOver}:{' '}
              <strong>{existingForTarget.bucket} runs</strong>
            </span>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2 mb-3">
              {BUCKETS.map((b) => {
                const active = selectedBucket === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setSelectedBucket(b.id)}
                    aria-pressed={active}
                    className={`p-2.5 rounded-lg border text-center transition focus:outline-none focus:ring-2 focus:ring-brand-500 ${
                      active
                        ? 'bg-brand-600 text-white border-brand-700 shadow-sm'
                        : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <div className="text-xs font-extrabold">{b.label}</div>
                    <div className={`text-[10px] mt-0.5 ${active ? 'text-sky-100' : 'text-slate-500'}`}>
                      {b.hint}
                    </div>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={handleSubmit}
              className="w-full py-2 rounded-lg bg-brand-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-bold transition"
            >
              {user
                ? submitting
                  ? 'Submitting...'
                  : `Lock Prediction (${selectedBucket})`
                : 'Sign in to Predict'}
            </button>
          </>
        )}

        {feedback && (
          <p
            role="status"
            className={`mt-2.5 text-xs font-medium rounded-lg px-3 py-2 border ${
              feedback.type === 'ok'
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-rose-50 text-rose-700 border-rose-200'
            }`}
          >
            {feedback.text}
          </p>
        )}

        {myPredictions.length > 0 && (
          <div className="mt-4 pt-3 border-t border-slate-100">
            <h4 className="text-[11px] font-bold uppercase tracking-wide text-slate-500 mb-2">
              Your Predictions
            </h4>
            <ul className="space-y-1.5 max-h-36 overflow-y-auto">
              {myPredictions.map((p) => (
                <li
                  key={`${p.innings}-${p.over_num}`}
                  className="flex items-center justify-between text-xs bg-slate-50 rounded-md px-2.5 py-1.5 border border-slate-100 tabular-nums"
                >
                  <span className="font-semibold text-slate-700">
                    Inn {p.innings} Ov {p.over_num}: <strong>{p.bucket}</strong>
                  </span>
                  {p.scored ? (
                    <span
                      className={`font-bold px-1.5 py-0.5 rounded text-[11px] ${
                        p.points === 10
                          ? 'bg-emerald-100 text-emerald-800'
                          : p.points === 3
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      +{p.points} pts ({p.actual_runs}r)
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-400">Pending</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50 flex items-center gap-1.5">
          <Award className="w-4 h-4 text-amber-500" aria-hidden="true" />
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-800">
            Live Leaderboard
          </h3>
        </div>
        {leaderboard.length === 0 ? (
          <div className="p-4 text-xs text-slate-500 text-center">
            No predictions scored yet. Be the first on the board!
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {leaderboard.map((row) => (
              <li key={row.userId} className="px-4 py-2.5 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-6 h-6 rounded-full inline-flex items-center justify-center font-extrabold tabular-nums text-[11px] shrink-0 ${
                      row.rank === 1
                        ? 'bg-amber-100 text-amber-800 border border-amber-300'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {row.rank}
                  </span>
                  <div className="min-w-0">
                    <p className="font-bold text-slate-800 truncate">{row.name}</p>
                    <p className="text-[10px] text-slate-500 tabular-nums">
                      {row.exactHits} exact • {row.adjacentHits} adj • {row.scoredPredictions} scored
                    </p>
                  </div>
                </div>
                <span className="font-black text-brand-700 text-sm tabular-nums">{row.points}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
