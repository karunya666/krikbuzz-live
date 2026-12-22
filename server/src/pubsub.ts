import { EventEmitter } from 'node:events';
import type { WsEvent } from './types.js';

export interface PubSubAdapter {
  readonly mode: 'memory' | 'redis';
  publish(channel: string, payload: WsEvent): Promise<void>;
  subscribe(channel: string, handler: (event: WsEvent) => void): Promise<() => Promise<void>>;
  close(): Promise<void>;
}

/**
 * Pub/Sub adapter supporting Redis (for multi-instance WS scaling)
 * with automatic in-memory EventEmitter fallback when REDIS_URL is unset
 * or Redis is unreachable.
 */
export async function createPubSub(redisUrl: string): Promise<PubSubAdapter> {
  const emitter = new EventEmitter();
  emitter.setMaxListeners(200);

  let mode: 'memory' | 'redis' = 'memory';
  let pubClient: any = null;
  let subClient: any = null;
  const subscribedChannels = new Map<string, (msg: string) => void>();

  if (redisUrl) {
    try {
      const { createClient } = await import('redis');
      pubClient = createClient({ url: redisUrl });
      subClient = pubClient.duplicate();
      pubClient.on('error', () => {});
      subClient.on('error', () => {});
      await pubClient.connect();
      await subClient.connect();
      mode = 'redis';
    } catch (err: any) {
      console.warn(`[pubsub] Redis unavailable (${err?.message}); falling back to in-memory adapter`);
      pubClient = null;
      subClient = null;
      mode = 'memory';
    }
  }

  return {
    get mode() {
      return mode;
    },

    async publish(channel: string, payload: WsEvent) {
      const serialized = JSON.stringify(payload);
      if (mode === 'redis' && pubClient) {
        await pubClient.publish(channel, serialized);
        return;
      }
      emitter.emit(channel, serialized);
    },

    async subscribe(channel: string, handler: (event: WsEvent) => void) {
      if (mode === 'redis' && subClient) {
        const listener = (message: string) => {
          try {
            handler(JSON.parse(message));
          } catch {
            // ignore malformed messages
          }
        };
        await subClient.subscribe(channel, listener);
        subscribedChannels.set(channel, listener);
        return async () => {
          await subClient.unsubscribe(channel, listener);
          subscribedChannels.delete(channel);
        };
      }

      const listener = (serialized: string) => {
        try {
          handler(JSON.parse(serialized));
        } catch {
          // ignore malformed messages
        }
      };
      emitter.on(channel, listener);
      return async () => {
        emitter.off(channel, listener);
      };
    },

    async close() {
      if (subClient) {
        try {
          await subClient.quit();
        } catch {
          // ignore
        }
      }
      if (pubClient) {
        try {
          await pubClient.quit();
        } catch {
          // ignore
        }
      }
      emitter.removeAllListeners();
    },
  };
}
