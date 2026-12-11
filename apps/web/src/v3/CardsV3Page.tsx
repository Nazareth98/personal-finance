import { useId, useMemo, useState } from 'react';
import {
  Badge, Button, Card, ChevronDownIcon, EditIcon, DataState, Dialog, EmptyState, FormMessage, Icon, Input, MetricCard, StatusAlertIcon, Tabs, VisualSelect, useToast
} from '@personal-finance/ui';
import type { FinancialAccount } from '@personal-finance/domain';
import type { Competence } from '@personal-finance/domain/v3';
import { cardsModel, linkPaymentDecision, paymentCandidates, todayInSaoPaulo, type CardView, type StatementView } from '@personal-finance/application';
import { useHashParams } from '../hooks/useHashParams';
import { useNarrow } from '../hooks/useNarrow';
import { InstitutionLogo } from '../components/InstitutionLogo';
import { formatCentsBRL, formatCompetence, formatLocalDate } from '../lib/demo-transactions';
import { parseBrlCents } from '../lib/transaction-validation';
import { CardsPage } from '../pages/CardsPage';
import type { PageProps } from '../pages/PageProps';
import type { V3LedgerState } from './useV3Ledger';
import { KpiCompositionDialog, type KpiComposition } from './KpiCompositionDialog';

const PREVIEW_LINES = 6;
const plain = (cents: bigint) => formatCentsBRL(cents).replace('R$', '').trim();
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** FAT-03: situação em relação a hoje. */
function timingLabel(view: StatementView): { label: string; tone: 'open' | 'closed' | 'overdue' | 'paid' } {
  const timing = view.timing;
  if (!view.statement || !timing) return { label: 'Prevista', tone: 'open' };
  if (timing.tone === 'paid') return { label: view.statement.settledManually ? 'Paga (marcada)' : 'Paga', tone: 'paid' };
  if (timing.tone === 'open') return { label: timing.days ? `Aberta · fecha em ${plural(timing.days, 'dia', 'dias')}` : 'Aberta · fecha hoje', tone: 'open' };
  if (timing.tone === 'closed') return { label: timing.days ? `Fechada · vence em ${plural(timing.days, 'dia', 'dias')}` : 'Fechada · vence hoje', tone: 'closed' };
  return { label: `Vencida há ${plural(timing.days, 'dia', 'dias')}`, tone: 'overdue' };
}
const tabValue = (view: StatementView) => !view.statement ? view.projectedCents
  : view.statement.status === 'paid' ? view.statement.purchasesCents - view.statement.refundsCents : view.statement.openCents + view.projectedCents;
const limitShare = (used: bigint, limit: bigint) => limit > 0n ? Number(used * 10000n / limit) : 0;
const shareLabel = (basisPoints: number) => `${Math.round(basisPoints / 100)}%`;

type Shared = { v3: V3LedgerState; accountName: (id: string) => string; institutions?: Parameters<typeof InstitutionLogo>[0]['institutions'] };

