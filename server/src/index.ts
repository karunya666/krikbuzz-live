import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getConfig } from './config.js';
import { createDatabase } from './db.js';
import { createPubSub } from './pubsub.js';
import { createMatchEngine } from './simulator.js';
import { createApp } from './app.js';
import { attachWebSocketServer } from './ws.js';
import type { AppConfig } from './types.js';

export async function createKrikbuzzServer(overrides: Partial<AppConfig> = {}) {
  const config: AppConfig = { ...getConfig(), ...overrides };
  const db = createDatabase(config.sqlitePath, {
    demoOversPerInnings: config.demoOversPerInnings,
  });
  const pubsub = await createPubSub(config.redisUrl);
  const engine = createMatchEngine({ db, pubsub, config });
  const app = createApp({ db, pubsub, engine, config });
  const server = http.createServer(app);
  const wsHub = attachWebSocketServer({ server, db, pubsub, corsOrigin: config.corsOrigin });

  return {
    config,
    db,
    pubsub,
    engine,
    app,
    server,
    wsHub,
    async start(port = config.port): Promise<number> {
      await new Promise<void>((resolve) => server.listen(port, resolve));
      if (config.simulatorEnabled) {
        engine.startDemoSimulator();
      }
      const addr = server.address();
      return typeof addr === 'object' && addr ? addr.port : port;
    },
    async stop() {
      engine.stopDemoSimulator();
      await wsHub.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await pubsub.close();
      db.close();
    },
  };
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  createKrikbuzzServer()
    .then(async (instance) => {
      const port = await instance.start();
      console.log(`Krikbuzz Live server (TS) running on http://localhost:${port}`);
      console.log(`WebSocket endpoint: ws://localhost:${port}/ws?matchId=demo&since=0`);
      console.log(`Pub/Sub adapter: ${instance.pubsub.mode}`);
      console.log(`Demo simulator: ${instance.config.simulatorEnabled ? 'enabled' : 'disabled'}`);

      const shutdown = async () => {
        console.log('\nShutting down Krikbuzz Live server...');
        await instance.stop();
        process.exit(0);
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('Fatal server startup error:', err);
      process.exit(1);
    });
}
