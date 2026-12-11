/**
 * Decisões automáticas depois de cada sincronização: vínculos (LIV-02/04/05/06, FAT-05), categoria (IMP-06, CLA-02) e
 * provável fixo (FIX-03). Só propõe onde o dono não decidiu (GER-03) e só o que mudou em relação à automática vigente.
 */
import {
  abs, buildLedger, cardStatements, classify, daysBetween, normalizeText, competenceOfDate, currentDecision, currentStatementCompetence, initialNature, matchCardPayment, probableFixed,
  proposeCardFundedPix, proposeOwnTransfers, proposeRefundLinks, recognizeByBank, withProposals,
  type Account, type Entry, type FactDecisions, type Proposal, type Statement
} from '../../domain/src/v3/index.ts';
import { sameValue, type AutoDecision, type LedgerSnapshot } from './snapshot.ts';

/** Categoria de juros usada na divisão do Pix no crédito (LIV-05): categoria do sistema “Tarifas e juros”. */
export const INTEREST_CATEGORY = 'fees_interest';

const ownerDecided = (decisions: ReadonlyMap<string, FactDecisions>, factId: string, kind: keyof FactDecisions) =>
  decisions.get(factId)?.[kind]?.some(item => item.author === 'owner') ?? false;

function firstPerFact(proposals: readonly Proposal[]): Proposal[] {
  const seen = new Set<string>();
  return proposals.filter(proposal => !seen.has(proposal.factId) && Boolean(seen.add(proposal.factId)));
}

function ledgerOf(snapshot: LedgerSnapshot, decisions: ReadonlyMap<string, FactDecisions>): Entry[] {
  return buildLedger({ accounts: snapshot.accounts, facts: snapshot.facts, decisions, categories: snapshot.categories });
}

const RETRACTED = ':retirada';

/**
 * V3-012: vínculo automático que a regra atual não propõe mais volta à natureza inicial, com uma decisão `auto` nova
 * (o histórico fica). Só mexe nos motivos indicados e nunca onde o dono decidiu (GER-03).
 */
function retractions(snapshot: LedgerSnapshot, proposed: readonly Proposal[], reasons: RegExp): Proposal[] {
  const decisions = snapshot.decisions;
  const kinds = new Map(snapshot.accounts.map(account => [account.id, account.kind]));
  const still = new Set(proposed.map(proposal => proposal.factId));
  return snapshot.facts.flatMap(fact => {
    const current = currentDecision(decisions.get(fact.id)?.nature);
    const kind = kinds.get(fact.accountId);
    if (!current || !kind || current.author !== 'auto' || still.has(fact.id) || !current.reason || current.reason.endsWith(RETRACTED) || !reasons.test(current.reason)) return [];
    return [{ factId: fact.id, value: { nature: initialNature(fact, kind) }, reason: `${current.reason}${RETRACTED}` }];
  });
}

/** Linha neutra do cartão (espelho do pagamento) que serve de evidência ao FAT-05 para este pagamento. */
const evidenceLine = (lines: readonly Entry[], payment: Entry, cardId: string, used: ReadonlySet<string>) =>
  lines.find(line => line.accountId === cardId && line.nature === 'adjustment' && !used.has(line.id) && abs(line.amountCents) === abs(payment.amountCents)
    && daysBetween(payment.date, line.date) >= -20 && daysBetween(payment.date, line.date) <= 5);

const FATURA = /\b(?:boleto|fatura|cartao)\b/;
/** Débito de conta igual a outro pagamento já ligado a uma fatura, até 10 dias antes ou depois (débito automático agendado). */
const paidTwin = (lines: readonly Entry[], payment: Entry) => lines.find(other => other.id !== payment.id && other.accountKind !== 'credit_card'
  && other.nature === 'card_payment' && other.link.statement && abs(other.amountCents) === abs(payment.amountCents) && other.date <= payment.date
  && daysBetween(other.date, payment.date) <= 10);

