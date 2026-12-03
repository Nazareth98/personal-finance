/**
 * R1 — Competência: em que mês o dinheiro conta. Uma só função (`competences`, COMP-08) para o lote inteiro, porque
 * cartão depende das outras compras da mesma fatura (COMP-03) e das parcelas que chegaram juntas (COMP-04).
 */
import { addMonths, competenceOfDate, dayOf, type Competence, type IsoDate } from './core.ts';
import type { AccountKind } from './importing.ts';
import { purchaseDescription } from './installments.ts';

export type CardCycle = { closingDay: number; dueDay: number };

function requireCycle(cycle: CardCycle) {
  for (const day of [cycle.closingDay, cycle.dueDay]) if (!Number.isInteger(day) || day < 1 || day > 31) throw new RangeError('Fechamento ou vencimento inválido.');
}

/** COMP-02: até o fechamento, fecha no mês; depois, no seguinte; competência = mês do vencimento dessa fatura. */
export function cycleCompetence(date: IsoDate, cycle: CardCycle): Competence {
  requireCycle(cycle);
  const month = competenceOfDate(date);
  const closing = Number(date.slice(8, 10)) > Math.min(cycle.closingDay, Number(dayOf(month, 31).slice(8, 10))) ? addMonths(month, 1) : month;
  return cycle.dueDay <= cycle.closingDay ? addMonths(closing, 1) : closing;
}

/** FAT-02: fechamento e vencimento de uma competência; vencimento do banco vence o do ciclo. */
export function statementDates(competence: Competence, cycle: CardCycle, bankDueDate?: IsoDate): { closingDate: IsoDate; dueDate: IsoDate } {
  requireCycle(cycle);
  const closingMonth = cycle.dueDay <= cycle.closingDay ? addMonths(competence, -1) : competence;
  return { closingDate: dayOf(closingMonth, cycle.closingDay), dueDate: bankDueDate ?? dayOf(competence, cycle.dueDay) };
}

export type CompetenceAccount = { kind: AccountKind; cycle?: CardCycle };
export type CompetenceItem = {
  id: string;
  accountId: string;
  date: IsoDate;
  description: string;
  /** Fatura informada pelo banco (COMP-03). */
  billId?: string;
  billDueDate?: IsoDate;
  installment?: { number: number; total: number };
  /** Estorno ou reembolso ligado: conta na competência do lançamento original (COMP-06, REE-02). */
  linkedToId?: string;
};
export type CompetenceRule = 'COMP-01' | 'COMP-02' | 'COMP-03' | 'COMP-04' | 'COMP-05' | 'COMP-06';
export type CompetenceResult = { competence: Competence; estimated: boolean; rule: CompetenceRule };

/** COMP-08: competência de todos os itens de uma vez. Contas não cartão e manuais seguem a mesma regra (COMP-07). */
export function competences(items: readonly CompetenceItem[], accounts: ReadonlyMap<string, CompetenceAccount>): Map<string, CompetenceResult> {
  const result = new Map<string, CompetenceResult>();
  const card = (item: CompetenceItem) => accounts.get(item.accountId)?.kind === 'credit_card';
  const own = (item: CompetenceItem): CompetenceResult => {
    const account = accounts.get(item.accountId);
    if (account?.kind !== 'credit_card') return { competence: competenceOfDate(item.date), estimated: false, rule: 'COMP-01' };
    if (item.billDueDate) return { competence: competenceOfDate(item.billDueDate), estimated: false, rule: 'COMP-03' };
    if (!account.cycle) return { competence: addMonths(competenceOfDate(item.date), 1), estimated: true, rule: 'COMP-05' };
    return { competence: cycleCompetence(item.date, account.cycle), estimated: false, rule: 'COMP-02' };
  };
  for (const item of items) result.set(item.id, own(item));

  // COMP-03 sem vencimento: a fatura do banco vence uma vez, na maior competência entre as compras dela.
  const byBill = new Map<string, CompetenceResult>();
  for (const item of items) {
    if (!card(item) || !item.billId || item.billDueDate) continue;
    const key = `${item.accountId}|${item.billId}`;
    const current = result.get(item.id)!;
    const best = byBill.get(key);
    if (!best || current.competence > best.competence) byBill.set(key, current);
  }
  for (const item of items) {
    const best = item.billId && !item.billDueDate ? byBill.get(`${item.accountId}|${item.billId}`) : undefined;
    if (best && card(item)) result.set(item.id, { ...best, rule: best.estimated ? 'COMP-05' : 'COMP-03' });
  }

  // COMP-04: várias parcelas da mesma compra, sem fatura, com a mesma data → a parcela N vai N − 1 meses à frente.
  const numbers = new Map<string, Set<number>>();
  const spreadKey = (item: CompetenceItem) => `${item.accountId}|${purchaseDescription(item.description)}|${item.installment!.total}|${item.date}`;
  const spreadable = (item: CompetenceItem) => card(item) && !item.billId && !item.billDueDate && item.installment && item.installment.total > 1;
  for (const item of items) if (spreadable(item)) numbers.set(spreadKey(item), (numbers.get(spreadKey(item)) ?? new Set()).add(item.installment!.number));
  for (const item of items) {
    if (!spreadable(item) || (numbers.get(spreadKey(item))?.size ?? 0) < 2) continue;
    const base = result.get(item.id)!;
    result.set(item.id, { competence: addMonths(base.competence, item.installment!.number - 1), estimated: base.estimated, rule: 'COMP-04' });
  }

  // COMP-06 / REE-02: estorno e reembolso ligados herdam a competência do original (um nível, sem ciclos).
  for (const item of items) {
    const target = item.linkedToId ? result.get(item.linkedToId) : undefined;
    if (target) result.set(item.id, { competence: target.competence, estimated: target.estimated, rule: 'COMP-06' });
  }
  return result;
}
