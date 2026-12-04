/**
 * Livro: fatos (imutáveis) + decisões → lançamentos efetivos que todas as projeções consomem. As regras automáticas de
 * vínculo (LIV-02…06) só propõem decisões `auto`; nunca passam por cima do dono (GER-03).
 */
import { abs, daysBetween, type Cents, type Competence, type IsoDate } from './core.ts';
import { competences, type CardCycle, type CompetenceAccount, type CompetenceItem, type CompetenceRule } from './competence.ts';
import { currentDecision, proposeAuto, type Author, type Decided } from './decisions.ts';
import { cardFundedPixSide, initialAccountNature, initialCardNature, isTransferText, type AccountKind } from './importing.ts';
import { categoryFits, effectOf, type Effect, type Nature } from './natures.ts';
import { hasPhrase, normalizeText } from './text.ts';

export type Account = {
  id: string;
  kind: AccountKind;
  name?: string;
  openingBalanceCents?: Cents;
  bankId?: number;
  /** Conexão do provedor; “mesmo banco” do FAT-05. */
  connectionId?: string;
  cycle?: CardCycle;
  limitCents?: Cents;
  availableCents?: Cents;
};

export type Fact = {
  id: string;
  accountId: string;
  source: 'pluggy' | 'manual';
  description: string;
  /** Sinal da conta: saída negativa. No cartão, compra negativa e crédito positivo (IMP-05). */
  amountCents: Cents;
  date: IsoDate;
  occurredAt?: string;
  providerCategory?: string;
  operationType?: string;
  merchant?: string;
  card?: { billId?: string; billDueDate?: IsoDate; installment?: { number: number; total: number }; originalFactId?: string };
};

export type StatementRef = { cardAccountId: string; competence: Competence };
export type NatureValue = {
  nature: Nature;
  /** Outro lado da transferência própria (LIV-02, LIV-03). */
  counterpartFactId?: string;
  /** Transferência para conta fora do app, declarada por você (LIV-03). */
  outsideApp?: boolean;
  /** Transferência com evidência de titularidade, ainda sem o outro lado (LIV-02). */
  awaitingCounterpart?: boolean;
  statement?: StatementRef;
  savingsBoxId?: string;
  /** Estorno → compra; reembolso → despesa (LIV-06, REE-01). */
  linkedToFactId?: string;
  /** LIV-05: parte é transferência própria, o resto é despesa (juros) na categoria dada. */
  split?: { ownTransferCents: Cents; restCategoryId: string };
};
export type CategoryValue = { categoryId: string; confidence?: number };
export type FactDecisions = {
  nature?: readonly Decided<NatureValue>[];
  category?: readonly Decided<CategoryValue>[];
  fixed?: readonly Decided<{ fixedItemId: string } | null>[];
  /** REE-03: despesa rateada; quanto você espera receber de volta (valor ou pontos-base da despesa). */
  receivable?: readonly Decided<{ cents?: Cents; basisPoints?: number } | null>[];
  /** LIV-08: este importado é o mesmo lançamento que o manual indicado. */
  sameAs?: readonly Decided<{ manualFactId: string } | null>[];
};

export type CategoryState = 'confirmed' | 'suggested' | 'none';
export type Entry = {
  id: string;
  factId: string;
  accountId: string;
  accountKind: AccountKind;
  source: Fact['source'];
  description: string;
  date: IsoDate;
  occurredAt?: string;
  amountCents: Cents;
  nature: Nature;
  effect: Effect;
  natureAuthor: Author | 'initial';
  link: Omit<NatureValue, 'nature' | 'split'>;
  competence: Competence;
  competenceEstimated: boolean;
  competenceRule: CompetenceRule;
  /** Fatura em que a linha aparece no cartão (sem COMP-06): o estorno abate a fatura atual, não a antiga. */
  statementCompetence?: Competence;
  categoryId?: string;
  categoryState: CategoryState;
  categoryDecidedAt?: string;
  fixedItemId?: string;
  fixedState?: 'confirmed' | 'suggested';
  installment?: { number: number; total: number };
  billId?: string;
};

export type LedgerInput = {
  accounts: readonly Account[];
  facts: readonly Fact[];
  decisions: ReadonlyMap<string, FactDecisions>;
  /** Aplicabilidade de cada categoria (CLA-05). */
  categories: ReadonlyMap<string, Effect>;
};

