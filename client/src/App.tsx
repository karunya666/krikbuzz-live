import React, { useCallback, useEffect, useState } from 'react';
import { MessageSquare, Sparkles, Target, Radio } from 'lucide-react';
import {
  api,
  clearAuth,
  getStoredAuth,
  loadOfflineSnapshot,
  saveAuth,
  saveOfflineSnapshot,
  type StoredAuth,
} from './api.ts';
import { useMatchStream } from './hooks/useMatchStream.ts';
import { useWicketNotifications } from './hooks/useNotifications.ts';
import MatchStrip from './components/MatchStrip.tsx';
import ScoreboardHeader from './components/ScoreboardHeader.tsx';
import AdminControls from './components/AdminControls.tsx';
import CommentaryTab from './components/CommentaryTab.tsx';
import PredictionsPanel from './components/PredictionsPanel.tsx';
import FanChatPanel from './components/FanChatPanel.tsx';
import AskMatchPanel from './components/AskMatchPanel.tsx';
import AuthModal from './components/AuthModal.tsx';
import type {
  BallRecord,
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  MatchState,
  PredictionRecord,
  UserPublic,
} from './types.ts';

export default function App() {
  const [matches, setMatches] = useState<MatchState[]>([]);
  const [activeMatchId, setActiveMatchId] = useState('demo');
  const [match, setMatch] = useState<MatchState | null>(null);
  const [balls, setBalls] = useState<BallRecord[]>([]);
  const [summaries, setSummaries] = useState<InningsSummary[]>([]);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [myPredictions, setMyPredictions] = useState<PredictionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isOfflineCache, setIsOfflineCache] = useState(false);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [auth, setAuth] = useState<StoredAuth>(() => getStoredAuth());
  const [railTab, setRailTab] = useState<'predict' | 'chat' | 'ask'>('predict');
  const [mobileTab, setMobileTab] = useState<'commentary' | 'predict' | 'chat' | 'ask'>('commentary');

  const { supported: notifySupported, enabled: notifyEnabled, toggle: toggleNotify, notifyWicket } =
    useWicketNotifications();

  const loadMatches = useCallback(async () => {
    try {
      const data = await api.getMatches();
      setMatches(data.matches || []);
      saveOfflineSnapshot('matches', data.matches || []);
    } catch {
      const cached = loadOfflineSnapshot<MatchState[]>('matches');
      if (cached?.value) setMatches(cached.value);
    }
  }, []);

  useEffect(() => {
    loadMatches();
  }, [loadMatches]);

  const refreshMatch = useCallback(
    async (matchId: string) => {
      setLoading(true);
      setError('');
      try {
        const [detail, lb] = await Promise.all([
          api.getMatch(matchId),
          api.getLeaderboard(matchId),
        ]);
        setMatch(detail.match);
        setSummaries(detail.summaries || []);
        setChat(detail.chat || []);
        setLeaderboard(lb.leaderboard || []);
        setIsOfflineCache(false);
        saveOfflineSnapshot(`match_${matchId}`, {
          match: detail.match,
          summaries: detail.summaries || [],
          chat: detail.chat || [],
          leaderboard: lb.leaderboard || [],
        });

        if (auth.token) {
          try {
            const mine = await api.getMyPredictions(matchId, auth.token);
            setMyPredictions(mine.predictions || []);
          } catch {
            setMyPredictions([]);
          }
        } else {
          setMyPredictions([]);
        }
      } catch (err: any) {
        const cached = loadOfflineSnapshot<any>(`match_${matchId}`);
        if (cached?.value) {
          setMatch(cached.value.match);
          setSummaries(cached.value.summaries || []);
          setChat(cached.value.chat || []);
          setLeaderboard(cached.value.leaderboard || []);
          setIsOfflineCache(true);
        } else {
          setError(err?.message || 'Unable to load match data');
        }
      } finally {
        setLoading(false);
      }
    },
    [auth.token]
  );

  useEffect(() => {
    setBalls([]);
    refreshMatch(activeMatchId);
  }, [activeMatchId, refreshMatch]);

  const { connectionState } = useMatchStream(activeMatchId, {
    onBall: (ball) => {
      setBalls((prev) => {
        if (prev.some((b) => b.seq === ball.seq)) return prev;
        const next = [...prev, ball].sort((a, b) => a.seq - b.seq);
        saveOfflineSnapshot(`balls_${activeMatchId}`, next.slice(-60));
        return next;
      });
      if (ball.score) {
        setMatch((prev) =>
          prev
            ? {
                ...prev,
                score: ball.score!,
                status: ball.status ?? prev.status,
                target: ball.target !== undefined ? ball.target : prev.target,
                runsNeeded: ball.runsNeeded !== undefined ? ball.runsNeeded : prev.runsNeeded,
                ballsRemaining: ball.ballsRemaining !== undefined ? ball.ballsRemaining : prev.ballsRemaining,
                requiredRunRate: ball.requiredRunRate !== undefined ? ball.requiredRunRate : prev.requiredRunRate,
                resultText: ball.resultText !== undefined ? ball.resultText : prev.resultText,
                currentInnings: ball.currentInnings ?? prev.currentInnings,
                currentOver: ball.currentOver ?? prev.currentOver,
                nextPredictableOver:
                  ball.nextPredictableOver !== undefined ? ball.nextPredictableOver : prev.nextPredictableOver,
                lastSeq: ball.seq,
              }
            : prev
        );
        setMatches((prev) =>
          prev.map((m) =>
            m.id === ball.matchId
              ? { ...m, score: ball.score!, status: ball.status ?? m.status, lastSeq: ball.seq }
              : m
          )
        );
      }
      if (ball.isWicket) {
        const s = ball.score;
        notifyWicket(ball, s ? `${s.battingTeam} ${s.runs}/${s.wickets}` : 'Wicket!');
      }
    },
    onCommentaryPatch: (patch) => {
      setBalls((prev) =>
        prev.map((b) =>
          b.seq === patch.seq
            ? { ...b, commentary: patch.commentary, commentarySource: patch.commentarySource }
            : b
        )
      );
    },
    onChat: (msg) => {
      setChat((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        return [...prev, msg].slice(-100);
      });
    },
    onLeaderboard: (lb) => {
      setLeaderboard(lb || []);
      if (auth.token) {
        api
          .getMyPredictions(activeMatchId, auth.token)
          .then((d) => setMyPredictions(d.predictions || []))
          .catch(() => {});
      }
    },
    onSummary: (summary) => {
      setSummaries((prev) => {
        const filtered = prev.filter((s) => s.innings !== summary.innings);
        return [...filtered, summary].sort((a, b) => a.innings - b.innings);
      });
    },
    onReset: (freshState) => {
      setBalls([]);
      setSummaries([]);
      setLeaderboard([]);
      setMyPredictions([]);
      if (freshState) setMatch(freshState);
      loadMatches();
    },
  });

  const handleAuthenticated = (token: string, user: UserPublic) => {
    saveAuth(token, user);
    setAuth({ token, user });
  };

  const handleLogout = () => {
    clearAuth();
    setAuth({ token: null, user: null });
    setMyPredictions([]);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-100 text-slate-900">
      <MatchStrip
        matches={matches}
        activeMatchId={activeMatchId}
        onSelect={(id) => setActiveMatchId(id)}
      />

      <ScoreboardHeader
        match={match}
        balls={balls}
        connectionState={connectionState}
        isOfflineCache={isOfflineCache}
        user={auth.user}
        onOpenAuth={() => setAuthModalOpen(true)}
        onLogout={handleLogout}
        notifySupported={notifySupported}
        notifyEnabled={notifyEnabled}
        onToggleNotify={toggleNotify}
      />

      <div
        role="tablist"
        aria-label="Match sections"
        className="lg:hidden bg-white border-b border-slate-200 sticky top-[116px] z-20 grid grid-cols-4 text-xs font-bold"
      >
        {(
          [
            { id: 'commentary', label: 'Live', icon: Radio },
            { id: 'predict', label: 'Predict', icon: Target },
            { id: 'chat', label: 'Chat', icon: MessageSquare },
            { id: 'ask', label: 'Ask AI', icon: Sparkles },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = mobileTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setMobileTab(tab.id)}
              className={`py-2.5 flex items-center justify-center gap-1 border-b-2 transition ${
                active
                  ? 'border-brand-600 text-brand-700 bg-brand-50/40'
                  : 'border-transparent text-slate-500'
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4">
        {error && (
          <div
            role="alert"
            className="mb-4 bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-3 text-xs font-semibold flex items-center justify-between"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => refreshMatch(activeMatchId)}
              className="underline font-bold"
            >
              Retry
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div
            className={`lg:col-span-7 xl:col-span-8 space-y-4 ${
              mobileTab !== 'commentary' ? 'hidden lg:block' : ''
            }`}
          >
            <AdminControls matchId={activeMatchId} token={auth.token} user={auth.user} />
            <CommentaryTab balls={balls} summaries={summaries} loading={loading} />
          </div>

          <aside className="lg:col-span-5 xl:col-span-4 space-y-3">
            <div className="hidden lg:grid grid-cols-3 bg-white p-1 rounded-xl border border-slate-200 text-xs font-bold gap-1">
              {(
                [
                  { id: 'predict', label: 'Predict', icon: Target },
                  { id: 'chat', label: 'Chat', icon: MessageSquare },
                  { id: 'ask', label: 'Ask Match', icon: Sparkles },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                const active = railTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setRailTab(t.id)}
                    className={`py-2 rounded-lg flex items-center justify-center gap-1.5 transition ${
                      active
                        ? 'bg-brand-600 text-white shadow-sm'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>

            <div className={`${mobileTab === 'predict' ? 'block' : 'hidden'} ${railTab === 'predict' ? 'lg:block' : 'lg:hidden'}`}>
              <PredictionsPanel
                match={match}
                user={auth.user}
                token={auth.token}
                myPredictions={myPredictions}
                leaderboard={leaderboard}
                onPredictionCreated={(p) => setMyPredictions((prev) => [p, ...prev])}
                onOpenAuth={() => setAuthModalOpen(true)}
              />
            </div>

            <div className={`${mobileTab === 'chat' ? 'block' : 'hidden'} ${railTab === 'chat' ? 'lg:block' : 'lg:hidden'}`}>
              <FanChatPanel
                matchId={activeMatchId}
                messages={chat}
                user={auth.user}
                token={auth.token}
                onOpenAuth={() => setAuthModalOpen(true)}
              />
            </div>

            <div className={`${mobileTab === 'ask' ? 'block' : 'hidden'} ${railTab === 'ask' ? 'lg:block' : 'lg:hidden'}`}>
              <AskMatchPanel matchId={activeMatchId} />
            </div>
          </aside>
        </div>
      </main>

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />
    </div>
  );
}
