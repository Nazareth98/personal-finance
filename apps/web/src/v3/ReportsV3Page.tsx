import { useMemo, useState } from 'react';
import { Button, Card, DataState, DataTable, DivergingColumnChart, FinancialValue, Icon, NextIcon, PreviousIcon, ReportsIcon, type DataTableColumn } from '@personal-finance/ui';
import { reportsModel, todayInSaoPaulo, type ForecastMonth } from '@personal-finance/application';
import { formatCentsBRL, formatCompetence } from '../lib/demo-transactions';
import { ReportsPage } from '../pages/ReportsPage';
import type { PageProps } from '../pages/PageProps';

const signed = (cents: bigint) => cents < 0n ? `− ${formatCentsBRL(-cents)}` : cents > 0n ? `+ ${formatCentsBRL(cents)}` : formatCentsBRL(0n);
const axisMonth = (competence: string) => formatCompetence(competence).split('/')[0]!;
const tone = (cents: bigint) => cents < 0n ? 'negative' as const : cents > 0n ? 'positive' as const : 'neutral' as const;

const columns: DataTableColumn<ForecastMonth>[] = [
  { mobile: 'primary', key: 'competence', header: 'Mês', headerIcon: ReportsIcon, iconTone: 'transfer', sortable: true, sortValue: row => row.competence, cell: row => formatCompetence(row.competence) },
  { mobile: 'field', key: 'income', header: 'Receita prevista', align: 'end', sortable: true, sortValue: row => row.incomeCents,
    cell: row => `${formatCentsBRL(row.incomeCents)}${row.incomeSource === 'estimate' ? ' (estimativa)' : ''}` },
  { mobile: 'field', key: 'spending', header: 'Metas e compromissos', align: 'end', sortable: true, sortValue: row => row.plannedCents, cell: row => formatCentsBRL(row.plannedCents) },
  { mobile: 'field', key: 'savings', header: 'Aportes', align: 'end', sortable: true, sortValue: row => row.savingsCents, cell: row => formatCentsBRL(row.savingsCents) },
  { mobile: 'value', key: 'net', header: 'Resultado previsto', align: 'end', sortable: true, sortValue: row => row.netCents,
    cell: row => <strong><FinancialValue value={signed(row.netCents)} tone={tone(row.netCents)} /></strong> }
];

