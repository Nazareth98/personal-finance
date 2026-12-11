import { expect, test, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const userId = '11111111-1111-4111-8111-111111111111';

/** Escolhe uma opção num `VisualSelect` (D-081): abre o campo pelo rótulo e clica na opção pelo início do nome. */
async function pick(scope: Pick<Page, 'getByRole'>, label: string, option: string | RegExp) {
  await scope.getByRole('combobox', { name: new RegExp(`^${label}`) }).click();
  await scope.getByRole('option', { name: typeof option === 'string' ? new RegExp(`^${option}`) : option }).first().click();
}

function token() {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: userId, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })}.signature`;
}

function session(email: string) {
  const now = new Date().toISOString();
  return {
    access_token: token(),
    refresh_token: 'fixture-refresh-token',
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: 'bearer',
    user: {
      id: userId,
      aud: 'authenticated',
      role: 'authenticated',
      email,
      email_confirmed_at: now,
      confirmed_at: now,
      last_sign_in_at: now,
      app_metadata: { provider: 'email', providers: ['email'] },
      user_metadata: {},
      identities: [],
      created_at: now,
      updated_at: now,
      is_anonymous: false
    }
  };
}

/** Camada flutuante na top layer e sem corte: o ponto central do item pertence à própria camada. */
async function expectOnTop(layer: ReturnType<Page['locator']>, item: ReturnType<Page['locator']>) {
  expect(await layer.evaluate(element => element.closest(':popover-open') !== null)).toBe(true);
  await item.scrollIntoViewIfNeeded();
  expect(await item.evaluate(element => {
    const rect = element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
  })).toBe(true);
}

type Write = { path: string; body: string | null };
const connectionId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const fact = (id: string, account: string, cents: number, date: string, description: string, source = 'pluggy') =>
  ({ id, account_id: account, source, description, amount_cents: cents, date, provider_category: null, operation_type: null, merchant: null,
    bill_external_id: null, bill_due_date: null, installment_number: null, installment_total: null, original_fact_id: null, created_at: `${date}T12:00:00Z` });
const decision = (factId: string, kind: string, author: 'owner' | 'auto', fields: Record<string, unknown>, at = '2026-11-17T10:00:00Z') =>
  ({ id: `${factId}-${kind}-${author}-${at}`, fact_id: factId, kind, author, created_at: at, reason: author === 'auto' ? 'CLA-02' : 'REV', ...fields });

/** Banco v3 simulado (views e RPCs do dono) com dados fictícios. */
async function mockSupabase(page: Page, owner = true, writes: Write[] = [], options: { lastAttemptAt?: string } = {}) {
  // Os dados de teste são de nov/2026 e as telas abrem no mês corrente: o relógio fica fixo.
  await page.clock.setFixedTime(new Date('2026-11-18T12:00:00-03:00'));
  let reviewStartDate: string | null = null;
  const facts = [
    fact('f-boleto', 'acc-conta', -123456, '2026-11-12', 'PAGAMENTO FATURA CARTAO'),
    fact('f-mercado', 'acc-conta', -8740, '2026-11-15', 'MERCADO BOM PRECO'),
    fact('f-loja', 'acc-cartao', -10136, '2026-11-04', 'LOJA ONLINE 3/10'),
    fact('f-joao', 'acc-conta', 15000, '2026-11-14', 'PIX RECEBIDO JOAO PEREIRA'),
    fact('f-aluguel', 'acc-conta', -180000, '2026-11-05', 'ALUGUEL IMOBILIARIA'),
    fact('f-restaurante', 'acc-conta', -18000, '2026-11-10', 'RESTAURANTE SABOR'),
    fact('f-ana', 'acc-conta', 6000, '2026-11-16', 'PIX RECEBIDO ANA COSTA'),
    fact('f-salario', 'acc-conta', 500000, '2026-11-05', 'SALARIO EMPRESA'),
    fact('f-feira', 'acc-carteira', -4500, '2026-11-02', 'Feira do bairro', 'manual')
  ];
  let webhookConfigured = false;
  const decisions: Record<string, unknown>[] = [
    decision('f-boleto', 'nature', 'auto', { nature: 'card_payment' }),
    decision('f-mercado', 'category', 'auto', { category_id: 'groceries', confidence_bp: 8200 }),
    decision('f-aluguel', 'category', 'auto', { category_id: 'housing', confidence_bp: 9500 }),
    decision('f-aluguel', 'fixed', 'auto', { fixed_item_id: 'fx-aluguel' }),
    decision('f-restaurante', 'category', 'owner', { category_id: 'restaurants' }),
    decision('f-restaurante', 'receivable', 'owner', { receivable_cents: 6000 }),
    decision('f-salario', 'category', 'owner', { category_id: 'salary' }),
    decision('f-feira', 'category', 'owner', { category_id: 'groceries' })
  ];
  const categories = [
    ['salary', 'Salário', 'income', 'briefcase', 'chart-category-2'], ['groceries', 'Supermercado', 'expense', 'shopping-cart', 'chart-category-2'],
    ['restaurants', 'Restaurantes', 'expense', 'utensils', 'chart-category-3'], ['housing', 'Moradia', 'expense', 'home', 'chart-category-1'],
    ['fees_interest', 'Tarifas e juros', 'expense', 'percent', 'chart-category-4'], ['extraordinary_income', 'Receitas extraordinárias', 'income', 'sparkles', 'chart-category-5']
  ].map(([id, name, applicability, icon, color], index) => ({ id, system: true, name, applicability, recurring_income: false, icon_key: icon, color_key: color, sort_order: index, archived_at: null }));
  const boxes = [
    { id: 'box-viagem', name: 'Viagem', opening_balance_cents: 435000, target_cents: 800000, target_date: '2027-06-30', monthly_contribution_cents: 50000 },
    { id: 'box-reserva', name: 'Reserva', opening_balance_cents: 800000, target_cents: 1500000, target_date: '2027-12-31', monthly_contribution_cents: 30000 }
  ];
  const budgets = [{ category_id: 'restaurants', monthly_limit_cents: 15000 }, { category_id: 'groceries', monthly_limit_cents: 10000 }];
  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

  await page.route('http://127.0.0.1:54321/**', async (route: Route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path === '/auth/v1/token') return json(route, session('owner@example.test'));
    if (path === '/auth/v1/recover') return json(route, {});
    if (path === '/auth/v1/logout') return route.fulfill({ status: 204, body: '' });
    if (path === '/rest/v1/profile') {
      const profile = { id: userId, email: 'owner@example.test', holder_name: null, review_start_date: reviewStartDate };
      const single = route.request().headers().accept?.includes('application/vnd.pgrst.object+json');
      if (!owner) return single ? json(route, null) : json(route, []);
      return json(route, single ? profile : [profile]);
    }
    if (path === '/rest/v1/accounts') return json(route, [
      { id: 'acc-conta', connection_id: connectionId, name: 'Conta Sintética', kind: 'checking', bank_id: null, opening_balance_cents: 0, archived_at: null, created_at: '2026-11-01T00:00:00Z' },
      { id: 'acc-cartao', connection_id: connectionId, name: 'Cartão Sintético', kind: 'credit_card', bank_id: null, opening_balance_cents: 0, archived_at: null, created_at: '2026-11-01T00:00:00Z' },
      { id: 'acc-carteira', connection_id: null, name: 'Carteira', kind: 'checking', bank_id: null, opening_balance_cents: 0, archived_at: null, created_at: '2026-11-01T00:00:00Z' }
    ]);
    if (path === '/rest/v1/cards') return json(route, [{ account_id: 'acc-cartao', closing_day: 5, due_day: 12, cycle_source: 'owner', limit_cents: 500000, available_cents: null, limit_updated_at: null }]);
    if (path === '/rest/v1/categories') return json(route, url.searchParams.get('recurring_income') === 'eq.true' ? categories.filter(item => item.id === 'salary') : categories);
    if (path === '/rest/v1/fixed_items') return json(route, [{ id: 'fx-aluguel', name: 'Aluguel', nature: 'expense', category_id: 'housing', match_key: 'aluguel imobiliaria', expected_cents: null, ended_at: null, created_at: '2026-10-01T00:00:00Z' }]);
    if (path === '/rest/v1/savings_boxes') return json(route, boxes);
    if (path === '/rest/v1/budgets') return json(route, budgets);
    if (['/rest/v1/classification_rules', '/rest/v1/statement_marks'].includes(path)) return json(route, []);
    if (path === '/rest/v1/facts') return json(route, facts);
    if (path === '/rest/v1/decisions') return json(route, decisions);
    if (path === '/rest/v1/connections') return json(route, [{ id: connectionId, institution_name: 'Banco Sintético', status: 'ready',
      last_source_updated_at: '2026-11-13T12:00:00Z', last_attempt_at: options.lastAttemptAt ?? '2026-11-18T13:00:00Z', last_success_at: options.lastAttemptAt ?? '2026-11-18T13:00:00Z', last_error: null }]);
    if (path === '/rest/v1/sync_runs') return json(route, [{ id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', connection_id: connectionId, status: 'succeeded', trigger: 'initial',
      items_received: 8, facts_created: 8, facts_updated: 0, skipped: 0, created_at: '2026-11-14T12:00:00Z' }]);
    if (path === '/functions/v1/pluggy-webhook-setup') {
      writes.push({ path, body: route.request().postData() });
      webhookConfigured = true;
      return json(route, { mode: 'manual', url: 'https://projeto.supabase.co/functions/v1/pluggy-webhook', headerName: 'X-Webhook-Secret', secret: 'a'.repeat(64), event: 'all' });
    }
    if (path === '/functions/v1/pluggy-sync') {
      writes.push({ path, body: route.request().postData() });
      return json(route, { connectionId, runId: 'run', counts: {}, autoDecisions: 0 });
    }
    if (path.startsWith('/rest/v1/rpc/')) {
      if (path.endsWith('/pluggy_credentials_status')) return json(route, [{ configured: true, client_id_suffix: 'ab12', tested_at: '2026-11-18T12:00:00Z' }]);
      if (path.endsWith('/v2_import_report')) return json(route, null);
      if (path.endsWith('/webhook_status')) return json(route, [{ configured: webhookConfigured, mode: webhookConfigured ? 'manual' : null,
        configured_at: webhookConfigured ? '2026-11-18T12:00:00Z' : null, last_event_at: null, last_event_type: null, last_event_status: null, events_7d: 0 }]);
      writes.push({ path, body: route.request().postData() });
      const body = JSON.parse(route.request().postData() ?? '{}') as Record<string, unknown>;
      if (path.endsWith('/record_decisions')) {
        const items = body.p_items as Record<string, unknown>[];
        items.forEach((item, index) => decisions.push({ ...item, id: `owner-${decisions.length}`, author: 'owner', created_at: `2026-11-18T1${index % 10}:30:00Z` }));
        return json(route, items.length);
      }
      if (path.endsWith('/save_fixed_item')) return json(route, body.p_id ?? 'fx-novo');
      if (path.endsWith('/create_manual_entries')) {
        for (const item of body.p_facts as Record<string, unknown>[]) facts.push({ ...fact(item.id as string, item.account_id as string, Number(item.amount_cents), item.date as string, item.description as string, 'manual'),
          installment_number: (item.installment_number as number | undefined) ?? null, installment_total: (item.installment_total as number | undefined) ?? null });
        (body.p_decisions as Record<string, unknown>[]).forEach((item, index) => decisions.push({ ...item, id: `owner-${decisions.length}`, author: 'owner', created_at: `2026-11-18T2${index % 10}:00:00Z` }));
        return json(route, (body.p_facts as unknown[]).length);
      }
      if (path.endsWith('/delete_manual_fact')) {
        const index = facts.findIndex(item => item.id === body.p_fact_id);
        if (index >= 0) facts.splice(index, 1);
        return json(route, null);
      }
      if (path.endsWith('/set_review_start')) reviewStartDate = body.p_date as string | null;
      return json(route, null);
    }
    return json(route, {}, 404);
  });
}

async function login(page: Page, destination = 'overview', heading = 'Visão geral') {
  await page.goto(`/#${destination}`);
  await page.getByLabel('E-mail').fill('owner@example.test');
  await page.getByLabel('Senha', { exact: true }).fill('uma-senha-local-segura');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
}

