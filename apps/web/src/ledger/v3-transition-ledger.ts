import type { SupabaseClient } from '@supabase/supabase-js';
import type { Category, FinancialAccount } from '@personal-finance/domain';
import { buildLedger } from '@personal-finance/domain/v3';
import { categoryDecision, fromSnapshotJson } from '@personal-finance/application';
import type { AccountDraft, AccountUpdate, CategoryArchiveDraft, CategoryDraft, CategoryUpdate, LedgerData, LedgerRepository, SelfTransferResult } from './contracts';
import { SupabaseV3LedgerRepository } from '../v3/supabase-v3';

type ProfileRow = { holder_name: string | null; review_start_date: string | null };
type AccountRow = { id: string; name: string; kind: FinancialAccount['type']; opening_balance_cents: number | string; connection_id: string | null };
type CategoryRow = {
  id: string; system: boolean; name: string; applicability: Category['applicability']; icon_key: Category['iconKey'];
  color_key: Category['colorKey']; sort_order: number; archived_at: string | null;
};

/** Ação de tela que ainda não foi migrada para a v3 (V3-010). */
export class NotInV3Yet extends Error {
  constructor() { super('not_in_v3_yet'); }
}
const notYet = (): never => { throw new NotInV3Yet(); };

/**
 * Livro provisório da fase 5 (V3-010): lê perfil, contas e categorias da v3 e devolve o resto vazio, para o app abrir
 * sem erro enquanto cada tela é migrada para o domínio v3. Lançamentos aparecem quando a tela correspondente migrar.
 */
export class V3TransitionLedgerRepository implements LedgerRepository {
  constructor(private readonly client: SupabaseClient) {}

  async load(): Promise<LedgerData> {
    const [profile, accounts, categories, connections] = await Promise.all([
      this.client.from('profile').select('holder_name,review_start_date').maybeSingle(),
      this.client.from('accounts').select('id,name,kind,opening_balance_cents,connection_id').is('archived_at', null).order('created_at'),
      this.client.from('categories').select('id,system,name,applicability,icon_key,color_key,sort_order,archived_at').order('sort_order'),
      // Logo do banco (D-052): a instituição vem da conexão da conta. Sem ela (conta manual), fica o monograma.
      this.client.from('connections').select('id,connector_id,institution_name')
    ]);
    const error = profile.error ?? accounts.error ?? categories.error;
    if (error) throw error;
    const profileRow = profile.data as ProfileRow | null;
    const byConnection = new Map(((connections.error ? [] : connections.data ?? []) as { id: string; connector_id: number | null; institution_name: string | null }[])
      .map(row => [row.id, row]));
    const institutions = ((accounts.data ?? []) as AccountRow[]).flatMap(row => {
      const connection = row.connection_id ? byConnection.get(row.connection_id) : undefined;
      return connection?.institution_name ? [{ accountId: row.id, name: connection.institution_name, ...(connection.connector_id ? { connectorId: connection.connector_id } : {}) }] : [];
    });
    return {
      institutions,
      reviewStartDate: profileRow?.review_start_date ?? null,
      ...(profileRow?.holder_name ? { holderName: profileRow.holder_name } : {}),
      accounts: ((accounts.data ?? []) as AccountRow[]).map(row => ({
        id: row.id, name: row.name, type: row.kind, openingBalanceCents: BigInt(row.opening_balance_cents)
      })),
      categories: ((categories.data ?? []) as CategoryRow[]).map(row => ({
        id: row.id, name: row.name, type: row.system ? 'system' : 'custom', applicability: row.applicability, iconKey: row.icon_key,
        colorKey: row.color_key, sortOrder: row.sort_order, ...(row.archived_at ? { archivedAt: row.archived_at } : {}), dependencyCount: 0
      })),
      budgets: [], savingsBoxes: [], savingsMovements: [], transactions: [], links: [], classifications: [], semanticOverrides: [],
      reviewHistory: [], creditCards: [], cardStatements: [], cardStatementEntries: [], cardInstallments: [], fixedItems: [], fixedItemLinks: []
    };
  }