function StatementPanel({ view, card, onLink, onSettle, settling }: { view: StatementView; card: CardView; onLink: () => void; onSettle: (settled: boolean) => void; settling: boolean }) {
  const [open, setOpen] = useState(false);
  const linesId = useId();
  const statement = view.statement;
  const today = todayInSaoPaulo(new Date());
  return <>
    <div className="card-statement__summary">
      {statement && <div className="card-statement__pending">
        <div><span className="muted">Pendente{statement.dueDate ? ` · vence ${formatLocalDate(statement.dueDate)}` : ''}</span><strong>{formatCentsBRL(statement.openCents)}</strong></div>
        {statement.openCents > 0n && <div className="card-statement__actions">
          <Button variant="secondary" onClick={onLink}>Vincular pagamento</Button>
          {statement.dueDate && statement.dueDate < today && <Button variant="secondary" loading={settling} onClick={() => onSettle(true)}>Marcar como paga</Button>}
        </div>}
      </div>}
      {statement?.settledManually && <p className="muted card-statement__settled">Marcada como paga por você: o pagamento não aparece nas contas conectadas.{' '}
        <Button variant="ghost" size="sm" disabled={settling} onClick={() => onSettle(false)}>Desfazer</Button></p>}
      <dl>
        {statement && <>
          <div><dt>Compras</dt><dd>{formatCentsBRL(statement.purchasesCents)}</dd></div>
          <div><dt>Estornos</dt><dd>− {formatCentsBRL(statement.refundsCents)}</dd></div>
          <div><dt>Pagamentos</dt><dd>− {formatCentsBRL(statement.paymentsCents)}</dd></div>
        </>}
        {view.projectedCents > 0n && <div className={statement ? '' : 'card-statement__total'}><dt>Parcelas previstas</dt><dd>{formatCentsBRL(view.projectedCents)}</dd></div>}
      </dl>
      <p className="muted">{statement ? (statement.closingDate ? `Fecha em ${formatLocalDate(statement.closingDate)}.` : 'Datas pelo vencimento informado pelo banco.') : 'Previsão; entra no realizado quando o banco mandar as parcelas.'}</p>
      {view.estimatedCount > 0 && <p className="card-statement__note"><Badge>Estimada</Badge> {plural(view.estimatedCount, 'compra está', 'compras estão')} nesta fatura por estimativa: o cartão ainda não tem ciclo nem fatura do banco. Configure o ciclo para acertar.</p>}
      {view.missing.length > 0 && <div className="card-statement__missing" role="note">
        <p><Icon icon={StatusAlertIcon} size="sm" /><strong>{plural(view.missing.length, 'parcela não recebida', 'parcelas não recebidas')}</strong></p>
        <p className="muted">O banco não mandou {view.missing.length === 1 ? 'esta parcela' : 'estas parcelas'}. {view.missing.length === 1 ? 'Ela não conta' : 'Elas não contam'} na fatura nem no limite; confira no app do banco.</p>
        <ul>{view.missing.map(item => <li key={`${item.purchaseKey}-${item.number}`}><span>{item.description} ({item.number}/{item.total})</span><strong>{formatCentsBRL(item.amountCents)}</strong></li>)}</ul>
      </div>}
    </div>
    {(view.lines.length > 0 || view.projected.length > 0) && <div className="card-statement__lines">
      <button type="button" className="card-statement__toggle" aria-expanded={open} aria-controls={linesId} onClick={() => setOpen(value => !value)}>
        <span>Lançamentos <span className="card-statement__count">{view.lines.length + view.projected.length}</span></span>
        <span className="card-statement__toggle-label">{open ? 'Ocultar' : 'Ver lançamentos'}<Icon icon={ChevronDownIcon} size="sm" /></span>
      </button>
      <div id={linesId} hidden={!open} className="card-statement__list">
        <ul>
          {view.lines.slice(0, PREVIEW_LINES).map(line => <li key={line.id}>
            <span><strong>{line.description}</strong><span className="muted">{formatLocalDate(line.date)}{line.installment ? ` · parcela ${line.installment.number}/${line.installment.total}` : ''}{line.competenceEstimated ? ' · competência estimada' : ''}</span></span>
            <strong>{line.amountCents > 0n ? '− ' : ''}{formatCentsBRL(line.amountCents < 0n ? -line.amountCents : line.amountCents)}</strong>
          </li>)}
          {view.projected.map(item => <li key={`${item.purchaseKey}-${item.number}`}>
            <span><strong>{item.description}</strong><span className="muted">Parcela {item.number}/{item.total} · prevista</span></span><strong>{formatCentsBRL(item.amountCents)}</strong>
          </li>)}
        </ul>
        {view.lines.length > PREVIEW_LINES && <a className="card-statement__more" href={`#transactions?period=${view.competence}&account=${card.card.id}`}>Ver os {view.lines.length} em Transações</a>}
      </div>
    </div>}
  </>;
}

