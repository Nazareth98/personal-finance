/** R3 — Fatura: calculada a partir das linhas do cartão e dos pagamentos vinculados (FAT-01…08, CON-04). */
import { abs, daysBetween, explained, sum, type Cents, type Competence, type Explained, type IsoDate, type Part } from './core.ts';
import { cycleCompetence, statementDates } from './competence.ts';
import { countingProjections, type ProjectedInstallment } from './installments.ts';
import type { Account, Entry, StatementRef } from './ledger.ts';
import { normalizeText } from './text.ts';

export const statementKey = (ref: StatementRef): string => `${ref.cardAccountId}|${ref.competence}`;

export type StatementStatus = 'open' | 'partial' | 'paid';
export type Statement = {
  cardAccountId: string;
  competence: Competence;
  closingDate?: IsoDate;
  dueDate?: IsoDate;
  purchasesCents: Cents;
  refundsCents: Cents;
  paymentsCents: Cents;
  /** Pendente: compras − estornos − pagamentos, nunca negativo; zero se marcada como paga. */
  openCents: Cents;
  status: StatementStatus;
  settledManually: boolean;
  /** GER-07: compras, estornos e pagamentos que formam o pendente. */
  composition: Explained;
};

/** Linha que entra na fatura: no cartão, tudo exceto ajuste e espelho de pagamento (IMP-05). */
const onStatement = (entry: Entry) => entry.accountKind === 'credit_card' && entry.nature !== 'adjustment' && entry.nature !== 'card_payment';

/**
 * FAT-01/FAT-03: fatura de um cartão numa competência. Compras e estornos pela fatura em que a linha aparece; pagamentos
 * pelos vínculos. `settled`: chaves das faturas marcadas como pagas por você (FAT-07).
 */
export function buildStatement(card: Account, competence: Competence, entries: readonly Entry[], settled: ReadonlySet<string> = new Set(), bankDueDate?: IsoDate): Statement {
  const lines = entries.filter(entry => onStatement(entry) && entry.accountId === card.id && entry.statementCompetence === competence);
  const payments = entries.filter(entry => entry.nature === 'card_payment' && entry.link.statement?.cardAccountId === card.id && entry.link.statement.competence === competence);
  const parts: Part[] = [
    ...lines.map(entry => ({ label: entry.description, cents: -entry.amountCents, origin: 'transaction' as const, rule: entry.amountCents < 0n ? 'FAT-01:compra' : 'FAT-01:estorno', refId: entry.id })),
    ...payments.map(entry => ({ label: entry.description, cents: -abs(entry.amountCents), origin: 'transaction' as const, rule: 'FAT-01:pagamento', refId: entry.id }))
  ];
  const purchasesCents = sum(lines.filter(entry => entry.amountCents < 0n).map(entry => -entry.amountCents));
  const refundsCents = sum(lines.filter(entry => entry.amountCents > 0n).map(entry => entry.amountCents));
  const paymentsCents = sum(payments.map(entry => abs(entry.amountCents)));
  const remaining = purchasesCents - refundsCents - paymentsCents;
  const settledManually = settled.has(statementKey({ cardAccountId: card.id, competence })) && remaining > 0n;
  const openCents = settledManually || remaining < 0n ? 0n : remaining;
  const status: StatementStatus = settledManually || (openCents === 0n && purchasesCents > 0n) ? 'paid' : paymentsCents > 0n ? 'partial' : 'open';
  const dates = card.cycle ? statementDates(competence, card.cycle, bankDueDate) : bankDueDate ? { dueDate: bankDueDate } : {};
  return { cardAccountId: card.id, competence, ...dates, purchasesCents, refundsCents, paymentsCents, openCents, status, settledManually, composition: explained(parts) };
}

/** Faturas de um cartão: toda competência com linha ou pagamento, em ordem. */
export function cardStatements(card: Account, entries: readonly Entry[], settled?: ReadonlySet<string>, bankDueDates: ReadonlyMap<string, IsoDate> = new Map()): Statement[] {
  const months = new Set<Competence>();
  for (const entry of entries) {
    if (onStatement(entry) && entry.accountId === card.id && entry.statementCompetence) months.add(entry.statementCompetence);
    if (entry.link.statement?.cardAccountId === card.id) months.add(entry.link.statement.competence);
  }
  return [...months].sort().map(month => buildStatement(card, month, entries, settled, bankDueDates.get(month)));
}

/** Competência de uma compra feita hoje no cartão: a “fatura atual”. Sem ciclo, mês seguinte (COMP-05). */
export function currentStatementCompetence(card: Account, today: IsoDate): Competence {
  return card.cycle ? cycleCompetence(today, card.cycle) : cycleCompetence(today, { closingDay: 31, dueDay: 1 });
}