const recorded = (writes: Write[]) => writes.filter(write => write.path === '/rest/v1/rpc/record_decisions')
  .flatMap(write => JSON.parse(write.body ?? '{}').p_items as Record<string, unknown>[]);

test('protege a aplicação, autentica o proprietário e encerra a sessão', async ({ page }) => {
  await mockSupabase(page);
  await page.goto('/#overview');
  await expect(page.getByRole('heading', { name: 'Entrar', level: 1 })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Navegação principal' })).toHaveCount(0);
  await login(page);
  await expect(page.getByText('owner@example.test')).toHaveCount(0);
  // Sair mora no menu da conta (D-042) e sempre pede confirmação, começando no Cancelar (D-041).
  await page.getByRole('button', { name: 'Menu da conta' }).click();
  await page.getByRole('menu', { name: 'Menu da conta' }).getByRole('menuitem', { name: 'Sair' }).click();
  const confirm = page.getByRole('dialog', { name: 'Sair da conta' });
  await expect(confirm.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await confirm.getByRole('button', { name: 'Cancelar' }).click();
  await expect(page.getByRole('button', { name: 'Menu da conta' })).toBeFocused();
  await page.getByRole('button', { name: 'Menu da conta' }).click();
  await page.getByRole('menuitem', { name: 'Sair' }).click();
  await page.getByRole('dialog', { name: 'Sair da conta' }).getByRole('button', { name: 'Sair' }).click();
  await expect(page.getByRole('heading', { name: 'Entrar', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Mostrar senha' }).click();
  await expect(page.getByLabel('Senha', { exact: true })).toHaveAttribute('type', 'text');
});

test('recuperação usa resposta neutra para não enumerar usuários', async ({ page }) => {
  await mockSupabase(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Esqueci minha senha' }).click();
  await page.getByLabel('E-mail').fill('owner@example.test');
  await page.getByRole('button', { name: 'Enviar instruções' }).click();
  await expect(page.getByText('Se o e-mail estiver autorizado, você receberá as instruções de recuperação.')).toBeVisible();
});

test('nega sessão autenticada sem perfil proprietário', async ({ page }) => {
  await mockSupabase(page, false);
  await page.goto('/');
  await page.getByLabel('E-mail').fill('other@example.test');
  await page.getByLabel('Senha', { exact: true }).fill('uma-senha-local-segura');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('alert')).toContainText('não está autorizada');
  await expect(page.getByRole('navigation', { name: 'Navegação principal' })).toHaveCount(0);
});

test('mantém as telas da v3 sem violações WCAG A/AA detectáveis', async ({ page }) => {
  await mockSupabase(page);
  await login(page);
  for (const destination of ['overview', 'connections', 'review', 'review?view=suggestions', 'review?view=history', 'transactions', 'transactions?id=f-restaurante', 'budgets', 'budgets?tab=fixed', 'savings', 'reports', 'cards', 'cards?card=acc-cartao', 'categories']) {
    await page.goto(`/#${destination}`);
    await expect(page.getByRole('main')).toBeVisible();
    // Axe mede cor real: espera as entradas (fade/rise) terminarem para não medir texto translúcido.
    await page.waitForFunction(() => document.getAnimations().every(animation => animation.playState !== 'running' || animation.effect?.getTiming().iterations === Infinity));
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(results.violations).toEqual([]);
  }
});

test('REV-02 pendências: vínculo antes de categoria e confirmação com um toque aprende o alias', async ({ page }) => {
  const writes: Write[] = [];
  await mockSupabase(page, true, writes);
  await login(page, 'review', 'Revisão');
  const link = page.getByRole('region', { name: /Vincular/ });
  await expect(link.getByText('PAGAMENTO FATURA CARTAO')).toBeVisible();
  await expect(link.getByText('Qual fatura ele pagou?')).toBeVisible();
  const categorize = page.getByRole('region', { name: /Categorizar/ });
  await expect(categorize.getByText('82% de confiança')).toBeVisible();
  await page.getByRole('button', { name: 'Vínculos 1' }).click();
  await expect(page.getByRole('region', { name: /Categorizar/ })).toHaveCount(0);
  await page.getByRole('button', { name: /^Todas/ }).click();
  await page.getByRole('button', { name: 'Confirmar Supermercado para MERCADO BOM PRECO' }).click();
  await expect(page.getByText('Categoria confirmada. O app aprendeu com ela.')).toBeVisible();
  expect(recorded(writes)).toEqual([{ fact_id: 'f-mercado', kind: 'category', reason: 'REV', category_id: 'groceries' }]);
  const alias = writes.find(write => write.path === '/rest/v1/rpc/save_classification_rule');
  expect(JSON.parse(alias?.body ?? '{}')).toMatchObject({ p_category_id: 'groceries', p_kind: 'alias', p_value: 'mercado bom preco', p_weight_bp: 9000 });
  await expect(page.getByRole('button', { name: 'Confirmar Supermercado para MERCADO BOM PRECO' })).toHaveCount(0);
});

test('REV-05 sugestões em aba própria: recusar o provável fixo vale só para ele e o reembolso confirmado abate a despesa', async ({ page }) => {
  const writes: Write[] = [];
  await mockSupabase(page, true, writes);
  await login(page, 'review', 'Revisão');
  await page.getByRole('tab', { name: /Sugestões · 2/ }).click();
  const fixed = page.getByRole('region', { name: /Provável fixo/ });
  await expect(fixed.getByText('ALUGUEL IMOBILIARIA')).toBeVisible();
  await fixed.getByRole('button', { name: 'Não é' }).click();
  await expect(page.getByText('Este lançamento não é do fixo.')).toBeVisible();
  expect(recorded(writes)).toEqual([{ fact_id: 'f-aluguel', kind: 'fixed', reason: 'REV', fixed_item_id: null }]);
  await expect(page.getByRole('region', { name: /Provável fixo/ })).toHaveCount(0);
  const refund = page.getByRole('region', { name: /Reembolso/ });
  await expect(refund).toContainText('Abate RESTAURANTE SABOR');
  await expect(refund).toContainText('Restaurantes');
  await refund.getByRole('button', { name: 'Confirmar' }).click();
  await expect(page.getByText('Reembolso confirmado.')).toBeVisible();
  expect(recorded(writes).at(-1)).toEqual({ fact_id: 'f-ana', kind: 'nature', reason: 'REV', nature: 'reimbursement', linked_to_fact_id: 'f-restaurante' });
  await expect(page.getByText('Nenhuma sugestão aberta')).toBeVisible();
});

test('REE-01 diálogo: marcar recebimento como reembolso mostra como fica e grava o vínculo', async ({ page }) => {
  const writes: Write[] = [];
  await mockSupabase(page, true, writes);
  await login(page, 'review', 'Revisão');
  await page.getByRole('region', { name: /Categorizar/ }).getByRole('listitem').filter({ hasText: 'PIX RECEBIDO JOAO PEREIRA' }).getByRole('button', { name: 'Revisar' }).click();
  const dialog = page.getByRole('dialog', { name: 'Revisar lançamento' });
  await pick(dialog, 'O que é este lançamento', 'Reembolso de uma despesa');
  await pick(dialog, 'Qual despesa ele devolve', 'RESTAURANTE SABOR');
  const outcome = dialog.getByRole('region', { name: 'Como fica' });
  await expect(outcome).toContainText('Restaurantes');
  await expect(outcome).toContainText('R$ 30,00');
  await expect(dialog.getByText(/Histórico deste lançamento/)).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Lançamento revisado.')).toBeVisible();
  expect(recorded(writes)).toEqual([{ fact_id: 'f-joao', kind: 'nature', reason: 'REV', nature: 'reimbursement', linked_to_fact_id: 'f-restaurante' }]);
});

test('FIX-01 revisar lançamento: criar fixo a partir do lançamento grava o fixo e o vínculo', async ({ page }) => {
  const writes: Write[] = [];
  await mockSupabase(page, true, writes);
  await login(page, 'review', 'Revisão');
  await page.getByRole('region', { name: /Categorizar/ }).getByRole('listitem').filter({ hasText: 'MERCADO BOM PRECO' }).getByRole('button', { name: 'Alterar' }).click();
  const dialog = page.getByRole('dialog', { name: 'Revisar lançamento' });
  await pick(dialog, 'Categoria', 'Supermercado');
  await pick(dialog, 'Lançamento fixo', /^Criar fixo/);
  await dialog.getByLabel('Nome do fixo').fill('Mercado do mês');
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText(/Fixo “Mercado do mês” criado/)).toBeVisible();
  expect(JSON.parse(writes.find(write => write.path === '/rest/v1/rpc/save_fixed_item')?.body ?? '{}'))
    .toMatchObject({ p_id: null, p_name: 'Mercado do mês', p_nature: 'expense', p_category_id: 'groceries', p_match_key: 'mercado bom preco' });
  expect(recorded(writes)).toEqual([{ fact_id: 'f-mercado', kind: 'category', reason: 'REV', category_id: 'groceries' },
    { fact_id: 'f-mercado', kind: 'fixed', reason: 'REV', fixed_item_id: 'fx-novo' }]);
});

test('histórico mostra quem decidiu e permite revisar de novo com o histórico de decisões', async ({ page }) => {
  await mockSupabase(page);
  await login(page, 'review', 'Revisão');
  await page.getByRole('tab', { name: /Histórico/ }).click();
  const table = page.getByRole('table', { name: 'Histórico da revisão' });
  const salary = table.getByRole('row').filter({ hasText: 'SALARIO EMPRESA' });
  await expect(salary).toContainText('Salário');
  await expect(salary).toContainText('Você');
  await salary.getByRole('button', { name: 'Revisar novamente' }).click();
  const dialog = page.getByRole('dialog', { name: 'Revisar lançamento' });
  await dialog.getByText(/Histórico deste lançamento · 1/).click();
  await expect(dialog.getByText(/Você · categoria: Salário/)).toBeVisible();
});

test('exibe estado da fonte e solicita sincronização sem enviar credenciais', async ({ page }) => {
  const writes: Write[] = [];
  await mockSupabase(page, true, writes);
  await login(page);
  await page.goto('/#connections');
  await expect(page.getByRole('heading', { name: 'Conexões bancárias' })).toBeVisible();
  const ready = page.getByRole('region', { name: /Atualizadas/ });
  await expect(ready.getByRole('heading', { name: 'Banco Sintético' })).toBeVisible();
  await expect(ready).toContainText('13/11/2026');
  await expect(ready).toContainText('8 itens recebidos');
  await page.getByRole('button', { name: 'Sincronizar agora' }).click();
  await expect.poll(() => writes.some(write => write.path === '/functions/v1/pluggy-sync')).toBe(true);
  const syncCall = writes.find(write => write.path === '/functions/v1/pluggy-sync');
  expect(syncCall?.body).toContain(connectionId);
  expect(syncCall?.body).not.toMatch(/client|secret|api.?key/i);
});

test('sincroniza ao abrir a conexão sem tentativa há mais de 6 h e avisa se falhar (D-061)', async ({ page }) => {
  const writes: Write[] = [];
  await mockSupabase(page, true, writes, { lastAttemptAt: '2026-11-14T12:00:00Z' });
  let release: () => void = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route('http://127.0.0.1:54321/functions/v1/pluggy-sync', async route => {
    writes.push({ path: '/functions/v1/pluggy-sync', body: route.request().postData() });
    await held;
    await route.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ error: 'pluggy_request_500' }) });
  });
  await login(page);
  await expect(page.getByRole('status').filter({ hasText: 'Atualizando contas…' })).toBeVisible();
  release();
  await expect(page.getByRole('status').filter({ hasText: 'Não foi possível atualizar as contas automaticamente.' })).toBeVisible();
  const calls = writes.filter(write => write.path === '/functions/v1/pluggy-sync');
  expect(calls).toHaveLength(1);
  expect(calls[0]?.body).toContain(connectionId);
});

