import { useId, useMemo, useState } from 'react';
import {
  Badge, Button, Card, CloseIcon, DataState, DataTable, EmptyState, FilterIcon, FinancialValue, Icon, Input, Pagination, Select, VisualSelect, paginateRows, sortRows,
  type DataTableColumn, type SortState
} from '@personal-finance/ui';
import { abs, type Entry } from '@personal-finance/domain/v3';
import { filterRows, periodTotals, transactionRows, type TransactionFilter, type TransactionRow } from '@personal-finance/application';
import { usePageSize } from '../hooks/usePageSize';
import { useNarrow } from '../hooks/useNarrow';
import { DayGroupedList } from './DayGroupedList';
import { todayInSaoPaulo } from '@personal-finance/application';
import { useHashParams } from '../hooks/useHashParams';
import { InstitutionLogo } from '../components/InstitutionLogo';
import { OptionTile, accountOption, allOption, categoryOption } from '../components/visual-options';
import { formatCentsBRL, formatCompetence, formatLocalDate } from '../lib/demo-transactions';
import { TransactionsPage } from '../pages/TransactionsPage';
import type { PageProps } from '../pages/PageProps';
import { CategoryName } from './ReviewV3Page';
import { ReviewEntryDialog } from './ReviewEntryDialog';
import { TransactionPanel } from './TransactionPanel';
import { natureNames } from './review-text';
import { CategoryTagIcon } from '@personal-finance/ui';

const filters: { value: TransactionFilter; label: string }[] = [
  { value: 'all', label: 'Todos' }, { value: 'suggested', label: 'Sugeridos' }, { value: 'receivable', label: 'A receber' },
  { value: 'estimated', label: 'Estimados' }, { value: 'manual', label: 'Manuais' }
];