function CardDetail({ view, shared, onConfigure, onLink }: { view: CardView; shared: Shared; onConfigure: () => void; onLink: (statement: StatementView) => void }) {
  const { notify } = useToast();
  const [selected, setSelected] = useState<string>();
  const [settling, setSettling] = useState(false);
  const active = view.statements.find(item => item.competence === (selected ?? view.initial)) ?? view.statements.at(-1);
  const narrow = useNarrow();
  const name = shared.accountName(view.card.id);
  const cycle = view.card.cycle;
  const limit = view.card.limitCents;
  const share = limit !== undefined ? limitShare(view.limit.usedCents, limit) : undefined;
  async function settle(statement: StatementView, settled: boolean) {
    setSettling(true);
    try { await shared.v3.setStatementSettled(view.card.id, statement.competence, settled); notify({ message: settled ? 'Fatura marcada como paga.' : 'Marcação desfeita.', tone: 'success' }); }
    catch { notify({ message: 'Não foi possível atualizar a fatura. Tente de novo.', tone: 'error' }); }
    finally { setSettling(false); }
  }
  return <Card className="card-panel" aria-labelledby={`card-${view.card.id}`}>
    <div className="card-panel__top">
      <InstitutionLogo accountId={view.card.id} accountName={name} institutions={shared.institutions} size="lg" />
      <div className="card-panel__heading"><h2 id={`card-${view.card.id}`}>{name}</h2>{cycle ? <p className="muted">Fecha dia {cycle.closingDay} · vence dia {cycle.dueDay}</p> : <Badge>Ciclo não informado</Badge>}</div>
      {narrow ? <Button className="card-panel__configure" variant={cycle ? 'secondary' : 'primary'} size="sm" aria-label={`Configurar ${name}`} onClick={onConfigure}><Icon icon={EditIcon} size="sm" /></Button>
        : <Button variant={cycle ? 'secondary' : 'primary'} onClick={onConfigure}>Configurar</Button>}
    </div>
    {!cycle && <p className="sync-status card-panel__pending"><Icon icon={StatusAlertIcon} size="sm" /><span>Sem o dia de fechamento e o de vencimento, as compras sem fatura do banco ficam numa fatura estimada. Configure para acertar as datas.</span></p>}
    <div className="card-panel__limit">
      <p className="card-panel__row"><span className="muted">Limite usado</span><strong>{share !== undefined && limit !== undefined ? `${formatCentsBRL(view.limit.usedCents)} de ${formatCentsBRL(limit)} · ${shareLabel(share)}` : 'Limite não informado'}</strong></p>
      {share !== undefined && <progress className={`budget-progress ${share > 10000 ? 'budget-progress--exceeded' : ''}`} max={10000} value={Math.min(share, 10000)} aria-label={`Limite usado: ${shareLabel(share)}`} />}
      <p className="muted card-panel__note">{view.limit.source === 'bank' ? `Segundo o banco: disponível ${formatCentsBRL(view.limit.freeCents ?? 0n)}`
        : `Estimativa: faturas em aberto ${formatCentsBRL(view.openCents)} + parcelas futuras ${formatCentsBRL(view.limit.usedCents - view.openCents)}${view.limit.freeCents !== undefined ? ` · disponível ${formatCentsBRL(view.limit.freeCents)}` : ''}`}</p>
    </div>
    {!active && <EmptyState title="Nenhuma fatura ainda" description="As faturas aparecem quando as primeiras compras deste cartão chegarem do banco." />}
    {active && <Tabs label={`Faturas do ${name}`} className="card-tabs" panelClassName="card-statement" selectedId={active.competence} onSelect={setSelected}
      items={view.statements.map(item => { const status = timingLabel(item); return { id: item.competence, className: `card-tab--${item.statement ? status.tone : 'projected'}`,
        label: <><strong>{formatCompetence(item.competence)}</strong><span>{item.statement ? (item.statement.status === 'paid' ? 'Paga' : item.statement.status === 'partial' ? 'Parcial' : 'Em aberto') : 'Prevista'} · <span className="card-tab__value">{formatCentsBRL(tabValue(item))}</span></span></> }; })}>
      <StatementPanel view={active} card={view} settling={settling} onLink={() => onLink(active)} onSettle={settled => void settle(active, settled)} />
    </Tabs>}
  </Card>;
}

