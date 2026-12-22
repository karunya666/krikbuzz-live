import { useCallback, useState } from 'react';
import type { BallRecord } from '../types.ts';

export function useWicketNotifications() {
  const supported = typeof window !== 'undefined' && 'Notification' in window;
  const [enabled, setEnabled] = useState(
    () => supported && Notification.permission === 'granted' && localStorage.getItem('krikbuzz_notify') === '1'
  );

  const toggle = useCallback(async () => {
    if (!supported) return;
    if (enabled) {
      setEnabled(false);
      localStorage.setItem('krikbuzz_notify', '0');
      return;
    }
    let permission = Notification.permission;
    if (permission === 'default') {
      permission = await Notification.requestPermission();
    }
    if (permission === 'granted') {
      setEnabled(true);
      localStorage.setItem('krikbuzz_notify', '1');
    }
  }, [enabled, supported]);

  const notifyWicket = useCallback(
    (ball: BallRecord, scoreText: string) => {
      if (!supported || !enabled || Notification.permission !== 'granted') return;
      try {
        new Notification(`WICKET! ${scoreText}`, {
          body: `${ball.bowler} gets ${ball.batter} (${ball.wicketType || 'out'})`,
          icon: '/icon.svg',
          tag: `wicket-${ball.matchId}-${ball.seq}`,
        });
      } catch {
        // ignore if blocked
      }
    },
    [enabled, supported]
  );

  return { supported, enabled, toggle, notifyWicket };
}