  async setReviewStartDate(date: string | null): Promise<void> {
    const { error } = await this.client.rpc('set_review_start', { p_date: date });
    if (error) throw error;
  }

  async setHolderName(name: string): Promise<SelfTransferResult> {
    const { error } = await this.client.rpc('set_holder_name', { p_name: name });
    if (error) throw error;
    return { paired: 0, neutralized: 0 };
  }

  private async rpc(name: string, args: Record<string, unknown>): Promise<void> {
    const { error } = await this.client.rpc(name, args);
    if (error) throw error;
  }

  /* Contas e categorias pelas RPCs v3 (V3-018). */
  createAccount(draft: AccountDraft): Promise<void> {
    return this.rpc('create_manual_account', { p_name: draft.name.trim(), p_kind: draft.type, p_opening_balance_cents: draft.openingBalanceCents.toString() });
  }
  updateAccount(accountId: string, update: AccountUpdate): Promise<void> {
    return this.rpc('update_account', { p_account_id: accountId, p_name: update.name.trim(), p_opening_balance_cents: update.openingBalanceCents.toString() });
  }
  archiveAccount(accountId: string): Promise<void> { return this.rpc('set_account_archived', { p_account_id: accountId, p_archived: true }); }
  createCategory(draft: CategoryDraft): Promise<void> {
    return this.rpc('create_category', { p_name: draft.name.trim(), p_applicability: draft.applicability, p_icon_key: draft.iconKey, p_color_key: draft.colorKey });
  }
  updateCategory(categoryId: string, update: CategoryUpdate): Promise<void> {
    return this.rpc('update_category', { p_category_id: categoryId, p_name: update.name.trim(), p_icon_key: update.iconKey, p_color_key: update.colorKey });
  }
  deleteCategory(categoryId: string): Promise<void> { return this.rpc('delete_category', { p_category_id: categoryId }); }

  /** Troca a posição com a vizinha entre as personalizadas (as do sistema ficam como estão). */
  async moveCategory(categoryId: string, direction: -1 | 1): Promise<void> {
    const { data, error } = await this.client.from('categories').select('id,system,archived_at,sort_order').order('sort_order');
    if (error) throw error;
    const ids = ((data ?? []) as { id: string; system: boolean; archived_at: string | null }[]).filter(row => !row.system && !row.archived_at).map(row => row.id);
    const index = ids.indexOf(categoryId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target]!, ids[index]!];
    await this.rpc('set_category_order', { p_category_ids: ids });
  }

  /** Arquivar; com substituta, os lançamentos que estão nela passam para a outra como decisão sua (append-only). */
  async archiveCategory(draft: CategoryArchiveDraft): Promise<void> {
    if (draft.replacementCategoryId) {
      const v3 = new SupabaseV3LedgerRepository(this.client);
      const snapshot = fromSnapshotJson(await v3.loadSnapshot());
      const entries = buildLedger({ accounts: snapshot.accounts, facts: snapshot.facts, decisions: snapshot.decisions, categories: snapshot.categories });
      const facts = [...new Set(entries.filter(entry => entry.categoryId === draft.categoryId && entry.categoryState !== 'none').map(entry => entry.factId))];
      await v3.recordDecisions(facts.map(factId => categoryDecision(factId, draft.replacementCategoryId!)));
    }
    await this.rpc('set_category_archived', { p_category_id: draft.categoryId, p_archived: true });
  }

  createManualTransaction = notYet; saveCategoryBudget = notYet; deleteCategoryBudget = notYet;
  createSavingsBox = notYet; updateSavingsBox = notYet; deleteSavingsBox = notYet; createSavingsMovement = notYet; linkSavingsMovement = notYet;
  confirmClassification = notYet; confirmTransactionSemantics = notYet; configureCreditCard = notYet; linkCardPayment = notYet;
  setStatementSettled = notYet; createFixedItem = notYet; setTransactionFixedItem = notYet; updateFixedItem = notYet;
  setFixedItemEnded = notYet; setFixedItemExpected = notYet;
}
