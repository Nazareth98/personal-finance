import type { LedgerData } from '../ledger/contracts';
import type { ConnectionsData } from '../integrations/contracts';

/** D-067: “Primeiros passos”. Cada passo se marca sozinho a partir dos dados; nenhum estado extra no banco. */
export type FirstStepId = 'pluggy' | 'holder' | 'banks' | 'review' | 'fixed' | 'cards' | 'savings' | 'budgets';
/** V3-018: o que o livro v3 já tem (cartões configurados, fixos, caixinhas com aporte, metas, decisões do dono). */
export type FirstStepsV3 = { cards: { total: number; configured: number }; fixed: boolean; boxes: number; boxesWithContribution: number; budgets: boolean; reviewed: boolean };
export type FirstStep = { id: FirstStepId; title: string; description: string; href: string; cta: string; done: boolean };

export function buildFirstSteps(ledger: LedgerData, connections: ConnectionsData, pendingReviews: number, v3?: FirstStepsV3): FirstStep[] {
  const hasBanks = connections.connections.length > 0;
  const cardAccounts = ledger.accounts.filter(account => account.type === 'credit_card');
  const configured = new Set(ledger.creditCards.map(card => card.accountId));
  return [
    { id: 'pluggy', title: 'Conectar ao Pluggy', description: 'Informe as chaves do painel do Pluggy. O card em Conexões explica onde encontrá-las.',
      href: '#connections', cta: 'Abrir Conexões', done: Boolean(connections.credentials?.configured) || hasBanks },
    { id: 'holder', title: 'Informar seu nome', description: 'O nome que aparece no banco. Serve para reconhecer Pix entre as suas próprias contas.',
      href: '#overview', cta: 'Informar nome', done: Boolean(ledger.holderName) },
    { id: 'banks', title: 'Conectar seus bancos', description: 'Em Conexões, toque em “Conectar instituição” e autorize cada banco do MeuPluggy.',
      href: '#connections', cta: 'Conectar banco', done: hasBanks },
    { id: 'review', title: 'Revisar os lançamentos', description: 'Escolha por onde começar (todo o histórico ou uma data) e confirme um lançamento que ficou pendente.',
      href: '#review', cta: 'Abrir Revisão',
      // Basta já ter revisado algo: a fila sempre recebe itens novos e não deve prender o passo (D-067).
      done: (v3 ? v3.reviewed : ledger.reviewHistory.length > 0) || (ledger.transactions.length > 0 && pendingReviews === 0) },
    ...(v3 ? [{ id: 'fixed' as const, title: 'Marcar seus fixos', description: 'Aluguel, contas e salário: abra um lançamento em Revisar e escolha “Criar fixo”. Eles entram no plano do mês pela mediana.',
      href: '#review?view=suggestions', cta: 'Ver sugestões', done: v3.fixed }] : []),
    { id: 'cards', title: 'Conferir os cartões', description: v3 ? 'Informe o dia de fechamento e o de vencimento de cada cartão. Sem isso, compras sem fatura do banco ficam numa fatura estimada.'
      : 'Informe o dia de fechamento e o de vencimento de cada cartão. Sem isso as compras do cartão não aparecem; ao salvar, o app busca as compras no banco.',
      href: '#cards', cta: 'Abrir Cartões', done: v3 ? v3.cards.total > 0 && v3.cards.configured === v3.cards.total : cardAccounts.length > 0 && cardAccounts.every(account => configured.has(account.id)) },
    { id: 'savings', title: v3 ? 'Criar caixinhas e definir o aporte' : 'Criar caixinhas', description: v3 ? 'Reservas com saldo, objetivo e prazo. O aporte mensal de cada uma entra no plano do mês.'
      : 'Reservas com saldo, objetivo e prazo. Aportes e resgates não contam como gasto.',
      href: '#savings', cta: 'Abrir Caixinhas', done: v3 ? v3.boxes > 0 && v3.boxesWithContribution > 0 : ledger.savingsBoxes.length > 0 },
    { id: 'budgets', title: 'Definir metas', description: 'Um teto mensal em reais para as categorias que você quer acompanhar.',
      href: '#budgets', cta: 'Abrir Orçamentos', done: v3 ? v3.budgets : ledger.budgets.length > 0 }
  ];
}
