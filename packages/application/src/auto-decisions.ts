/**
 * Decisões automáticas depois de cada sincronização: vínculos (LIV-02/04/05/06, FAT-05), categoria (IMP-06, CLA-02) e
 * provável fixo (FIX-03). Só propõe onde o dono não decidiu (GER-03) e só o que mudou em relação à automática vigente.
 */
import {
  buildLedger, cardStatements, classify, competenceOfDate, currentDecision, currentStatementCompetence, initialNature, matchCardPayment, probableFixed,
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

export function computeAutoDecisions(snapshot: LedgerSnapshot, today: string, at: string): AutoDecision[] {
  const input = { accounts: snapshot.accounts, facts: snapshot.facts, decisions: snapshot.decisions, ...(snapshot.holderName ? { holderName: snapshot.holderName } : {}) };
  const proposedLinks = firstPerFact([...proposeRefundLinks(input), ...proposeCardFundedPix(input, INTEREST_CATEGORY), ...proposeOwnTransfers(input)]);
  const links = [...proposedLinks, ...retractions(snapshot, proposedLinks, /^LIV-0[2456]/)];
  let decisions = withProposals(snapshot.decisions, links, at);
  let entries = ledgerOf(snapshot, decisions);

  // FAT-05: pagamento de fatura com evidência única, depois dos outros vínculos.
  const cards = snapshot.accounts.filter(account => account.kind === 'credit_card');
  const statementsByCard = new Map<string, Statement[]>(cards.map(card => [card.id, cardStatements(card, entries, snapshot.settled)]));
  const payments: Proposal[] = entries.flatMap(entry => {
    if (entry.accountKind === 'credit_card' || entry.link.statement || !(entry.nature === 'card_payment' || entry.nature === 'expense')) return [];
    const ref = matchCardPayment(entry, snapshot.accounts, statementsByCard, entries);
    return ref ? [{ factId: entry.factId, value: { nature: 'card_payment' as const, statement: ref }, reason: 'FAT-05' }] : [];
  });
  decisions = withProposals(decisions, payments, at);
  entries = ledgerOf(snapshot, decisions);

  const result: AutoDecision[] = [];
  for (const proposal of [...links, ...payments]) {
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
