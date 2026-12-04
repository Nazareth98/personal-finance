import { useMemo, type ReactNode } from 'react';
import {
  Button, Card, CashFlowChart, ColumnChart, DashboardColumns, DataState, EmptyState, Icon, MetricCard, NextIcon, PreviousIcon, StatusAlertIcon, TrendLineChart
} from '@personal-finance/ui';
import { addMonths, competenceOfDate, type Comparison, type Competence } from '@personal-finance/domain/v3';
import { overviewModel, reviewModel, todayInSaoPaulo, type OverviewModel } from '@personal-finance/application';
import { useHashParams } from '../hooks/useHashParams';
import { cumulativeResultSeries } from '../lib/overview-charts';
import { formatCentsBRL, formatCompetence } from '../lib/demo-transactions';
import { OverviewPage } from '../pages/OverviewPage';
import type { PageProps } from '../pages/PageProps';

const axisMonth = (competence: string) => formatCompetence(competence).split('/')[0]!;
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const signed = (cents: bigint) => `${cents > 0n ? '+ ' : cents < 0n ? '− ' : ''}${formatCentsBRL(cents < 0n ? -cents : cents)}`;
const percent = (basisPoints: bigint) => `${basisPoints / 100n}${basisPoints % 100n ? `,${(basisPoints % 100n).toString().padStart(2, '0')}` : ''}%`;

/** VIS-01: “+ R$ 10,00 vs. out/2026”; o sinal e o texto carregam o sentido, a cor só reforça se é bom ou ruim. */
function delta(comparison: Comparison, previous: string, higherIsBetter: boolean): { text: string; tone: 'positive' | 'negative' | 'neutral' } {
  const value = comparison.deltaCents;
  if (value === 0n) return { text: `Igual a ${formatCompetence(previous)}`, tone: 'neutral' };
  return { text: `${signed(value)} vs. ${formatCompetence(previous)}`, tone: (value > 0n) === higherIsBetter ? 'positive' : 'negative' };
}

function Attention({ model, pending, suggestions, categoryName }: { model: OverviewModel; pending: number; suggestions: number; categoryName: (id: string) => string }) {
  const goals = model.goals;
  const budgetTitle = goals.exceeded ? `${plural(goals.exceeded, 'meta acima', 'metas acima')} do teto`
    : goals.approaching ? `${plural(goals.approaching, 'meta perto', 'metas perto')} do teto`
      : goals.within ? 'Metas dentro do teto' : 'Nenhuma meta definida';
  const next = model.cards.next;
  const items = [
    { href: '#review', action: 'Abrir revisão', title: pending ? `${plural(pending, 'lançamento', 'lançamentos')} para revisar` : 'Revisão em dia',
      detail: suggestions ? `${plural(suggestions, 'sugestão', 'sugestões')} para confirmar` : 'Nenhuma sugestão esperando' },
    { href: '#cards', action: 'Ver cartões', title: next ? `Fatura de ${formatCompetence(next.competence)} · ${formatCentsBRL(next.cents)}` : 'Nenhuma fatura prevista',
      detail: next ? (next.projected ? 'Inclui parcelas previstas' : 'Fatura do período') : 'Sem compromissos de cartão à frente' },
    { href: '#budgets', action: 'Ver orçamentos', title: budgetTitle,
      detail: goals.highest ? `${categoryName(goals.highest.categoryId)} em ${percent(goals.highest.usageBasisPoints)} do teto` : 'Defina tetos por categoria' }
  ];
  return <section className="attention" aria-labelledby="attention-title">
    <h2 id="attention-title">Precisa de atenção</h2>
    <div className="attention__items">{items.map(item => <a key={item.href} href={item.href} className="attention__item">
      <strong>{item.title}</strong><span className="muted">{item.detail}</span><span className="attention__action">{item.action} →</span>
    </a>)}</div>
  </section>;
}

