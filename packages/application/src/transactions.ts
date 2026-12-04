/**
 * Transações v3 (V3-014): lista com as marcas da v3 (sugerido, a receber, estimado, manual, parcela, ajuste) e os
 * planos que a Nova movimentação e o painel do lançamento gravam. Pura; quem grava é o adapter.
 */
import {
  abs, buildLedger, currentDecision, receivables, settleReimbursements, sum,
  type Cents, type Entry, type IsoDate, type Receivable
} from '../../domain/src/v3/index.ts';
import { natureDecision, categoryDecision, type OwnerDecision } from './review.ts';
import type { LedgerSnapshot } from './snapshot.ts';

export type TransactionRow = {
  entry: Entry;
  /** SUG-01: categoria ou fixo sugerido, ainda não confirmado. */
  suggested: boolean;
  receivable?: Receivable;
  /** Lançamento que este reembolso abate (REE-01). */
  reimburses?: Entry;
  /** Lançamento que este ajuste corrige (LIV-07). */
  adjusts?: Entry;
  /** Ajustes ligados a este lançamento. */
  adjustments: Entry[];
};

export type TransactionFilter = 'all' | 'suggested' | 'receivable' | 'estimated' | 'manual';
export type TransactionQuery = { filter?: TransactionFilter; period?: string; text?: string; accountId?: string; categoryId?: string };

export function transactionRows(snapshot: LedgerSnapshot): TransactionRow[] {
  const entries = buildLedger({ accounts: snapshot.accounts, facts: snapshot.facts, decisions: snapshot.decisions, categories: snapshot.categories });
  const byFact = new Map(entries.filter(entry => entry.id === entry.factId).map(entry => [entry.factId, entry]));
  const pending = new Map(receivables(entries, snapshot.decisions).map(item => [item.expenseFactId, item]));
  const adjustmentsOf = new Map<string, Entry[]>();
  const adjusted = new Map<string, Entry>();
  for (const entry of entries) {
    const linked = entry.source === 'manual' && (entry.nature === 'expense' || entry.nature === 'income') ? entry.link.linkedToFactId : undefined;
    const original = linked ? byFact.get(linked) : undefined;
    if (!original) continue;
    adjusted.set(entry.id, original);
    adjustmentsOf.set(original.factId, [...(adjustmentsOf.get(original.factId) ?? []), entry]);
  }
  return entries.map(entry => {
    const reimburses = entry.nature === 'reimbursement' && entry.link.linkedToFactId ? byFact.get(entry.link.linkedToFactId) : undefined;
    return {
      entry,
      suggested: entry.categoryState === 'suggested' || entry.fixedState === 'suggested',
      ...(entry.id === entry.factId && pending.get(entry.factId) ? { receivable: pending.get(entry.factId)! } : {}),
      ...(reimburses ? { reimburses } : {}),
      ...(adjusted.get(entry.id) ? { adjusts: adjusted.get(entry.id)! } : {}),
      adjustments: adjustmentsOf.get(entry.factId) ?? []
    };
  }).sort((a, b) => b.entry.date.localeCompare(a.entry.date) || (b.entry.occurredAt ?? '').localeCompare(a.entry.occurredAt ?? '') || a.entry.id.localeCompare(b.entry.id));
}

const inPeriod = (entry: Entry, period?: string) => !period || (period.length === 4 ? entry.competence.startsWith(`${period}-`) : entry.competence === period);

export function filterRows(rows: readonly TransactionRow[], query: TransactionQuery): TransactionRow[] {
  const text = query.text?.trim().toLocaleLowerCase('pt-BR');
  return rows.filter(row => inPeriod(row.entry, query.period)
    && (!text || row.entry.description.toLocaleLowerCase('pt-BR').includes(text))
    && (!query.accountId || row.entry.accountId === query.accountId)
    && (!query.categoryId || (query.categoryId === 'uncategorized' ? row.entry.effect !== 'neutral' && row.entry.categoryState === 'none' : row.entry.categoryId === query.categoryId))
    && (query.filter === undefined || query.filter === 'all'
      || (query.filter === 'suggested' && row.suggested)
      || (query.filter === 'receivable' && Boolean(row.receivable && row.receivable.pendingCents > 0n))
      || (query.filter === 'estimated' && row.entry.competenceEstimated)
      || (query.filter === 'manual' && row.entry.source === 'manual')));
}

export type PeriodTotals = { incomeCents: Cents; expenseCents: Cents; suggestedExpenseCents: Cents; netCents: Cents; receivableCents: Cents; receivableCount: number };

/** Totais do que está na lista: reembolsos abatem a despesa (REE-01), sugestões entram e ficam à parte (SUG-01). */
export function periodTotals(rows: readonly TransactionRow[]): PeriodTotals {
  const settled = settleReimbursements(rows.map(row => row.entry));
  const income = settled.filter(entry => entry.effect === 'income');
  const expense = settled.filter(entry => entry.effect === 'expense');
  const incomeCents = sum(income.map(entry => entry.amountCents));
  const expenseCents = -sum(expense.map(entry => entry.amountCents));
  const open = rows.filter(row => row.receivable && row.receivable.pendingCents > 0n);
  return {
    incomeCents, expenseCents, netCents: incomeCents - expenseCents,
    suggestedExpenseCents: -sum(expense.filter(entry => entry.categoryState === 'suggested').map(entry => entry.amountCents)),
    receivableCents: sum(open.map(row => row.receivable!.pendingCents)), receivableCount: open.length
  };
}

/* ---------- Nova movimentação, rateio e ajuste ---------- */

