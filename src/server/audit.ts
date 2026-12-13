import type { Tx } from "./db";
import { redactSecrets } from "./crypto/vault";

export interface AuditEntry {
  actorId: string | null; action: string;
  targetType?: string; targetId?: string; ip?: string; details?: Record<string, unknown>;
}

/** Registro de auditoria na mesma transação da ação (ou ambos gravam, ou nenhum). Segredos são mascarados. */
export async function audit(tx: Tx, e: AuditEntry) {
  const details = JSON.parse(redactSecrets(JSON.stringify(e.details ?? {})));
  await tx`insert into audit_logs (actor_id, action, target_type, target_id, ip, details)
    values (${e.actorId}, ${e.action}, ${e.targetType ?? null}, ${e.targetId ?? null}, ${e.ip ?? null}, ${tx.json(details)})`;
}
