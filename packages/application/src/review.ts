/**
 * Revisão v3 (V3-013): pendências (REV-02), sugestões em aba própria (REV-03) e as decisões do dono que cada ação grava
 * (REV-05). Pura: recebe o livro carregado e devolve o que a tela mostra; quem grava é o adapter.
 */
import {
  abs, buildLedger, competenceOfDate, currentDecision, inReviewPeriod, learnAlias, manualDuplicateSuggestions, normalizeText,
  pendingReason, receivables, recentMedian, reviewable, suggestReimbursements,
  type Cents, type Entry, type IsoDate, type NatureValue, type ReviewPeriod
} from '../../domain/src/v3/index.ts';
import { ledgerEntries, type DecisionRow, type LedgerSnapshot } from './snapshot.ts';

export type FixedSuggestion = { entry: Entry; fixedItemId: string; outOfRange: boolean; usualCents?: Cents };
export type CardPixSuggestion = { entry: Entry; transferCents: Cents; interestCents: Cents; interestCategoryId?: string; value: NatureValue };
export type ReimbursementSuggestion = { entry: Entry; expense: Entry; pendingCents: Cents };
export type DuplicateSuggestion = { entry: Entry; manual: Entry };

export type ReviewModel = {
  /** Livro inteiro (sem divisão de reembolso), para seletores e históricos. */
  entries: Entry[];
  pending: { link: Entry[]; category: Entry[] };
  suggestions: { fixed: FixedSuggestion[]; cardPix: CardPixSuggestion[]; reimbursement: ReimbursementSuggestion[]; duplicate: DuplicateSuggestion[]; refund: Entry[] };
  suggestionCount: number;
  /** Revisados no período (decididos pelo app ou por você). */
  history: Entry[];
  /** Pendências antes do início da revisão (REV-04). */
  earlierPending: number;
};

const byDateDesc = (a: Entry, b: Entry) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id);

export function reviewModel(snapshot: LedgerSnapshot, today: IsoDate, period: ReviewPeriod = {}): ReviewModel {
  const entries = ledgerEntries(snapshot);
  const inPeriod = (entry: Entry) => inReviewPeriod(entry, period);
  const byFact = new Map(entries.map(entry => [entry.id, entry]));
  const candidates = reviewable(entries).filter(entry => !entry.id.endsWith(':rest'));
  const pendingAll = candidates.filter(entry => pendingReason(entry));
  const pending = pendingAll.filter(inPeriod).sort(byDateDesc);

  const current = competenceOfDate(today);
  const fixed = entries.filter(entry => entry.fixedState === 'suggested' && entry.fixedItemId && entry.source === 'pluggy' && inPeriod(entry)).map(entry => {
    const reason = currentDecision(snapshot.decisions.get(entry.factId)?.fixed)?.reason ?? '';
    // A mediana é do histórico do fixo, sem o próprio lançamento sugerido (FIX-03).
    const usual = recentMedian(entries.filter(other => other.factId !== entry.factId), entry.fixedItemId!, current).cents;
    return { entry, fixedItemId: entry.fixedItemId!, outOfRange: reason.endsWith('fora-da-faixa'), ...(usual !== undefined ? { usualCents: usual } : {}) };
  }).sort((a, b) => byDateDesc(a.entry, b.entry));

  const cardPix = entries.filter(entry => entry.id.endsWith(':transfer') && entry.natureAuthor === 'auto' && inPeriod(entry)).flatMap(entry => {
    const value = currentDecision(snapshot.decisions.get(entry.factId)?.nature)?.value;
    if (!value?.split) return [];
    const rest = byFact.get(`${entry.factId}:rest`);
    return [{ entry, transferCents: abs(entry.amountCents), interestCents: rest ? abs(rest.amountCents) : 0n,
      ...(rest?.categoryId ? { interestCategoryId: rest.categoryId } : {}), value }];
  }).sort((a, b) => byDateDesc(a.entry, b.entry));

  const plain = new Map(entries.filter(entry => entry.id === entry.factId).map(entry => [entry.factId, entry]));
  const reimbursement = suggestReimbursements(entries, receivables(entries, snapshot.decisions)).flatMap(item => {
    const entry = plain.get(item.factId); const expense = plain.get(item.expenseFactId);
    const pendingCents = receivables(entries, snapshot.decisions).find(receivable => receivable.expenseFactId === item.expenseFactId)?.pendingCents ?? 0n;
    return entry && expense && inPeriod(entry) ? [{ entry, expense, pendingCents }] : [];
  });

  const duplicate = manualDuplicateSuggestions({ facts: snapshot.facts, decisions: snapshot.decisions }).flatMap(item => {
    const entry = plain.get(item.importedFactId); const manual = plain.get(item.manualFactId);
    return entry && manual && inPeriod(entry) ? [{ entry, manual }] : [];
  });

  const refund = entries.filter(entry => entry.source === 'pluggy' && entry.nature === 'refund' && !entry.link.linkedToFactId
    && entry.natureAuthor !== 'owner' && inPeriod(entry)).sort(byDateDesc);

  const suggestions = { fixed, cardPix, reimbursement, duplicate, refund };
  return {
    entries,
    pending: { link: pending.filter(entry => pendingReason(entry) === 'link'), category: pending.filter(entry => pendingReason(entry) === 'category') },
    suggestions,
    suggestionCount: fixed.length + cardPix.length + reimbursement.length + duplicate.length + refund.length,
    history: candidates.filter(entry => inPeriod(entry) && !pendingReason(entry)).sort(byDateDesc),
    earlierPending: period.startDate ? pendingAll.filter(entry => !inPeriod(entry)).length : 0
  };
}