export type ManualFactRow = { id: string; account_id: string; date: IsoDate; amount_cents: string; description: string; installment_number?: number; installment_total?: number };
export type ManualPlan = { facts: ManualFactRow[]; decisions: OwnerDecision[] };
export type Split = { cents?: Cents; basisPoints?: number };

export type ManualDraft =
  | { kind: 'expense' | 'income'; accountId: string; date: IsoDate; description: string; amountCents: Cents; categoryId: string; installments?: number; split?: Split }
  | { kind: 'own_transfer'; accountId: string; date: IsoDate; description: string; amountCents: Cents; target: { accountId: string } | 'outside' }
  | SavingsDraft;
type SavingsDraft = { kind: 'savings_contribution' | 'savings_withdrawal'; accountId: string; date: IsoDate; description: string; amountCents: Cents; savingsBoxId: string };
const isSavings = (draft: ManualDraft): draft is SavingsDraft => draft.kind === 'savings_contribution' || draft.kind === 'savings_withdrawal';

const MANUAL = 'LIV-08';

/** REE-03: valor ou percentual a receber de volta (vazio = sem rateio). */
export const splitDecision = (factId: string, split: Split | null): OwnerDecision => ({
  fact_id: factId, kind: 'receivable', reason: 'REE-03',
  ...(split?.cents ? { receivable_cents: split.cents.toString() } : split?.basisPoints ? { receivable_bp: split.basisPoints } : {})
});

/**
 * LIV-08: o que a Nova movimentação grava. Parcelada grava só a 1ª parcela (V3-014): as demais são previstas (PAR-02); a
 * 1ª leva os centavos do arredondamento. Transferência cria os dois lados ligados, ou um só para conta fora do app.
 */
export function manualPlan(draft: ManualDraft, newId: () => string): ManualPlan {
  const amount = abs(draft.amountCents);
  const description = draft.description.trim();
  if (draft.kind === 'own_transfer') {
    const out = newId();
    const outFact: ManualFactRow = { id: out, account_id: draft.accountId, date: draft.date, amount_cents: (-amount).toString(), description };
    if (draft.target === 'outside') return { facts: [outFact], decisions: [natureDecision(out, { nature: 'own_transfer', outsideApp: true }, MANUAL)] };
    const into = newId();
    return {
      facts: [outFact, { id: into, account_id: draft.target.accountId, date: draft.date, amount_cents: amount.toString(), description }],
      decisions: [natureDecision(out, { nature: 'own_transfer', counterpartFactId: into }, MANUAL), natureDecision(into, { nature: 'own_transfer', counterpartFactId: out }, MANUAL)]
    };
  }
  if (isSavings(draft)) {
    // CAI-02: aporte sai da conta, resgate volta para ela; o vínculo com a caixinha vem junto.
    const id = newId();
    return { facts: [{ id, account_id: draft.accountId, date: draft.date, amount_cents: (draft.kind === 'savings_contribution' ? -amount : amount).toString(), description }],
      decisions: [natureDecision(id, { nature: draft.kind, savingsBoxId: draft.savingsBoxId }, MANUAL)] };
  }
  const id = newId();
  const parts = draft.kind === 'expense' && draft.installments && draft.installments > 1 ? draft.installments : 1;
  const each = amount / BigInt(parts);
  const first = amount - each * BigInt(parts - 1);
  const signed = draft.kind === 'expense' ? -first : first;
  const decisions = [natureDecision(id, { nature: draft.kind }, MANUAL), categoryDecision(id, draft.categoryId)];
  if (draft.kind === 'expense' && draft.split && (draft.split.cents || draft.split.basisPoints)) decisions.push(splitDecision(id, draft.split));
  return {
    facts: [{ id, account_id: draft.accountId, date: draft.date, amount_cents: signed.toString(), description,
      ...(parts > 1 ? { installment_number: 1, installment_total: parts } : {}) }],
    decisions
  };
}

/**
 * LIV-07 (V3-014): ajuste para o lançamento passar a valer `targetCents` (com sinal), contando os ajustes que já tem. Manual separado, ligado ao original,
 * mesma conta e data, com a natureza e a categoria dele. Sem diferença, não há o que gravar.
 */
export function adjustmentPlan(row: TransactionRow, targetCents: Cents, newId: () => string): ManualPlan | undefined {
  const original = row.entry;
  const diff = targetCents - adjustedAmount(row);
  if (diff === 0n) return undefined;
  const id = newId();
  const nature = original.nature === 'income' ? 'income' : 'expense';
  return {
    facts: [{ id, account_id: original.accountId, date: original.date, amount_cents: diff.toString(), description: `Ajuste: ${original.description}`.slice(0, 120) }],
    decisions: [natureDecision(id, { nature, linkedToFactId: original.factId }, 'LIV-07'),
      ...(original.categoryId && original.categoryState !== 'none' ? [categoryDecision(id, original.categoryId)] : [])]
  };
}

/** Valor que o lançamento já tem com os ajustes ligados a ele. */
export const adjustedAmount = (row: TransactionRow): Cents => row.entry.amountCents + sum(row.adjustments.map(entry => entry.amountCents));

/** Rateio vigente de uma despesa (para editar). */
export function currentSplit(snapshot: LedgerSnapshot, factId: string): Split | undefined {
  const value = currentDecision(snapshot.decisions.get(factId)?.receivable)?.value;
  return value ? { ...(value.cents !== undefined ? { cents: value.cents } : {}), ...(value.basisPoints !== undefined ? { basisPoints: value.basisPoints } : {}) } : undefined;
}
