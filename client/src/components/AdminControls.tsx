import React, { useState } from 'react';
import { Shield, Zap } from 'lucide-react';
import { api } from '../api.ts';
import type { UserPublic } from '../types.ts';

const OUTCOMES: { label: string; value: string | null; cls: string }[] = [
  { label: 'Random', value: null, cls: 'bg-brand-600 text-white hover:bg-brand-700' },
  { label: '0', value: '0', cls: 'bg-slate-100 text-slate-800 hover:bg-slate-200' },
  { label: '1', value: '1', cls: 'bg-slate-100 text-slate-800 hover:bg-slate-200' },
  { label: '4', value: '4', cls: 'bg-emerald-600 text-white hover:bg-emerald-700' },
  { label: '6', value: '6', cls: 'bg-indigo-600 text-white hover:bg-indigo-700' },
  { label: 'W', value: 'W', cls: 'bg-rose-600 text-white hover:bg-rose-700' },
  { label: 'WD', value: 'WD', cls: 'bg-amber-100 text-amber-900 hover:bg-amber-200' },
  { label: 'NB', value: 'NB', cls: 'bg-amber-100 text-amber-900 hover:bg-amber-200' },
];

export default function AdminControls({
  matchId,
  token,
  user,
}: {
  matchId: string;
  token: string | null;
  user: UserPublic | null;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!user || user.role !== 'admin' || !token) return null;

  const bowl = async (outcome: string | null) => {
    setBusy(true);
    setError('');
    try {
      await api.simulateBall(matchId, outcome, token);
    } catch (err: any) {
      setError(err?.message || 'Simulation failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Admin simulator controls"
      className="bg-brand-50/80 border border-brand-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2"
    >
      <div className="flex items-center gap-1.5 text-xs font-bold text-brand-900">
        <Shield className="w-4 h-4 text-brand-600" aria-hidden="true" />
        <span>Admin Simulator</span>
        <Zap className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {OUTCOMES.map((o) => (
          <button
            key={o.label}
            type="button"
            disabled={busy}
            onClick={() => bowl(o.value)}
            className={`px-2.5 py-1 rounded-md text-xs font-bold transition disabled:opacity-50 ${o.cls}`}
          >
            {o.label}
          </button>
        ))}
      </div>
      {error && <p className="w-full text-xs text-rose-700 font-medium">{error}</p>}
    </section>
  );
}