test('não sincroniza ao abrir quando a última tentativa é recente (D-061)', async ({ page }) => {
  const writes: Write[] = [];
  await mockSupabase(page, true, writes);
  await login(page);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForTimeout(300);
  expect(writes.some(write => write.path === '/functions/v1/pluggy-sync')).toBe(false);
});

test('avisa quando não consegue iniciar uma conexão bancária', async ({ page }) => {
  await mockSupabase(page);
  await page.route('http://127.0.0.1:54321/functions/v1/pluggy-connect-token', route => route.fulfill({
    status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'authentication_required' })
  }));
  await login(page);
  await page.goto('/#connections');
  await page.getByRole('button', { name: 'Conectar instituição' }).first().click();
  await expect(page.getByRole('alert')).toContainText('Não foi possível concluir a conexão. Tente novamente.');
});

test('nome do titular é salvo pelo menu da conta', async ({ page }) => {
  const writes: Write[] = [];
  await mockSupabase(page, true, writes);
  await login(page);
  await page.getByRole('button', { name: 'Menu da conta' }).click();
  await page.getByRole('menuitem', { name: 'Nome do titular' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nome do titular' });
  await dialog.getByLabel('Nome completo').fill('Titular');
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(dialog.getByText('Informe nome e sobrenome.')).toBeVisible();
  await dialog.getByLabel('Nome completo').fill('  Titular   Sintético ');
  await dialog.getByLabel('Nome completo').press('Enter');
  await expect(page.getByText('Nome salvo. Nenhum Pix novo para ajustar.')).toBeVisible();
  const call = writes.find(write => write.path === '/rest/v1/rpc/set_holder_name');
  expect(JSON.parse(call?.body ?? '{}')).toEqual({ p_name: 'Titular Sintético' });
});

test('barra inferior mostra pendências da v3 e o menu da conta no cabeçalho troca o tema e sai', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockSupabase(page);
  await login(page);
  const navigation = page.getByRole('navigation', { name: 'Navegação principal' });
  await expect(navigation.getByRole('link', { name: 'Revisão 5 pendentes' })).toBeVisible();
  const account = page.getByRole('button', { name: 'Menu da conta' });
  await account.click();
  const theme = page.getByRole('menuitemcheckbox', { name: 'Tema escuro' });
  await expect(theme).toBeFocused();
  const before = await theme.getAttribute('aria-checked');
  await theme.click();
  await expect(theme).toHaveAttribute('aria-checked', before === 'true' ? 'false' : 'true');
  await page.keyboard.press('Escape');
  await expect(account).toBeFocused();
  await account.click();
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitem', { name: 'Sair' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.getByRole('dialog', { name: 'Sair da conta' }).getByRole('button', { name: 'Sair' }).click();
  await expect(page.getByRole('heading', { name: 'Entrar', level: 1 })).toBeVisible();
});

test('V3-005 cores do app: a paleta escolhida vale na hora, fica salva no aparelho e volta ao padrão', async ({ page }) => {
  await mockSupabase(page);
  await login(page);
  await page.getByRole('button', { name: 'Menu da conta' }).click();
  await page.getByRole('menuitem', { name: 'Cores do app' }).click();
  const dialog = page.getByRole('dialog', { name: 'Cores do app' });
  await pick(dialog, 'Cor de destaque', 'Índigo');
  await pick(dialog, 'Tom neutro', 'Zinco');
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'indigo zinco');
  expect(await page.evaluate(() => localStorage.getItem('pf-palette'))).toBe('indigo zinco');
  const accent = () => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--color-action-primary').trim());
  const indigo = await accent();
  await dialog.getByRole('button', { name: 'Voltar ao padrão' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'azul ardosia');
  expect(await accent()).not.toBe(indigo);
  await pick(dialog, 'Cor de destaque', 'Índigo');
  await dialog.getByRole('button', { name: 'Pronto' }).click();
  // Antes da primeira pintura (index.html): a paleta já vale ao recarregar, mesmo na tela de entrada.
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'indigo ardosia');
  expect(await accent()).toBe(indigo);
});

