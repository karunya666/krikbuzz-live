import React from 'react';
import { Bell, BellOff, LogOut, Shield, User, Wifi, WifiOff, RefreshCw } from 'lucide-react';
import BallPills from './BallPills.tsx';
import type { BallRecord, MatchState, UserPublic } from '../types.ts';
import type { ConnectionState } from '../hooks/useMatchStream.ts';

export default function ScoreboardHeader({
  match,
  balls,
  connectionState,
  isOfflineCache,
  user,
  onOpenAuth,
  onLogout,
  notifySupported,
  notifyEnabled,
  onToggleNotify,
}: {
  match: MatchState | null;
  balls: BallRecord[];
  connectionState: ConnectionState;
  isOfflineCache: boolean;
  user: UserPublic | null;
  onOpenAuth: () => void;
  onLogout: () => void;
  notifySupported: boolean;
  notifyEnabled: boolean;
  onToggleNotify: () => void;
}) {
  const score = match?.score || {
    battingTeam: match?.teamA || '—',
    runs: 0,
    wickets: 0,
    overs: '0.0',
    runRate: 0,
  };

  const inn1 = match?.innings?.[1];
  const connMeta = {
    live: { label: 'Live WS', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', icon: Wifi },
    connecting: { label: 'Connecting', cls: 'bg-sky-50 text-sky-700 border-sky-200', icon: RefreshCw },
    reconnecting: { label: 'Syncing', cls: 'bg-amber-50 text-amber-800 border-amber-200', icon: RefreshCw },
    offline: { label: 'Offline', cls: 'bg-slate-100 text-slate-600 border-slate-300', icon: WifiOff },
  }[connectionState];

  const ConnIcon = connMeta.icon;

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 shadow-sm">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2.5 sm:py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                {match?.title || 'Loading match...'}
              </h1>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${connMeta.cls}`}
                aria-live="polite"
              >
                <ConnIcon
                  className={`w-3 h-3 ${connectionState === 'reconnecting' || connectionState === 'connecting' ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                {connMeta.label}
              </span>
              {isOfflineCache && (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200">
                  Cached scorecard
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {match?.format} • {match?.venue}
              {match?.status === 'live' ? ` • Innings ${match.currentInnings}` : ''}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {notifySupported && (
              <button
                type="button"
                onClick={onToggleNotify}
                title={notifyEnabled ? 'Disable wicket alerts' : 'Enable wicket alerts'}
                aria-label={notifyEnabled ? 'Disable wicket notifications' : 'Enable wicket notifications'}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition focus:outline-none focus:ring-2 focus:ring-brand-500 ${
                  notifyEnabled
                    ? 'bg-brand-50 text-brand-700 border-brand-200'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {notifyEnabled ? <Bell className="w-3.5 h-3.5" /> : <BellOff className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">{notifyEnabled ? 'Alerts On' : 'Wicket Alerts'}</span>
              </button>
            )}

            {user ? (
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-800 text-xs font-semibold">
                  {user.role === 'admin' ? (
                    <Shield className="w-3.5 h-3.5 text-brand-600" aria-hidden="true" />
                  ) : (
                    <User className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                  )}
                  <span className="max-w-[110px] truncate">{user.name}</span>
                  <span className="uppercase text-[10px] px-1 py-0.2 rounded bg-white border border-slate-200 text-slate-600">
                    {user.role}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={onLogout}
                  aria-label="Log out"
                  title="Log out"
                  className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 transition"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                className="px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold shadow-sm transition focus:outline-none focus:ring-2 focus:ring-brand-500"
              >
                Sign in
              </button>
            )}
          </div>
        </div>

        <div className="mt-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-2 border-t border-slate-100">
          <div className="flex items-baseline gap-3 flex-wrap">
            <div className="flex items-baseline gap-2">
              <span className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
                {score.battingTeam}
              </span>
              <span className="text-2xl sm:text-3xl font-black text-slate-900 tabular-nums" aria-live="polite">
                {score.runs}/{score.wickets}
              </span>
              <span className="text-sm font-semibold text-slate-500 tabular-nums">({score.overs} ov)</span>
            </div>

            <div className="flex items-center gap-3 text-xs font-medium text-slate-600 tabular-nums">
              <span>
                CRR <strong className="text-slate-900">{score.runRate.toFixed(2)}</strong>
              </span>
              {match?.currentInnings === 2 && match?.target !== null && (
                <>
                  <span>
                    Target <strong className="text-slate-900">{match.target}</strong>
                  </span>
                  {match.requiredRunRate !== null && !match.resultText && (
                    <span className="text-brand-700 font-semibold">
                      RRR {match.requiredRunRate.toFixed(2)}
                    </span>
                  )}
                </>
              )}
              {match?.currentInnings === 2 && inn1 && (
                <span className="text-slate-500">
                  ({inn1.battingTeam} {inn1.runs}/{inn1.wickets})
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400 shrink-0 hidden md:inline">
              Last 12
            </span>
            <BallPills balls={balls} maxCount={12} />
          </div>
        </div>

        {match?.resultText ? (
          <div className="mt-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-2.5 py-1 inline-block">
            {match.resultText}
          </div>
        ) : match?.currentInnings === 2 && match?.target !== null ? (
          <p className="mt-1 text-xs font-semibold text-brand-700 tabular-nums">
            {score.battingTeam} need {match.runsNeeded} run{match.runsNeeded === 1 ? '' : 's'} from{' '}
            {match.ballsRemaining} ball{match.ballsRemaining === 1 ? '' : 's'}.
          </p>
        ) : null}
      </div>
    </header>
  );
}
