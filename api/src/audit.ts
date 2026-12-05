import type { DatabaseClient } from './db/pool.js';

export async function audit(
  client: DatabaseClient,
  gymId: string,
  actorId: string | null,
  action: string,
  entityType: string,
  entityId: string | number,
  details: Record<string, unknown> = {}
): Promise<void> {
  await client.query(
    `INSERT INTO audit_events (gym_id, actor_staff_id, action, entity_type, entity_id, details)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [gymId, actorId, action, entityType, entityId, JSON.stringify(details)]
  );
}