function CardTile({ view, shared }: { view: CardView; shared: Shared }) {
  const name = shared.accountName(view.card.id);
  const current = view.statements.find(item => item.competence === view.current) ?? view.statements.find(item => item.competence === view.initial);
  const next = view.statements.find(item => item.competence > view.current);
  const status = current ? timingLabel(current) : undefined;
  const limit = view.card.limitCents;
  const share = limit !== undefined ? limitShare(view.limit.usedCents, limit) : undefined;
  const missing = view.statements.reduce((count, item) => count + item.missing.length, 0);
  return <a className="card-tile" href={`#cards?card=${view.card.id}`}>
    <div className="card-tile__head"><InstitutionLogo accountId={view.card.id} accountName={name} institutions={shared.institutions} size="md" />
      <div><strong>{name}</strong><span className="muted">{view.card.cycle ? `Fecha dia ${view.card.cycle.closingDay} · vence dia ${view.card.cycle.dueDay}` : 'Ciclo não informado'}</span></div></div>
    <div className="card-tile__bill"><span className="muted">{current ? `Fatura de ${formatCompetence(current.competence)}` : 'Fatura'}</span>
      <div><strong className="card-tile__amount">{formatCentsBRL(current ? tabValue(current) : 0n)}</strong>{status && <span className={`card-status card-status--${status.tone}`}>{status.label}</span>}</div></div>
    {share !== undefined && limit !== undefined ? <div className="card-tile__limit">
      <div className="card-tile__limit-row"><span className="muted">Limite usado <strong>{shareLabel(share)}</strong></span>{view.limit.freeCents !== undefined && <span className="muted">Livre <strong>{formatCentsBRL(view.limit.freeCents)}</strong></span>}</div>
      <progress className={`budget-progress ${share >= 9000 ? 'budget-progress--exceeded' : share >= 7500 ? 'budget-progress--warning' : ''}`} max={10000} value={Math.min(share, 10000)} aria-hidden="true" />
      <span className="muted card-tile__limit-total">{formatCentsBRL(view.limit.usedCents)} de {formatCentsBRL(limit)}</span>
    </div> : <p className="muted card-tile__limit-total">Limite não informado</p>}
    {missing > 0 && <p className="card-tile__warning"><Icon icon={StatusAlertIcon} size="sm" />{plural(missing, 'parcela não recebida', 'parcelas não recebidas')}</p>}
    <div className="card-tile__foot"><span className="muted">{next ? <>Próxima fatura (prevista) <strong>{formatCentsBRL(tabValue(next))}</strong></> : 'Sem próxima fatura prevista'}</span>
      <span className="card-tile__more">Detalhes<Icon icon={ChevronDownIcon} size="sm" /></span></div>
  </a>;
}

/** CON-03: dia de fechamento e de vencimento, e limite (opcional). */
function CycleDialog({ view, name, v3, onClose }: { view: CardView; name: string; v3: V3LedgerState; onClose: () => void }) {
  const { notify } = useToast();
  const [closing, setClosing] = useState(view.card.cycle ? String(view.card.cycle.closingDay) : '');
  const [due, setDue] = useState(view.card.cycle ? String(view.card.cycle.dueDay) : '');
  const [limit, setLimit] = useState(view.card.limitCents !== undefined ? plain(view.card.limitCents) : '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const day = (value: string) => /^\d{1,2}$/.test(value.trim()) && Number(value) >= 1 && Number(value) <= 31 ? Number(value) : undefined;
  async function save() {
    const closingDay = day(closing); const dueDay = day(due);
    if (!closingDay || !dueDay) { setError('Informe os dias entre 1 e 31.'); return; }
    const cents = limit.trim() ? parseBrlCents(limit) : undefined;
    if (limit.trim() && (!cents || cents <= 0n)) { setError('Informe um limite maior que zero ou deixe em branco.'); return; }
    setSaving(true); setError('');
    try { await v3.setCardCycle(view.card.id, closingDay, dueDay, cents ?? undefined); notify({ message: 'Cartão configurado.', tone: 'success' }); onClose(); }
    catch { setError('Não foi possível salvar. Tente novamente.'); }
    finally { setSaving(false); }
  }
  return <Dialog open onClose={onClose} title={`Configurar ${name}`} description="As datas da fatura saem destes dias quando o banco não informa o vencimento."
    footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={saving} onClick={() => void save()}>Salvar</Button></>}>
    <div className="transaction-form">
      <Input label="Dia do fechamento" inputMode="numeric" value={closing} required onChange={event => setClosing(event.target.value)} hint="Compras depois deste dia vão para a fatura seguinte." />
      <Input label="Dia do vencimento" inputMode="numeric" value={due} required onChange={event => setDue(event.target.value)} />
      <Input label="Limite" startText="R$" inputMode="decimal" value={limit} onChange={event => setLimit(event.target.value)} hint="Opcional. Quando o banco informa o disponível, ele vale." />
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </div>
  </Dialog>;
}

