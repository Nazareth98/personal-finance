import type { TransactionContract } from './finance.ts';

export type CreditCard = {
  id: string;
  accountId: string;
  closingDay: number;
  dueDay: number;
  creditLimitCents?: bigint;
  /** Disponível informado pelo banco na última sincronização (D-077). */
  availableLimitCents?: bigint;
  limitUpdatedAt?: string;
};
/** `settledAt`: o dono marcou como paga sem o pagamento estar no app (D-076). */
export type CardStatement = { id: string; cardId: string; competence: string; closingDate: string; dueDate: string; settledAt?: string };
export type CardStatementEntry = {
  id: string;
  statementId: string;
  transactionId: string;
  type: 'purchase' | 'refund' | 'payment';
};
export type CardInstallment = {
  id: string;
  cardId: string;
  statementId: string;
  transactionId?: string;
  description: string;
  number: number;
  total: number;
  amountCents: bigint;
  dueCompetence: string;
  status: 'posted' | 'projected' | 'refunded';
};
export type CardStatementSummary = {
  purchasesCents: bigint;
  refundsCents: bigint;
  paymentsCents: bigint;
  openCents: bigint;
  status: 'open' | 'partial' | 'paid'; settledManually: boolean };

type CardCalendar = { closingDay: number; dueDay: number };

function validDay(day: number): boolean {
  return Number.isInteger(day) && day >= 1 && day <= 31;
}

function parseDate(value: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new RangeError('Data de cartão inválida.');
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) throw new RangeError('Data de cartão inválida.');
  return { year, month, day };
}

function monthFromIndex(index: number): { year: number; month: number } {
  return { year: Math.floor(index / 12), month: index % 12 + 1 };
}

function monthIndex(year: number, month: number): number {
  return year * 12 + month - 1;
}

function monthString(index: number): string {
  const { year, month } = monthFromIndex(index);
  return `${year}-${String(month).padStart(2, '0')}`;
}

function calendarDate(index: number, day: number): string {
  const { year, month } = monthFromIndex(index);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
}

function validateCalendar(card: CardCalendar): void {
  if (!validDay(card.closingDay) || !validDay(card.dueDay)) throw new RangeError('Fechamento ou vencimento inválido.');
}

export function cardCompetence(eventDate: string, card: CardCalendar): string {
  validateCalendar(card);
  const event = parseDate(eventDate);
  const closingMonth = monthIndex(event.year, event.month) + (event.day > card.closingDay ? 1 : 0);
  const dueMonth = closingMonth + (card.dueDay <= card.closingDay ? 1 : 0);
  return monthString(dueMonth);
}

/**
 * D-054: a fatura informada pelo banco (billId) vence uma vez, então todas as suas compras ficam na competência
 * da compra mais recente — parcelas chegam com a data da compra original e cairiam numa fatura antiga.
 * shortcut: só enxerga os itens do lote; uma fatura com apenas parcelas antigas no lote fica na competência delas.
 */
export function billCompetences(items: readonly { billId?: string; competence: string }[]): Map<string, string> {
  const result = new Map<string, string>();
  for (const item of items) {
    if (item.billId && item.competence > (result.get(item.billId) ?? '')) result.set(item.billId, item.competence);
  }
  return result;
}

/** Descrição da compra sem o "NN/MM" final. O Itaú grava colado ao nome ("LOJA*X01/10"); outros bancos com espaço. */
export function installmentGroupDescription(description: string): string {
  return description.replace(/\s*\d{1,3}\s*\/\s*\d{1,3}\s*$/u, '').trim().toLocaleLowerCase('pt-BR');
}

/**
 * Parcelas previstas que não valem mais: (1) já existe a parcela realizada da mesma compra no mesmo mês — mesma
 * descrição sem “NN/MM”, mesmo número e total, valor a até R$ 1,00 (a 1ª parcela costuma ter centavos de
 * arredondamento e caía noutro grupo, duplicando as seguintes); (2) a fatura da previsão já passou e o banco não
 * mandou a parcela. Devolve os ids das previsões a apagar.
 */
export function supersededProjections(rows: readonly {
  id: string; status: string; description: string; installmentNumber: number; totalInstallments: number; amountCents: bigint; dueCompetence: string;
}[], currentCompetence: string): string[] {
  const key = (row: (typeof rows)[number]) => `${installmentGroupDescription(row.description)}|${row.totalInstallments}|${row.installmentNumber}|${row.dueCompetence}`;
  const posted = new Map<string, bigint[]>();
  for (const row of rows) if (row.status === 'posted') posted.set(key(row), [...(posted.get(key(row)) ?? []), row.amountCents]);
  const close = (a: bigint, b: bigint) => (a > b ? a - b : b - a) <= 100n;
  return rows.filter(row => row.status === 'projected'
    && (row.dueCompetence < currentCompetence || (posted.get(key(row)) ?? []).some(amount => close(amount, row.amountCents))))
    .map(row => row.id);
}

