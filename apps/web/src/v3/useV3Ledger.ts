import { useCallback, useEffect, useState } from 'react';
import { fromSnapshotJson, type LedgerSnapshot, type ManualPlan, type OwnerDecision } from '@personal-finance/application';
import type { V3LedgerRepository } from './contracts';

export type V3LedgerState = {
  snapshot: LedgerSnapshot | null;
  savingsBoxes: { id: string; name: string }[];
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
};

export function useV3Ledger(repository?: V3LedgerRepository): V3LedgerState {
  const [snapshot, setSnapshot] = useState<LedgerSnapshot | null>(null);
  const [savingsBoxes, setSavingsBoxes] = useState<{ id: string; name: string }[]>([]);
  const [status, setStatus] = useState<V3LedgerState['status']>(repository ? 'loading' : 'idle');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!repository) return;
    const [json, boxes] = await Promise.all([repository.loadSnapshot(), repository.loadSavingsBoxes()]);
    setSnapshot(fromSnapshotJson(json));
    setSavingsBoxes(boxes);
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

  return { snapshot, savingsBoxes, status, error, reload, refresh, decide, createEntries, deleteManual };
}