test('menu da conta abre inteiro acima da sidebar recolhida', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockSupabase(page);
  await login(page);
  await page.getByRole('button', { name: 'Recolher menu' }).click();
  await page.getByRole('button', { name: 'Menu da conta' }).click();
  const menu = page.getByRole('menu', { name: 'Menu da conta' });
  await expectOnTop(menu, menu.getByRole('menuitemcheckbox', { name: 'Tema escuro' }));
  await expectOnTop(menu, menu.getByRole('menuitem', { name: 'Sair' }));
});

test('Revisão no celular: cards com ações de 44 px e valores ocultáveis', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockSupabase(page);
  await login(page, 'review', 'Revisão');
  await expect(page.getByText('− R$ 1.234,56').first()).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(width).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: 'Ocultar valores' }).click();
  await expect(page.getByText('R$ 1.234,56')).toHaveCount(0);
  await expect(page.getByText('R$ •••••').first()).toBeVisible();
  const confirm = page.getByRole('button', { name: 'Confirmar Supermercado para MERCADO BOM PRECO' });
  expect((await confirm.boundingBox())?.height).toBeGreaterThanOrEqual(44);
});

const created = (writes: Write[]) => writes.filter(write => write.path === '/rest/v1/rpc/create_manual_entries')
  .map(write => JSON.parse(write.body ?? '{}') as { p_facts: Record<string, unknown>[]; p_decisions: Record<string, unknown>[] });

