import type { SupabaseClient } from '@supabase/supabase-js';
import type { Category, FinancialAccount } from '@personal-finance/domain';
import type { LedgerData, LedgerRepository, SelfTransferResult } from './contracts';

type ProfileRow = { holder_name: string | null; review_start_date: string | null };
type AccountRow = { id: string; name: string; kind: FinancialAccount['type']; opening_balance_cents: number | string };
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
    const [profile, accounts, categories] = await Promise.all([
      this.client.from('profile').select('holder_name,review_start_date').maybeSingle(),
      this.client.from('accounts').select('id,name,kind,opening_balance_cents').is('archived_at', null).order('created_at'),
      this.client.from('categories').select('id,system,name,applicability,icon_key,color_key,sort_order,archived_at').order('sort_order')
    ]);
    const error = profile.error ?? accounts.error ?? categories.error;
    if (error) throw error;
    const profileRow = profile.data as ProfileRow | null;
    return {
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

  createAccount = notYet; updateAccount = notYet; archiveAccount = notYet;
  createCategory = notYet; updateCategory = notYet; moveCategory = notYet; archiveCategory = notYet; deleteCategory = notYet;
  createManualTransaction = notYet; saveCategoryBudget = notYet; deleteCategoryBudget = notYet;
  createSavingsBox = notYet; updateSavingsBox = notYet; deleteSavingsBox = notYet; createSavingsMovement = notYet; linkSavingsMovement = notYet;
  confirmClassification = notYet; confirmTransactionSemantics = notYet; configureCreditCard = notYet; linkCardPayment = notYet;
  setStatementSettled = notYet; createFixedItem = notYet; setTransactionFixedItem = notYet; updateFixedItem = notYet;
  setFixedItemEnded = notYet; setFixedItemExpected = notYet;
}
