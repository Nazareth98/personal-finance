/**
 * Webhook do Pluggy (V3-025): o que cada aviso pede. O aviso é só um sinal: os dados vêm sempre da API do Pluggy com as
 * suas chaves (recomendação da própria documentação), pela mesma sincronização de “Sincronizar agora”.
 */

export type WebhookAction =
  | { kind: 'sync'; itemId: string }
  | { kind: 'delete'; itemId: string; transactionIds: string[] }
  | { kind: 'ignore'; reason: string };

export type WebhookEnvelope = { eventId: string; eventType: string; itemId: string | null; clientId: string | null };

const text = (value: unknown, max: number): string | null =>
  typeof value === 'string' && value.length > 0 && value.length <= max ? value : null;

/** Campos que todo aviso traz (`event`, `eventId`, `itemId`, `clientId`). Sem `eventId`, o chamador usa o hash do corpo. */
export function webhookEnvelope(payload: Record<string, unknown>): WebhookEnvelope {
  return {
    eventId: text(payload.eventId, 200) ?? '',
    eventType: text(payload.event, 120) ?? 'unknown',
    itemId: text(payload.itemId, 200),
    clientId: text(payload.clientId, 200)
  };
}

/** Avisos que mudam lançamentos sincronizam a conexão; apagados somem pelo id; o resto fica só registrado. */
export function webhookAction(payload: Record<string, unknown>): WebhookAction {
  const { eventType, itemId } = webhookEnvelope(payload);
  if (!itemId) return { kind: 'ignore', reason: 'sem_item' };
  if (eventType === 'transactions/deleted') {
    const ids = Array.isArray(payload.transactionIds) ? payload.transactionIds : [];
    const transactionIds = [...new Set(ids.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 200))].slice(0, 1000);
    return transactionIds.length ? { kind: 'delete', itemId, transactionIds } : { kind: 'ignore', reason: 'sem_transacoes' };
  }
  if (eventType === 'item/updated' || eventType === 'transactions/created' || eventType === 'transactions/updated') return { kind: 'sync', itemId };
  return { kind: 'ignore', reason: 'evento_sem_acao' };
}

/**
 * IMP-10: conexões que um aviso de sincronizar alcança. Pelo MeuPluggy, o aviso pode trazer o `itemId` do banco dentro
 * do MeuPluggy em vez do item “MeuPluggy” que a conexão guarda; sem saber qual conexão é, sincroniza todas as do dono
 * (o aviso já passou pelo segredo e pelo `clientId` da instância, que tem um único dono).
 */
export function webhookTargets(itemConnection: string | null, ownerConnections: readonly string[]): { connectionIds: string[]; byItem: boolean } {
  if (itemConnection) return { connectionIds: [itemConnection], byItem: true };
  return { connectionIds: [...new Set(ownerConnections)], byItem: false };
}

/** Uma atualização do banco costuma gerar vários avisos juntos: dentro deste intervalo da última, não sincroniza de novo. */
export const WEBHOOK_SYNC_COOLDOWN_MS = 2 * 60 * 1000;
