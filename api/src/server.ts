import { createApp } from './app.js';
import type { Server } from 'node:http';
import { env } from './env.js';
import { closePool } from './db/pool.js';
import { startReminderScheduler } from './notifications.js';
import { runMigrations } from './db/migrate.js';

let server: Server | undefined;

async function start(): Promise<void> {
  await runMigrations();
  const app = createApp();
  server = app.listen(env.API_PORT, () => {
    console.info(`Gym Manager API listening on port ${env.API_PORT}`);
    startReminderScheduler();
  });
}

async function shutdown(signal: string): Promise<void> {
  console.info(`${signal} received; stopping API.`);
  if (!server) { await closePool(); process.exit(0); return; }
  server.close(async () => { await closePool(); process.exit(0); });
}
process.once('SIGTERM', () => { void shutdown('SIGTERM'); });
process.once('SIGINT', () => { void shutdown('SIGINT'); });

start().catch(async (error) => {
  console.error('Gym Manager API failed to start', error);
  await closePool();
  process.exit(1);
});
