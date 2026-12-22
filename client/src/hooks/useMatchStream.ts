import { useEffect, useRef, useState } from 'react';
import { getWsBaseUrl } from '../api.ts';
import type {
  ChatMessage,
  InningsSummary,
  LeaderboardEntry,
  MatchState,
  WsBallEvent,
  WsCommentaryPatchEvent,
  WsEvent,
} from '../types.ts';

export type ConnectionState = 'connecting' | 'live' | 'reconnecting' | 'offline';

interface StreamHandlers {
  onBall?: (ball: WsBallEvent) => void;
  onCommentaryPatch?: (patch: WsCommentaryPatchEvent) => void;
  onChat?: (msg: ChatMessage) => void;
  onLeaderboard?: (leaderboard: LeaderboardEntry[]) => void;
  onSummary?: (summary: InningsSummary) => void;
  onReset?: (state: MatchState) => void;
}

export function useMatchStream(matchId: string, handlers: StreamHandlers) {
  const [connectionState, setConnectionState] = useState<ConnectionState>('connecting');
  const lastSeqRef = useRef(0);
  const seenSeqsRef = useRef(new Set<number>());
  const callbacksRef = useRef<StreamHandlers>(handlers);

  useEffect(() => {
    callbacksRef.current = handlers;
  });

  useEffect(() => {
    if (!matchId) return undefined;

    let ws: WebSocket | null = null;
    let closedByUser = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    lastSeqRef.current = 0;
    seenSeqsRef.current = new Set();

    const scheduleReconnect = () => {
      if (closedByUser) return;
      attempt += 1;
      const delay = Math.min(10000, 600 * Math.pow(1.6, Math.min(attempt, 6)));
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(connect, delay);
    };

    const connect = () => {
      if (closedByUser) return;
      const since = lastSeqRef.current;
      const wsUrl = `${getWsBaseUrl()}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
      setConnectionState(attempt === 0 ? 'connecting' : 'reconnecting');

      try {
        ws = new WebSocket(wsUrl);
      } catch {
        setConnectionState('offline');
        scheduleReconnect();
        return;
      }

      ws.onopen = () => {
        attempt = 0;
        setConnectionState('live');
      };

      ws.onmessage = (event) => {
        let msg: WsEvent | null = null;
        try {
          msg = JSON.parse(event.data) as WsEvent;
        } catch {
          return;
        }
        if (!msg || !msg.type) return;

        if (msg.type === 'ball') {
          const seq = Number(msg.seq);
          if (!Number.isFinite(seq) || seenSeqsRef.current.has(seq)) return;
          seenSeqsRef.current.add(seq);
          if (seq > lastSeqRef.current) lastSeqRef.current = seq;
          callbacksRef.current.onBall?.(msg);
          return;
        }

        if (msg.type === 'commentary_patch') {
          callbacksRef.current.onCommentaryPatch?.(msg);
          return;
        }

        if (msg.type === 'chat') {
          callbacksRef.current.onChat?.(msg.message);
          return;
        }

        if (msg.type === 'leaderboard') {
          callbacksRef.current.onLeaderboard?.(msg.leaderboard);
          return;
        }

        if (msg.type === 'innings_summary') {
          callbacksRef.current.onSummary?.(msg.summary);
          return;
        }

        if (msg.type === 'match_reset') {
          lastSeqRef.current = 0;
          seenSeqsRef.current = new Set();
          callbacksRef.current.onReset?.(msg.state);
        }
      };

      ws.onerror = () => {};

      ws.onclose = () => {
        if (closedByUser) return;
        setConnectionState(navigator.onLine ? 'reconnecting' : 'offline');
        scheduleReconnect();
      };
    };

    const handleOnline = () => {
      if (!closedByUser && (!ws || ws.readyState !== WebSocket.OPEN)) {
        if (reconnectTimer) clearTimeout(reconnectTimer);
        connect();
      }
    };
    const handleOffline = () => setConnectionState('offline');

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    connect();

    return () => {
      closedByUser = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (ws) ws.close();
    };
  }, [matchId]);

  return { connectionState };
}
