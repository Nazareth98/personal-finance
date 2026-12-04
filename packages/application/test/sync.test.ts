import test from 'node:test';
import assert from 'node:assert/strict';
import type { Account, Effect, Fact, NormalizedAccount, NormalizedItem, PluggyAccount, PluggyTransaction } from '../../domain/src/v3/index.ts';
import { computeAutoDecisions } from '../src/auto-decisions.ts';
import { decisionsFromRows, fromSnapshotJson, type AutoDecision, type DecisionRow, type LedgerSnapshot } from '../src/snapshot.ts';
import { incrementalFrom, synchronizeConnection, todayInSaoPaulo, type Connection, type ProviderPort, type StorePort, type SyncCounts } from '../src/sync.ts';

/** Banco em memória com o mesmo contrato das funções internas (dados sintéticos). */
class MemoryStore implements StorePort {
  connection: Connection | undefined;
  accounts = new Map<string, Account & { providerAccountId: string; externalId: string }>();
  facts = new Map<string, Fact & { externalId: string }>();
  decisions: DecisionRow[] = [];
  runs: { id: string; counts?: SyncCounts; error?: string }[] = [];
  holderName = 'Maria Silva';
  async upsertConnection(_owner: string, item: { id: string }) {
    this.connection = { ...(this.connection ?? { id: 'conn-1' }), itemId: item.id };
    return this.connection;
  }
  async getConnection() { return this.connection!; }
  async startSync() { const id = `run-${this.runs.length + 1}`; this.runs.push({ id }); return id; }
  async finishSync(runId: string, counts: SyncCounts, error?: string) {
    const run = this.runs.find(item => item.id === runId)!;
    Object.assign(run, { counts, ...(error ? { error } : {}) });
    if (!error) this.connection = { ...this.connection!, lastSuccessAt: '2026-12-01T10:00:00.000Z', ...(counts.full ? { fullBackfillAt: '2026-12-01T10:00:00.000Z' } : {}) };
  }
  async syncAccounts(_owner: string, _connection: string, accounts: NormalizedAccount[]) {
    return accounts.map(account => {
      const existing = [...this.accounts.values()].find(item => item.externalId === account.externalId);
      const saved = existing ?? { id: `acc-${account.externalId}`, providerAccountId: `pa-${account.externalId}`, externalId: account.externalId, kind: account.kind,
        connectionId: 'conn-1', ...(account.bankId ? { bankId: account.bankId } : {}), ...(account.cycle ? { cycle: account.cycle } : {}) };
      this.accounts.set(saved.id, saved);
      return { externalId: saved.externalId, accountId: saved.id, providerAccountId: saved.providerAccountId, kind: saved.kind };
    });
  }
  async syncBills() {}
  async syncItems(_owner: string, providerAccountId: string, items: NormalizedItem[]) {
    const account = [...this.accounts.values()].find(item => item.providerAccountId === providerAccountId)!;
    let created = 0; let updated = 0;
    for (const item of items) {
      const id = `fact-${item.externalId}`;
      if (this.facts.has(id)) updated += 1; else created += 1;
      const original = item.fact.originalExternalId ? `fact-${item.fact.originalExternalId}` : undefined;
      this.facts.set(id, { id, externalId: item.externalId, accountId: account.id, source: 'pluggy', description: item.fact.description, amountCents: item.fact.amountCents,
        date: item.fact.date, ...(item.fact.installment || original ? { card: { ...(item.fact.installment ? { installment: item.fact.installment } : {}), ...(original ? { originalFactId: original } : {}) } } : {}) });
    }
    return { created, updated };
  }
  async snapshot(): Promise<LedgerSnapshot> {
    return { holderName: this.holderName, accounts: [...this.accounts.values()], categories: new Map<string, Effect>([['salary', 'income'], ['fees_interest', 'expense'], ['groceries', 'expense']]),
      rules: [{ id: 'r1', categoryId: 'groceries', kind: 'token', value: 'mercado', weightBasisPoints: 9000 }], fixedItems: [], facts: [...this.facts.values()],
      decisions: decisionsFromRows(this.decisions), settled: new Set() };
  }
  async recordAutoDecisions(_owner: string, decisions: AutoDecision[]) {
    for (const decision of decisions) {
      if (this.decisions.some(row => row.fact_id === decision.factId && row.kind === decision.kind && row.author === 'owner')) continue;
      const value = decision.value as Record<string, unknown>;
      this.decisions.push({ fact_id: decision.factId, kind: decision.kind, author: 'auto', created_at: `2026-12-01T10:00:0${this.decisions.length % 10}Z`, reason: decision.reason,
        ...(decision.kind === 'category' ? { category_id: String(value.categoryId), confidence_bp: Number(value.confidence) } : {}),
        ...(decision.kind === 'nature' ? { nature: value.nature as DecisionRow['nature'], counterpart_fact_id: (value.counterpartFactId as string) ?? null,
          linked_to_fact_id: (value.linkedToFactId as string) ?? null, awaiting_counterpart: (value.awaitingCounterpart as boolean) ?? null,
          statement_card_account_id: (value.statement as { cardAccountId?: string } | undefined)?.cardAccountId ?? null,
          statement_competence: (value.statement as { competence?: string } | undefined)?.competence ?? null } : {}) });
    }
    return decisions.length;
  }
}