/**
 * FAT-05 (V3-026): em ordem de data, cada pagamento ligado consome o pendente da fatura e a linha do cartão que serviu de
 * evidência; os já ligados consomem a linha deles primeiro. Débito de fatura que repete um pagamento já ligado (o débito
 * automático agendado depois de você pagar) fica como pagamento de fatura sem fatura: não conta como gasto e vai para a
 * Revisão; some quando o banco cancelar.
 */
function cardPaymentProposals(snapshot: LedgerSnapshot, cards: readonly Account[], start: readonly Entry[]): Proposal[] {
  const used = new Set<string>();
  for (const entry of start) {
    const card = entry.link.statement?.cardAccountId;
    const line = card && entry.nature === 'card_payment' && entry.accountKind !== 'credit_card' ? evidenceLine(start, entry, card, used) : undefined;
    if (line) used.add(line.id);
  }
  let working = [...start];
  const statementsOf = () => new Map<string, Statement[]>(cards.map(card => [card.id, cardStatements(card, working, snapshot.settled)]));
  let statementsByCard = statementsOf();
  const candidates = working.filter(entry => entry.accountKind !== 'credit_card' && !entry.link.statement && (entry.nature === 'card_payment' || entry.nature === 'expense'))
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const proposals: Proposal[] = [];
  for (const candidate of candidates) {
    const ref = matchCardPayment(candidate, snapshot.accounts, statementsByCard, working.filter(entry => !used.has(entry.id)));
    if (!ref) {
      if (candidate.natureAuthor !== 'owner' && FATURA.test(normalizeText(candidate.description)) && paidTwin(working, candidate)) {
        proposals.push({ factId: candidate.factId, value: { nature: 'card_payment' }, reason: TWIN });
      }
      continue;
    }
    proposals.push({ factId: candidate.factId, value: { nature: 'card_payment', statement: ref }, reason: 'FAT-05' });
    const line = evidenceLine(working, candidate, ref.cardAccountId, used);
    if (line) used.add(line.id);
    working = working.map(entry => entry.id === candidate.id ? { ...entry, nature: 'card_payment', effect: 'neutral', link: { statement: ref } } : entry);
    statementsByCard = statementsOf();
  }
  return proposals;
}

const TWIN = 'FAT-05:ja-paga';

/**
 * V3-026: vínculo automático (FAT-05) que repete outro pagamento de mesmo valor já ligado à mesma fatura, deixando-a paga
 * além do total, sai do vínculo (fica pagamento de fatura sem fatura). Fica o mais antigo. Só esse padrão: faturas do
 * começo do histórico podem parecer pagas a mais por falta de compras antigas, e nada muda nelas.
 */
function overpaidRetractions(snapshot: LedgerSnapshot, cards: readonly Account[], entries: readonly Entry[]): Proposal[] {
  const result: Proposal[] = [];
  for (const card of cards) {
    for (const statement of cardStatements(card, entries, snapshot.settled)) {
      let excess = statement.paymentsCents - (statement.purchasesCents - statement.refundsCents);
      if (excess <= 0n) continue;
      const linked = entries.filter(entry => entry.nature === 'card_payment' && entry.accountKind !== 'credit_card'
        && entry.link.statement?.cardAccountId === card.id && entry.link.statement.competence === statement.competence)
        .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
      for (const entry of linked) {
        const paid = abs(entry.amountCents);
        if (entry.natureAuthor !== 'auto' || paid > excess) continue;
        const twin = linked.find(other => other.id !== entry.id && abs(other.amountCents) === paid && other.date <= entry.date
          && !result.some(item => item.factId === other.factId));
        if (!twin) continue;
        result.push({ factId: entry.factId, value: { nature: 'card_payment' }, reason: TWIN });
        excess -= paid;
      }
    }
  }
  return result;
}

