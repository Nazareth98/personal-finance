import type { ManualPlan, OwnerDecision, SnapshotJson } from '@personal-finance/application';

/** Livro v3 lido e escrito pelo dono (V3-010/V3-013). As telas migradas usam isto no lugar do livro provisório. */
export interface V3LedgerRepository {
  loadSnapshot(): Promise<SnapshotJson>;
  /** Caixinhas para os seletores (o snapshot só traz o que o domínio usa). */
  loadSavingsBoxes(): Promise<{ id: string; name: string }[]>;
  recordDecisions(rows: readonly OwnerDecision[]): Promise<void>;
  /** CLA-03: alias aprendido ao confirmar categoria. */
  saveAlias(categoryId: string, value: string, weightBasisPoints: number): Promise<void>;
  /** V3-014: lançamentos manuais e decisões numa só transação. */
  createManualEntries(plan: ManualPlan): Promise<void>;
  deleteManualFact(factId: string): Promise<void>;
}