/** Natureza que o fato tem sem nenhuma decisão (IMP-03, IMP-05); manual sem decisão segue o sinal. */
export function initialNature(fact: Fact, kind: AccountKind): Nature {
  if (kind === 'credit_card') return initialCardNature({ description: fact.description, amountCents: fact.amountCents, providerType: fact.amountCents > 0n ? 'CREDIT' : 'DEBIT' });
  if (fact.source === 'manual') return fact.amountCents > 0n ? 'income' : 'expense';
  return initialAccountNature({ description: fact.description, amountCents: fact.amountCents, providerCategory: fact.providerCategory ?? null, operationType: fact.operationType ?? null });
}

/** SUG-01/SUG-03: dono → confirmada; app ≥ 90% → confirmada (automática); 70–89% → sugerida; abaixo → sem categoria. */
export function categoryStateOf(decision: Decided<CategoryValue> | undefined): CategoryState {
  if (!decision) return 'none';
  if (decision.author === 'owner') return 'confirmed';
  const confidence = decision.value.confidence ?? 0;
  return confidence >= 9000 ? 'confirmed' : confidence >= 7000 ? 'suggested' : 'none';
}

/** LIV-03: transferência própria do dono exige o outro lado ou “conta fora do app”. */
export function natureDecisionProblem(value: NatureValue): string | undefined {
  if (value.nature === 'own_transfer' && !value.counterpartFactId && !value.outsideApp && !value.awaitingCounterpart && !value.split) {
    return 'Escolha o outro lado da transferência ou marque “conta fora do app”.';
  }
  if (value.split && (value.split.ownTransferCents <= 0n)) return 'Valor da transferência inválido.';
  return undefined;
}