/** Linha para `record_decisions` (o banco grava como `owner`). */
export type OwnerDecision = Omit<DecisionRow, 'author' | 'created_at'>;

const REASON = 'REV';

/** Natureza escolhida por você, com o vínculo que ela exige. */
export function natureDecision(factId: string, value: NatureValue, reason = REASON): OwnerDecision {
  return {
    fact_id: factId, kind: 'nature', reason, nature: value.nature,
    ...(value.counterpartFactId ? { counterpart_fact_id: value.counterpartFactId } : {}),
    ...(value.outsideApp ? { outside_app: true } : {}),
    ...(value.statement ? { statement_card_account_id: value.statement.cardAccountId, statement_competence: value.statement.competence } : {}),
    ...(value.savingsBoxId ? { savings_box_id: value.savingsBoxId } : {}),
    ...(value.linkedToFactId ? { linked_to_fact_id: value.linkedToFactId } : {}),
    ...(value.split ? { split_transfer_cents: value.split.ownTransferCents.toString(), split_category_id: value.split.restCategoryId } : {})
  };
}

/** FIX-01/FIX-03: vínculo com um fixo; `null` desfaz (e recusa a sugestão para este lançamento). */
export const fixedDecision = (factId: string, fixedItemId: string | null): OwnerDecision => ({ fact_id: factId, kind: 'fixed', reason: REASON, fixed_item_id: fixedItemId });

export const categoryDecision = (factId: string, categoryId: string): OwnerDecision => ({ fact_id: factId, kind: 'category', reason: REASON, category_id: categoryId });

/** CLA-03: alias aprendido ao confirmar (descrição normalizada inteira, peso 90%). */
export function aliasFor(description: string, categoryId: string): { value: string; weightBasisPoints: number } | undefined {
  const rule = learnAlias([], description, categoryId, 'novo')[0];
  return rule && normalizeText(description) ? { value: rule.value, weightBasisPoints: rule.weightBasisPoints } : undefined;
}

/** Ações da aba Sugestões: confirmar vira decisão sua; recusar também (REV-05). */
export const suggestionDecisions = {
  fixed: (item: FixedSuggestion, accept: boolean): OwnerDecision[] =>
    [{ fact_id: item.entry.factId, kind: 'fixed', reason: REASON, fixed_item_id: accept ? item.fixedItemId : null }],
  cardPix: (item: CardPixSuggestion, accept: boolean): OwnerDecision[] =>
    [natureDecision(item.entry.factId, accept ? item.value : { nature: 'expense' })],
  reimbursement: (item: ReimbursementSuggestion, accept: boolean): OwnerDecision[] =>
    [natureDecision(item.entry.factId, accept ? { nature: 'reimbursement', linkedToFactId: item.expense.factId } : { nature: 'income' })],
  duplicate: (item: DuplicateSuggestion, accept: boolean): OwnerDecision[] =>
    [{ fact_id: item.entry.factId, kind: 'same_as', reason: REASON, same_as_fact_id: accept ? item.manual.factId : null }],
  /** Estorno: “Deixar assim” confirma sem compra; ligar passa a compra escolhida. */
  refund: (entry: Entry, purchaseFactId?: string): OwnerDecision[] =>
    [natureDecision(entry.factId, { nature: 'refund', ...(purchaseFactId ? { linkedToFactId: purchaseFactId } : {}) })]
};

/** Histórico de um lançamento (fato x decisões), do mais antigo ao mais novo. */
export function decisionHistory(snapshot: LedgerSnapshot, factId: string): { kind: 'nature' | 'category' | 'fixed' | 'receivable' | 'sameAs'; author: 'owner' | 'auto'; at: string; reason?: string; value: unknown }[] {
  const decisions = snapshot.decisions.get(factId) ?? {};
  return (['nature', 'category', 'fixed', 'receivable', 'sameAs'] as const).flatMap(kind => (decisions[kind] ?? [])
    .map(item => ({ kind, author: item.author, at: item.at, ...(item.reason ? { reason: item.reason } : {}), value: item.value as unknown })))
    .sort((a, b) => a.at.localeCompare(b.at));
}
