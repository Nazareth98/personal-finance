/** LIV-01: naturezas e o efeito de cada uma em receita, despesa e metas. */

export const natures = [
  'income', 'expense', 'refund', 'reimbursement', 'own_transfer', 'card_payment',
  'savings_contribution', 'savings_withdrawal', 'adjustment'
] as const;
export type Nature = typeof natures[number];
export type Effect = 'income' | 'expense' | 'neutral';

/** Estorno e reembolso têm efeito de despesa com sinal positivo: abatem (LIV-01, REE-01). */
export function effectOf(nature: Nature): Effect {
  if (nature === 'income') return 'income';
  if (nature === 'expense' || nature === 'refund' || nature === 'reimbursement') return 'expense';
  return 'neutral';
}

/** GER-05: transferência, pagamento de fatura, aporte, resgate e ajuste não somam em receita nem despesa. */
export const isNeutral = (nature: Nature): boolean => effectOf(nature) === 'neutral';

/** Categoria só combina com o efeito do lançamento (LIV-01, CLA-05). */
export const categoryFits = (applicability: Effect, nature: Nature): boolean => applicability === effectOf(nature);