/** VIS-02: o que ainda cabe nas metas, a sobra do plano e os fixos que faltam no mês atual. */
function AvailableCard({ available, competence }: { available: NonNullable<OverviewModel['available']>; competence: string }) {
  const total = (rows: typeof available.toPay) => rows.reduce((sum, row) => sum + (row.expected.cents ?? 0n), 0n);
  const late = available.toPay.filter(row => row.status === 'late').length;
  const negative = available.leftoverCents < 0n;
  return <Card className="available-month">
    <div className="chart-card__heading"><h2>Disponível em {formatCompetence(competence)}</h2><a href="#budgets">Ver plano</a></div>
    {available.hasBudgets
      ? <div className="available-month__main"><span className="muted">Ainda cabe nas metas</span><strong>{formatCentsBRL(available.fitsInBudgetsCents)}</strong></div>
      : <p className="muted">Defina metas em Orçamentos para ver quanto ainda cabe no mês.</p>}
    <dl className="available-month__rows">
      <div><dt>Sobra do plano{available.plan.incomeSource === 'estimate' ? ' (receita estimada)' : ''}</dt>
        <dd className={negative ? 'transaction-amount--expense' : 'transaction-amount--income'}>{signed(available.leftoverCents)}</dd></div>
      {available.hasFixed && <div><dt>Fixos a pagar{late ? ` · ${plural(late, 'atrasado', 'atrasados')}` : ''}</dt>
        <dd>{available.toPay.length ? `${available.toPay.length} · ${formatCentsBRL(total(available.toPay))}` : 'Todos pagos'}</dd></div>}
      {available.toReceive.length > 0 && <div><dt>Receitas fixas a receber</dt><dd>{available.toReceive.length} · {formatCentsBRL(total(available.toReceive))}</dd></div>}
    </dl>
    {negative && <p className="available-month__alert"><Icon icon={StatusAlertIcon} size="sm" />O plano de {formatCompetence(competence)} não fecha: metas, compromissos e aportes passam da receita prevista.</p>}
    {!available.hasFixed && <p className="muted available-month__hint">Marque aluguel, contas e salário como fixos na Revisão para ver o que ainda vai cair no mês.</p>}
  </Card>;
}