const pluggyAccounts: PluggyAccount[] = [
  { id: 'corrente', name: 'Conta Itau', type: 'BANK', subtype: 'CHECKING_ACCOUNT' },
  { id: 'poupanca', name: 'Conta digital', type: 'BANK', subtype: 'CHECKING_ACCOUNT' },
  { id: 'cartao', name: 'Cartao Itau', type: 'CREDIT', subtype: 'CREDIT_CARD', creditData: { balanceCloseDate: '2026-11-08', balanceDueDate: '2026-11-15' } }
];
const transactions: Record<string, PluggyTransaction[]> = {
  corrente: [
    { id: 'sal', description: 'PAGTO SALARIO', amount: 5000, date: '2026-11-05T12:00:00.000Z', type: 'CREDIT' },
    { id: 'pix-out', description: 'PIX ENVIADO', amount: -300, date: '2026-11-10', type: 'DEBIT' },
    { id: 'merc', description: 'MERCADO BOM', amount: -80, date: '2026-11-12', type: 'DEBIT' },
    { id: 'boleto', description: 'PAGAMENTO BOLETO CARTAO', amount: -150, date: '2026-11-14', type: 'DEBIT' },
    { id: 'zero', description: 'ZERO', amount: 0, date: '2026-11-14' }
  ],
  poupanca: [{ id: 'pix-in', description: 'Transferência recebida | MARIA SILVA', amount: 300, date: '2026-11-11', type: 'CREDIT' }],
  cartao: [
    { id: 'compra', description: 'LOJA', amount: 150, date: '2026-10-20', type: 'DEBIT' },
    { id: 'estorno', description: 'ESTORNO LOJA', amount: -20, date: '2026-11-20', type: 'CREDIT', creditCardMetadata: { originalTransactionId: 'compra' } }
  ]
};

class FakeProvider implements ProviderPort {
  status = 'UPDATED';
  calls: { accountId: string; from?: string }[] = [];
  async getItem(itemId: string) { return { id: itemId, status: this.status, connector: { id: 200, name: 'MeuPluggy' } }; }
  async getAccounts() { return { results: pluggyAccounts, totalPages: 1 }; }
  async getTransactions(accountId: string, from: string | undefined, cursor: string | null) {
    this.calls.push({ accountId, ...(from ? { from } : {}) });
    const all = transactions[accountId] ?? [];
    // duas páginas para exercitar o cursor
    return cursor ? { results: all.slice(1), next: null } : { results: all.slice(0, 1), next: all.length > 1 ? '?page=2' : null };
  }
}

