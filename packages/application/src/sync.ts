/**
 * Caso de uso: sincronizar uma conexão do provedor. Orquestra o domínio (normalizador, decisões automáticas) e as
 * portas (provedor e banco). Sem I/O próprio: quem chama passa as implementações.
 */
import { normalizeAccount, normalizeTransaction, type NormalizedAccount, type NormalizedItem, type PluggyAccount, type PluggyTransaction } from '../../domain/src/v3/index.ts';
import { computeAutoDecisions } from './auto-decisions.ts';
import type { AutoDecision, LedgerSnapshot } from './snapshot.ts';

export type ProviderItem = { id: string; status?: string | null; lastUpdatedAt?: string | null; connector?: { id?: number | null; name?: string | null } | null };
export type ProviderBill = { id: string; dueDate?: string | null; [key: string]: unknown };

export interface ProviderPort {
  getItem(itemId: string): Promise<ProviderItem>;
  getAccounts(itemId: string, page: number): Promise<{ results: PluggyAccount[]; totalPages?: number }>;
  getTransactions(accountId: string, createdAtFrom: string | undefined, cursor: string | null): Promise<{ results: PluggyTransaction[]; next: string | null }>;
  /** Faturas do cartão, quando o provedor informa (COMP-03). Pode não existir. */
  getBills?(accountId: string): Promise<ProviderBill[]>;
  /** Lançamentos pelos ids, como o provedor os tem agora (IMP-09). Id que não volta não existe mais no provedor. */
  getTransactionsByIds?(accountId: string, ids: readonly string[]): Promise<PluggyTransaction[]>;
}

export type Connection = { id: string; itemId: string; lastSuccessAt?: string | null; fullBackfillAt?: string | null };
export type SyncedAccount = { externalId: string; accountId: string; providerAccountId: string; kind: NormalizedAccount['kind'] };
export type SyncCounts = { items_received: number; facts_created: number; facts_updated: number; skipped: number; removed: number; full: boolean };
export type SyncTrigger = 'initial' | 'manual' | 'webhook' | 'resume' | 'open';

export interface StorePort {
  upsertConnection(ownerId: string, item: ProviderItem): Promise<Connection>;
  getConnection(ownerId: string, connectionId: string): Promise<Connection>;
  startSync(ownerId: string, connectionId: string, trigger: SyncTrigger): Promise<string>;
  finishSync(runId: string, counts: SyncCounts, error?: string): Promise<void>;
  syncAccounts(ownerId: string, connectionId: string, accounts: NormalizedAccount[]): Promise<SyncedAccount[]>;
  syncBills(ownerId: string, providerAccountId: string, bills: { externalId: string; dueDate?: string; payload: unknown }[]): Promise<void>;
  syncItems(ownerId: string, providerAccountId: string, items: NormalizedItem[]): Promise<{ created: number; updated: number }>;
  /** Ids no provedor dos lançamentos pendentes (agendados, fatura aberta) ainda guardados desta conta (IMP-09). */
  openPendingItems(ownerId: string, providerAccountId: string): Promise<string[]>;
  markItemsDeleted(ownerId: string, externalIds: string[]): Promise<number>;
  snapshot(ownerId: string): Promise<LedgerSnapshot>;
  recordAutoDecisions(ownerId: string, decisions: AutoDecision[]): Promise<number>;
}

export type SyncRequest = { ownerId: string; trigger: SyncTrigger; now: Date } & ({ itemId: string } | { connectionId: string });
export type SyncResult = { connectionId: string; runId: string; counts: SyncCounts; autoDecisions: number };

const ACCOUNT_PAGE_LIMIT = 50;
/** Incremental: a partir de 3 dias antes do último sucesso (o provedor pode atualizar itens recentes). */
export function incrementalFrom(lastSuccessAt: string | null | undefined): string | undefined {
  if (!lastSuccessAt) return undefined;
  const date = new Date(lastSuccessAt);
  date.setUTCDate(date.getUTCDate() - 3);
  return date.toISOString();
}

/** “Hoje” no fuso de Brasília (convenção de REGRAS.md). */
export const todayInSaoPaulo = (now: Date): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(now);

const IDS_PER_REQUEST = 500;

/**
 * IMP-09: a busca incremental só traz o que foi criado nos últimos dias, então um pendente antigo (débito agendado,
 * compra em aberto) que o banco liquidou ou cancelou não volta. Os pendentes guardados que não vieram nesta busca são
 * pedidos pelo id: o que voltar é atualizado; o que o provedor não tem mais sai, como num `transactions/deleted`
 * (IMP-08), e volta sozinho se reaparecer. Falha nessa conferência não apaga nada nem para a sincronização.
 */
