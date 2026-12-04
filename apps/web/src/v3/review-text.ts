import type { Category } from '@personal-finance/domain';
import type { Nature, NatureValue } from '@personal-finance/domain/v3';
import type { decisionHistory } from '@personal-finance/application';

export const natureNames: Record<Nature, string> = {
  income: 'Receita', expense: 'Despesa', own_transfer: 'Transferência entre suas contas', card_payment: 'Pagamento de fatura',
  savings_contribution: 'Aporte em caixinha', savings_withdrawal: 'Resgate de caixinha', refund: 'Estorno',
  reimbursement: 'Reembolso de uma despesa', adjustment: 'Ajuste'
};

const kindNames = { nature: 'natureza', category: 'categoria', fixed: 'fixo', receivable: 'a receber', sameAs: 'mesmo lançamento' } as const;

/** Uma linha do histórico de decisões: data, quem e o quê (fato x decisões, V3-013). */
export function historyLine(item: ReturnType<typeof decisionHistory>[number], categories: readonly Pick<Category, 'id' | 'name'>[]): string {
  const when = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(new Date(item.at));
  const who = item.author === 'owner' ? 'Você' : 'App';
  const value = item.value as Record<string, unknown> | null;
  let what: string;
  if (item.kind === 'category') what = categories.find(category => category.id === (value as { categoryId: string } | null)?.categoryId)?.name ?? 'categoria';
  else if (item.kind === 'nature') what = natureNames[(value as unknown as NatureValue).nature];
  else if (item.kind === 'fixed') what = value ? 'vinculou a um fixo' : 'não é fixo';
  else if (item.kind === 'sameAs') what = value ? 'é o mesmo lançamento' : 'são diferentes';
  else what = value ? 'definiu valor a receber' : 'sem valor a receber';
  return `${when} · ${who} · ${kindNames[item.kind]}: ${what}`;
}