const now = new Date('2026-12-01T13:00:00.000Z');

test('sincronização completa: fatos, contagens e decisões automáticas', async () => {
  const store = new MemoryStore();
  const provider = new FakeProvider();
  const result = await synchronizeConnection(provider, store, { ownerId: 'owner', itemId: 'item-1', trigger: 'initial', now });
  assert.deepEqual(result.counts, { items_received: 8, facts_created: 7, facts_updated: 0, skipped: 1, full: true });
  assert.equal(store.facts.get('fact-compra')?.amountCents, -15000n, 'cartão: compra negativa');
  const byFact = (id: string, kind: string) => store.decisions.find(row => row.fact_id === `fact-${id}` && row.kind === kind);
  assert.equal(byFact('sal', 'category')?.category_id, 'salary', 'IMP-06: salário do Itaú');
  assert.equal(byFact('merc', 'category')?.category_id, 'groceries', 'CLA-02');
  assert.equal(byFact('pix-out', 'nature')?.counterpart_fact_id, 'fact-pix-in', 'LIV-02');
  assert.equal(byFact('estorno', 'nature')?.linked_to_fact_id, 'fact-compra', 'LIV-06');
  assert.deepEqual([byFact('boleto', 'nature')?.statement_card_account_id, byFact('boleto', 'nature')?.statement_competence], ['acc-cartao', '2026-11'], 'FAT-05');
  assert.equal(store.runs[0]?.error, undefined);
});

test('segunda sincronização: incremental na conta, completa no cartão, sem decisões repetidas', async () => {
  const store = new MemoryStore();
  const provider = new FakeProvider();
  await synchronizeConnection(provider, store, { ownerId: 'owner', itemId: 'item-1', trigger: 'initial', now });
  const before = store.decisions.length;
  provider.calls = [];
  const second = await synchronizeConnection(provider, store, { ownerId: 'owner', connectionId: 'conn-1', trigger: 'manual', now });
  assert.deepEqual([second.counts.facts_created, second.counts.facts_updated, second.counts.full], [0, 7, false], 'GER-04');
  assert.equal(second.autoDecisions, 0);
  assert.equal(store.decisions.length, before);
  assert.equal(provider.calls.find(call => call.accountId === 'corrente')?.from, incrementalFrom('2026-12-01T10:00:00.000Z'));
  assert.equal(provider.calls.find(call => call.accountId === 'cartao')?.from, undefined);
});

test('decisão do dono nunca é sobrescrita pelas automáticas (GER-03)', async () => {
  const store = new MemoryStore();
  store.decisions.push({ fact_id: 'fact-merc', kind: 'category', author: 'owner', created_at: '2026-11-30T00:00:00Z', category_id: 'salary' });
  store.decisions.push({ fact_id: 'fact-pix-out', kind: 'nature', author: 'owner', created_at: '2026-11-30T00:00:00Z', nature: 'expense' });
  await synchronizeConnection(new FakeProvider(), store, { ownerId: 'owner', itemId: 'item-1', trigger: 'initial', now });
  assert.equal(store.decisions.filter(row => row.fact_id === 'fact-merc' && row.kind === 'category').length, 1);
  assert.equal(store.decisions.filter(row => row.fact_id === 'fact-pix-out' && row.kind === 'nature').length, 1);
});

test('login pendente encerra a execução com erro', async () => {
  const store = new MemoryStore();
  const provider = new FakeProvider();
  provider.status = 'LOGIN_ERROR';
  await assert.rejects(synchronizeConnection(provider, store, { ownerId: 'owner', itemId: 'item-1', trigger: 'initial', now }), /pluggy_login_required/);
  assert.equal(store.runs[0]?.error, 'pluggy_login_required');
  assert.equal(store.facts.size, 0);
});