/** FAT-01: escolher o débito de conta que pagou esta fatura. */
function PaymentDialog({ view, statement, shared, onClose }: { view: CardView; statement: StatementView; shared: Shared; onClose: () => void }) {
  const { notify } = useToast();
  const snapshot = shared.v3.snapshot!;
  const candidates = useMemo(() => paymentCandidates(snapshot, statement), [snapshot, statement]);
  const open = statement.statement?.openCents ?? 0n;
  // Só vem escolhido quando o valor bate com o pendente; senão, a escolha é sua.
  const [factId, setFactId] = useState(candidates.find(entry => -entry.amountCents === open)?.factId ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  async function save() {
    if (!factId) { setError('Escolha o pagamento.'); return; }
    setSaving(true); setError('');
    try { await shared.v3.decide([linkPaymentDecision(factId, view.card.id, statement.competence as Competence)]); notify({ message: 'Pagamento vinculado à fatura.', tone: 'success' }); onClose(); }
    catch { setError('Não foi possível vincular. Tente novamente.'); }
    finally { setSaving(false); }
  }
  return <Dialog open onClose={onClose} title="Vincular pagamento" description={`Fatura de ${formatCompetence(statement.competence)} · pendente ${formatCentsBRL(open)}`}
    footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={saving} disabled={!candidates.length} onClick={() => void save()}>Vincular</Button></>}>
    <div className="transaction-form">
      {candidates.length ? <VisualSelect label="Pagamento" value={factId} required onChange={setFactId}
        options={candidates.map(entry => { const cents = -entry.amountCents; return { value: entry.factId, label: entry.description, aside: formatCentsBRL(cents),
          visual: <InstitutionLogo accountId={entry.accountId} accountName={shared.accountName(entry.accountId)} institutions={shared.institutions} size="sm" />,
          description: `${formatLocalDate(entry.date)} · ${shared.accountName(entry.accountId)}`, ...(cents === open ? { badge: { label: 'Mesmo valor', tone: 'success' as const } } : {}) }; })} />
        : <p className="muted">Nenhuma saída de conta perto do vencimento desta fatura. Se ela foi paga por uma conta fora do app, use <strong>Marcar como paga</strong> depois do vencimento.</p>}
      <p className="muted">O pagamento deixa de contar como gasto: a despesa são as compras da fatura.</p>
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </div>
  </Dialog>;
}