/** Lançamentos efetivos. Manual substituído por importado (LIV-08) sai; o importado herda as decisões dele. */
export function buildLedger(input: LedgerInput): Entry[] {
  const accounts = new Map(input.accounts.map(account => [account.id, account]));
  const facts = new Map(input.facts.map(fact => [fact.id, fact]));
  const replaced = new Map<string, string>();
  for (const fact of input.facts) {
    const same = currentDecision(input.decisions.get(fact.id)?.sameAs);
    if (same?.author === 'owner' && same.value && facts.get(same.value.manualFactId)?.source === 'manual') replaced.set(same.value.manualFactId, fact.id);
  }
  const decisionsOf = (fact: Fact): FactDecisions => {
    const own = input.decisions.get(fact.id) ?? {};
    const manualId = [...replaced].find(([, importedId]) => importedId === fact.id)?.[0];
    const manual = manualId ? input.decisions.get(manualId) ?? {} : {};
    return { nature: own.nature?.length ? own.nature : manual.nature, category: own.category?.length ? own.category : manual.category,
      fixed: own.fixed?.length ? own.fixed : manual.fixed };
  };
  const live = input.facts.filter(fact => !replaced.has(fact.id) && accounts.has(fact.accountId));

  const resolved = live.map(fact => {
    const account = accounts.get(fact.accountId)!;
    const decisions = decisionsOf(fact);
    const natureDecision = currentDecision(decisions.nature);
    const value: NatureValue = natureDecision?.value ?? { nature: initialNature(fact, account.kind) };
    return { fact, account, decisions, natureDecision, value };
  });

  const competenceAccounts = new Map<string, CompetenceAccount>(input.accounts.map(account => [account.id,
    { kind: account.kind, ...(account.cycle ? { cycle: account.cycle } : {}) }]));
  const baseItems: CompetenceItem[] = resolved.map(({ fact }) => ({ id: fact.id, accountId: fact.accountId, date: fact.date, description: fact.description,
    ...(fact.card?.billId ? { billId: fact.card.billId } : {}), ...(fact.card?.billDueDate ? { billDueDate: fact.card.billDueDate } : {}),
    ...(fact.card?.installment ? { installment: fact.card.installment } : {}) }));
  const statementCompetences = competences(baseItems, competenceAccounts);
  const linked = (value: NatureValue) => (value.nature === 'refund' || value.nature === 'reimbursement') ? value.linkedToFactId : undefined;
  const results = competences(resolved.map(({ value }, index) => {
    const target = linked(value);
    return target && facts.has(target) ? { ...baseItems[index]!, linkedToId: target } : baseItems[index]!;
  }), competenceAccounts);

  const categoryOf = new Map<string, Decided<CategoryValue> | undefined>();
  for (const { fact, decisions } of resolved) categoryOf.set(fact.id, currentDecision(decisions.category));

  return resolved.flatMap(({ fact, account, decisions, natureDecision, value }) => {
    const competence = results.get(fact.id)!;
    const ownCategory = categoryOf.get(fact.id);
    // Estorno e reembolso sem categoria própria herdam a do lançamento original.
    const category = ownCategory ?? (linked(value) ? categoryOf.get(linked(value)!) : undefined);
    const fixed = currentDecision(decisions.fixed);
    const { nature: _nature, split, ...link } = value;
    const base = {
      factId: fact.id, accountId: fact.accountId, accountKind: account.kind, source: fact.source, description: fact.description, date: fact.date,
      ...(fact.occurredAt ? { occurredAt: fact.occurredAt } : {}),
      natureAuthor: natureDecision?.author ?? 'initial' as const, link,
      competence: competence.competence, competenceEstimated: competence.estimated, competenceRule: competence.rule,
      ...(account.kind === 'credit_card' ? { statementCompetence: statementCompetences.get(fact.id)!.competence } : {}),
      ...(fixed?.value ? { fixedItemId: fixed.value.fixedItemId, fixedState: fixed.author === 'owner' ? 'confirmed' as const : 'suggested' as const } : {}),
      ...(fact.card?.installment ? { installment: fact.card.installment } : {}),
      ...(fact.card?.billId ? { billId: fact.card.billId } : {})
    };
    const withCategory = (nature: Nature, decision: Decided<CategoryValue> | undefined) => {
      const fits = decision && input.categories.has(decision.value.categoryId) && categoryFits(input.categories.get(decision.value.categoryId)!, nature);
      const state = fits ? categoryStateOf(decision) : 'none';
      return state === 'none' || !decision ? { categoryState: 'none' as const }
        : { categoryId: decision.value.categoryId, categoryState: state, categoryDecidedAt: decision.at };
    };
    if (split) {
      const sign = fact.amountCents < 0n ? -1n : 1n;
      const transfer = split.ownTransferCents < abs(fact.amountCents) ? split.ownTransferCents : abs(fact.amountCents);
      const rest = abs(fact.amountCents) - transfer;
      const entries: Entry[] = [{ ...base, id: `${fact.id}:transfer`, amountCents: sign * transfer, nature: 'own_transfer', effect: 'neutral', categoryState: 'none' }];
      if (rest > 0n) {
        const restDecision: Decided<CategoryValue> = { value: { categoryId: split.restCategoryId, confidence: 10000 }, author: natureDecision?.author ?? 'auto', at: natureDecision?.at ?? '' };
        entries.push({ ...base, id: `${fact.id}:rest`, amountCents: sign * rest, nature: 'expense', effect: 'expense', ...withCategory('expense', restDecision) });
      }
      return entries;
    }
    return [{ ...base, id: fact.id, amountCents: fact.amountCents, nature: value.nature, effect: effectOf(value.nature), ...withCategory(value.nature, category) }];
  });
}

/* ---------- Regras automáticas de vínculo: só propõem decisões `auto` ---------- */

export type Proposal = { factId: string; value: NatureValue; reason: string };

/** Junta propostas às decisões sem tocar nas do dono (GER-03). */
export function withProposals(decisions: ReadonlyMap<string, FactDecisions>, proposals: readonly Proposal[], at: string): Map<string, FactDecisions> {
  const result = new Map(decisions);
  for (const proposal of proposals) {
    const current = result.get(proposal.factId) ?? {};
    result.set(proposal.factId, { ...current, nature: proposeAuto(current.nature, proposal.value, at, proposal.reason) });
  }
  return result;
}

type ProposalInput = { accounts: readonly Account[]; facts: readonly Fact[]; decisions: ReadonlyMap<string, FactDecisions>; holderName?: string };
const ownerDecided = (decisions: ReadonlyMap<string, FactDecisions>, id: string) => decisions.get(id)?.nature?.some(item => item.author === 'owner') ?? false;


