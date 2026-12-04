import { useMemo, useState } from 'react';
import {
  Button, Card, DataState, DataTable, EmptyState, Icon, NextIcon, PreviousIcon, StatusAlertIcon, StatusOkIcon, StatusPendingIcon, Tabs,
  type DataTableColumn, type LucideIcon
} from '@personal-finance/ui';
import { addMonths, competenceOfDate, type Competence } from '@personal-finance/domain/v3';
import { budgetsModel, fixedModel, todayInSaoPaulo, type FixedRow, type GoalCard } from '@personal-finance/application';
import { useHashParams } from '../hooks/useHashParams';
import { useNarrow } from '../hooks/useNarrow';
import { CategoryIdentityIcon } from '../components/CategoryIdentity';
import { PageAction } from '../components/PageAction';
import { formatCentsBRL, formatCompetence } from '../lib/demo-transactions';
import { BudgetsPage } from '../pages/BudgetsPage';
import type { PageProps } from '../pages/PageProps';
import { CategoryName } from './ReviewV3Page';
import { FixedDialog, GoalDialog, basisLabel } from './BudgetDialogs';
import { CategoryIncomeV3Card } from './CategoryIncomeV3Card';

const statusCopy: Record<FixedRow['status'], { label: string; tone: string }> = {
  done: { label: 'Feito', tone: 'success' }, partial: { label: 'Parcial', tone: 'approaching' }, late: { label: 'Atrasado', tone: 'danger' }, pending: { label: 'Pendente', tone: 'muted' }
};
const groupCopy: { key: 'exceeded' | 'approaching' | 'within'; title: string; icon: LucideIcon; tone: string }[] = [
  { key: 'exceeded', title: 'Acima do teto', icon: StatusAlertIcon, tone: 'danger' },
  { key: 'approaching', title: 'Perto do teto', icon: StatusPendingIcon, tone: 'approaching' },
  { key: 'within', title: 'Dentro do teto', icon: StatusOkIcon, tone: 'success' }
];