/** Cartões v3 (V3-017): faturas do livro v3, previstas e não recebidas, competência estimada, ciclo e vínculo de pagamento. */
export function CardsV3Page(props: PageProps) {
  const { ledger, v3, headerAction } = props;
  const [params] = useHashParams();
  const [configuring, setConfiguring] = useState<CardView | null>(null);
  const [linking, setLinking] = useState<{ view: CardView; statement: StatementView } | null>(null);
  const [openKpi, setOpenKpi] = useState<'open' | 'free' | null>(null);
  const today = todayInSaoPaulo(new Date());
  const snapshot = v3?.snapshot ?? null;
  const model = useMemo(() => snapshot ? cardsModel(snapshot, today) : null, [snapshot, today]);
  if (!ledger || !v3) return <CardsPage {...props} />;

  const accounts: readonly FinancialAccount[] = ledger.data?.accounts ?? [];
  const accountName = (id: string) => accounts.find(account => account.id === id)?.name ?? snapshot?.accounts.find(account => account.id === id)?.name ?? 'Conta';
  const shared: Shared = { v3, accountName, ...(ledger.data?.institutions ? { institutions: ledger.data.institutions } : {}) };
  const detail = model?.cards.find(view => view.card.id === params.get('card'));
  const withLimit = model?.cards.filter(view => view.card.limitCents !== undefined) ?? [];
  const limitTotal = withLimit.reduce((sum, view) => sum + view.card.limitCents!, 0n);
  const openCards = model?.cards.filter(view => view.openCents > 0n).length ?? 0;

  // GER-07: o que compõe “Faturas em aberto” (pendente de cada fatura até a atual) e “Limite livre” (por cartão).
  const logo = (id: string) => <InstitutionLogo accountId={id} accountName={accountName(id)} {...(shared.institutions ? { institutions: shared.institutions } : {})} size="sm" />;
  const pending = (model?.cards ?? []).flatMap(view => view.statements.filter(item => item.statement && item.statement.openCents > 0n && item.competence <= view.current)
    .map(item => ({ view, item })));
  const composition: KpiComposition | null = !model || !openKpi ? null
    : openKpi === 'open' ? { title: 'Faturas em aberto', description: 'O que ainda falta pagar, fatura por fatura.', totalLabel: 'Total em aberto', total: formatCentsBRL(model.openCents),
      rule: 'Pendente de cada fatura até a atual: compras − estornos − pagamentos ligados. Faturas futuras, só com parcelas, ficam de fora. Pagou e ainda aparece? O débito da conta ainda não chegou ou não foi ligado: abra o cartão e vincule o pagamento.',
      groups: [{ title: 'Por fatura', total: formatCentsBRL(model.openCents), empty: 'Nenhuma fatura com valor em aberto.', items: pending.map(({ view, item }) => ({
        key: `${view.card.id}:${item.competence}`, name: `${accountName(view.card.id)} · ${formatCompetence(item.competence)}`,
        detail: `${timingLabel(item).label} · compras ${formatCentsBRL(item.statement!.purchasesCents - item.statement!.refundsCents)}, pago ${formatCentsBRL(item.statement!.paymentsCents)}`,
        value: formatCentsBRL(item.statement!.openCents), visual: logo(view.card.id), href: `#cards?card=${encodeURIComponent(view.card.id)}` })) }] }
    : { title: 'Limite livre', description: 'Quanto ainda dá para usar em cada cartão.', totalLabel: 'Livre somado', total: formatCentsBRL(model.freeCents ?? 0n),
      rule: 'Usa o disponível que o banco informa. Sem esse dado, estima: limite − faturas em aberto − parcelas futuras. Cartões sem limite informado ficam de fora.',
      groups: [{ title: 'Por cartão', total: formatCentsBRL(model.freeCents ?? 0n), empty: 'Nenhum cartão com limite informado.', items: withLimit.map(view => ({
        key: view.card.id, name: accountName(view.card.id),
        detail: `${view.limit.source === 'bank' ? 'Segundo o banco' : 'Estimativa'} · limite ${formatCentsBRL(view.card.limitCents!)}`,
        value: formatCentsBRL(view.limit.freeCents ?? 0n), visual: logo(view.card.id), href: `#cards?card=${encodeURIComponent(view.card.id)}` })) }] };

  return <div className="template-page">
    <div className="template-heading"><div><p className="eyebrow">CRÉDITO</p><h1>Cartões</h1>
      <p className="muted">{detail ? 'Faturas, limite e lançamentos de um cartão.' : 'Todos os cartões num relance. Toque em um para ver a fatura em detalhe.'}</p></div>
      <div className="template-heading__actions">{headerAction}</div></div>
    <DataState status={v3.status === 'idle' ? 'loading' : v3.status} kind="table" rows={3} columns={4} errorDescription={v3.error} onRetry={() => void v3.reload()}>
      {model && (detail ? <>
        <a className="card-back" href="#cards"><Icon icon={ChevronDownIcon} size="sm" />Todos os cartões</a>
        <CardDetail view={detail} shared={shared} onConfigure={() => setConfiguring(detail)} onLink={statement => setLinking({ view: detail, statement })} />
      </> : model.cards.length ? <>
        <div className="template-metrics card-metrics">
          <MetricCard label="Faturas em aberto" value={formatCentsBRL(model.openCents)} supportingText={`${openCards} de ${model.cards.length} ${model.cards.length === 1 ? 'cartão' : 'cartões'}`}
            info="O que ainda falta pagar nas faturas até a atual. Faturas futuras, só com parcelas, contam no limite, não aqui." action={{ label: 'O que compõe', onClick: () => setOpenKpi('open') }} />
          <MetricCard label="Próximo vencimento" value={model.nextDue ? `${formatLocalDate(model.nextDue.dueDate).slice(0, 5)} · ${formatCentsBRL(model.nextDue.cents)}` : 'Nenhum'}
            supportingText={model.nextDue ? accountName(model.nextDue.cardAccountId) : 'Nenhuma fatura pendente'} />
          <MetricCard label="Limite livre" value={formatCentsBRL(model.freeCents ?? 0n)} supportingText={withLimit.length ? `de ${formatCentsBRL(limitTotal)} somados` : 'Limites não informados'}
            info="Usa o disponível informado pelo banco; sem esse dado, estima com faturas em aberto e parcelas futuras." {...(withLimit.length ? { action: { label: 'Por cartão', onClick: () => setOpenKpi('free') } } : {})} />
        </div>
        <div className="card-grid">{model.cards.map(view => <CardTile key={view.card.id} view={view} shared={shared} />)}</div>
      </> : <Card><EmptyState title="Seus cartões aparecem aqui" description="Conecte o banco do cartão: faturas, compras e parcelas chegam na sincronização."
        action={<a className="ui-button ui-button--primary ui-button--md" href="#connections">Conectar banco</a>} /></Card>)}
    </DataState>
    <KpiCompositionDialog composition={composition} onClose={() => setOpenKpi(null)} />
    {configuring && <CycleDialog view={configuring} name={accountName(configuring.card.id)} v3={v3} onClose={() => setConfiguring(null)} />}
    {linking && <PaymentDialog view={linking.view} statement={linking.statement} shared={shared} onClose={() => setLinking(null)} />}
  </div>;
}