/** LIV-06: estorno com compra original informada pelo banco fica ligado a ela. */
export function proposeRefundLinks({ facts, accounts, decisions }: ProposalInput): Proposal[] {
  const kinds = new Map(accounts.map(account => [account.id, account.kind]));
  const ids = new Set(facts.map(fact => fact.id));
  return facts.filter(fact => kinds.get(fact.accountId) === 'credit_card' && fact.amountCents > 0n && fact.card?.originalFactId && ids.has(fact.card.originalFactId)
    && initialNature(fact, 'credit_card') === 'refund' && !ownerDecided(decisions, fact.id))
    .map(fact => ({ factId: fact.id, value: { nature: 'refund', linkedToFactId: fact.card!.originalFactId! }, reason: 'LIV-06' }));
}

const NAME_PARTICLES = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);

/**
 * Nome e um sobrenome do titular na descrição (LIV-02): só o sobrenome não basta. Qualquer sobrenome vale porque os
 * bancos cortam a descrição (“Patrícia da Silva” para “Patrícia da Silva Souza”); partículas como “da” não contam.
 */
export function mentionsHolder(description: string, holderName: string | undefined): boolean {
  const holder = normalizeText(holderName ?? '').split(' ').filter(Boolean);
  if (holder.length < 2) return false;
  const text = normalizeText(description);
  return hasPhrase(text, holder[0]!) && holder.slice(1).some(part => !NAME_PARTICLES.has(part) && hasPhrase(text, part));
}

/**
 * LIV-02: transferência própria. Par = Pix/transferência em contas próprias diferentes (não cartão), mesmo valor com sinal
 * oposto, até 3 dias. Com nome e sobrenome do titular e sem par: neutro aguardando o outro lado.
 */
export function proposeOwnTransfers({ facts, accounts, decisions, holderName }: ProposalInput): Proposal[] {
  const kinds = new Map(accounts.map(account => [account.id, account.kind]));
  const candidates = facts.filter(fact => kinds.has(fact.accountId) && kinds.get(fact.accountId) !== 'credit_card' && isTransferText(fact.description)
    && !cardFundedPixSide(fact.description) && !ownerDecided(decisions, fact.id)
    && ['income', 'expense'].includes(initialNature(fact, kinds.get(fact.accountId)!)))
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const paired = new Set<string>();
  const proposals: Proposal[] = [];
  for (const fact of candidates) {
    if (paired.has(fact.id) || fact.amountCents > 0n) continue;
    // V3-012: valor e data parecidos não provam titularidade; um dos lados precisa trazer o nome do titular.
    const mate = candidates.filter(other => !paired.has(other.id) && other.accountId !== fact.accountId && other.amountCents === -fact.amountCents
      && Math.abs(daysBetween(fact.date, other.date)) <= 3 && (mentionsHolder(fact.description, holderName) || mentionsHolder(other.description, holderName)))
      .sort((a, b) => Math.abs(daysBetween(fact.date, a.date)) - Math.abs(daysBetween(fact.date, b.date)) || a.id.localeCompare(b.id))[0];
    if (!mate) continue;
    paired.add(fact.id); paired.add(mate.id);
    proposals.push({ factId: fact.id, value: { nature: 'own_transfer', counterpartFactId: mate.id }, reason: 'LIV-02' },
      { factId: mate.id, value: { nature: 'own_transfer', counterpartFactId: fact.id }, reason: 'LIV-02' });
  }
  for (const fact of candidates) {
    if (!paired.has(fact.id) && mentionsHolder(fact.description, holderName)) {
      proposals.push({ factId: fact.id, value: { nature: 'own_transfer', awaitingCounterpart: true }, reason: 'LIV-02' });
    }
  }
  return proposals;
}

/**
 * LIV-04/LIV-05: Pix pago com cartão. Na mesma conta, a entrada “crédito por cartão” e a saída de mesmo valor (até 1 dia)
 * são neutras. Se o destino é do titular (nome na saída ou chegada em outra conta própria em até 3 dias), a cobrança do
 * cartão (até 1 dia, 100–150% do valor) vira transferência própria pelo valor e o resto é despesa de juros.
 */
