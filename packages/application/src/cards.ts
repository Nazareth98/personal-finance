/**
 * Cartões v3 (V3-017): faturas calculadas pelo livro (FAT-01…08), parcelas previstas e as não recebidas (PAR-02…06),
 * compras com competência estimada (COMP-05), limite usado (CON-04) e candidatos para vincular um pagamento.
 */
import {
  abs, accountBalance, addDays, buildLedger, cardStatements, countingProjections, daysBetween, defaultStatement, dueOpenCents, groupPurchases, limitUsage,
  projectInstallments, statementTiming, sum,
  type Account, type Cents, type Competence, type Entry, type IsoDate, type LimitUsage, type ProjectedInstallment, type Statement, type StatementTiming
} from '../../domain/src/v3/index.ts';
import { currentCardCompetences } from './auto-decisions.ts';
import { postedInstallments } from './budgets.ts';
import { natureDecision, type OwnerDecision } from './review.ts';
import { ledgerEntries, settledEntries, type LedgerSnapshot } from './snapshot.ts';

export type StatementView = {
  competence: Competence;
  /** Fatura com linhas ou pagamentos; sem ela, só parcelas previstas. */
  statement?: Statement;
  timing?: StatementTiming;
  lines: Entry[];
  payments: Entry[];
  projected: ProjectedInstallment[];
  projectedCents: Cents;
  /** PAR-04: previstas desta fatura que o banco não mandou (não contam). */
  missing: ProjectedInstallment[];
  /** COMP-05: compras desta fatura com competência estimada (cartão sem ciclo nem fatura do banco). */
  estimatedCount: number;
};

export type CardView = {
  card: Account;
  current: Competence;
  statements: StatementView[];
  initial?: Competence;
  limit: LimitUsage;
  openCents: Cents;
  committedCents: Cents;
};

export type CardsModel = { cards: CardView[]; openCents: Cents; nextDue?: { cardAccountId: string; competence: Competence; dueDate: IsoDate; cents: Cents }; freeCents?: Cents };

/** Vencimento informado pelo banco por fatura (FAT-02): o da primeira linha que o traz. */
function bankDueDates(entries: readonly Entry[], facts: LedgerSnapshot['facts'], cardId: string): Map<Competence, IsoDate> {
  const byFact = new Map(facts.map(fact => [fact.id, fact]));
  const result = new Map<Competence, IsoDate>();
  for (const entry of entries) {
    const due = byFact.get(entry.factId)?.card?.billDueDate;
    if (entry.accountId === cardId && entry.statementCompetence && due && !result.has(entry.statementCompetence)) result.set(entry.statementCompetence, due);
  }
  return result;
}

export function cardsModel(snapshot: LedgerSnapshot, today: IsoDate): CardsModel {
  const entries = ledgerEntries(snapshot);
  const nowByCard = currentCardCompetences(snapshot.accounts, today);
  const all = projectInstallments(groupPurchases(postedInstallments(entries)), nowByCard);
  const cards = snapshot.accounts.filter(account => account.kind === 'credit_card').map((card): CardView => {
    const current = nowByCard.get(card.id)!;
    const statements = cardStatements(card, entries, snapshot.settled, bankDueDates(entries, snapshot.facts, card.id));
    const mine = all.filter(item => item.cardAccountId === card.id);
    const months = [...new Set([...statements.map(item => item.competence), ...mine.filter(item => item.status !== 'cancelled').map(item => item.competence)])].sort();
    const views = months.map((competence): StatementView => {
      const statement = statements.find(item => item.competence === competence);
      const lines = entries.filter(entry => entry.accountId === card.id && entry.statementCompetence === competence && entry.nature !== 'adjustment' && entry.nature !== 'card_payment')
        .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
      const projected = countingProjections(mine).filter(item => item.competence === competence);
      return {
        competence, ...(statement ? { statement, timing: statementTiming(statement, today) } : {}), lines,
        payments: entries.filter(entry => entry.nature === 'card_payment' && entry.link.statement?.cardAccountId === card.id && entry.link.statement.competence === competence),
        projected, projectedCents: sum(projected.map(item => item.amountCents)),
        missing: mine.filter(item => item.status === 'missing' && item.competence === competence),
        estimatedCount: lines.filter(entry => entry.competenceEstimated).length
      };
    });
    const limit = limitUsage(card, statements, mine, current);
    const initial = defaultStatement(statements, current)?.competence ?? views.find(view => view.competence >= current)?.competence;
    return { card, current, statements: views, ...(initial ? { initial } : {}), limit, openCents: dueOpenCents(statements, current).cents,
      committedCents: limit.usedCents };
  });
  const due = cards.flatMap(view => view.statements.filter(item => item.statement && item.statement.openCents > 0n && item.statement.dueDate && item.competence <= view.current)
    .map(item => ({ cardAccountId: view.card.id, competence: item.competence, dueDate: item.statement!.dueDate!, cents: item.statement!.openCents })))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const frees = cards.map(view => view.limit.freeCents).filter((value): value is Cents => value !== undefined);
  return { cards, openCents: sum(cards.map(view => view.openCents)), ...(due[0] ? { nextDue: due[0] } : {}), ...(frees.length ? { freeCents: sum(frees) } : {}) };
}