/**
 * Parcelas futuras ainda sem fatura (billId): alguns bancos (Itaú via MeuPluggy) mandam todas as parcelas de uma
 * compra nova de uma vez, com a data da compra. Pela data, as dez cairiam na mesma fatura. Quando duas ou mais
 * parcelas da mesma compra (mesmo grupo, total e data) chegam juntas sem fatura, a parcela N vai para a fatura da
 * data mais N-1 meses. Com fatura informada, vale a fatura; parcelas com datas espaçadas ficam como vieram.
 * Devolve a competência de cada item, na mesma ordem.
 */
export function spreadSameDayInstallments(items: readonly {
  groupKey: string; eventDate: string; competence: string; billed: boolean; installmentNumber?: number; totalInstallments?: number;
}[]): string[] {
  const bucket = (item: (typeof items)[number]) => `${item.groupKey}|${item.totalInstallments}|${item.eventDate}`;
  const numbers = new Map<string, Set<number>>();
  for (const item of items) {
    if (item.billed || !item.installmentNumber || !item.totalInstallments || item.totalInstallments < 2) continue;
    const key = bucket(item);
    numbers.set(key, (numbers.get(key) ?? new Set()).add(item.installmentNumber));
  }
  return items.map(item => {
    if (item.billed || !item.installmentNumber || !item.totalInstallments) return item.competence;
    return (numbers.get(bucket(item))?.size ?? 0) > 1 ? addCompetenceMonths(item.competence, item.installmentNumber - 1) : item.competence;
  });
}

export function cardStatementDates(competence: string, card: CardCalendar): { closingDate: string; dueDate: string } {
  validateCalendar(card);
  const match = /^(\d{4})-(\d{2})$/.exec(competence);
  if (!match) throw new RangeError('Competência de fatura inválida.');
  const dueMonth = monthIndex(Number(match[1]), Number(match[2]));
  const closingMonth = dueMonth - (card.dueDay <= card.closingDay ? 1 : 0);
  return { closingDate: calendarDate(closingMonth, card.closingDay), dueDate: calendarDate(dueMonth, card.dueDay) };
}

export function addCompetenceMonths(competence: string, offset: number): string {
  if (!Number.isInteger(offset)) throw new RangeError('Deslocamento de competência inválido.');
  const match = /^(\d{4})-(\d{2})$/.exec(competence);
  if (!match) throw new RangeError('Competência inválida.');
  return monthString(monthIndex(Number(match[1]), Number(match[2])) + offset);
}

export function projectInstallments(
  firstCompetence: string,
  currentNumber: number,
  total: number,
  installmentAmountCents: bigint
): { number: number; dueCompetence: string; amountCents: bigint; status: 'posted' | 'projected' }[] {
  if (!Number.isInteger(currentNumber) || !Number.isInteger(total) || currentNumber < 1 || total < currentNumber || total > 120) {
    throw new RangeError('Parcelamento inválido.');
  }
  if (installmentAmountCents <= 0n) throw new RangeError('Valor da parcela inválido.');
  return Array.from({ length: total - currentNumber + 1 }, (_, offset) => ({
    number: currentNumber + offset,
    dueCompetence: addCompetenceMonths(firstCompetence, offset),
    amountCents: installmentAmountCents,
    status: offset === 0 ? 'posted' : 'projected'
  }));
}

export function cardStatementSummary(
  statement: CardStatement,
  entries: readonly CardStatementEntry[],
  transactions: readonly TransactionContract[]
): CardStatementSummary {
  const transactionsById = new Map(transactions.map(transaction => [transaction.id, transaction]));
  let purchasesCents = 0n;
  let refundsCents = 0n;
  let paymentsCents = 0n;
  for (const entry of entries.filter(item => item.statementId === statement.id)) {
    const transaction = transactionsById.get(entry.transactionId);
    if (!transaction) throw new RangeError('Entrada de fatura sem lançamento.');
    const magnitude = transaction.amountCents < 0n ? -transaction.amountCents : transaction.amountCents;
    if (entry.type === 'purchase') purchasesCents += magnitude;
    if (entry.type === 'refund') refundsCents += magnitude;
    if (entry.type === 'payment') paymentsCents += magnitude;
  }
  const settled = refundsCents + paymentsCents;
  const remaining = purchasesCents > settled ? purchasesCents - settled : 0n;
  const settledManually = Boolean(statement.settledAt) && remaining > 0n;
  const openCents = settledManually ? 0n : remaining;
  const status = (openCents === 0n && purchasesCents > 0n) || settledManually ? 'paid' : paymentsCents > 0n ? 'partial' : 'open';
  return { purchasesCents, refundsCents, paymentsCents, openCents, status, settledManually };
}