/** Visão geral v3 (V3-016): números do livro v3 com o sugerido à parte, a receber de reembolsos e o plano do mês. */
export function OverviewV3Page(props: PageProps) {
  const { ledger, v3, headerAction, intro } = props;
  const [params, setParams] = useHashParams();
  const today = todayInSaoPaulo(new Date());
  const current = competenceOfDate(today);
  const requested = params.get('period') ?? '';
  const competence = (/^\d{4}-(0[1-9]|1[0-2])$/.test(requested) ? requested : current) as Competence;
  const snapshot = v3?.snapshot ?? null;
  const extra = useMemo(() => v3 ? { budgets: v3.budgets, savingsBoxes: v3.savingsBoxes, recurringIncomeCategories: v3.recurringIncome } : null, [v3?.budgets, v3?.savingsBoxes, v3?.recurringIncome]);
  const model = useMemo(() => snapshot && extra ? overviewModel(snapshot, extra, competence, today) : null, [snapshot, extra, competence, today]);
  const reviewStart = ledger?.data?.reviewStartDate ?? undefined;
  const review = useMemo(() => snapshot ? reviewModel(snapshot, today, reviewStart ? { startDate: reviewStart } : {}) : null, [snapshot, today, reviewStart]);
  if (!ledger || !v3) return <OverviewPage {...props} />;

  const categories = ledger.data?.categories ?? [];
  const categoryName = (id: string) => categories.find(category => category.id === id)?.name ?? 'Sem categoria';
  const status = v3.status === 'idle' ? 'loading' : v3.status;
  const navigator = <div className="period-navigator" role="group" aria-label="Período da visão geral">
    <Button variant="ghost" size="sm" aria-label="Mês anterior" onClick={() => setParams({ period: addMonths(competence, -1) })}><Icon icon={PreviousIcon} size="sm" /></Button>
    <strong className="period-navigator__label" aria-live="polite">{formatCompetence(competence)}</strong>
    <Button variant="ghost" size="sm" aria-label="Próximo mês" onClick={() => setParams({ period: addMonths(competence, 1) })}><Icon icon={NextIcon} size="sm" /></Button>
    <Button variant="secondary" size="sm" disabled={competence === current} onClick={() => setParams({ period: current })}>Mês atual</Button>
  </div>;

  const flow = (model?.flow ?? []).map((month, index, all) => ({ label: formatCompetence(month.competence), axisLabel: axisMonth(month.competence),
    incomeCents: month.incomeCents, expenseCents: month.expenseCents, current: index === all.length - 1 }));
  const chart = (children: ReactNode, chartKind: 'bars' | 'line') => <DataState status={status} kind="chart" chartKind={chartKind}
    errorDescription={v3.error} onRetry={() => void v3.reload()}>{children}</DataState>;

  const cashFlowCard = <Card><div className="chart-card__heading"><h2>Receitas e despesas</h2><a href={`#transactions?period=${competence}`}>Ver lançamentos de {formatCompetence(competence)}</a></div>
    <p className="muted">Seis meses até {formatCompetence(competence)}, sem transferências próprias. Reembolsos já abatem a despesa.</p>
    {chart(<CashFlowChart data={flow} formatValue={formatCentsBRL} title="Receitas e despesas por mês" layout="vertical" collapsibleDetails />, 'bars')}</Card>;
  const resultCard = <Card><h2>Resultado acumulado</h2><p className="muted">Soma de receitas menos despesas desde o início da janela.</p>
    {chart(<TrendLineChart data={cumulativeResultSeries(flow)} formatValue={formatCentsBRL} title="Resultado acumulado por mês" collapsibleDetails />, 'line')}</Card>;
  const commitmentsCard = <Card><h2>Compromissos de cartão</h2><p className="muted">Faturas por mês e parcelas futuras já assumidas.</p>
    {model && !model.cards.hasCards ? <EmptyState title="Nenhum cartão ainda" description="Quando o banco do cartão estiver conectado, as faturas e parcelas futuras aparecem aqui." action={<a href="#connections">Conectar banco</a>} />
      : chart(<ColumnChart title="Compromissos de cartão por mês" valueLabel="Fatura" formatValue={formatCentsBRL} collapsibleDetails
        data={(model?.cards.series ?? []).map(month => ({ label: formatCompetence(month.competence), axisLabel: axisMonth(month.competence), valueCents: month.cents,
          projected: month.projected, current: month.competence === competence }))} />, 'bars')}</Card>;
  const availableCard = model?.available ? <AvailableCard available={model.available} competence={competence} /> : null;

  const incomeDelta = model ? delta(model.incomeDelta, model.previous, true) : undefined;
  const expenseDelta = model ? delta(model.expenseDelta, model.previous, false) : undefined;
  const worthDelta = model ? delta(model.netWorthDelta, model.previous, true) : undefined;
  const suggested = model?.expense.suggestedCents ?? 0n;

  return <div className="template-page">
    <div className="template-heading"><div><p className="eyebrow">PAINEL FINANCEIRO</p><h1>Visão geral</h1>
      <p className="muted">Como está o mês. Dinheiro movido entre suas próprias contas não conta como receita nem gasto.</p></div>
      <div className="template-heading__actions">{navigator}{headerAction}</div></div>
    {intro}
    <DataState status={status} kind="table" rows={2} columns={4} errorDescription={v3.error} onRetry={() => void v3.reload()}>
      {model && <>
        <div className="template-metrics" aria-label="Indicadores do mês">
          <MetricCard label="Patrimônio em contas" value={formatCentsBRL(model.netWorthCents)} supportingText={worthDelta!.text} supportingTone={worthDelta!.tone}
            info="Soma dos saldos das contas ao fim do mês, sem cartões de crédito." />
          <MetricCard label="Receitas do período" value={formatCentsBRL(model.income.totalCents)} tone="income" supportingText={incomeDelta!.text} supportingTone={incomeDelta!.tone} />
          <MetricCard label="Despesas do período" value={formatCentsBRL(model.expense.totalCents)} tone="expense" supportingText={expenseDelta!.text} supportingTone={expenseDelta!.tone}
            info="Gastos do mês. Estornos e reembolsos recebidos abatem o valor. Lançamentos com categoria sugerida já entram." />
          <MetricCard label="Resultado do período" value={signed(model.netCents)} valueTone={model.netCents > 0n ? 'positive' : model.netCents < 0n ? 'negative' : 'neutral'}
            supportingText="Receitas menos despesas"
            info="Receitas menos despesas do mês. Transferências entre suas contas, pagamentos de fatura, aportes e resgates ficam de fora." />
        </div>
        {(suggested > 0n || model.receivable.count > 0) && <ul className="overview-notes" aria-label="Observações do mês">
          {suggested > 0n && <li><span>Despesas incluem <strong>{formatCentsBRL(suggested)}</strong> com categoria sugerida, ainda não confirmada.</span>
            <a href="#review?view=suggestions">Confirmar na Revisão</a></li>}
          {model.receivable.count > 0 && <li><span><strong>{formatCentsBRL(model.receivable.cents)}</strong> a receber de volta em {plural(model.receivable.count, 'lançamento', 'lançamentos')} com rateio.</span>
            <a href="#transactions?show=receivable">Ver em Transações</a></li>}
        </ul>}
        <Attention model={model} pending={review ? review.pending.link.length + review.pending.category.length : 0} suggestions={review?.suggestionCount ?? 0} categoryName={categoryName} />
        <DashboardColumns left={<>{cashFlowCard}{resultCard}</>} right={<>{availableCard}{commitmentsCard}</>} />
      </>}
    </DataState>
  </div>;
}

