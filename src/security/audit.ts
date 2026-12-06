import { FieldValue, collectionOf } from '../config/firebase';
export async function audit(actorId: string, action: string, target: { type: string; id: string }, meta: Record<string, unknown> = {}) {
  await collectionOf('auditLogs').add({ actorId, action, target, meta, createdAt: FieldValue.serverTimestamp() });
}