test('LIV-08 transações: marcas, filtros rápidos e totais com sugerido e a receber', async ({ page }) => {
  await mockSupabase(page);
  await login(page, 'transactions', 'Transações');
  const table = page.getByRole('table', { name: 'Lançamentos' });
  await expect(table.getByRole('row').filter({ hasText: 'RESTAURANTE SABOR' })).toContainText('A receber R$ 60,00');
  await expect(table.getByRole('row').filter({ hasText: 'MERCADO BOM PRECO' })).toContainText('Sugerida');
  await expect(table.getByRole('row').filter({ hasText: 'Feira do bairro' })).toContainText('Manual');
  const totals = page.getByRole('region', { name: 'Totais do período' });
  await expect(totals).toContainText('Inclui R$ 87,40 sugerido');
  await expect(totals).toContainText('1 despesa rateada');
  await page.getByRole('button', { name: /^Manuais 1/ }).click();
  await expect(table.getByRole('row')).toHaveCount(2);
  await expect(page).toHaveURL(/show=manual/);
});

test('REE-03 painel lateral: histórico de decisões, rateio e ajuste ligado ao original', async ({ page }) => {
  const writes: Write[] = [];
  await mockSupabase(page, true, writes);
  await login(page, 'transactions', 'Transações');
  await page.getByRole('button', { name: 'RESTAURANTE SABOR' }).click();
  const panel = page.getByRole('dialog', { name: 'RESTAURANTE SABOR' });
  await expect(panel.getByRole('region', { name: 'Rateio' })).toContainText('Falta receber R$ 60,00');
  await expect(panel.getByText(/Você · categoria: Restaurantes/)).toBeVisible();
  await panel.getByRole('button', { name: 'Editar rateio' }).click();
  const split = page.getByRole('dialog', { name: 'Editar rateio' });
  await split.getByLabel('Ou em percentual').fill('50');
  await split.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Rateio salvo.')).toBeVisible();
  expect(recorded(writes).at(-1)).toEqual({ fact_id: 'f-restaurante', kind: 'receivable', reason: 'REE-03', receivable_bp: 5000 });
  await page.getByRole('dialog', { name: 'RESTAURANTE SABOR' }).getByRole('button', { name: 'Ajustar valor' }).click();
  const adjust = page.getByRole('dialog', { name: 'Ajustar valor' });
  await adjust.getByLabel('Valor correto').fill('195,00');
  await adjust.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Ajuste registrado. O lançamento do banco não muda.')).toBeVisible();
  const [plan] = created(writes);
  expect(plan?.p_facts[0]).toMatchObject({ account_id: 'acc-conta', date: '2026-11-10', amount_cents: '-1500', description: 'Ajuste: RESTAURANTE SABOR' });
  expect(plan?.p_decisions.map(item => [item.kind, item.linked_to_fact_id ?? item.category_id])).toEqual([['nature', 'f-restaurante'], ['category', 'restaurants']]);
});