/** Relatórios v3 (V3-016): os 12 meses seguintes pelo plano (PRE-01/02) e o mês atual em realizado + restante (PRE-03). */
export function ReportsV3Page(props: PageProps) {
  const { ledger, v3, headerAction } = props;
  const [selected, setSelected] = useState(0);
  const today = todayInSaoPaulo(new Date());
  const snapshot = v3?.snapshot ?? null;
  const extra = useMemo(() => v3 ? { budgets: v3.budgets, savingsBoxes: v3.savingsBoxes, recurringIncomeCategories: v3.recurringIncome } : null, [v3?.budgets, v3?.savingsBoxes, v3?.recurringIncome]);
  const model = useMemo(() => snapshot && extra ? reportsModel(snapshot, extra, today) : null, [snapshot, extra, today]);
  if (!ledger || !v3) return <ReportsPage {...props} />;

  const months = model?.months ?? [];
  const first = months[0];
  const month = months[Math.min(selected, Math.max(months.length - 1, 0))];
  const tight = month && month.netCents >= 0n && month.incomeCents > 0n && month.netCents * 100n < month.incomeCents * 5n;
  const now = model?.current;

  return <div className="template-page">
    <div className="template-heading"><div><p className="eyebrow">ANÁLISE</p><h1>Relatórios</h1>
      <p className="muted">O mês atual e os próximos 12 pelo plano de Orçamentos: receita prevista menos metas, compromissos e aportes.</p></div>
      <div className="template-heading__actions">{headerAction}</div></div>
    <DataState status={v3.status === 'idle' ? 'loading' : v3.status} kind="table" rows={3} columns={4} errorDescription={v3.error} onRetry={() => void v3.reload()}>
      {model && now && <>
        <section className="summary-strip" aria-label="Resumo da previsão">
          <div><span className="muted">Receita prevista por mês</span><strong className="transaction-amount--income">{signed(first?.incomeCents ?? 0n)}</strong>
            <span className="muted">{first?.incomeSource === 'fixed' ? 'Pelas receitas fixas' : first?.incomeSource === 'estimate' ? 'Estimativa pela mediana dos últimos meses' : 'Cadastre um fixo de receita'}</span></div>
          <div><span className="muted">Metas e compromissos por mês</span><strong>{signed(-(first?.plannedCents ?? 0n))}</strong><span className="muted">Inclui fixos e parcelas</span></div>
          <div><span className="muted">Resultado em 12 meses</span><strong className={model.totalNetCents < 0n ? 'transaction-amount--expense' : 'transaction-amount--income'}>{signed(model.totalNetCents)}</strong>
            <span className="muted">{first ? `${formatCompetence(first.competence)} a ${formatCompetence(months.at(-1)!.competence)}` : 'Sem previsão'}</span></div>
          <div><span className="muted">Meses no vermelho</span><strong className={model.negative.length ? 'status-tone--approaching' : undefined}>{model.negative.length}</strong>
            <span className={model.negative.length ? 'status-tone--approaching' : 'muted'}>{model.negative.length ? `${formatCompetence(model.negative[0]!.competence)}: ${signed(model.negative[0]!.netCents)}` : 'Nenhum previsto'}</span></div>
        </section>
        <Card className="report-current">
          <div className="chart-card__heading"><h2>{formatCompetence(now.competence)} até agora</h2><a href={`#transactions?period=${now.competence}`}>Ver lançamentos</a></div>
          <p className="muted">O que já aconteceu mais o que o plano ainda espera até o fim do mês.</p>
          <dl className="report-composition__rows">
            <div><dt>Receita{now.incomeExpected ? ' prevista' : ' recebida'}</dt><dd className="transaction-amount--income">{signed(now.incomeCents)}</dd></div>
            <div><dt>Gasto até hoje</dt><dd>{signed(-now.realizedExpenseCents)}</dd></div>
            <div><dt>Ainda previsto no mês</dt><dd>{signed(-now.remainingCents)}</dd></div>
            <div><dt>Aportes nas caixinhas</dt><dd>{signed(-now.savingsCents)}</dd></div>
            <div className="report-composition__total"><dt>Resultado esperado</dt><dd className={now.netCents < 0n ? 'transaction-amount--expense' : 'transaction-amount--income'}>{signed(now.netCents)}</dd></div>
          </dl>
        </Card>
        <div className="report-grid">
          <Card><div className="chart-card__heading"><h2>Resultado previsto por mês</h2></div>
            <p className="muted">Receita prevista menos metas, compromissos e aportes, mês a mês.</p>
            <DivergingColumnChart title="Resultado previsto por mês" formatValue={signed} positiveLabel="Sobra" negativeLabel="Falta" collapsibleDetails
              data={months.map(row => ({ label: formatCompetence(row.competence), axisLabel: axisMonth(row.competence), valueCents: row.netCents }))} />
          </Card>
          {month && <Card className="report-composition">
            <div className="report-composition__heading"><h2>Composição de {formatCompetence(month.competence)}</h2>
              <div className="period-navigator" role="group" aria-label="Mês da composição">
                <Button variant="ghost" size="sm" aria-label="Mês anterior" disabled={selected === 0} onClick={() => setSelected(value => value - 1)}><Icon icon={PreviousIcon} size="sm" /></Button>
                <Button variant="ghost" size="sm" aria-label="Próximo mês" disabled={selected >= months.length - 1} onClick={() => setSelected(value => value + 1)}><Icon icon={NextIcon} size="sm" /></Button>
              </div></div>
            <dl className="report-composition__rows">
              <div><dt>Receita prevista{month.incomeSource === 'estimate' ? ' (estimativa)' : ''}</dt><dd className="transaction-amount--income">{signed(month.incomeCents)}</dd></div>
              <div><dt>Metas e compromissos</dt><dd>{signed(-month.plannedCents)}</dd></div>
              <div className="report-composition__detail"><dt>dos quais fixos</dt><dd>{formatCentsBRL(month.fixedCents)}</dd></div>
              <div className="report-composition__detail"><dt>dos quais parcelas de cartão</dt><dd>{formatCentsBRL(month.installmentsCents)}</dd></div>
              <div><dt>Aportes das caixinhas</dt><dd>{signed(-month.savingsCents)}</dd></div>
              <div className="report-composition__total"><dt>Resultado previsto</dt><dd className={month.netCents < 0n ? 'transaction-amount--expense' : 'transaction-amount--income'}>{signed(month.netCents)}</dd></div>
            </dl>
            {month.netCents < 0n
              ? <p className="status-tone--approaching report-composition__note">Falta {formatCentsBRL(-month.netCents)} neste mês: o plano não fecha. Revise metas ou aportes em Orçamentos.</p>
              : tight ? <p className="status-tone--approaching report-composition__note">Margem apertada: menos de 5% da receita prevista.</p> : null}
            <a href="#budgets">Ajustar metas em Orçamentos</a>
          </Card>}
        </div>
        <Card className="template-table-card"><div className="template-table-card__header"><h2>Tabela da previsão</h2><p className="muted">Os mesmos valores do gráfico, mês a mês.</p></div>
          <DataTable ariaLabel="Previsão financeira de 12 meses" columns={columns} rows={months} getRowKey={row => row.competence} /></Card>
        <details className="ui-card report-criteria"><summary>Como a previsão é calculada</summary>
          <p className="muted">Cada mês segue o plano de Orçamentos. <strong>Receita prevista</strong>: soma das receitas fixas; sem elas, a mediana dos 3 últimos meses completos das categorias de receita recorrente (marcada como estimativa). <strong>Metas e compromissos</strong>: em cada categoria, o maior entre a meta e o que já está comprometido em fixos (pela mediana ou pelo valor que você definiu) e parcelas de cartão daquele mês. <strong>Aportes</strong>: o aporte mensal definido em cada caixinha. <strong>Mês atual</strong>: o que já aconteceu mais o que ainda falta do plano em cada categoria.</p>
        </details>
      </>}
    </DataState>
  </div>;
}
