import { useState } from 'react';
import { Button, Card, IncomeShareChart, StackedColumnChart } from '@personal-finance/ui';
import type { LedgerData } from '../ledger/contracts';
import { categoryIncomeMonth, categoryIncomeYear, type CategoryShare } from '../lib/category-income';
import { categoryComposition } from '../lib/category-composition';
import { CategoryCompositionDialog } from './CategoryCompositionDialog';
import { formatCentsBRL, formatCompetence, formatCompetenceAxis } from '../lib/demo-transactions';

/** D-085: despesas por categoria comparadas à receita — o mês escolhido ou doze meses (seis realizados, seis previstos). */
export function CategoryIncomeCard({ data, month, today, onEditBudget }: { data: LedgerData; month: string; today: string; onEditBudget: (categoryId: string) => void }) {
  const [view, setView] = useState<'month' | 'year'>('month');
  const [opened, setOpened] = useState<string | null>(null);
  const input = { transactions: data.transactions, categories: data.categories, fixedItems: data.fixedItems ?? [], fixedItemLinks: data.fixedItemLinks ?? [],
    budgets: data.budgets, installments: data.cardInstallments, savingsBoxes: data.savingsBoxes, savingsMovements: data.savingsMovements, today, accounts: data.accounts };
  const selected = categoryIncomeMonth(input, month);
  return <Card className="category-income">
    <div className="category-income__heading">
      <div><h2>Despesas por categoria x receita</h2>
        <p className="muted">{view === 'month'
          ? `${formatCompetence(month)}, ${selected.projected ? 'previsto pelo plano' : selected.expectedIncome ? 'em andamento: gastos realizados sobre a receita prevista' : 'realizado'}: cada faixa é uma fatia da receita. Toque numa faixa para ver o que compõe o valor.`
          : 'Seis meses realizados e seis previstos, por categoria, contra a receita de cada mês.'}</p></div>
      <div className="budget-period-kind" role="group" aria-label="Visão do gráfico">
        <Button variant={view === 'month' ? 'secondary' : 'ghost'} size="sm" aria-pressed={view === 'month'} onClick={() => setView('month')}>Mês</Button>
        <Button variant={view === 'year' ? 'secondary' : 'ghost'} size="sm" aria-pressed={view === 'year'} onClick={() => setView('year')}>12 meses</Button>
      </div>
    </div>
    {view === 'month'
      ? <IncomeShareChart title={`Despesas por categoria x receita em ${formatCompetence(month)}`} incomeCents={selected.incomeCents}
        incomeLabel={selected.projected || selected.expectedIncome ? 'Receita prevista' : 'Receita'} segments={selected.shares} formatValue={formatCentsBRL} collapsibleDetails
        onSelect={segment => setOpened(segment.key)} canSelect={segment => segment.key !== 'savings' && segment.key !== 'leftover'}
        extraColumns={[
          { header: 'Fixos', cell: segment => (segment as CategoryShare).fixedCents ? formatCentsBRL((segment as CategoryShare).fixedCents) : '—' },
          { header: 'Meta', cell: segment => (segment as CategoryShare).metaCents !== undefined ? formatCentsBRL((segment as CategoryShare).metaCents!) : '—' }
        ]} />
      : (() => {
        const year = categoryIncomeYear(input);
        return <StackedColumnChart title="Despesas por categoria x receita em 12 meses" series={year.series} formatValue={formatCentsBRL} collapsibleDetails
          data={year.months.map(item => ({ label: formatCompetence(item.competence), axisLabel: formatCompetenceAxis(item.competence), values: item.values,
            referenceCents: item.incomeCents, projected: item.projected, current: item.current }))} />;
      })()}
    <CategoryCompositionDialog composition={opened ? categoryComposition(input, month, opened) : undefined} onClose={() => setOpened(null)} onEditBudget={onEditBudget} />
  </Card>;
}