test('PAR-02 nova movimentação: compra parcelada no cartão grava só a 1ª parcela, com categoria e rateio', async ({ page }) => {
  const writes: Write[] = [];
  await mockSupabase(page, true, writes);
  await login(page, 'transactions', 'Transações');
  await page.getByRole('button', { name: 'Nova movimentação' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Nova movimentação' });
  await pick(dialog, 'Conta', 'Cartão Sintético');
  await dialog.getByLabel('Descrição').fill('Jantar de aniversário');
  await dialog.getByLabel('Parcelas').selectOption('3');
  await dialog.getByLabel('Valor total').fill('600,00');
  await expect(dialog.getByText(/3 × R\$ 200,00/)).toBeVisible();
  await pick(dialog, 'Categoria', 'Restaurantes');
  await dialog.getByLabel('Vou dividir com outras pessoas').check();
  await dialog.getByLabel('Quanto volta para você').fill('400,00');
  await expect(dialog.getByText('a receber R$ 400,00')).toBeVisible();
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Compra registrada. As próximas parcelas aparecem como previstas.')).toBeVisible();
  const [plan] = created(writes);
  expect(plan?.p_facts).toHaveLength(1);
  expect(plan?.p_facts[0]).toMatchObject({ account_id: 'acc-cartao', amount_cents: '-20000', installment_number: 1, installment_total: 3, description: 'Jantar de aniversário' });
  expect(plan?.p_decisions.map(item => item.kind)).toEqual(['nature', 'category', 'receivable']);
  await expect(page.getByRole('table', { name: 'Lançamentos' }).getByRole('row').filter({ hasText: 'Jantar de aniversário' })).toContainText('Parcela 1 de 3');
});

test('LIV-03 nova movimentação no celular: transferência cria os dois lados ligados', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const writes: Write[] = [];
  await mockSupabase(page, true, writes);
  await login(page, 'transactions', 'Transações');
  await page.getByRole('button', { name: 'Nova movimentação' }).last().click();
  const dialog = page.getByRole('dialog', { name: 'Nova movimentação' });
  await pick(dialog, 'O que é', 'Transferência entre suas contas');
  await pick(dialog, 'De', 'Conta Sintética');
  await pick(dialog, 'Para', 'Carteira');
  await dialog.getByLabel('Valor').fill('300,00');
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Transferência registrada nas duas pontas.')).toBeVisible();
  const [plan] = created(writes);
  expect(plan?.p_facts.map(item => [item.account_id, item.amount_cents])).toEqual([['acc-conta', '-30000'], ['acc-carteira', '30000']]);
  expect(plan?.p_decisions.map(item => item.counterpart_fact_id)).toEqual([plan?.p_facts[1]?.id, plan?.p_facts[0]?.id]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('exclui lançamento manual pelo painel, com confirmação começando no Cancelar', async ({ page }) => {
  const writes: Write[] = [];
  await mockSupabase(page, true, writes);
  await login(page, 'transactions', 'Transações');
  await page.getByRole('button', { name: 'Feira do bairro' }).click();
  await page.getByRole('dialog', { name: 'Feira do bairro' }).getByRole('button', { name: 'Excluir' }).click();
  const confirm = page.getByRole('dialog', { name: 'Excluir lançamento' });
  await expect(confirm.getByRole('button', { name: 'Cancelar' })).toBeFocused();
  await confirm.getByRole('button', { name: 'Excluir' }).click();
  await expect(page.getByText('Lançamento excluído.')).toBeVisible();
  expect(JSON.parse(writes.find(write => write.path === '/rest/v1/rpc/delete_manual_fact')?.body ?? '{}')).toEqual({ p_fact_id: 'f-feira' });
  await expect(page.getByRole('button', { name: 'Feira do bairro' })).toHaveCount(0);
});

test('PLA-05 orçamentos: plano do mês em linha e metas por situação; definir meta grava o teto', async ({ page }) => {
  const writes: Write[] = [];
  await mockSupabase(page, true, writes);
  await login(page, 'budgets', 'Orçamentos');
  const plan = page.getByRole('region', { name: 'Plano de nov/2026' });
  await expect(plan).toContainText('Receita prevista');
  await expect(plan).toContainText('R$ 800,00');
  await expect(page.getByRole('heading', { name: /Acima do teto/ })).toBeVisible();
  await expect(page.getByText('Inclui R$ 87,40 sugerido')).toBeVisible();
  await page.getByRole('button', { name: 'Definir meta' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Definir meta' });
  await pick(dialog, 'Categoria', 'Moradia');
  await dialog.getByLabel('Teto mensal').fill('2.000,00');
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Meta salva.')).toBeVisible();
  expect(JSON.parse(writes.find(write => write.path === '/rest/v1/rpc/set_budget')?.body ?? '{}')).toEqual({ p_category_id: 'housing', p_monthly_limit_cents: '200000' });
});

test('FIX-04 fixos: previsto com a origem e valor fixo pelo diálogo', async ({ page }) => {
  const writes: Write[] = [];
  await mockSupabase(page, true, writes);
  await login(page, 'budgets?tab=fixed', 'Orçamentos');
  const table = page.getByRole('table', { name: 'Fixos' });
  await expect(table.getByRole('row').filter({ hasText: 'Aluguel' })).toBeVisible();
  await table.getByRole('button', { name: /Aluguel/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Aluguel' });
  await dialog.getByLabel('Valor fixo').check();
  await dialog.getByLabel('Valor previsto').fill('1.800,00');
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Fixo salvo.')).toBeVisible();
  expect(JSON.parse(writes.find(write => write.path === '/rest/v1/rpc/save_fixed_item')?.body ?? '{}')).toMatchObject({ p_id: 'fx-aluguel', p_expected_cents: '180000', p_ended_at: null });
});

test('CAI-03 caixinhas: chega x faltariam, atalho do aporte necessário e aporte manual ligado', async ({ page }) => {
  const writes: Write[] = [];
  await mockSupabase(page, true, writes);
  await login(page, 'savings', 'Caixinhas');
  await expect(page.getByRole('region', { name: /Chega na data/ })).toContainText('Viagem');
  const short = page.getByRole('region', { name: /Faltariam/ });
  await expect(short).toContainText('Reserva');
  await expect(short).toContainText('Faltariam R$ 2.800,00');
  await short.getByRole('button', { name: 'Editar' }).click();
  const dialog = page.getByRole('dialog', { name: 'Editar caixinha' });
  await dialog.getByRole('button', { name: 'Usar R$ 500,00' }).click();
  await expect(dialog.getByLabel('Aporte mensal')).toHaveValue('500,00');
  await expect(dialog.getByRole('region', { name: 'Projeção' })).toContainText('chega na data');
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Caixinha salva.')).toBeVisible();
  expect(JSON.parse(writes.find(write => write.path === '/rest/v1/rpc/save_savings_box')?.body ?? '{}')).toMatchObject({ p_id: 'box-reserva', p_monthly_contribution_cents: '50000' });
  await page.getByRole('region', { name: /Chega na data/ }).getByRole('button', { name: /Movimentos/ }).first().click();
  const drawer = page.getByRole('dialog', { name: /Movimentos de/ });
  await drawer.getByRole('button', { name: 'Registrar aporte ou resgate' }).click();
  await pick(drawer, 'Conta', 'Conta Sintética');
  await drawer.getByLabel('Valor').fill('100,00');
  await drawer.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Aporte registrado.')).toBeVisible();
  const created = JSON.parse(writes.find(write => write.path === '/rest/v1/rpc/create_manual_entries')?.body ?? '{}');
  expect(created.p_facts[0]).toMatchObject({ account_id: 'acc-conta', amount_cents: '-10000' });
  expect(created.p_decisions[0]).toMatchObject({ nature: 'savings_contribution' });
});

test('VIS-01 visão geral: totais do livro v3 com sugerido à parte e atenção com a Revisão', async ({ page }) => {
  await mockSupabase(page, true, []);
  await login(page);
  const metrics = page.getByRole('region', { name: 'Indicadores do mês' }).or(page.locator('[aria-label="Indicadores do mês"]'));
  await expect(metrics).toContainText('Despesas do período');
  await expect(page.getByRole('heading', { name: 'Precisa de atenção' })).toBeVisible();
  await expect(page.getByText(/para revisar|Revisão em dia/)).toBeVisible();
  await expect(page.getByRole('heading', { name: /Disponível em/ })).toBeVisible();
});

test('GER-07 indicadores abrem o que compõe o valor: despesas por categoria e faturas em aberto por fatura', async ({ page }) => {
  await mockSupabase(page, true, []);
  await login(page);
  await page.getByRole('button', { name: 'O que compõe: Despesas do período' }).click();
  const dialog = page.getByRole('dialog', { name: /Despesas de nov\/2026/ });
  const group = dialog.getByRole('region', { name: 'Por categoria' });
  await expect(group).toContainText('Moradia');
  await expect(group).toContainText('Supermercado');
  await expect(group).toContainText('sugerido');
  await dialog.getByRole('button', { name: 'Fechar' }).click();
  await page.getByRole('button', { name: 'O que compõe: Patrimônio em contas' }).click();
  await expect(page.getByRole('dialog', { name: /Patrimônio em nov\/2026/ }).getByRole('region', { name: 'Por conta' })).toContainText('Conta Sintética');
  await page.getByRole('dialog').getByRole('button', { name: 'Fechar' }).click();
  await page.goto('/#cards');
  await page.getByRole('button', { name: 'O que compõe: Faturas em aberto' }).click();
  const cards = page.getByRole('dialog', { name: 'Faturas em aberto' });
  await expect(cards.getByRole('region', { name: 'Por fatura' })).toContainText('Cartão Sintético');
});

test('PRE-03 relatórios: mês atual até agora e previsão de 12 meses', async ({ page }) => {
  await mockSupabase(page, true, []);
  await login(page, 'reports', 'Relatórios');
  await expect(page.getByRole('heading', { name: /até agora/ })).toBeVisible();
  await expect(page.getByText('Resultado em 12 meses')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Previsão financeira de 12 meses' }).getByRole('row')).toHaveCount(13);
});

test('FAT-07 cartões: bloco do cartão, detalhe com fatura e configurar ciclo grava pelo RPC', async ({ page }) => {
  const writes: Write[] = [];
  await mockSupabase(page, true, writes);
  await login(page, 'cards', 'Cartões');
  await page.getByRole('link', { name: /Cartão Sintético/ }).click();
  await expect(page.getByRole('heading', { name: 'Cartão Sintético', level: 2 })).toBeVisible();
  await expect(page.getByRole('tablist', { name: 'Faturas do Cartão Sintético' })).toBeVisible();
  await page.getByRole('button', { name: 'Configurar' }).click();
  const dialog = page.getByRole('dialog', { name: 'Configurar Cartão Sintético' });
  await dialog.getByLabel('Dia do fechamento').fill('7');
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Cartão configurado.')).toBeVisible();
  expect(JSON.parse(writes.find(write => write.path === '/rest/v1/rpc/set_card_cycle')?.body ?? '{}')).toMatchObject({ p_account_id: 'acc-cartao', p_closing_day: 7, p_due_day: 12 });
});

test('CLA-06 categorias: criar pela RPC v3 e exportar as regras aprendidas', async ({ page }) => {
  const writes: Write[] = [];
  await mockSupabase(page, true, writes);
  await login(page, 'categories', 'Categorias');
  await page.getByRole('button', { name: /Nova categoria|Categoria/ }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Nova categoria' });
  await dialog.getByLabel('Nome').fill('Pets');
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect.poll(() => writes.some(write => write.path === '/rest/v1/rpc/create_category')).toBe(true);
  expect(JSON.parse(writes.find(write => write.path === '/rest/v1/rpc/create_category')!.body ?? '{}')).toMatchObject({ p_name: 'Pets' });
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar regras' }).click();
  expect((await download).suggestedFilename()).toMatch(/^balanco-regras-\d{4}-\d{2}-\d{2}\.json$/);
});

test('PRE-04 orçamentos: despesas por categoria x receita com o que compõe a faixa; fixos no celular em lista', async ({ page }) => {
  await mockSupabase(page, true, []);
  await login(page, 'budgets', 'Orçamentos');
  const card = page.locator('.category-income');
  await expect(card.getByRole('heading', { name: 'Despesas por categoria x receita' })).toBeVisible();
  await card.getByRole('button', { name: /Ver valores/ }).click();
  await card.getByRole('button', { name: /Moradia/ }).first().click();
  await expect(page.getByRole('dialog', { name: /Moradia · nov\/2026/ })).toContainText('ALUGUEL IMOBILIARIA');
  await page.keyboard.press('Escape');
  await card.getByRole('button', { name: '12 meses' }).click();
  await expect(card.getByText('Seis meses realizados e seis previstos', { exact: false })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { location.hash = 'budgets?tab=fixed'; });
  await expect(page.getByRole('list', { name: 'Fixos' }).getByRole('button', { name: /Aluguel/ })).toBeVisible();
});

test('CON-01 contas na v3: saldo pelo livro, movimento do mês e fatura em aberto', async ({ page }) => {
  await mockSupabase(page, true, []);
  await login(page, 'accounts', 'Contas');
  const summary = page.getByRole('region', { name: 'Resumo das contas' });
  await expect(summary).toContainText('R$ 1.863,04');
  await expect(summary).toContainText('R$ 101,36');
  await expect(page.getByText('R$ 1.908,04')).toBeVisible();
});

test('V3-023 banco ainda da v2: tela de atualização pendente, sem formulário de login', async ({ page }) => {
  await mockSupabase(page, true, []);
  await page.route('**/rest/v1/profile*', route => route.fulfill({ status: 404, contentType: 'application/json',
    body: JSON.stringify({ code: 'PGRST205', message: "Could not find the table 'public.profile' in the schema cache" }) }));
  await page.goto('/#overview');
  await expect(page.getByRole('heading', { name: 'Atualização pendente', level: 1 })).toBeVisible();
  await expect(page.getByText('docs/VIRADA_V3.md')).toBeVisible();
  await expect(page.getByLabel('E-mail')).toHaveCount(0);
});

test('V3-025 atualização automática: ligar mostra o passo a passo do painel do Pluggy e o card passa a ligado', async ({ page }) => {
  const writes: Write[] = [];
  await mockSupabase(page, true, writes);
  await login(page, 'connections', 'Conexões bancárias');
  const card = page.locator('.webhook-card');
  await expect(card.getByRole('heading', { name: 'Atualização automática' })).toBeVisible();
  await card.getByRole('button', { name: 'Ligar' }).click();
  await expect(card.getByLabel('Endereço (URL)', { exact: true })).toHaveValue('https://projeto.supabase.co/functions/v1/pluggy-webhook');
  await expect(card.getByLabel('Nome do cabeçalho', { exact: true })).toHaveValue('X-Webhook-Secret');
  await expect(card.getByLabel('Valor do cabeçalho', { exact: true })).toHaveValue('a'.repeat(64));
  await card.getByRole('button', { name: 'Já cadastrei' }).click();
  await expect(card.getByRole('heading', { name: 'Atualização automática ligada' })).toBeVisible();
  await expect(card).toContainText('Falta o primeiro aviso do Pluggy');
  expect(writes.some(write => write.path === '/functions/v1/pluggy-webhook-setup')).toBe(true);
});