/** Orçamentos v3 (V3-015): plano do mês em linha (extrato no celular), metas por situação, gastos sem meta e fixos. */
export function BudgetsV3Page(props: PageProps) {
  const { ledger, v3, headerAction } = props;
  const [params, setParams] = useHashParams();
  const [editing, setEditing] = useState<{ categoryId?: string } | null>(null);
  const [fixed, setFixed] = useState<FixedRow | null>(null);
  const narrow = useNarrow();
  const today = todayInSaoPaulo(new Date());
  const current = competenceOfDate(today);
  const competence = (/^\d{4}-\d{2}$/.test(params.get('month') ?? '') ? params.get('month')! : current) as Competence;
  const tab = params.get('tab') === 'fixed' ? 'fixed' : 'plan';
  const snapshot = v3?.snapshot ?? null;
  const extra = useMemo(() => v3 ? { budgets: v3.budgets, savingsBoxes: v3.savingsBoxes, recurringIncomeCategories: v3.recurringIncome } : null, [v3?.budgets, v3?.savingsBoxes, v3?.recurringIncome]);
  const model = useMemo(() => snapshot && extra ? budgetsModel(snapshot, extra, competence, today) : null, [snapshot, extra, competence, today]);
  const fixedRows = useMemo(() => snapshot ? fixedModel(snapshot, competence, today) : null, [snapshot, competence, today]);
  if (!ledger || !v3) return <BudgetsPage {...props} />;

  const categories = ledger.data?.categories ?? [];
  const categoryOf = (id?: string) => id ? categories.find(category => category.id === id) : undefined;
  const plan = model?.plan;
  const goalsCount = model ? model.goals.exceeded.length + model.goals.approaching.length + model.goals.within.length : 0;

  const navigator = <div className="period-navigator" role="group" aria-label="Mês do orçamento">
    <Button variant="ghost" size="sm" aria-label="Mês anterior" onClick={() => setParams({ month: addMonths(competence, -1) })}><Icon icon={PreviousIcon} size="sm" /></Button>
    <strong className="period-navigator__label" aria-live="polite">{formatCompetence(competence)}</strong>
    <Button variant="ghost" size="sm" aria-label="Próximo mês" onClick={() => setParams({ month: addMonths(competence, 1) })}><Icon icon={NextIcon} size="sm" /></Button>
    <Button variant="secondary" size="sm" disabled={competence === current} onClick={() => setParams({ month: null })}>Mês atual</Button>
  </div>;

  const leftover = plan?.leftoverCents ?? 0n;
  const signed = (cents: bigint) => cents < 0n ? `− ${formatCentsBRL(-cents)}` : formatCentsBRL(cents);
  const incomeHint = plan?.incomeSource === 'fixed' ? 'Pelos fixos de receita' : plan?.incomeSource === 'estimate' ? 'Estimativa: mediana dos 3 últimos meses' : 'Cadastre um fixo de receita';
  const planView = plan && (narrow
    ? <section className="plan-statement" aria-label={`Plano de ${formatCompetence(competence)}`}>
      <div><span>Receita prevista</span><strong className="finance-income tabular">{formatCentsBRL(plan.income.cents)}</strong></div>
      <div><span>− Aportes</span><strong className="tabular">{formatCentsBRL(plan.savings.cents)}</strong></div>
      <div><span>− Metas e compromissos</span><strong className="tabular">{formatCentsBRL(plan.plannedCents)}</strong></div>
      <div className="plan-statement__total"><span>= Sobra</span><strong className={`tabular ${leftover < 0n ? 'finance-expense' : 'finance-income'}`}>{signed(leftover)}</strong></div>
      {leftover < 0n && <p className="plan-alert">O plano não fecha: reduza uma meta ou um aporte.</p>}
      <p className="muted">{incomeHint}.</p>
    </section>
    : <section className="plan-line" aria-label={`Plano de ${formatCompetence(competence)}`}>
      <div><span className="muted">Receita prevista</span><strong className="finance-income tabular">{formatCentsBRL(plan.income.cents)}</strong><span className="muted">{incomeHint}</span></div>
      <div><span className="muted">− Aportes nas caixinhas</span><strong className="tabular">{formatCentsBRL(plan.savings.cents)}</strong><span className="muted">Os aportes que você definiu</span></div>
      <div><span className="muted">= Pode distribuir</span><strong className="tabular">{signed(plan.distributableCents)}</strong><span className="muted">Receita menos aportes</span></div>
      <div><span className="muted">− Metas e compromissos</span><strong className="tabular">{formatCentsBRL(plan.plannedCents)}</strong><span className="muted">Maior entre meta e comprometido</span></div>
      <div className={leftover < 0n ? 'plan-line__alert' : ''}><span className="muted">= Sobra</span><strong className={`tabular ${leftover < 0n ? 'finance-expense' : 'finance-income'}`}>{signed(leftover)}</strong>
        <span className="muted">{leftover < 0n ? 'O plano não fecha: reduza uma meta ou um aporte' : 'Para gastos sem meta e imprevistos'}</span></div>
    </section>);

  const goal = (card: GoalCard) => {
    const category = categoryOf(card.categoryId);
    const notes = [card.suggestedCents > 0n ? `Inclui ${formatCentsBRL(card.suggestedCents)} sugerido` : '', card.reimbursedCents > 0n ? `${formatCentsBRL(card.reimbursedCents)} de reembolso já abatido` : '']
      .filter(Boolean).join(' · ');
    const percent = Number(card.usageBasisPoints / 100n);
    return <Card key={card.categoryId} className={`budget-card goal-card${card.status === 'exceeded' ? ' goal-card--alert' : ''}`}>
      <div className="budget-card__top">
        {category && <CategoryIdentityIcon iconKey={category.iconKey} colorKey={category.colorKey} />}
        <div className="budget-card__title"><h3>{category?.name ?? 'Sem categoria'}</h3><span className="muted">Teto {formatCentsBRL(card.limitCents)}</span></div>
        <Button size="sm" variant="ghost" aria-label={`Editar meta de ${category?.name ?? 'categoria'}`} onClick={() => setEditing({ categoryId: card.categoryId })}>Editar</Button>
      </div>
      <div className="budget-card__usage"><strong className="budget-card__value">{formatCentsBRL(card.totalCents)}</strong><span>{percent}%</span></div>
      <progress className={`budget-progress budget-progress--${card.status}`} max={100} value={Math.min(percent, 100)} aria-label={`Uso da meta de ${category?.name ?? 'categoria'}`} />
      {notes && <span className="muted goal-card__note">{notes}</span>}
      {card.belowCommittedCents && <span className="goal-card__warning"><Icon icon={StatusAlertIcon} size="sm" />Teto abaixo do já comprometido ({formatCentsBRL(card.committedCents)})</span>}
      <p className={`budget-card__pace status-tone--${card.status === 'exceeded' ? 'danger' : card.status === 'approaching' ? 'approaching' : 'success'}`}>
        {card.status === 'exceeded' ? `Passou ${formatCentsBRL(-card.remainingCents)} do teto`
          : card.pace ? `Pode gastar ${formatCentsBRL(card.pace.perDayCents)} por dia (${card.pace.days} ${card.pace.days === 1 ? 'dia' : 'dias'})`
            : `Restam ${formatCentsBRL(card.remainingCents)}`}</p>
    </Card>;
  };

  const fixedColumns: DataTableColumn<FixedRow>[] = [
    { key: 'name', header: 'Fixo', mobile: 'primary', sortable: true, sortValue: row => row.item.name, cell: row =>
      <button type="button" className="transactions-v3__open category-inline" onClick={() => setFixed(row)}>
        {categoryOf(row.item.categoryId) && <CategoryIdentityIcon iconKey={categoryOf(row.item.categoryId)!.iconKey} colorKey={categoryOf(row.item.categoryId)!.colorKey} />}
        {row.item.name}{row.item.endedAt ? ' (encerrado)' : ''}</button> },
    { key: 'category', header: 'Categoria', mobile: 'detail', cell: row => <CategoryName category={categoryOf(row.item.categoryId)} /> },
    { key: 'status', header: `Situação em ${formatCompetence(competence)}`, mobile: 'detail', cell: row => row.item.endedAt ? <span className="muted">Encerrado</span>
      : <span className={`status-tone--${statusCopy[row.status].tone}`}>{statusCopy[row.status].label}</span> },
    { key: 'last', header: 'Último valor', align: 'end', mobile: 'field', cell: row => row.lastCents !== undefined ? <span className="tabular">{formatCentsBRL(row.lastCents)}</span> : <span className="muted">—</span> },
    { key: 'expected', header: 'Previsto', align: 'end', mobile: 'value', sortable: true, sortValue: row => row.expected.cents ?? 0n, cell: row =>
      <span className="fixed-expected"><strong className="tabular">{row.expected.cents !== undefined ? formatCentsBRL(row.expected.cents) : '—'}</strong><span className="muted">{basisLabel(row.expected)}</span></span> }
  ];

  return <div className="template-page budgets-v3">
    <div className="template-heading"><div><p className="eyebrow">PLANEJAMENTO</p><h1>Orçamentos</h1>
      <p className="muted">Quanto entra, quanto já está comprometido e quanto sobra para gastar.</p></div>
      <div className="template-heading__actions"><PageAction label="Definir meta" shortLabel="Meta" onClick={() => setEditing({})} />{headerAction}</div></div>
    {navigator}
    <DataState status={v3.status === 'idle' ? 'loading' : v3.status} kind="table" rows={4} columns={4} errorDescription={v3.error} onRetry={() => void v3.reload()}>
      <Tabs label="Visualização do orçamento" selectedId={tab} onSelect={id => setParams({ tab: id === 'fixed' ? 'fixed' : null })}
        items={[{ id: 'plan', label: <strong>Plano e metas</strong> }, { id: 'fixed', label: <strong>Fixos · {fixedRows?.rows.filter(row => !row.item.endedAt).length ?? 0}</strong> }]}>
        {tab === 'plan' && model && <div className="budgets-v3__plan">
          {model.past ? <p className="muted">Mês passado: aqui está o realizado. O plano vale para o mês atual e os próximos.</p> : planView}
          {snapshot && extra && <CategoryIncomeV3Card snapshot={snapshot} extra={extra} categories={categories} competence={competence} today={today}
            onEditBudget={categoryId => setEditing({ categoryId: v3.budgets.some(budget => budget.categoryId === categoryId) ? categoryId : undefined })} />}
          {goalsCount === 0 && <Card><EmptyState title="Nenhuma meta ainda" description="Defina um teto mensal por categoria para acompanhar quanto ainda pode gastar."
            action={<Button onClick={() => setEditing({})}>Definir meta</Button>} /></Card>}
          {groupCopy.map(group => model.goals[group.key].length > 0 && <section key={group.key} className="status-group" aria-labelledby={`goals-${group.key}`}>
            <h2 id={`goals-${group.key}`} className={`status-group__title status-tone--${group.tone}`}><Icon icon={group.icon} size="sm" />{group.title}<span className="muted"> · {model.goals[group.key].length}</span></h2>
            <div className="goal-grid">{model.goals[group.key].map(goal)}</div>
          </section>)}
          {model.unbudgeted.items.length > 0 && <Card className="unbudgeted-v3"><h2>Gastos sem meta · {formatCentsBRL(model.unbudgeted.totalCents)}</h2>
            <ul>{model.unbudgeted.items.map(item => <li key={item.categoryId}><CategoryName category={item.categoryId === 'uncategorized' ? undefined : categoryOf(item.categoryId)} />
              <span className="tabular">{formatCentsBRL(item.totalCents)}</span></li>)}</ul></Card>}
        </div>}
        {tab === 'fixed' && fixedRows && <div className="budgets-v3__plan">
          <section className="summary-strip budgets-v3__fixed-summary" aria-label="Resumo dos fixos">
            <div><span className="muted">Receitas fixas</span><strong className="finance-income">{formatCentsBRL(fixedRows.incomeCents)}</strong><span className="muted">previsto no mês</span></div>
            <div><span className="muted">Despesas fixas</span><strong>{formatCentsBRL(fixedRows.expenseCents)}</strong><span className="muted">previsto no mês</span></div>
            <div><span className="muted">Ainda a pagar</span><strong className={fixedRows.toSettleCents > 0n ? 'status-tone--approaching' : ''}>{formatCentsBRL(fixedRows.toSettleCents)}</strong>
              <span className="muted">{fixedRows.toSettle.length ? fixedRows.toSettle.map(row => row.item.name).slice(0, 3).join(', ') : 'Tudo em dia'}</span></div>
          </section>
          <Card className="transactions-table-card">{fixedRows.rows.length
            ? narrow ? <ul className="day-list__items fixed-list" aria-label="Fixos">{fixedRows.rows.map(row => {
              const category = categoryOf(row.item.categoryId);
              const status = row.item.endedAt ? 'Encerrado' : statusCopy[row.status].label;
              return <li key={row.item.id}><button type="button" className="day-list__item" onClick={() => setFixed(row)}>
                {category ? <CategoryIdentityIcon iconKey={category.iconKey} colorKey={category.colorKey} /> : <span className="fixed-list__blank" aria-hidden="true" />}
                <span className="day-list__text"><strong>{row.item.name}</strong>
                  <span>{category?.name ?? 'Sem categoria'} · <span className={row.item.endedAt ? undefined : `status-tone--${statusCopy[row.status].tone}`}>{status}</span></span>
                  <span>{basisLabel(row.expected)}</span></span>
                <span className="fixed-list__value"><strong className="tabular">{row.expected.cents !== undefined ? formatCentsBRL(row.expected.cents) : '—'}</strong>
                  <span className="muted">{row.lastCents !== undefined ? `último ${formatCentsBRL(row.lastCents)}` : 'sem mês anterior'}</span></span>
              </button></li>;
            })}</ul>
            : <DataTable ariaLabel="Fixos" columns={fixedColumns} rows={fixedRows.rows} getRowKey={row => row.item.id} />
            : <EmptyState title="Nenhum fixo ainda" description="Marque um lançamento como fixo na Revisão (aluguel, luz, salário) para acompanhar e prever." />}</Card>
          <p className="muted">O previsto é a <strong>mediana dos 3 últimos meses completos</strong>, a menos que você defina um valor. Um mês fora do normal não muda tudo.</p>
        </div>}
      </Tabs>
    </DataState>
    {snapshot && editing && <GoalDialog categoryId={editing.categoryId} onClose={() => setEditing(null)} v3={v3} snapshot={snapshot} categories={categories} today={today}
      committedCents={plan?.categories.find(item => item.categoryId === editing.categoryId)?.committed.cents} />}
    {fixed && <FixedDialog row={fixed} onClose={() => setFixed(null)} v3={v3} category={categoryOf(fixed.item.categoryId)} />}
  </div>;
}