export function computeAutoDecisions(snapshot: LedgerSnapshot, today: string, at: string): AutoDecision[] {
  const input = { accounts: snapshot.accounts, facts: snapshot.facts, decisions: snapshot.decisions, ...(snapshot.holderName ? { holderName: snapshot.holderName } : {}) };
  const proposedLinks = firstPerFact([...proposeRefundLinks(input), ...proposeCardFundedPix(input, INTEREST_CATEGORY), ...proposeOwnTransfers(input)]);
  const links = [...proposedLinks, ...retractions(snapshot, proposedLinks, /^LIV-0[2456]/)];
  let decisions = withProposals(snapshot.decisions, links, at);
  let entries = ledgerOf(snapshot, decisions);

  // FAT-05: pagamento de fatura com evidência única, depois dos outros vínculos.
  const cards = snapshot.accounts.filter(account => account.kind === 'credit_card');
  const payments = cardPaymentProposals(snapshot, cards, entries);
  decisions = withProposals(decisions, payments, at);
  entries = ledgerOf(snapshot, decisions);
  // V3-026: fatura paga além do total por vínculos automáticos perde os mais recentes que sobram (voltam para a Revisão).
  const fresh = new Set(payments.map(proposal => proposal.factId));
  const excess = overpaidRetractions(snapshot, cards, entries).filter(proposal => !fresh.has(proposal.factId));
  if (excess.length) { decisions = withProposals(decisions, excess, at); entries = ledgerOf(snapshot, decisions); }

  const result: AutoDecision[] = [];
  for (const proposal of [...links, ...payments, ...excess]) {
    const current = currentDecision(snapshot.decisions.get(proposal.factId)?.nature);
    if (current?.author === 'owner' || (current && sameValue(current.value, proposal.value))) continue;
    result.push({ factId: proposal.factId, kind: 'nature', reason: proposal.reason, value: proposal.value });
  }

  // IMP-06 e CLA-02: categoria só onde ainda não há nenhuma decisão de categoria.
  const banks = new Map<string, Account>(snapshot.accounts.map(account => [account.id, account]));
  for (const entry of entries) {
    if (entry.id !== entry.factId || !(entry.nature === 'income' || entry.nature === 'expense') || snapshot.decisions.get(entry.factId)?.category?.length) continue;
    const recognized = recognizeByBank({ description: entry.description, amountCents: entry.amountCents, ...(banks.get(entry.accountId)?.bankId ? { bankId: banks.get(entry.accountId)!.bankId! } : {}) });
    if (recognized && snapshot.categories.has(recognized.categoryId)) {
      result.push({ factId: entry.factId, kind: 'category', reason: recognized.reason, value: { categoryId: recognized.categoryId, confidence: recognized.confidence } });
      continue;
    }
    const fact = snapshot.facts.find(item => item.id === entry.factId);
    const classification = classify({ description: entry.description, accountId: entry.accountId, nature: entry.nature, ...(fact?.merchant ? { merchant: fact.merchant } : {}) }, snapshot.rules);
    if (!classification.categoryId) continue;
    result.push({ factId: entry.factId, kind: 'category', reason: 'CLA-02', value: { categoryId: classification.categoryId, confidence: classification.confidenceBasisPoints },
      explanation: classification.explanation });
  }

  // FIX-03: provável fixo, só onde não há decisão de fixo.
  for (const suggestion of probableFixed(entries, snapshot.fixedItems, competenceOfDate(today))) {
    if (snapshot.decisions.get(suggestion.factId)?.fixed?.length || ownerDecided(snapshot.decisions, suggestion.factId, 'fixed')) continue;
    result.push({ factId: suggestion.factId, kind: 'fixed', reason: suggestion.outOfRange ? 'FIX-03:fora-da-faixa' : 'FIX-03', value: { fixedItemId: suggestion.fixedItemId } });
  }
  return result;
}

/** Competência atual de cada cartão (para parcelas previstas e faturas em aberto). */
export const currentCardCompetences = (accounts: readonly Account[], today: string): Map<string, string> =>
  new Map(accounts.filter(account => account.kind === 'credit_card').map(card => [card.id, currentStatementCompetence(card, today)]));
