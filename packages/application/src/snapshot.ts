/**
 * Conversões entre o JSON do banco (snapshot e linhas de decisão) e os tipos do domínio. Puras, usadas por qualquer
 * adapter (Edge Functions agora, web na fase 5). Centavos chegam e saem como texto.
 */
import type {
  Account, CategoryValue, ClassificationRule, Decided, Effect, Entry, Fact, FactDecisions, FixedItem, NatureValue
} from '../../domain/src/v3/index.ts';
import { buildLedger, settleReimbursements, statementKey } from '../../domain/src/v3/index.ts';

export type DecisionRow = {
  fact_id: string; kind: 'nature' | 'category' | 'fixed' | 'receivable' | 'same_as'; author: 'owner' | 'auto'; created_at: string; reason?: string | null;
  nature?: NatureValue['nature'] | null; counterpart_fact_id?: string | null; outside_app?: boolean | null; awaiting_counterpart?: boolean | null;
  statement_card_account_id?: string | null; statement_competence?: string | null; savings_box_id?: string | null; linked_to_fact_id?: string | null;
  split_transfer_cents?: string | null; split_category_id?: string | null; category_id?: string | null; confidence_bp?: number | null;
  explanation?: unknown; fixed_item_id?: string | null; receivable_cents?: string | null; receivable_bp?: number | null; same_as_fact_id?: string | null;
};

export type SnapshotJson = {
  profile?: { holder_name?: string | null } | null;
  accounts: { id: string; kind: Account['kind']; bank_id?: number | null; connection_id?: string | null; closing_day?: number | null; due_day?: number | null;
    limit_cents?: string | null; available_cents?: string | null;
    /** Só a web lê (views do dono): nome e saldo inicial da conta (CON-01). */
    name?: string | null; opening_balance_cents?: string | null }[];
  categories: { id: string; applicability: Effect }[];
  rules: { id: string; category_id: string; kind: ClassificationRule['kind']; value: string; weight_bp: number }[];
  fixed_items: { id: string; name: string; nature: 'income' | 'expense'; category_id?: string | null; match_key: string; expected_cents?: string | null; ended_at?: string | null }[];
  facts: { id: string; account_id: string; source: 'pluggy' | 'manual'; description: string; amount_cents: string; date: string;
    provider_category?: string | null; operation_type?: string | null; merchant?: string | null; bill_external_id?: string | null; bill_due_date?: string | null;
    installment_number?: number | null; installment_total?: number | null; original_fact_id?: string | null }[];
  decisions: DecisionRow[];
  statement_marks: { card_account_id: string; competence: string }[];
};

export type LedgerSnapshot = {
  holderName?: string;
  accounts: Account[];
  categories: Map<string, Effect>;
  rules: ClassificationRule[];
  fixedItems: FixedItem[];
  facts: Fact[];
  decisions: Map<string, FactDecisions>;
  settled: Set<string>;
};

const big = (value: string | null | undefined) => (value === null || value === undefined ? undefined : BigInt(value));
const has = <T>(value: T | null | undefined): value is T => value !== null && value !== undefined;

export function natureValueOf(row: DecisionRow): NatureValue {
  return {
    nature: row.nature!,
    ...(has(row.counterpart_fact_id) ? { counterpartFactId: row.counterpart_fact_id } : {}),
    ...(row.outside_app ? { outsideApp: true } : {}),
    ...(row.awaiting_counterpart ? { awaitingCounterpart: true } : {}),
    ...(has(row.statement_card_account_id) && has(row.statement_competence) ? { statement: { cardAccountId: row.statement_card_account_id, competence: row.statement_competence } } : {}),
    ...(has(row.savings_box_id) ? { savingsBoxId: row.savings_box_id } : {}),
    ...(has(row.linked_to_fact_id) ? { linkedToFactId: row.linked_to_fact_id } : {}),
    ...(has(row.split_transfer_cents) && has(row.split_category_id) ? { split: { ownTransferCents: BigInt(row.split_transfer_cents), restCategoryId: row.split_category_id } } : {})
  };
}

