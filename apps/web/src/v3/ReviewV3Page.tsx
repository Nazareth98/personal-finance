import { useMemo, useState, type ReactNode } from 'react';
import {
  Badge, Button, CalendarIcon, Card, InfoIcon, DataState, DataTable, EmptyState, FinancialValue, Icon, Input, Pagination, Select, StatusAlertIcon, Tabs, useToast,
  type DataTableColumn
} from '@personal-finance/ui';
import type { Category } from '@personal-finance/domain';
import { abs, currentDecision, type Entry } from '@personal-finance/domain/v3';
import { aliasFor, categoryDecision, reviewModel, suggestionDecisions, todayInSaoPaulo, type OwnerDecision } from '@personal-finance/application';
import { usePageSize } from '../hooks/usePageSize';
import { useHashParams } from '../hooks/useHashParams';
import { CategoryIdentityIcon } from '../components/CategoryIdentity';
import { InstitutionLogo } from '../components/InstitutionLogo';
import { ReviewPeriodForm } from '../components/ReviewPeriodForm';
import { formatCentsBRL, formatLocalDate } from '../lib/demo-transactions';
import { formatReviewDate } from '../lib/review-period';
import type { PageProps } from '../pages/PageProps';
import { ReviewEntryDialog } from './ReviewEntryDialog';
import { natureNames } from './review-text';
import { entryVisual } from './DayGroupedList';
import { useNarrow } from '../hooks/useNarrow';

type View = 'pending' | 'suggestions' | 'history';
type Sort = 'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc' | 'description';
const sortOptions: { value: Sort; label: string }[] = [
  { value: 'date-desc', label: 'Data (mais recente)' }, { value: 'date-asc', label: 'Data (mais antiga)' },
  { value: 'amount-desc', label: 'Valor (maior)' }, { value: 'amount-asc', label: 'Valor (menor)' }, { value: 'description', label: 'Descrição (A–Z)' }
];
function compare(a: Entry, b: Entry, order: Sort): number {
  if (order === 'date-asc') return a.date.localeCompare(b.date);
  if (order === 'amount-desc') return Number(abs(b.amountCents) - abs(a.amountCents));
  if (order === 'amount-asc') return Number(abs(a.amountCents) - abs(b.amountCents));
  if (order === 'description') return a.description.localeCompare(b.description, 'pt-BR');
  return b.date.localeCompare(a.date);
}

function Amount({ cents }: { cents: bigint }) {
  return <FinancialValue value={formatCentsBRL(abs(cents))} tone={cents < 0n ? 'negative' : 'positive'} showSign />;
}

/** Categoria sempre com o ícone (V3-013). */
export function CategoryName({ category, fallback = 'Sem categoria' }: { category?: Pick<Category, 'name' | 'iconKey' | 'colorKey'>; fallback?: string }) {
  return category ? <span className="category-inline"><CategoryIdentityIcon iconKey={category.iconKey} colorKey={category.colorKey} />{category.name}</span>
    : <span className="muted">{fallback}</span>;
}