/** Transações v3 (V3-014): livro com as marcas da v3, totais com sugerido e a receber, detalhe em painel lateral. */
export function TransactionsV3Page(props: PageProps) {
  const { ledger, v3, headerAction } = props;
  const [params, setParams] = useHashParams();
  const [sort, setSort] = useState<SortState>({ key: 'date', direction: 'desc' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize, pageSizeOptions] = usePageSize('transactions', 20);
  const [reviewing, setReviewing] = useState<Entry | null>(null);
  const panelId = useId();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const narrow = useNarrow();
  const snapshot = v3?.snapshot ?? null;
  const rows = useMemo(() => snapshot ? transactionRows(snapshot) : [], [snapshot]);
  if (!ledger || !v3) return <TransactionsPage {...props} />;

  const categories = ledger.data?.categories ?? [];
  const accounts = ledger.data?.accounts ?? [];
  const accountName = (id: string) => accounts.find(account => account.id === id)?.name ?? 'Conta';
  const categoryOf = (id?: string) => id ? categories.find(category => category.id === id) : undefined;
  const filter = (filters.some(item => item.value === params.get('show')) ? params.get('show') : 'all') as TransactionFilter;
  const query = { period: params.get('period') ?? '', text: params.get('q') ?? '', accountId: params.get('account') ?? '', categoryId: params.get('category') ?? '' };
  const scoped = filterRows(rows, query);
  const visible = filterRows(scoped, { filter });
  const totals = periodTotals(scoped);
  const count = (value: TransactionFilter) => filterRows(scoped, { filter: value }).length;
  const selectedId = params.get('id');
  const selected = selectedId ? rows.find(row => row.entry.id === selectedId) ?? null : null;
  const change = (key: string, value: string) => { setParams({ [key]: value || null }); setPage(1); };
  const months = [...new Set(rows.map(row => row.entry.competence))].sort().reverse();
  const periodOptions = [{ value: '', label: 'Todo o histórico' }, ...months.map(value => ({ value, label: formatCompetence(value) })),
    ...[...new Set(months.map(month => month.slice(0, 4)))].map(value => ({ value, label: `Ano ${value}` }))];

  const badges = (row: TransactionRow) => {
    const list: string[] = [];
    if (row.entry.source === 'manual') list.push(row.adjusts ? 'Ajuste' : 'Manual');
    if (row.suggested) list.push('Sugerida');
    if (row.entry.fixedItemId && row.entry.fixedState === 'confirmed') list.push('Fixo');
    if (row.entry.installment) list.push(`Parcela ${row.entry.installment.number} de ${row.entry.installment.total}`);
    if (row.receivable && row.receivable.pendingCents > 0n) list.push(`A receber ${formatCentsBRL(row.receivable.pendingCents)}`);
    if (row.entry.competenceEstimated) list.push('Competência estimada');
    if (row.reimburses) list.push(`Abate ${row.reimburses.description}`);
    return list;
  };
  // Celular (lista compacta): descrição e marcas, valor à direita e “data · conta · categoria” numa linha só.
  const columns: DataTableColumn<TransactionRow>[] = [
    { mobile: 'detail', key: 'date', header: 'Data', sortable: true, sortValue: row => `${row.entry.date}${row.entry.occurredAt ?? ''}`,
      cell: row => <span className="tabular">{formatLocalDate(row.entry.date)}</span> },
    { mobile: 'primary', key: 'description', header: 'Lançamento', sortable: true, sortValue: row => row.entry.description, cell: row =>
      <span className="transactions-v3__main">
        <button type="button" className="transactions-v3__open" onClick={() => setParams({ id: row.entry.id })}>{row.entry.description}</button>
        {badges(row).length > 0 && <span className="transactions-v3__badges">{badges(row).map(label => <Badge key={label}>{label}</Badge>)}</span>}
      </span> },
    { mobile: 'detail', key: 'account', header: 'Conta', sortable: true, sortValue: row => accountName(row.entry.accountId), cell: row =>
      <span className="transactions-v3__account"><InstitutionLogo accountId={row.entry.accountId} accountName={accountName(row.entry.accountId)} size="sm" />{accountName(row.entry.accountId)}</span> },
    { mobile: 'detail', key: 'category', header: 'Categoria', sortable: true, sortValue: row => categoryOf(row.entry.categoryId)?.name ?? '',
      cell: row => row.entry.effect === 'neutral' ? <span className="muted"><span className="only-wide">Não se aplica</span><span className="only-narrow">{natureNames[row.entry.nature]}</span></span>
        : <CategoryName category={row.entry.categoryState === 'none' ? undefined : categoryOf(row.entry.categoryId)} /> },
    { mobile: 'hidden', key: 'nature', header: 'Tipo', sortable: true, sortValue: row => natureNames[row.entry.nature], cell: row => natureNames[row.entry.nature] },
    { mobile: 'value', key: 'amount', header: 'Valor', align: 'end', sortable: true, sortValue: row => row.entry.amountCents, cell: row => row.entry.effect === 'neutral'
      ? <span className="tabular finance-transfer">{formatCentsBRL(abs(row.entry.amountCents))}</span>
      : <FinancialValue value={formatCentsBRL(abs(row.entry.amountCents))} tone={row.entry.amountCents < 0n ? 'negative' : 'positive'} showSign /> }
  ];
  // No celular a lista é por dia (sempre do mais recente); a ordenação fica para a tabela do desktop.
  const sorted = narrow ? visible : sortRows(visible, sort, columns);
  const currentPage = Math.min(page, Math.max(1, Math.ceil(sorted.length / pageSize)));
  const active = Boolean(query.period || query.text || query.accountId || query.categoryId || filter !== 'all');
  const chips: { key: 'account' | 'category'; label: string }[] = [
    ...(query.accountId ? [{ key: 'account' as const, label: `Conta: ${accountName(query.accountId)}` }] : []),
    ...(query.categoryId ? [{ key: 'category' as const, label: `Categoria: ${query.categoryId === 'uncategorized' ? 'Sem categoria' : categoryOf(query.categoryId)?.name ?? 'Indisponível'}` }] : [])
  ];
  const net = totals.netCents < 0n ? `− ${formatCentsBRL(-totals.netCents)}` : formatCentsBRL(totals.netCents);

  return <div className="template-page transactions-v3">
    <div className="template-heading"><div><p className="eyebrow">LIVRO FINANCEIRO</p><h1>Transações</h1>
      <p className="muted">Tudo o que entrou e saiu. Dinheiro entre suas contas não conta duas vezes.</p></div>
      <div className="template-heading__actions">{headerAction}</div></div>
    <div className="transaction-filters">
      <div className="transaction-filters__bar">
        <Input label="Buscar" type="search" value={query.text} placeholder="Descrição" onChange={event => change('q', event.target.value)} />
        <div className="ledger-period"><Select label="Período" value={query.period} options={periodOptions} onChange={event => change('period', event.target.value)} /></div>
        <Button variant="secondary" className={`filter-toggle${filtersOpen ? ' is-open' : ''}`} aria-expanded={filtersOpen} aria-controls={panelId}
          aria-label={chips.length ? `Filtros, ${chips.length} ${chips.length === 1 ? 'ativo' : 'ativos'}` : 'Filtros'} title="Filtros" onClick={() => setFiltersOpen(value => !value)}>
          <Icon icon={FilterIcon} size="sm" />{chips.length > 0 && <span className="filter-toggle__count" aria-hidden="true">{chips.length}</span>}
        </Button>
      </div>
      {chips.length > 0 && <ul className="filter-chips" aria-label="Filtros ativos">{chips.map(chip => <li key={chip.key}>
        <button type="button" className="filter-chip" aria-label={`Remover filtro ${chip.label}`} onClick={() => change(chip.key, '')}>{chip.label}<Icon icon={CloseIcon} size="sm" /></button></li>)}</ul>}
      <div className="transactions-filters filter-panel" id={panelId} hidden={!filtersOpen}>
        <VisualSelect label="Conta" value={query.accountId} searchable={accounts.length > 8} onChange={value => change('account', value)}
          options={[allOption('Todas as contas'), ...accounts.map(account => accountOption(account, ledger.data?.institutions, account.name, true))]} />
        <VisualSelect label="Categoria" value={query.categoryId} searchable onChange={value => change('category', value)}
          options={[allOption('Todas as categorias'), { value: 'uncategorized', label: 'Sem categoria', visual: <OptionTile icon={CategoryTagIcon} /> },
            ...categories.filter(category => !category.archivedAt).map(categoryOption)]} />
      </div>
      <div className="transaction-filters__summary">
        <span className="muted" aria-live="polite">{visible.length.toLocaleString('pt-BR')} {visible.length === 1 ? 'lançamento encontrado' : 'lançamentos encontrados'}</span>
        {active && <Button size="sm" variant="ghost" onClick={() => { setParams({ q: null, period: null, account: null, category: null, show: null }); setPage(1); }}>Limpar filtros</Button>}
      </div>
    </div>
    <div className="review-reasons transactions-v3__show" role="group" aria-label="Mostrar">
      {filters.map(item => <button key={item.value} type="button" className="review-reason" aria-pressed={filter === item.value}
        onClick={() => change('show', item.value === 'all' ? '' : item.value)}>{item.label} {count(item.value)}</button>)}
    </div>
    <section className="ledger-totals transactions-v3__totals" aria-label="Totais do período">
      <div><span className="muted">Receitas</span><strong className="transaction-amount--income">+ {formatCentsBRL(totals.incomeCents)}</strong><span className="muted">Reembolsos não entram</span></div>
      <div><span className="muted">Despesas</span><strong className="transaction-amount--expense">− {formatCentsBRL(totals.expenseCents)}</strong>
        <span className="muted">{totals.suggestedExpenseCents > 0n ? `Inclui ${formatCentsBRL(totals.suggestedExpenseCents)} sugerido` : 'Reembolsos já abatidos'}</span></div>
      <div><span className="muted">Resultado</span><strong>{net}</strong><span className="muted">Receitas menos despesas</span></div>
      <div><span className="muted">A receber</span><strong>{formatCentsBRL(totals.receivableCents)}</strong>
        <span className="muted">{totals.receivableCount === 1 ? '1 despesa rateada' : `${totals.receivableCount} despesas rateadas`}</span></div>
    </section>
    <Card className="transactions-table-card"><DataState status={v3.status === 'idle' ? 'loading' : v3.status} kind="table" rows={6} columns={5}
      errorDescription={v3.error} onRetry={() => void v3.reload()}>
      {sorted.length ? <>{narrow
        ? <DayGroupedList rows={paginateRows(sorted, currentPage, pageSize)} categories={categories} today={todayInSaoPaulo(new Date())} tags={badges} onOpen={row => setParams({ id: row.entry.id })} />
        : <DataTable ariaLabel="Lançamentos" columns={columns} rows={paginateRows(sorted, currentPage, pageSize)} getRowKey={row => row.entry.id} sort={sort} onSortChange={setSort} />}
        <Pagination page={currentPage} pageSize={pageSize} totalItems={sorted.length} onPageChange={setPage} pageSizeOptions={pageSizeOptions}
          onPageSizeChange={size => { setPageSize(size); setPage(1); }} /></>
        : <EmptyState title={active ? 'Nada com esses filtros' : 'Nenhum lançamento ainda'}
          description={active ? 'Altere a busca, o período ou o filtro.' : 'Os lançamentos chegam pela conexão com o banco ou pela Nova movimentação.'} />}
    </DataState></Card>
    {snapshot && <TransactionPanel row={selected} onClose={() => setParams({ id: null })} onReview={entry => { setParams({ id: null }); setReviewing(entry); }}
      snapshot={snapshot} v3={v3} accounts={accounts} categories={categories} />}
    {snapshot && <ReviewEntryDialog entry={reviewing} onClose={() => setReviewing(null)} snapshot={snapshot} entries={rows.map(row => row.entry)}
      categories={categories} accounts={accounts} savingsBoxes={v3.savingsBoxes} decide={v3.decide} createFixedItem={v3.createFixedItem} />}
  </div>;
}
