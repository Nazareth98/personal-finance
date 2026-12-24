import test from 'node:test';
import assert from 'node:assert/strict';
import { webhookAction, webhookEnvelope, webhookTargets } from '../src/webhook.ts';

test('IMP-08 webhook: avisos que mudam lançamentos sincronizam a conexão do item', () => {
  for (const event of ['item/updated', 'transactions/created', 'transactions/updated']) {
    assert.deepEqual(webhookAction({ event, eventId: 'e', itemId: 'item-1' }), { kind: 'sync', itemId: 'item-1' }, event);
  }
});

test('webhook: apagados pelo id, sem repetir; sem ids nada a fazer', () => {
  assert.deepEqual(webhookAction({ event: 'transactions/deleted', itemId: 'item-1', transactionIds: ['t1', 't1', 't2', 7] }),
    { kind: 'delete', itemId: 'item-1', transactionIds: ['t1', 't2'] });
  assert.equal(webhookAction({ event: 'transactions/deleted', itemId: 'item-1', transactionIds: [] }).kind, 'ignore');
});

test('webhook: sem item ou evento sem ação fica só registrado', () => {
  assert.deepEqual(webhookAction({ event: 'item/updated' }), { kind: 'ignore', reason: 'sem_item' });
  assert.equal(webhookAction({ event: 'item/error', itemId: 'item-1' }).kind, 'ignore');
  assert.equal(webhookAction({ event: 'connector/status_updated', connectorId: 200 }).kind, 'ignore');
});

test('webhook: envelope com os campos de todo aviso', () => {
  assert.deepEqual(webhookEnvelope({ event: 'item/updated', eventId: 'e1', itemId: 'i', clientId: 'c' }), { eventId: 'e1', eventType: 'item/updated', itemId: 'i', clientId: 'c' });
  assert.deepEqual(webhookEnvelope({}), { eventId: '', eventType: 'unknown', itemId: null, clientId: null });
});

test('IMP-10 webhook: item conhecido sincroniza só a conexão dele; item de banco do MeuPluggy, todas', () => {
  assert.deepEqual(webhookTargets('c1', ['c1', 'c2']), { connectionIds: ['c1'], byItem: true });
  assert.deepEqual(webhookTargets(null, ['c1', 'c2', 'c1']), { connectionIds: ['c1', 'c2'], byItem: false });
  assert.deepEqual(webhookTargets(null, []), { connectionIds: [], byItem: false });
});