export function proposeCardFundedPix({ facts, accounts, decisions, holderName }: ProposalInput, interestCategoryId: string): Proposal[] {
  const kinds = new Map(accounts.map(account => [account.id, account.kind]));
  const proposals: Proposal[] = [];
  const used = new Set<string>();
  const free = (fact: Fact) => !used.has(fact.id) && !ownerDecided(decisions, fact.id);
  for (const credit of facts.filter(fact => cardFundedPixSide(fact.description) === 'in' && fact.amountCents > 0n && kinds.get(fact.accountId) !== 'credit_card')) {
    if (!free(credit)) continue;
    const out = facts.find(fact => free(fact) && fact.id !== credit.id && fact.accountId === credit.accountId && fact.amountCents === -credit.amountCents
      && Math.abs(daysBetween(fact.date, credit.date)) <= 1 && (cardFundedPixSide(fact.description) === 'out' || isTransferText(fact.description)));
    if (!out) continue;
    used.add(credit.id); used.add(out.id);
    const chargeCandidate = facts.find(fact => free(fact) && kinds.get(fact.accountId) === 'credit_card' && fact.amountCents < 0n
      && Math.abs(daysBetween(fact.date, credit.date)) <= 1 && abs(fact.amountCents) * 100n >= credit.amountCents * 100n
      && abs(fact.amountCents) * 100n <= credit.amountCents * 150n);
    // V3-012: o destino é do titular só com o nome dele na saída, na cobrança do cartão ou na chegada em outra conta própria.
    const named = mentionsHolder(out.description, holderName) || (chargeCandidate ? mentionsHolder(chargeCandidate.description, holderName) : false);
    const arrival = facts.find(fact => free(fact) && fact.accountId !== credit.accountId && kinds.get(fact.accountId) !== 'credit_card'
      && fact.amountCents === credit.amountCents && Math.abs(daysBetween(fact.date, out.date)) <= 3
      && (named || mentionsHolder(fact.description, holderName)));
    const toSelf = Boolean(arrival) || named;
    const charge = toSelf ? chargeCandidate : undefined;
    if (!charge) {
      proposals.push({ factId: credit.id, value: { nature: 'adjustment' }, reason: 'LIV-04' }, { factId: out.id, value: { nature: 'adjustment' }, reason: 'LIV-04' });
      if (arrival) { used.add(arrival.id); proposals.push({ factId: arrival.id, value: { nature: 'adjustment' }, reason: 'LIV-04' }); }
      continue;
    }
    used.add(charge.id);
    proposals.push(
      { factId: charge.id, value: { nature: 'own_transfer', counterpartFactId: credit.id, split: { ownTransferCents: credit.amountCents, restCategoryId: interestCategoryId } }, reason: 'LIV-05' },
      { factId: credit.id, value: { nature: 'own_transfer', counterpartFactId: charge.id }, reason: 'LIV-05' }
    );
    if (arrival) {
      used.add(arrival.id);
      proposals.push({ factId: out.id, value: { nature: 'own_transfer', counterpartFactId: arrival.id }, reason: 'LIV-05' },
        { factId: arrival.id, value: { nature: 'own_transfer', counterpartFactId: out.id }, reason: 'LIV-05' });
    } else proposals.push({ factId: out.id, value: { nature: 'own_transfer', awaitingCounterpart: true }, reason: 'LIV-05' });
  }
  return proposals;
}

/**
 * LIV-08: importado parecido com um manual ainda não reconciliado (mesma conta, até R$ 1,00, até 3 dias) vira pergunta
 * “é o mesmo?” na Revisão. Devolve os pares; quem confirma é você (decisão `sameAs`).
 */
export function manualDuplicateSuggestions({ facts, decisions }: Pick<ProposalInput, 'facts' | 'decisions'>): { importedFactId: string; manualFactId: string }[] {
  const answered = new Set<string>();
  const reconciled = new Set<string>();
  for (const [factId, value] of decisions) {
    const same = currentDecision(value.sameAs);
    if (same) answered.add(factId);
    if (same?.value) reconciled.add(same.value.manualFactId);
  }
  const manuals = facts.filter(fact => fact.source === 'manual' && !reconciled.has(fact.id));
  return facts.filter(fact => fact.source === 'pluggy' && !answered.has(fact.id)).flatMap(fact => {
    const manual = manuals.find(item => item.accountId === fact.accountId && abs(item.amountCents - fact.amountCents) <= 100n
      && Math.abs(daysBetween(item.date, fact.date)) <= 3);
    return manual ? [{ importedFactId: fact.id, manualFactId: manual.id }] : [];
  });
}

/** CON-05: saldo = inicial + todos os fatos da conta (neutros também). */
export function accountBalance(account: Account, facts: readonly Fact[]): Cents {
  return facts.filter(fact => fact.accountId === account.id).reduce((total, fact) => total + fact.amountCents, account.openingBalanceCents ?? 0n);
}