async function reconcilePending(provider: ProviderPort, store: StorePort, ownerId: string, account: SyncedAccount, seen: ReadonlySet<string>, counts: SyncCounts) {
  if (!provider.getTransactionsByIds) return;
  const open = (await store.openPendingItems(ownerId, account.providerAccountId)).filter(id => !seen.has(id));
  for (let offset = 0; offset < open.length; offset += IDS_PER_REQUEST) {
    const asked = open.slice(offset, offset + IDS_PER_REQUEST);
    const found = await provider.getTransactionsByIds(account.externalId, asked).catch(() => null);
    if (!found) continue;
    const wanted = new Set(asked);
    const current = found.filter(transaction => wanted.has(transaction.id));
    const items = current.flatMap(transaction => normalizeTransaction(transaction, account.kind) ?? []);
    if (items.length) {
      const stored = await store.syncItems(ownerId, account.providerAccountId, items);
      counts.facts_updated += stored.updated;
      counts.facts_created += stored.created;
    }
    const kept = new Set(current.map(transaction => transaction.id));
    const gone = asked.filter(id => !kept.has(id));
    if (gone.length) counts.removed += await store.markItemsDeleted(ownerId, gone);
  }
}

export async function synchronizeConnection(provider: ProviderPort, store: StorePort, request: SyncRequest): Promise<SyncResult> {
  let connection = 'itemId' in request
    ? await store.upsertConnection(request.ownerId, await provider.getItem(request.itemId))
    : await store.getConnection(request.ownerId, request.connectionId);
  const runId = await store.startSync(request.ownerId, connection.id, request.trigger);
  // Cartão sempre completo (parcelas e faturas mudam de data); conta completa até a primeira sincronização completa.
  const full = !connection.fullBackfillAt;
  const counts: SyncCounts = { items_received: 0, facts_created: 0, facts_updated: 0, skipped: 0, removed: 0, full };
  try {
    const item = await provider.getItem(connection.itemId);
    if ((item.status ?? '').toUpperCase().includes('LOGIN')) throw new Error('pluggy_login_required');
    connection = { ...connection, ...(await store.upsertConnection(request.ownerId, item)) };
    const institution = item.connector?.name?.trim() || 'Banco conectado';
    for (let page = 1; page <= ACCOUNT_PAGE_LIMIT; page += 1) {
      const response = await provider.getAccounts(connection.itemId, page);
      const synced = await store.syncAccounts(request.ownerId, connection.id, response.results.map(account => normalizeAccount(account, institution)));
      for (const account of synced) {
        if (account.kind === 'credit_card' && provider.getBills) {
          // Faturas antes dos lançamentos, para o vencimento oficial chegar junto (COMP-03). Falha aqui não para a sincronização.
          const bills = await provider.getBills(account.externalId).catch(() => []);
          if (bills.length) await store.syncBills(request.ownerId, account.providerAccountId,
            bills.map(bill => ({ externalId: bill.id, ...(bill.dueDate ? { dueDate: bill.dueDate.slice(0, 10) } : {}), payload: bill })));
        }
        const from = account.kind === 'credit_card' || full ? undefined : incrementalFrom(connection.lastSuccessAt);
        let cursor: string | null = null;
        const seen = new Set<string>();
        do {
          const transactions = await provider.getTransactions(account.externalId, from, cursor);
          counts.items_received += transactions.results.length;
          for (const transaction of transactions.results) seen.add(transaction.id);
          const items = transactions.results.flatMap(transaction => {
            const normalized = normalizeTransaction(transaction, account.kind);
            if (!normalized) counts.skipped += 1;
            return normalized ? [normalized] : [];
          });
          if (items.length) {
            const stored = await store.syncItems(request.ownerId, account.providerAccountId, items);
            counts.facts_created += stored.created;
            counts.facts_updated += stored.updated;
          }
          cursor = transactions.next;
        } while (cursor);
        await reconcilePending(provider, store, request.ownerId, account, seen, counts);
      }
      if (!response.results.length || (response.totalPages ? page >= response.totalPages : response.results.length < 100)) break;
    }
    const snapshot = await store.snapshot(request.ownerId);
    const decisions = computeAutoDecisions(snapshot, todayInSaoPaulo(request.now), request.now.toISOString());
    const autoDecisions = decisions.length ? await store.recordAutoDecisions(request.ownerId, decisions) : 0;
    await store.finishSync(runId, counts);
    return { connectionId: connection.id, runId, counts, autoDecisions };
  } catch (error) {
    await store.finishSync(runId, counts, error instanceof Error ? error.message : 'unexpected_error').catch(() => undefined);
    throw error;
  }
}