/** Linhas de decisão → histórico por fato e tipo, na ordem em que foram gravadas. */
export function decisionsFromRows(rows: readonly DecisionRow[]): Map<string, FactDecisions> {
  const result = new Map<string, { [K in keyof FactDecisions]-?: NonNullable<FactDecisions[K]>[number][] }>();
  for (const row of [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const current = result.get(row.fact_id) ?? { nature: [], category: [], fixed: [], receivable: [], sameAs: [] };
    const meta = { author: row.author, at: row.created_at, ...(row.reason ? { reason: row.reason } : {}) };
    if (row.kind === 'nature') current.nature.push({ ...meta, value: natureValueOf(row) });
    if (row.kind === 'category' && row.category_id) current.category.push({ ...meta, value: { categoryId: row.category_id, ...(has(row.confidence_bp) ? { confidence: row.confidence_bp } : {}) } });
    if (row.kind === 'fixed') current.fixed.push({ ...meta, value: row.fixed_item_id ? { fixedItemId: row.fixed_item_id } : null });
    if (row.kind === 'receivable') current.receivable.push({ ...meta, value: has(row.receivable_cents) ? { cents: BigInt(row.receivable_cents) } : has(row.receivable_bp) ? { basisPoints: row.receivable_bp } : null });
    if (row.kind === 'same_as') current.sameAs.push({ ...meta, value: row.same_as_fact_id ? { manualFactId: row.same_as_fact_id } : null });
    result.set(row.fact_id, current);
  }
  return result as Map<string, FactDecisions>;
}

export function fromSnapshotJson(json: SnapshotJson): LedgerSnapshot {
  const accounts: Account[] = json.accounts.map(row => ({
    id: row.id, kind: row.kind, ...(has(row.bank_id) ? { bankId: row.bank_id } : {}), ...(has(row.connection_id) ? { connectionId: row.connection_id } : {}),
    ...(has(row.closing_day) && has(row.due_day) ? { cycle: { closingDay: row.closing_day, dueDay: row.due_day } } : {}),
    ...(has(row.limit_cents) ? { limitCents: BigInt(row.limit_cents) } : {}), ...(has(row.available_cents) ? { availableCents: BigInt(row.available_cents) } : {}),
    ...(has(row.name) ? { name: row.name } : {}), ...(has(row.opening_balance_cents) ? { openingBalanceCents: BigInt(row.opening_balance_cents) } : {})
  }));
  const facts: Fact[] = json.facts.map(row => {
    const card = {
      ...(has(row.bill_external_id) ? { billId: row.bill_external_id } : {}), ...(has(row.bill_due_date) ? { billDueDate: row.bill_due_date } : {}),
      ...(has(row.installment_number) && has(row.installment_total) ? { installment: { number: row.installment_number, total: row.installment_total } } : {}),
      ...(has(row.original_fact_id) ? { originalFactId: row.original_fact_id } : {})
    };
    return { id: row.id, accountId: row.account_id, source: row.source, description: row.description, amountCents: BigInt(row.amount_cents), date: row.date,
      ...(has(row.provider_category) ? { providerCategory: row.provider_category } : {}), ...(has(row.operation_type) ? { operationType: row.operation_type } : {}), ...(has(row.merchant) ? { merchant: row.merchant } : {}),
      ...(Object.keys(card).length ? { card } : {}) };
  });
  return {
    ...(json.profile?.holder_name ? { holderName: json.profile.holder_name } : {}),
    accounts,
    categories: new Map(json.categories.map(row => [row.id, row.applicability])),
    rules: json.rules.map(row => ({ id: row.id, categoryId: row.category_id, kind: row.kind, value: row.value, weightBasisPoints: row.weight_bp })),
    fixedItems: json.fixed_items.map(row => ({ id: row.id, name: row.name, nature: row.nature, matchKey: row.match_key,
      ...(has(row.category_id) ? { categoryId: row.category_id } : {}), ...(has(big(row.expected_cents)) ? { expectedCents: big(row.expected_cents)! } : {}),
      ...(has(row.ended_at) ? { endedAt: row.ended_at } : {}) })),
    facts,
    decisions: decisionsFromRows(json.decisions),
    settled: new Set(json.statement_marks.map(row => statementKey({ cardAccountId: row.card_account_id, competence: row.competence })))
  };
}

export type AutoDecision =
  | { factId: string; kind: 'nature'; reason: string; value: NatureValue }
  | { factId: string; kind: 'category'; reason: string; value: CategoryValue; explanation?: unknown }
  | { factId: string; kind: 'fixed'; reason: string; value: { fixedItemId: string } };

/** Decisão automática → linha para `internal_record_auto_decisions`. */
export function autoDecisionRow(decision: AutoDecision): Record<string, unknown> {
  const base = { fact_id: decision.factId, kind: decision.kind, reason: decision.reason };
  if (decision.kind === 'category') {
    return { ...base, category_id: decision.value.categoryId, confidence_bp: decision.value.confidence ?? null, explanation: decision.explanation ?? null };
  }
  if (decision.kind === 'fixed') return { ...base, fixed_item_id: decision.value.fixedItemId };
  const value = decision.value;
  return { ...base, nature: value.nature, counterpart_fact_id: value.counterpartFactId ?? null, outside_app: value.outsideApp ?? null,
    awaiting_counterpart: value.awaitingCounterpart ?? null, statement_card_account_id: value.statement?.cardAccountId ?? null,
    statement_competence: value.statement?.competence ?? null, savings_box_id: value.savingsBoxId ?? null, linked_to_fact_id: value.linkedToFactId ?? null,
    split_transfer_cents: value.split ? value.split.ownTransferCents.toString() : null, split_category_id: value.split?.restCategoryId ?? null };
}

/** Comparação estável de valores com bigint (para não gravar a mesma decisão automática de novo). */
export const sameValue = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a, (_, value) => (typeof value === 'bigint' ? value.toString() : value)) === JSON.stringify(b, (_, value) => (typeof value === 'bigint' ? value.toString() : value));

export type { Decided };

/*
 * Livro em cache por snapshot (desempenho): cada tela pedia buildLedger várias vezes para o mesmo snapshot. Um snapshot
 * novo (depois de sincronizar ou decidir) é outro objeto, então o cache nunca fica velho. As listas são só leitura.
 */
const entriesCache = new WeakMap<LedgerSnapshot, Entry[]>();
const settledCache = new WeakMap<LedgerSnapshot, Entry[]>();

/** Livro do snapshot (buildLedger), calculado uma vez. */
export function ledgerEntries(snapshot: LedgerSnapshot): Entry[] {
  let entries = entriesCache.get(snapshot);
  if (!entries) {
    entries = buildLedger({ accounts: snapshot.accounts, facts: snapshot.facts, decisions: snapshot.decisions, categories: snapshot.categories });
    entriesCache.set(snapshot, entries);
  }
  return entries;
}

/** Livro com reembolsos abatendo as despesas (REE-01), calculado uma vez. */
export function settledEntries(snapshot: LedgerSnapshot): Entry[] {
  let entries = settledCache.get(snapshot);
  if (!entries) {
    entries = settleReimbursements(ledgerEntries(snapshot));
    settledCache.set(snapshot, entries);
  }
  return entries;
}
