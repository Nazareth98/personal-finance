import { useMemo, useState } from 'react';
import { Badge, Button, Card, Dialog, HelpIcon, Icon, IncomeShareChart, StackedColumnChart, StatusAlertIcon, type IncomeShareSegment } from '@personal-finance/ui';
import type { Category } from '@personal-finance/domain';
import type { Competence, Composition, Part } from '@personal-finance/domain/v3';
import { categoryIncomeComposition, categoryIncomeMonth, categoryIncomeYear, type BudgetsExtra, type CategoryShareRow, type LedgerSnapshot } from '@personal-finance/application';
import { formatCentsBRL, formatCompetence, formatCompetenceAxis } from '../lib/demo-transactions';

const SAVINGS = 'savings';
const LEFTOVER = 'leftover';
const colorOf = (category?: Category) => `var(--color-${category?.colorKey ?? 'chart-category-5'})`;
type Segment = IncomeShareSegment & { row?: CategoryShareRow };

const ruleCopy: Record<string, { text: string; warning?: boolean }> = {
  'PLA-04:vale-a-meta': { text: 'Vale a meta: ela é maior que o que já está comprometido com fixos e parcelas.' },
  'PLA-04:comprometido-passa-da-meta': { text: 'O comprometido com fixos e parcelas passa da meta: no plano, vale o comprometido.', warning: true },
  'PLA-04:sem-meta': { text: 'Sem meta: no plano entra o que já está comprometido com fixos e parcelas.' },
  'PLA-07': { text: 'Mês realizado: soma dos lançamentos da categoria. Sugeridos entram marcados; reembolsos já abatem.' },
  'sem-plano': { text: 'Nada previsto para esta categoria no mês.' }
};
const groups: { title: string; origins: Part['origin'][] }[] = [
  { title: 'Fixos', origins: ['fixed'] }, { title: 'Parcelas de cartão', origins: ['installment'] }, { title: 'Meta (resto do teto)', origins: ['budget'] },
  { title: 'Lançamentos', origins: ['transaction', 'suggestion'] }
];
const PREVIEW = 8;

function CompositionDialog({ composition, name, onClose, onEditBudget }: { composition: Composition; name: string; onClose: () => void; onEditBudget: (categoryId: string) => void }) {
  const rule = ruleCopy[composition.rule] ?? { text: composition.rule };
  return <Dialog open onClose={onClose} className="composition-dialog" title={`${name} · ${formatCompetence(composition.competence)}`}
    description={composition.projected ? 'Previsto pelo plano' : 'Realizado'}
    footer={<><a className="composition-dialog__link" href={`#transactions?period=${composition.competence}&category=${encodeURIComponent(composition.categoryId)}`} onClick={onClose}>Ver lançamentos em Transações</a>
      {composition.categoryId !== 'uncategorized' ? <Button onClick={() => { onClose(); onEditBudget(composition.categoryId); }}>Meta da categoria</Button>
        : <a className="ui-button ui-button--primary ui-button--md" href="#review">Ir para a Revisão</a>}</>}>
    <div className="composition-dialog__total">
      <span className="muted">{composition.projected ? 'Pesa no plano' : 'Gasto no mês'} <Badge tone={composition.projected ? 'transfer' : 'income'}>{composition.projected ? 'Previsto' : 'Realizado'}</Badge></span>
      <strong>{formatCentsBRL(composition.value.cents)}</strong>
    </div>
    <p className={`composition-dialog__rule${rule.warning ? ' is-warning' : ''}`}><Icon icon={rule.warning ? StatusAlertIcon : HelpIcon} size="sm" />{rule.text}</p>
    {groups.map(group => {
      const parts = composition.value.parts.filter(part => group.origins.includes(part.origin));
      if (!parts.length) return null;
      return <section key={group.title} className="composition-dialog__group" aria-label={group.title}>
        <h3><span>{group.title}</span><span>{formatCentsBRL(parts.reduce((total, part) => total + part.cents, 0n))}</span></h3>
        <ul>{parts.slice(0, PREVIEW).map((part, index) => <li key={`${part.refId ?? ''}-${index}`}>
          <span><span>{part.label}</span>{part.origin === 'suggestion' ? <span className="muted">categoria sugerida</span> : null}</span>
          <strong>{formatCentsBRL(part.cents)}</strong></li>)}</ul>
        {parts.length > PREVIEW ? <p className="muted composition-dialog__more">e mais {parts.length - PREVIEW} em Transações</p> : null}
      </section>;
    })}
    {!composition.value.parts.length ? <p className="muted">Nada lançado nesta categoria no mês.</p> : null}
  </Dialog>;
}