test('snapshot do banco vira tipos do domínio, centavos exatos', () => {
  const snapshot = fromSnapshotJson({
    profile: { holder_name: 'Maria Silva' },
    accounts: [{ id: 'c', kind: 'credit_card', closing_day: 8, due_day: 15, limit_cents: '9007199254740993', available_cents: null }],
    categories: [{ id: 'salary', applicability: 'income' }], rules: [], fixed_items: [{ id: 'f', name: 'Aluguel', nature: 'expense', match_key: 'aluguel', expected_cents: '150000' }],
    facts: [{ id: 'x', account_id: 'c', source: 'pluggy', description: 'LOJA', amount_cents: '-12345', date: '2026-11-01', installment_number: 1, installment_total: 3, bill_due_date: '2026-11-15' }],
    decisions: [{ fact_id: 'x', kind: 'nature', author: 'auto', created_at: '2026-11-02T00:00:00Z', nature: 'own_transfer', split_transfer_cents: '10000', split_category_id: 'fees_interest' },
      { fact_id: 'x', kind: 'fixed', author: 'owner', created_at: '2026-11-03T00:00:00Z', fixed_item_id: null }],
    statement_marks: [{ card_account_id: 'c', competence: '2026-10' }]
  });
  assert.equal(snapshot.accounts[0]?.limitCents, 9007199254740993n);
  assert.deepEqual(snapshot.facts[0]?.card, { billDueDate: '2026-11-15', installment: { number: 1, total: 3 } });
  assert.deepEqual(snapshot.decisions.get('x')?.nature?.[0]?.value, { nature: 'own_transfer', split: { ownTransferCents: 10000n, restCategoryId: 'fees_interest' } });
  assert.equal(snapshot.decisions.get('x')?.fixed?.[0]?.value, null, '“não é fixo”');
  assert.ok(snapshot.settled.has('c|2026-10'));
  assert.equal(snapshot.fixedItems[0]?.expectedCents, 150000n);
});

test('hoje é a data de Brasília', () => {
  assert.equal(todayInSaoPaulo(new Date('2026-12-01T02:00:00.000Z')), '2026-11-30');
  assert.equal(computeAutoDecisions({ accounts: [], categories: new Map(), rules: [], fixedItems: [], facts: [], decisions: new Map(), settled: new Set() }, '2026-12-01', 'x').length, 0, 'GER-08');
});

test('V3-012: vínculo automático antigo sem evidência volta à natureza inicial; o do dono fica', async () => {
  const store = new MemoryStore();
  const provider = new FakeProvider();
  await synchronizeConnection(provider, store, { ownerId: 'owner', itemId: 'item-1', trigger: 'initial', now });
  // par por proximidade gravado por uma versão anterior da regra
  store.decisions.push({ fact_id: 'fact-merc', kind: 'nature', author: 'auto', reason: 'LIV-02', created_at: '2026-11-30T00:00:00Z', nature: 'own_transfer', counterpart_fact_id: 'fact-pix-in' });
  await synchronizeConnection(provider, store, { ownerId: 'owner', connectionId: 'conn-1', trigger: 'manual', now });
  const latest = store.decisions.filter(row => row.fact_id === 'fact-merc' && row.kind === 'nature').at(-1);
  assert.deepEqual([latest?.nature, latest?.reason, latest?.author], ['expense', 'LIV-02:retirada', 'auto']);
  const before = store.decisions.length;
  await synchronizeConnection(provider, store, { ownerId: 'owner', connectionId: 'conn-1', trigger: 'manual', now });
  assert.equal(store.decisions.filter(row => row.fact_id === 'fact-merc' && row.kind === 'nature').length, 2, 'não repete a retirada');
  assert.ok(store.decisions.length >= before);
  assert.equal(store.decisions.find(row => row.fact_id === 'fact-pix-out' && row.kind === 'nature' && row.reason === 'LIV-02:retirada'), undefined, 'par com o nome do titular continua');
});
