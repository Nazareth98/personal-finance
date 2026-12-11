import { useCallback, useEffect, useState } from 'react';
import { fromSnapshotJson, type LedgerSnapshot, type ManualPlan, type OwnerDecision } from '@personal-finance/application';
import type { Budget, FixedItem, SavingsBox } from '@personal-finance/domain/v3';
import type { V3LedgerRepository } from './contracts';

export type V3LedgerState = {
  snapshot: LedgerSnapshot | null;
  savingsBoxes: SavingsBox[];
  budgets: Budget[];
  recurringIncome: ReadonlySet<string>;
  status: 'idle' | 'loading' | 'success' | 'error';
  error: string;
  reload: () => Promise<void>;
  /** Recarrega sem voltar ao carregamento (depois de sincronizar ou decidir). */
  refresh: () => Promise<void>;
  /** Grava decisões do dono (e o alias aprendido, se houver) e recarrega o livro. */
  decide: (rows: readonly OwnerDecision[], alias?: { categoryId: string; value: string; weightBasisPoints: number }) => Promise<void>;
  /** V3-014: grava lançamentos manuais (com as decisões) e recarrega. */
  createEntries: (plan: ManualPlan) => Promise<void>;
  deleteManual: (factId: string) => Promise<void>;
  /** V3-015: metas, fixos e caixinhas. */
  saveBudget: (categoryId: string, monthlyLimitCents: bigint | null) => Promise<void>;
  saveFixedItem: (item: FixedItem) => Promise<void>;
  /** FIX-01: cria o fixo e grava as decisões de vínculo numa recarga só. */
  createFixedItem: (item: Omit<FixedItem, 'id'>, link: (id: string) => readonly OwnerDecision[], rows?: readonly OwnerDecision[], alias?: { categoryId: string; value: string; weightBasisPoints: number }) => Promise<void>;
  saveSavingsBox: (box: Omit<SavingsBox, 'id'> & { id?: string }) => Promise<void>;
  archiveSavingsBox: (id: string) => Promise<void>;
  setCardCycle: (accountId: string, closingDay: number, dueDay: number, limitCents?: bigint) => Promise<void>;
  setStatementSettled: (cardAccountId: string, competence: string, settled: boolean) => Promise<void>;
  exportRules: () => Promise<unknown>;
};

export function useV3Ledger(repository?: V3LedgerRepository): V3LedgerState {
  const [snapshot, setSnapshot] = useState<LedgerSnapshot | null>(null);
  const [savingsBoxes, setSavingsBoxes] = useState<SavingsBox[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [recurringIncome, setRecurringIncome] = useState<ReadonlySet<string>>(new Set());
  const [status, setStatus] = useState<V3LedgerState['status']>(repository ? 'loading' : 'idle');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!repository) return;
    const [json, boxes, goals, recurring] = await Promise.all([repository.loadSnapshot(), repository.loadSavingsBoxes(), repository.loadBudgets(),
      repository.loadRecurringIncomeCategories()]);
    setSnapshot(fromSnapshotJson(json));
    setSavingsBoxes(boxes);
    setBudgets(goals);
    setRecurringIncome(new Set(recurring));
  }, [repository]);

  const reload = useCallback(async () => {
    if (!repository) return;
    setStatus('loading'); setError('');
    try { await load(); setStatus('success'); }
    catch { setError('Não foi possível carregar seus lançamentos.'); setStatus('error'); }
  }, [repository, load]);

  const refresh = useCallback(async () => {
    try { await load(); setStatus('success'); } catch { /* mantém o que está na tela */ }
  }, [load]);

  useEffect(() => { void reload(); }, [reload]);

  async function decide(rows: readonly OwnerDecision[], alias?: { categoryId: string; value: string; weightBasisPoints: number }) {
    if (!repository) throw new Error('v3 ledger missing');
    await repository.recordDecisions(rows);
    if (alias) await repository.saveAlias(alias.categoryId, alias.value, alias.weightBasisPoints);
    await refresh();
  }

  async function createEntries(plan: ManualPlan) {
    if (!repository) throw new Error('v3 ledger missing');
    await repository.createManualEntries(plan);
    await refresh();
  }

  async function deleteManual(factId: string) {
    if (!repository) throw new Error('v3 ledger missing');
    await repository.deleteManualFact(factId);
    await refresh();
  }

  const after = (action: (repo: V3LedgerRepository) => Promise<void>) => async () => {
    if (!repository) throw new Error('v3 ledger missing');
    await action(repository);
    await refresh();
  };
  const saveBudget = (categoryId: string, cents: bigint | null) => after(repo => repo.saveBudget(categoryId, cents))();
  const saveFixedItem = (item: FixedItem) => after(async repo => { await repo.saveFixedItem(item); })();
  const createFixedItem: V3LedgerState['createFixedItem'] = (item, link, rows = [], alias) => after(async repo => {
    const id = await repo.saveFixedItem(item);
    await repo.recordDecisions([...rows, ...link(id)]);
    if (alias) await repo.saveAlias(alias.categoryId, alias.value, alias.weightBasisPoints);
  })();
  const saveSavingsBox = (box: Omit<SavingsBox, 'id'> & { id?: string }) => after(repo => repo.saveSavingsBox(box))();
  const archiveSavingsBox = (id: string) => after(repo => repo.archiveSavingsBox(id))();
  const setCardCycle = (accountId: string, closingDay: number, dueDay: number, limitCents?: bigint) => after(repo => repo.setCardCycle(accountId, closingDay, dueDay, limitCents))();
  const setStatementSettled = (cardAccountId: string, competence: string, settled: boolean) => after(repo => repo.setStatementSettled(cardAccountId, competence, settled))();

  return { snapshot, savingsBoxes, budgets, recurringIncome, status, error, reload, refresh, decide, createEntries, deleteManual,
    saveBudget, saveFixedItem, createFixedItem, saveSavingsBox, archiveSavingsBox, setCardCycle, setStatementSettled,
    exportRules: async () => { if (!repository) throw new Error('v3 ledger missing'); return repository.exportRules(); } };
}