/** Revisão v3 (V3-013): pendências, sugestões em aba própria e histórico, lendo o livro v3. */
export function ReviewV3Page({ ledger, v3, headerAction }: PageProps) {
  const [params, setParams] = useHashParams();
  const [periodOpen, setPeriodOpen] = useState(false);
  const [selected, setSelected] = useState<Entry | null>(null);
  const [busy, setBusy] = useState('');
  const narrow = useNarrow();
  const [sort, setSort] = useState<Sort>('date-desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize, pageSizeOptions] = usePageSize('review', 20);
  const { notify } = useToast();
  const snapshot = v3?.snapshot ?? null;
  const startDate = ledger?.data?.reviewStartDate ?? undefined;
  const earlier = Boolean(startDate) && params.get('scope') === 'earlier';
  const model = useMemo(() => snapshot ? reviewModel(snapshot, todayInSaoPaulo(new Date()), earlier || !startDate ? {} : { startDate }) : null,
    [snapshot, startDate, earlier]);

  if (!ledger || !v3) return <div className="template-page">
    <div className="template-heading"><div><p className="eyebrow">REVISÃO</p><h1>Revisão</h1>
      <p className="muted">Depois de entrar, o que o app não conseguiu decidir sozinho aparece aqui.</p></div><div className="template-heading__actions"><Badge>Modo demonstrativo</Badge>{headerAction}</div></div>
    <Card><EmptyState title="Nada para revisar no modo de exemplo" description="Com seus bancos conectados, as dúvidas sobre categorias aparecem aqui." /></Card>
  </div>;

  const categories = ledger.data?.categories ?? [];
  const accounts = ledger.data?.accounts ?? [];
  const categoryOf = (id?: string) => id ? categories.find(category => category.id === id) : undefined;
  const accountName = (id: string) => accounts.find(account => account.id === id)?.name ?? 'Conta';
  const view = (['suggestions', 'history'].includes(params.get('view') ?? '') ? params.get('view') : 'pending') as View;
  const reason = params.get('reason') === 'links' ? 'link' : params.get('reason') === 'categories' ? 'category' : undefined;
  const query = (params.get('q') ?? '').toLocaleLowerCase('pt-BR');
  const matches = (entry: Entry) => !query || entry.description.toLocaleLowerCase('pt-BR').includes(query);
  const change = (key: string, value: string) => { setParams({ [key]: value || null, ...(key === 'view' ? { reason: null } : {}) }); setPage(1); };

  async function run(key: string, rows: OwnerDecision[], message: string, alias?: Parameters<NonNullable<typeof v3>['decide']>[1]) {
    setBusy(key);
    try { await v3!.decide(rows, alias); notify({ message, tone: 'success' }); }
    catch { notify({ message: 'Não foi possível salvar. Tente novamente.', tone: 'error' }); }
    finally { setBusy(''); }
  }
  const confirmCategory = (entry: Entry) => {
    const learned = aliasFor(entry.description, entry.categoryId!);
    void run(entry.id, [categoryDecision(entry.factId, entry.categoryId!)], 'Categoria confirmada. O app aprendeu com ela.',
      learned ? { categoryId: entry.categoryId!, ...learned } : undefined);
  };

  const where = (entry: Entry, extra?: ReactNode) => <span className="muted ledger-description__account">
    <InstitutionLogo accountId={entry.accountId} accountName={accountName(entry.accountId)} size="sm" />{accountName(entry.accountId)}{extra}</span>;
  // Celular (V3-014, mesmo padrão de Transações): ícone, texto e valor em colunas fixas; sugestão e ações em largura total.
  const row = (entry: Entry, kind: string, detail: ReactNode, actions: ReactNode, key = entry.id, amount = entry.amountCents) => narrow
    ? <li key={key} className="review-m">
      <div className="review-m__head">
        {entryVisual(entry, categories)}
        <span className="day-list__text"><strong>{entry.description}</strong><span>{formatLocalDate(entry.date)} · {accountName(entry.accountId)} · {natureNames[entry.nature]}</span></span>
        <span className="day-list__value"><Amount cents={amount} /></span>
      </div>
      <div className="review-m__detail">{detail}</div>
      <div className="review-m__actions">{actions}</div>
    </li>
    : <li key={key} className={`review-item review-item--${kind}`}>
      <span className="muted review-item__date tabular">{formatLocalDate(entry.date)}</span>
      <span className="review-item__main"><strong>{entry.description}</strong>{where(entry, <> · <span className="review-item__nature">{natureNames[entry.nature]}</span></>)}</span>
      <span className="review-item__suggestion">{detail}</span>
      <span className="review-item__amount"><Amount cents={amount} /></span>
      <span className="review-item__actions">{actions}</span>
    </li>;
  const group = (id: string, title: string, description: string, items: ReactNode[]) => items.length ? <Card key={id} className="review-group" aria-labelledby={`review-${id}`}>
    <div className="review-group__header"><h2 id={`review-${id}`}>{title} · {items.length}</h2><p className="muted">{description}</p></div>
    <ul>{items}</ul></Card> : null;
  const pair = (key: string, accept: () => void, reject: () => void, acceptLabel = 'Confirmar', rejectLabel = 'Não é') => <>
    <Button variant="secondary" disabled={Boolean(busy)} onClick={reject}>{rejectLabel}</Button>
    <Button loading={busy === key} disabled={Boolean(busy)} onClick={accept}>{acceptLabel}</Button></>;
  const linkQuestion: Partial<Record<Entry['nature'], string>> = {
    card_payment: 'Qual fatura ele pagou?', savings_contribution: 'Em qual caixinha entrou?', savings_withdrawal: 'De qual caixinha saiu?',
    own_transfer: 'Onde está o outro lado?', reimbursement: 'Qual despesa ele devolve?'
  };

  // V3-026: débito de fatura que repete um pagamento já ligado (FAT-05:ja-paga), em geral o débito automático agendado.
  const scheduledTwin = (entry: Entry) => currentDecision(snapshot?.decisions.get(entry.factId)?.nature)?.reason === 'FAT-05:ja-paga';
  const pendingRows = model ? [...model.pending.link, ...model.pending.category] : [];
  const visiblePending = pendingRows.filter(entry => matches(entry) && (!reason || (reason === 'link') === model!.pending.link.includes(entry)))
    .sort((a, b) => compare(a, b, sort) || a.id.localeCompare(b.id));
  const pagedPending = visiblePending.slice((page - 1) * pageSize, page * pageSize);
  const history = (model?.history ?? []).filter(matches);
  const pagedHistory = history.slice((page - 1) * pageSize, page * pageSize);
  const s = model?.suggestions;

  const historyColumns: DataTableColumn<Entry>[] = [
    { key: 'date', header: 'Data', sortable: true, sortValue: entry => entry.date, mobile: 'detail', cell: entry => <span className="tabular">{formatLocalDate(entry.date)}</span> },
    { key: 'description', header: 'Lançamento', mobile: 'primary', cell: entry => <span className="review-item__main"><strong>{entry.description}</strong>{where(entry)}</span> },
    { key: 'nature', header: 'Natureza', mobile: 'detail', cell: entry => natureNames[entry.nature] },
    { key: 'category', header: 'Categoria', mobile: 'detail', cell: entry => entry.effect === 'neutral' ? <span className="muted">Não se aplica</span> : <CategoryName category={categoryOf(entry.categoryId)} /> },
    { key: 'status', header: 'Quem decidiu', mobile: 'footer', cell: entry => <Badge>{entry.natureAuthor === 'owner' || entry.categoryState === 'confirmed' ? 'Você' : 'App'}</Badge> },
    { key: 'amount', header: 'Valor', align: 'end', mobile: 'value', sortable: true, sortValue: entry => entry.amountCents, cell: entry => <Amount cents={entry.amountCents} /> },
    { key: 'action', header: 'Ação', align: 'end', mobile: 'footer', cell: entry => <Button size="sm" variant="ghost" onClick={() => setSelected(entry)}>Revisar novamente</Button> }
  ];

  const total = view === 'pending' ? visiblePending.length : history.length;
  return <div className="template-page review-v3-page">
    <div className="template-heading"><div><p className="eyebrow">REVISÃO</p><h1>Revisão</h1>
      <p className="muted">O que o app não conseguiu decidir sozinho e as sugestões dele para você confirmar.</p></div>
      <div className="template-heading__actions">{headerAction}</div></div>
    {model && <div className="review-period" role="group" aria-label="Período de revisão">
      <Icon icon={CalendarIcon} size="sm" />
      <p>{earlier ? <>Mostrando <strong>todo o histórico</strong>, inclusive antes de {formatReviewDate(startDate!)}</>
        : startDate ? <>Revisando a partir de <strong>{formatReviewDate(startDate)}</strong>
          {model.earlierPending > 0 && <span className="muted"> · {model.earlierPending} {model.earlierPending === 1 ? 'pendência anterior' : 'pendências anteriores'}</span>}</>
          : <>Revisando <strong>todo o histórico</strong></>}</p>
      <div className="review-period__actions">
        {startDate && (earlier || model.earlierPending > 0) && <Button variant="ghost" size="sm" onClick={() => { setParams({ scope: earlier ? null : 'earlier' }); setPage(1); }}>
          {earlier ? 'Voltar ao período' : 'Ver anteriores'}</Button>}
        <Button variant="secondary" size="sm" onClick={() => setPeriodOpen(true)}>Alterar</Button>
      </div>
    </div>}
    <DataState status={v3.status === 'idle' ? 'loading' : v3.status} kind="table" rows={5} columns={5} errorDescription={v3.error} onRetry={() => void v3.reload()}>
      {model && <Tabs label="Visualização da revisão" className="review-view-tabs" panelClassName="review-panel" selectedId={view}
        onSelect={id => change('view', id === 'pending' ? '' : id)}
        items={[
          { id: 'pending', label: <strong>Pendências · {pendingRows.length}</strong> },
          { id: 'suggestions', label: <strong>Sugestões · {model.suggestionCount}</strong> },
          { id: 'history', label: <strong>Histórico · {model.history.length.toLocaleString('pt-BR')}</strong> }
        ]}>
        {view !== 'suggestions' && <div className="review-v3-toolbar">
          <Input label="Buscar lançamento" value={params.get('q') ?? ''} onChange={event => change('q', event.target.value)} />
          {view === 'pending' && <div className="review-reasons" role="group" aria-label="Motivo">
            {([['', 'Todas', pendingRows.length], ['links', 'Vínculos', model.pending.link.length], ['categories', 'Categorias', model.pending.category.length]] as const)
              .map(([value, label, count]) => <button key={label} type="button" className="review-reason" aria-pressed={(params.get('reason') ?? '') === value}
                onClick={() => change('reason', value)}>{label} {count}</button>)}
          </div>}
          {view === 'pending' && <Select label="Ordenar por" value={sort} options={sortOptions} onChange={event => { setSort(event.target.value as Sort); setPage(1); }} />}
        </div>}

        {view === 'pending' && (visiblePending.length === 0
          ? <Card><EmptyState title={query || reason ? 'Nenhum lançamento corresponde à busca' : 'Tudo revisado neste período'}
            description={query || reason ? 'Altere a busca ou o motivo.' : 'Quando chegar algo que o app não souber decidir, aparece aqui.'} /></Card>
          : <>
            {group('links', 'Vincular', 'Sem o outro lado, o valor conta duas vezes. Resolva antes da categoria.', pagedPending.filter(entry => model.pending.link.includes(entry)).map(entry =>
              row(entry, 'categories', scheduledTwin(entry)
                ? <span className="review-v3-warning"><Icon icon={StatusAlertIcon} size="sm" />Repete um pagamento já feito (débito agendado?). Não conta como gasto; some quando o banco cancelar.</span>
                : <span className="review-v3-warning"><Icon icon={StatusAlertIcon} size="sm" />{linkQuestion[entry.nature] ?? 'Falta o vínculo'}</span>,
                <Button variant="secondary" onClick={() => setSelected(entry)}>Vincular</Button>)))}
            {group('categories', 'Categorizar', 'Confirme a sugestão ou escolha outra. O app aprende quando você confirma.', pagedPending.filter(entry => model.pending.category.includes(entry)).map(entry => {
              const suggested = entry.categoryState === 'suggested' ? categoryOf(entry.categoryId) : undefined;
              const confidence = suggested ? snapshotConfidence(snapshot!, entry.factId) : undefined;
              return row(entry, 'categories', suggested
                ? <><span className="category-inline">Sugestão: <CategoryIdentityIcon iconKey={suggested.iconKey} colorKey={suggested.colorKey} /><strong>{suggested.name}</strong></span>
                  {confidence !== undefined && <span className="muted">{Math.round(confidence / 100)}% de confiança</span>}</>
                : <span className="muted">{entry.effect === 'income' ? 'Sem sugestão. Se for devolução de um gasto, marque como reembolso.' : 'Sem sugestão'}</span>,
              <>{suggested ? <Button variant="secondary" onClick={() => setSelected(entry)}>Alterar</Button> : <Button variant="secondary" onClick={() => setSelected(entry)}>{entry.effect === 'income' ? 'Revisar' : 'Escolher categoria'}</Button>}
                {suggested && <Button loading={busy === entry.id} disabled={Boolean(busy)} aria-label={`Confirmar ${suggested.name} para ${entry.description}`}
                  onClick={() => confirmCategory(entry)}>Confirmar</Button>}</>);
            }))}
          </>)}

        {view === 'suggestions' && s && <>
          <p className="review-v3-note"><Icon icon={InfoIcon} size="sm" />Sugestões já entram nos totais, marcadas como sugeridas. Nada aqui trava a sua revisão: confirme para virar decisão sua ou recuse para o app parar de sugerir.</p>
          {model.suggestionCount === 0 && <Card><EmptyState title="Nenhuma sugestão aberta" description="Quando o app achar um provável fixo, reembolso ou lançamento repetido, aparece aqui." /></Card>}
          {group('fixed', 'Provável fixo', 'Mesma descrição de um fixo seu. Confirme para contar no fixo do mês; recusar vale só para este lançamento.', s.fixed.map(item => {
            const fixed = snapshot!.fixedItems.find(candidate => candidate.id === item.fixedItemId);
            const category = categoryOf(fixed?.categoryId);
            const usual = item.usualCents !== undefined ? formatCentsBRL(item.usualCents) : undefined;
            const percent = item.usualCents ? Math.round(Number((abs(item.entry.amountCents) - item.usualCents) * 100n / item.usualCents)) : undefined;
            return row(item.entry, 'categories', <><span className="category-inline">Fixo {category && <CategoryIdentityIcon iconKey={category.iconKey} colorKey={category.colorKey} />}<strong>{fixed?.name ?? 'Fixo'}</strong></span>
              {item.outOfRange
                ? <span className="review-v3-warning"><Icon icon={StatusAlertIcon} size="sm" />Fora do habitual{percent !== undefined ? `: ${Math.abs(percent)}% ${percent > 0 ? 'acima' : 'abaixo'} da mediana` : ''}{usual ? ` (${usual})` : ''}</span>
                : usual && <span className="muted">Dentro do habitual · mediana {usual}</span>}</>,
            pair(item.entry.id, () => void run(item.entry.id, suggestionDecisions.fixed(item, true), 'Vinculado ao fixo.'),
              () => void run(item.entry.id, suggestionDecisions.fixed(item, false), 'Este lançamento não é do fixo.')));
          }))}
          {group('pix', 'Pix no crédito para você', 'A cobrança do cartão vira transferência para você; só os juros são gasto.', s.cardPix.map(item => {
            const interest = categoryOf(item.interestCategoryId);
            return row(item.entry, 'categories', <dl className="review-v3-split">
              <div><dt>Transferência para você</dt><dd className="tabular finance-transfer">{formatCentsBRL(item.transferCents)}</dd></div>
              <div><dt className="category-inline">Juros · <CategoryName category={interest} fallback="Juros" /></dt><dd className="tabular finance-expense">− {formatCentsBRL(item.interestCents)}</dd></div>
            </dl>, pair(item.entry.factId, () => void run(item.entry.factId, suggestionDecisions.cardPix(item, true), 'Divisão confirmada.'),
              () => void run(item.entry.factId, suggestionDecisions.cardPix(item, false), 'A cobrança fica como despesa. Escolha a categoria em Pendências.'), 'Confirmar', 'Não é'),
            item.entry.factId, -(item.transferCents + item.interestCents));
          }))}
          {group('reimbursement', 'Reembolso', 'O valor bate com o que alguém ficou de te devolver.', s.reimbursement.map(item => {
            const category = categoryOf(item.expense.categoryId);
            return row(item.entry, 'categories', <><span className="category-inline">Abate <strong>{item.expense.description}</strong> · {formatLocalDate(item.expense.date)}{category && <> · <CategoryName category={category} /></>}</span>
              <span className="muted tabular">A receber {formatCentsBRL(item.pendingCents)} de {formatCentsBRL(abs(item.expense.amountCents))} · não conta como receita</span></>,
            pair(item.entry.id, () => void run(item.entry.id, suggestionDecisions.reimbursement(item, true), 'Reembolso confirmado.'),
              () => void run(item.entry.id, suggestionDecisions.reimbursement(item, false), 'Fica como receita.')));
          }))}
          {group('duplicate', 'É o mesmo lançamento?', 'Chegou do banco algo parecido com um lançamento que você criou. Confirmado, o do banco fica e herda suas decisões.', s.duplicate.map(item =>
            row(item.entry, 'categories', <><span>Seu lançamento <strong>{item.manual.description}</strong> · {formatLocalDate(item.manual.date)}</span>
              <span className="muted tabular">{formatCentsBRL(abs(item.manual.amountCents))} · {accountName(item.manual.accountId)}</span></>,
            pair(item.entry.id, () => void run(item.entry.id, suggestionDecisions.duplicate(item, true), 'Os dois viraram um só.'),
              () => void run(item.entry.id, suggestionDecisions.duplicate(item, false), 'Mantidos como lançamentos diferentes.'), 'É o mesmo', 'São diferentes'))))}
          {group('refund', 'Estorno sem compra ligada', 'Opcional: ligado à compra, ele abate a categoria dela.', s.refund.map(entry =>
            row(entry, 'categories', <span className="muted">O banco não informou a compra original</span>, <>
              <Button variant="ghost" disabled={Boolean(busy)} onClick={() => void run(entry.id, suggestionDecisions.refund(entry), 'Estorno mantido sem compra.')}>Deixar assim</Button>
              <Button variant="secondary" onClick={() => setSelected(entry)}>Ligar à compra</Button></>)))}
        </>}

        {view === 'history' && <Card className="template-table-card review-card"><DataTable ariaLabel="Histórico da revisão" columns={historyColumns} rows={pagedHistory}
          getRowKey={entry => entry.id} emptyTitle="Nenhum lançamento no histórico" emptyDescription="Altere a busca para ver outros lançamentos." /></Card>}

        {view !== 'suggestions' && total > pageSizeOptions[0]! && <Pagination page={Math.min(page, Math.max(1, Math.ceil(total / pageSize)))} pageSize={pageSize} totalItems={total}
          onPageChange={setPage} pageSizeOptions={pageSizeOptions} onPageSizeChange={size => { setPageSize(size); setPage(1); }} />}
      </Tabs>}
    </DataState>
    {snapshot && model && <ReviewEntryDialog entry={selected} onClose={() => setSelected(null)} snapshot={snapshot} entries={model.entries}
      categories={categories} accounts={accounts} savingsBoxes={v3.savingsBoxes} decide={v3.decide} createFixedItem={v3.createFixedItem} />}
    <ReviewPeriodForm open={periodOpen} onClose={() => setPeriodOpen(false)} ledger={ledger} onSaved={() => { setParams({ scope: null }); setPage(1); }} />
  </div>;
}

function snapshotConfidence(snapshot: NonNullable<NonNullable<PageProps['v3']>['snapshot']>, factId: string): number | undefined {
  const items = snapshot.decisions.get(factId)?.category ?? [];
  return [...items].reverse().find(item => item.author === 'auto')?.value.confidence;
}
