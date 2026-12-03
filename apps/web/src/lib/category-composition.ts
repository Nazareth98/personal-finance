import { buildMonthPlan, type FinancialAccount, type TransactionContract } from '@personal-finance/domain';
import { categoryIncomeMonth, UNCATEGORIZED_KEY } from './category-income.ts';
import { formatCentsBRL, formatCompetence } from './demo-transactions.ts';

type Input = Parameters<typeof categoryIncomeMonth>[0] & { accounts?: readonly FinancialAccount[] };

export type CompositionItem = { name: string; detail: string; valueCents: bigint };
export type CompositionGroup = { title: string; totalCents: bigint; items: CompositionItem[]; hiddenCount: number };
export type CategoryComposition = {
  key: string; label: string; color: string; competence: string; projected: boolean; expectedIncome?: boolean;
  valueCents: bigint; incomeCents: bigint; shareLabel: string; metaCents?: bigint;
  rule: { tone: 'info' | 'warning'; text: string };
  groups: CompositionGroup[];
  /** Próximo passo sugerido: editar ou criar a meta, ou categorizar na Revisão. */
  action: 'edit-budget' | 'new-budget' | 'review';
};

const MAX_ITEMS = 8;
const sum = (items: readonly CompositionItem[]) => items.reduce((total, item) => total + item.valueCents, 0n);
const byValue = (a: CompositionItem, b: CompositionItem) => (b.valueCents > a.valueCents ? 1 : b.valueCents < a.valueCents ? -1 : 0);
const group = (title: string, items: CompositionItem[]): CompositionGroup[] => items.length
  ? [{ title, totalCents: sum(items), items: [...items].sort(byValue).slice(0, MAX_ITEMS), hiddenCount: Math.max(0, items.length - MAX_ITEMS) }] : [];
/** Percentual com uma casa, sem ponto flutuante (`35,5%`). */
const share = (value: bigint, base: bigint) => {
  if (base <= 0n) return '—';
  const permille = (value * 1000n + base / 2n) / base;
  return `${permille / 10n},${permille % 10n}%`;
};
const dayMonth = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

/**
 * O que compõe uma faixa do gráfico “Despesas por categoria x receita” (D-085): no mês previsto, fixos, parcelas e
 * meta do plano e por que a faixa tem aquele valor; no mês realizado, os lançamentos da categoria. Caixinhas e sobra
 * não têm composição (undefined).
 */