export type StatementTiming = { tone: 'paid' | 'open' | 'closed' | 'overdue'; days: number };
/** FAT-03: situação em relação a hoje: aberta (dias até fechar), fechada (dias até vencer), vencida (dias), paga. */
export function statementTiming(statement: Statement, today: IsoDate): StatementTiming {
  if (statement.status === 'paid') return { tone: 'paid', days: 0 };
  if (statement.closingDate && today < statement.closingDate) return { tone: 'open', days: daysBetween(today, statement.closingDate) };
  if (!statement.dueDate || today <= statement.dueDate) return { tone: 'closed', days: statement.dueDate ? daysBetween(today, statement.dueDate) : 0 };
  return { tone: 'overdue', days: daysBetween(statement.dueDate, today) };
}

/** FAT-04: faturas em aberto = pendente das faturas até a atual; futuras (só parcelas) ficam de fora. */
export function dueOpenCents(statements: readonly Statement[], current: Competence): Explained {
  return explained(statements.filter(statement => statement.competence <= current && statement.openCents > 0n)
    .map(statement => ({ label: `Fatura ${statement.competence}`, cents: statement.openCents, origin: 'transaction' as const, rule: 'FAT-04', refId: statementKey(statement) })));
}

/** FAT-08: abre na pendente mais antiga até a atual; senão a atual; senão a última até a atual; senão a primeira. */
export function defaultStatement(statements: readonly Statement[], current: Competence): Statement | undefined {
  return statements.find(statement => statement.openCents > 0n && statement.competence <= current)
    ?? statements.find(statement => statement.competence === current)
    ?? [...statements].reverse().find(statement => statement.competence <= current)
    ?? statements[0];
}

export type LimitUsage = { usedCents: Cents; source: 'bank' | 'estimate'; freeCents?: Cents };
/** CON-04: usado = limite − disponível do banco; sem isso, estimativa = pendente até a atual + parcelas previstas. */
export function limitUsage(card: Account, statements: readonly Statement[], projections: readonly ProjectedInstallment[], current: Competence): LimitUsage {
  if (card.limitCents !== undefined && card.availableCents !== undefined) {
    return { usedCents: card.limitCents - card.availableCents, source: 'bank', freeCents: card.availableCents };
  }
  const used = dueOpenCents(statements, current).cents + sum(countingProjections(projections).filter(item => item.cardAccountId === card.id).map(item => item.amountCents));
  return { usedCents: used, source: 'estimate', ...(card.limitCents !== undefined ? { freeCents: card.limitCents - used } : {}) };
}

/**
 * FAT-05: débito de conta com boleto/fatura/cartão vira pagamento da fatura do mesmo banco (mesma conexão) que vence entre
 * 3 dias antes e 40 depois, com evidência (pendente igual ao pago ou linha neutra do cartão de mesmo valor entre 20 dias
 * antes e 5 depois). A de vencimento mais próximo; empate ou nada → `undefined` (fica para a Revisão).
 */
export function matchCardPayment(payment: Entry, accounts: readonly Account[], statementsByCard: ReadonlyMap<string, readonly Statement[]>, entries: readonly Entry[]): StatementRef | undefined {
  if (payment.accountKind === 'credit_card' || payment.amountCents >= 0n || payment.natureAuthor === 'owner') return undefined;
  if (!/\b(?:boleto|fatura|cartao)\b/.test(normalizeText(payment.description))) return undefined;
  const connection = accounts.find(account => account.id === payment.accountId)?.connectionId;
  if (!connection) return undefined;
  const paid = abs(payment.amountCents);
  const evidence: { ref: StatementRef; distance: number }[] = [];
  for (const card of accounts.filter(account => account.kind === 'credit_card' && account.connectionId === connection)) {
    for (const statement of statementsByCard.get(card.id) ?? []) {
      if (!statement.dueDate) continue;
      const distance = daysBetween(payment.date, statement.dueDate);
      if (distance < -3 || distance > 40) continue;
      const neutralLine = entries.some(entry => entry.accountId === card.id && entry.nature === 'adjustment' && abs(entry.amountCents) === paid
        && daysBetween(payment.date, entry.date) >= -20 && daysBetween(payment.date, entry.date) <= 5);
      if (statement.openCents === paid || neutralLine) evidence.push({ ref: { cardAccountId: card.id, competence: statement.competence }, distance });
    }
  }
  const nearest = Math.min(...evidence.map(item => item.distance));
  const best = evidence.filter(item => item.distance === nearest);
  return best.length === 1 ? best[0]!.ref : undefined;
}
