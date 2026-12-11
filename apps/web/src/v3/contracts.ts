import type { ManualPlan, OwnerDecision, SnapshotJson } from '@personal-finance/application';
import type { Budget, FixedItem, SavingsBox } from '@personal-finance/domain/v3';

/** Livro v3 lido e escrito pelo dono (V3-010/V3-013). As telas migradas usam isto no lugar do livro provisório. */
export interface V3LedgerRepository {
  loadSnapshot(): Promise<SnapshotJson>;
  /** V3-015: caixinhas ativas, metas e categorias de receita recorrente (o snapshot só traz o que a sincronização usa). */
  loadSavingsBoxes(): Promise<SavingsBox[]>;
  loadBudgets(): Promise<Budget[]>;
  loadRecurringIncomeCategories(): Promise<string[]>;
  saveBudget(categoryId: string, monthlyLimitCents: bigint | null): Promise<void>;
  /** Sem id, cria (FIX-01) e devolve o id novo. */
  saveFixedItem(item: Omit<FixedItem, 'id'> & { id?: string }): Promise<string>;
  saveSavingsBox(box: Omit<SavingsBox, 'id'> & { id?: string }): Promise<void>;
  archiveSavingsBox(id: string): Promise<void>;
  /** V3-017: ciclo do cartão (CON-03) e fatura marcada como paga (FAT-07). */
  setCardCycle(accountId: string, closingDay: number, dueDay: number, limitCents?: bigint): Promise<void>;
  setStatementSettled(cardAccountId: string, competence: string, settled: boolean): Promise<void>;
  /** CLA-06: regras e correções aprendidas, em JSON. */
  exportRules(): Promise<unknown>;
  recordDecisions(rows: readonly OwnerDecision[]): Promise<void>;
  /** CLA-03: alias aprendido ao confirmar categoria. */
  saveAlias(categoryId: string, value: string, weightBasisPoints: number): Promise<void>;
  /** V3-014: lançamentos manuais e decisões numa só transação. */
  createManualEntries(plan: ManualPlan): Promise<void>;
  deleteManualFact(factId: string): Promise<void>;
}