export function categoryComposition(input: Input, competence: string, key: string): CategoryComposition | undefined {
  const month = categoryIncomeMonth(input, competence);
  const slice = month.shares.find(item => item.key === key);
  if (!slice || key === 'savings' || key === 'leftover') return undefined;
  const categories = new Map(input.categories.map(category => [category.id, category]));
  const inCategory = (categoryId?: string | null) => key === UNCATEGORIZED_KEY ? !categoryId || !categories.has(categoryId) : categoryId === key;
  const meta = input.budgets.find(budget => budget.categoryId === key)?.monthlyLimitCents;
  const action = key === UNCATEGORIZED_KEY ? 'review' as const : meta !== undefined ? 'edit-budget' as const : 'new-budget' as const;
  const base = { key, label: slice.label, color: slice.color, competence, projected: month.projected, ...(month.expectedIncome ? { expectedIncome: true } : {}), valueCents: slice.valueCents,
    incomeCents: month.incomeCents, shareLabel: share(slice.valueCents, month.incomeCents), ...(meta !== undefined ? { metaCents: meta } : {}), action };

  if (month.projected) {
    const plan = buildMonthPlan({ ...input, competence, today: input.today });
    const items = plan.commitments.filter(item => inCategory(item.categoryId)).flatMap(item => item.items);
    const fixed = items.filter(item => item.kind === 'fixed').map(item => ({ name: item.label, valueCents: item.cents,
      detail: item.basis === 'manual' ? 'Valor definido por você' : item.basisCompetence ? `Valor de ${formatCompetence(item.basisCompetence)}` : 'Sem valor ainda' }));
    const installments = items.filter(item => item.kind === 'installment').map(item => ({ name: item.label.replace(/\s*\(\d+\/\d+\)$/, ''), valueCents: item.cents,
      detail: `Parcela ${item.number} de ${item.total} · ${item.status === 'posted' ? 'lançada' : 'prevista'}` }));
    const committed = sum(fixed) + sum(installments);
    const rule = key === UNCATEGORIZED_KEY
      ? { tone: 'warning' as const, text: 'Compromissos sem categoria. Categorize um lançamento na Revisão e as parcelas seguintes vão junto.' }
      : meta === undefined
        ? { tone: 'info' as const, text: 'Sem meta: entra o que já está comprometido nesta categoria.' }
        : committed > meta
          ? { tone: 'warning' as const, text: `Os compromissos passam da meta de ${formatCentsBRL(meta)} em ${formatCentsBRL(committed - meta)}: vale o comprometido.` }
          : committed > 0n
            ? { tone: 'info' as const, text: `Vale a meta: ${formatCentsBRL(meta)} é maior que os ${formatCentsBRL(committed)} já comprometidos. Sobram ${formatCentsBRL(meta - committed)} para gastos avulsos.` }
            : { tone: 'info' as const, text: `Vale a meta de ${formatCentsBRL(meta)}: nada comprometido ainda neste mês.` };
    const metaGroup = meta === undefined ? [] : [{ title: 'Meta', totalCents: meta, hiddenCount: 0,
      items: [{ name: 'Teto mensal', valueCents: meta, detail: committed > meta ? 'Menor que o comprometido' : 'Inclui fixos e parcelas' }] }];
    return { ...base, rule, groups: [...group('Fixos', fixed), ...group('Parcelas de cartão', installments), ...metaGroup] };
  }

  const accounts = new Map((input.accounts ?? []).map(account => [account.id, account.name]));
  const fixedNames = new Map((input.fixedItems ?? []).map(item => [item.id, item.name]));
  const fixedByTransaction = new Map((input.fixedItemLinks ?? []).map(link => [link.transactionId, fixedNames.get(link.fixedItemId)]));
  const installmentTransactions = new Set(input.installments.filter(item => item.transactionId && item.total > 1).map(item => item.transactionId!));
  const rows = input.transactions.filter(row => row.competence === competence && row.reporting === 'expense' && inCategory(row.categoryId));
  const toItem = (row: TransactionContract): CompositionItem => ({ name: fixedByTransaction.get(row.id) ?? row.description, valueCents: -row.amountCents,
    detail: [dayMonth(row.eventDate), accounts.get(row.accountId), fixedByTransaction.get(row.id) ? row.description : undefined].filter(Boolean).join(' · ') });
  const fixed = rows.filter(row => fixedByTransaction.has(row.id)).map(toItem);
  const installments = rows.filter(row => !fixedByTransaction.has(row.id) && installmentTransactions.has(row.id)).map(toItem);
  const others = rows.filter(row => !fixedByTransaction.has(row.id) && !installmentTransactions.has(row.id)).map(toItem);
  const spent = slice.valueCents;
  const rule = key === UNCATEGORIZED_KEY
    ? { tone: 'warning' as const, text: 'Lançamentos ainda sem categoria. Revise para distribuir entre as categorias.' }
    : meta === undefined
      ? { tone: 'info' as const, text: 'Mês realizado, sem meta: soma tudo o que saiu nesta categoria.' }
      : spent > meta
        ? { tone: 'warning' as const, text: `Passou ${formatCentsBRL(spent - meta)} da meta de ${formatCentsBRL(meta)}.` }
        : { tone: 'info' as const, text: `Gasto de ${formatCentsBRL(spent)} na meta de ${formatCentsBRL(meta)}: sobram ${formatCentsBRL(meta - spent)}.` };
  return { ...base, rule, groups: [...group('Fixos pagos', fixed), ...group('Parcelas de cartão', installments), ...group('Outros lançamentos', others)] };
}