/** V3-019: despesas por categoria x receita (D-085) pelo livro v3 — o mês escolhido ou 12 meses (6 realizados, 6 previstos). */
export function CategoryIncomeV3Card({ snapshot, extra, categories, competence, today, onEditBudget }: {
  snapshot: LedgerSnapshot; extra: BudgetsExtra; categories: readonly Category[]; competence: Competence; today: string; onEditBudget: (categoryId: string) => void;
}) {
  const [view, setView] = useState<'month' | 'year'>('month');
  const [opened, setOpened] = useState<string | null>(null);
  const byId = useMemo(() => new Map(categories.map(category => [category.id, category])), [categories]);
  const nameOf = (id: string) => byId.get(id)?.name ?? 'Sem categoria';
  const month = useMemo(() => categoryIncomeMonth(snapshot, extra, competence, today), [snapshot, extra, competence, today]);
  const year = useMemo(() => view === 'year' ? categoryIncomeYear(snapshot, extra, today) : [], [view, snapshot, extra, today]);
  const composition = useMemo(() => opened ? categoryIncomeComposition(snapshot, extra, competence, opened, today) : undefined, [opened, snapshot, extra, competence, today]);

  const segments: Segment[] = [
    ...month.shares.map(row => ({ key: row.categoryId, label: nameOf(row.categoryId), valueCents: row.valueCents, color: colorOf(byId.get(row.categoryId)), row,
      ...(row.suggestedCents > 0n ? { detail: `${formatCentsBRL(row.suggestedCents)} sugerido` } : {}) })),
    ...(month.savingsCents > 0n ? [{ key: SAVINGS, label: 'Caixinhas', valueCents: month.savingsCents, color: 'var(--color-chart-income)' }] : []),
    ...(month.leftoverCents > 0n ? [{ key: LEFTOVER, label: 'Sobra', valueCents: month.leftoverCents, color: 'var(--color-bg-subtle)', muted: true }] : [])
  ];
  const rowOf = (segment: IncomeShareSegment) => (segment as Segment).row;

  const yearChart = () => {
    const totals = new Map<string, bigint>();
    for (const item of year) for (const row of item.shares) totals.set(row.categoryId, (totals.get(row.categoryId) ?? 0n) + row.valueCents);
    const top = [...totals].sort((a, b) => Number(b[1] - a[1])).slice(0, 6).map(([id]) => id);
    const topSet = new Set(top);
    const series = [...top.map(id => ({ key: id, label: nameOf(id), color: colorOf(byId.get(id)) })),
      ...(totals.size > top.length ? [{ key: 'other', label: 'Outras', color: 'var(--color-finance-neutral)' }] : [])];
    return <StackedColumnChart title="Despesas por categoria x receita em 12 meses" series={series} formatValue={formatCentsBRL} collapsibleDetails
      data={year.map(item => {
        const values: Record<string, bigint> = {};
        for (const row of item.shares) { const key = topSet.has(row.categoryId) ? row.categoryId : 'other'; values[key] = (values[key] ?? 0n) + row.valueCents; }
        return { label: formatCompetence(item.competence), axisLabel: formatCompetenceAxis(item.competence), values, referenceCents: item.incomeCents, projected: item.projected, current: item.current };
      })} />;
  };

  return <Card className="category-income">
    <div className="category-income__heading">
      <div><h2>Despesas por categoria x receita</h2>
        <p className="muted">{view === 'month'
          ? `${formatCompetence(competence)}, ${month.projected ? 'previsto pelo plano' : month.expectedIncome ? 'em andamento: gastos realizados sobre a receita prevista' : 'realizado'}: cada faixa é uma fatia da receita. Toque numa faixa para ver o que compõe o valor.`
          : 'Seis meses realizados e seis previstos, por categoria, contra a receita de cada mês.'}</p></div>
      <div className="budget-period-kind" role="group" aria-label="Visão do gráfico">
        <Button variant={view === 'month' ? 'secondary' : 'ghost'} size="sm" aria-pressed={view === 'month'} onClick={() => setView('month')}>Mês</Button>
        <Button variant={view === 'year' ? 'secondary' : 'ghost'} size="sm" aria-pressed={view === 'year'} onClick={() => setView('year')}>12 meses</Button>
      </div>
    </div>
    {view === 'month'
      ? <IncomeShareChart title={`Despesas por categoria x receita em ${formatCompetence(competence)}`} incomeCents={month.incomeCents}
        incomeLabel={month.projected || month.expectedIncome ? 'Receita prevista' : 'Receita'} segments={segments} formatValue={formatCentsBRL} collapsibleDetails
        onSelect={segment => setOpened(segment.key)} canSelect={segment => segment.key !== SAVINGS && segment.key !== LEFTOVER}
        extraColumns={[
          { header: 'Fixos', cell: segment => rowOf(segment)?.fixedCents ? formatCentsBRL(rowOf(segment)!.fixedCents) : '—' },
          { header: 'Parcelas', cell: segment => rowOf(segment)?.installmentsCents ? formatCentsBRL(rowOf(segment)!.installmentsCents) : '—' },
          { header: 'Meta', cell: segment => rowOf(segment)?.metaCents !== undefined ? formatCentsBRL(rowOf(segment)!.metaCents!) : '—' }
        ]} />
      : yearChart()}
    {composition && <CompositionDialog composition={composition} name={nameOf(composition.categoryId)} onClose={() => setOpened(null)} onEditBudget={onEditBudget} />}
  </Card>;
}