/**
 * Candidatos a pagamento de uma fatura (vincular à mão): saídas de conta (não cartão) ainda sem fatura, entre 10 dias
 * antes do fechamento e 30 depois do vencimento; valor igual ao pendente primeiro, depois o mais próximo.
 */
export function paymentCandidates(snapshot: LedgerSnapshot, view: StatementView): Entry[] {
  const statement = view.statement;
  const entries = ledgerEntries(snapshot);
  const anchor = statement?.dueDate ?? `${view.competence}-10`;
  const from = addDays(statement?.closingDate ?? addDays(anchor, -10), -10);
  const until = addDays(anchor, 30);
  const target = statement?.openCents ?? 0n;
  const distance = (entry: Entry) => { const diff = abs(entry.amountCents) - target; return diff < 0n ? -diff : diff; };
  return entries.filter(entry => entry.accountKind !== 'credit_card' && entry.amountCents < 0n && entry.id === entry.factId && !entry.link.statement
    && entry.date >= from && entry.date <= until && !['savings_contribution', 'savings_withdrawal', 'reimbursement'].includes(entry.nature))
    .sort((a, b) => Number(distance(a) - distance(b)) || Math.abs(daysBetween(a.date, anchor)) - Math.abs(daysBetween(b.date, anchor)))
    .slice(0, 8);
}

/** FAT-01: o débito passa a ser pagamento desta fatura (neutro, FAT-06). */
export const linkPaymentDecision = (factId: string, cardAccountId: string, competence: Competence): OwnerDecision =>
  natureDecision(factId, { nature: 'card_payment', statement: { cardAccountId, competence } }, 'FAT-01');

export type AccountRowView = { accountId: string; balanceCents: Cents; inCents: Cents; outCents: Cents; lastDate?: IsoDate;
  bill?: { openCents: Cents; competence: Competence; dueDate?: IsoDate; limitCents?: Cents; usedCents: Cents } };
export type AccountsModel = { rows: AccountRowView[]; availableCents: Cents; openBillsCents: Cents; incomeCents: Cents; expenseCents: Cents };

/**
 * Contas v3 (V3-022): saldo = saldo inicial + lançamentos do banco e manuais (CON-01); entradas e saídas do mês na
 * conta; nos cartões, a fatura que o detalhe abre (FAT-08) e o limite (CON-04). Receitas e despesas do mês pelo livro.
 */
export function accountsModel(snapshot: LedgerSnapshot, month: Competence, today: IsoDate): AccountsModel {
  const entries = settledEntries(snapshot);
  const cards = new Map(cardsModel(snapshot, today).cards.map(view => [view.card.id, view]));
  const rows = snapshot.accounts.map((account): AccountRowView => {
    const facts = snapshot.facts.filter(fact => fact.accountId === account.id);
    const ofMonth = facts.filter(fact => fact.date.slice(0, 7) === month);
    const card = cards.get(account.id);
    const statement = card?.statements.find(item => item.competence === card.initial);
    return {
      accountId: account.id, balanceCents: accountBalance(account, snapshot.facts),
      inCents: sum(ofMonth.filter(fact => fact.amountCents > 0n).map(fact => fact.amountCents)),
      outCents: -sum(ofMonth.filter(fact => fact.amountCents < 0n).map(fact => fact.amountCents)),
      ...(facts.length ? { lastDate: facts.reduce((latest, fact) => fact.date > latest ? fact.date : latest, facts[0]!.date) } : {}),
      ...(card ? { bill: { openCents: statement?.statement?.openCents ?? 0n, competence: card.initial ?? card.current,
        ...(statement?.statement?.dueDate ? { dueDate: statement.statement.dueDate } : {}),
        ...(account.limitCents !== undefined ? { limitCents: account.limitCents } : {}), usedCents: card.limit.usedCents } } : {})
    };
  });
  const ofMonth = entries.filter(entry => entry.competence === month);
  return {
    rows,
    availableCents: sum(rows.filter(row => !cards.has(row.accountId)).map(row => row.balanceCents)),
    openBillsCents: sum([...cards.values()].map(view => view.openCents)),
    incomeCents: sum(ofMonth.filter(entry => entry.effect === 'income').map(entry => entry.amountCents)),
    expenseCents: -sum(ofMonth.filter(entry => entry.effect === 'expense').map(entry => entry.amountCents))
  };
}
