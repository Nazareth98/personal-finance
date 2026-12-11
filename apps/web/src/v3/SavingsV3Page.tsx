import { useMemo, useState } from 'react';
import {
  Button, Card, DataState, DateField, Dialog, EmptyState, FormMessage, Icon, Input, Select, StatusAlertIcon, StatusOkIcon, StatusPendingIcon, VisualSelect, useToast,
  type LucideIcon
} from '@personal-finance/ui';
import { abs, competenceOfDate, monthsBetween, projectBox, type Entry, type SavingsBox } from '@personal-finance/domain/v3';
import { manualPlan, savingsModel, todayInSaoPaulo, type BoxCard } from '@personal-finance/application';
import type { FinancialAccount } from '@personal-finance/domain';
import { OptionTile, accountOption } from '../components/visual-options';
import { InstitutionLogo } from '../components/InstitutionLogo';
import { PageAction } from '../components/PageAction';
import { CategoryPiggyBankIcon } from '@personal-finance/ui';
import { formatCentsBRL, formatCentsPlain, formatCompetence, formatLocalDate } from '../lib/demo-transactions';
import { parseBrlCents } from '../lib/transaction-validation';
import { SavingsPage } from '../pages/SavingsPage';
import type { PageProps } from '../pages/PageProps';
import type { V3LedgerState } from './useV3Ledger';

const plain = (cents: bigint) => formatCentsPlain(cents).replace('R$ ', '');
const groups: { key: 'reaches' | 'short' | 'noDate' | 'done'; title: string; icon: LucideIcon; tone: string }[] = [
  { key: 'short', title: 'Faltariam', icon: StatusAlertIcon, tone: 'approaching' },
  { key: 'reaches', title: 'Chega na data', icon: StatusOkIcon, tone: 'success' },
  { key: 'noDate', title: 'Sem data', icon: StatusPendingIcon, tone: 'muted' },
  { key: 'done', title: 'Concluídas', icon: StatusOkIcon, tone: 'success' }
];

/** Caixinhas v3 (V3-015, CAI-01…04): por situação, com o aporte que você define e a projeção na data-alvo. */
export function SavingsV3Page(props: PageProps) {
  const { ledger, v3, headerAction } = props;
  const [editing, setEditing] = useState<SavingsBox | 'new' | null>(null);
  const [movements, setMovements] = useState<BoxCard | null>(null);
  const today = todayInSaoPaulo(new Date());
  const snapshot = v3?.snapshot ?? null;
  const model = useMemo(() => snapshot && v3 ? savingsModel(snapshot, v3.savingsBoxes, today) : null, [snapshot, v3?.savingsBoxes, today]);
  if (!ledger || !v3) return <SavingsPage {...props} />;
  const count = model ? model.reaches.length + model.short.length + model.noDate.length + model.done.length : 0;
  const net = model ? model.monthIn - model.monthOut : 0n;

  const card = (item: BoxCard, tone: string) => {
    const { box, projection } = item;
    const percent = box.targetCents ? Number(projection.balanceCents * 100n / box.targetCents) : undefined;
    const line = !box.targetCents || !box.targetDate ? 'Defina meta e data para saber quanto guardar por mês.'
      : projection.reaches ? `Com ${formatCentsBRL(box.monthlyContributionCents!)}/mês chega a ${formatCentsBRL(projection.projectedCents!)} em ${formatCompetence(competenceOfDate(box.targetDate))}`
        : box.monthlyContributionCents === undefined ? `Precisaria de ${formatCentsBRL(projection.neededMonthlyCents ?? 0n)}/mês · defina o aporte`
          : projection.balanceCents >= box.targetCents ? 'Meta alcançada'
            : `Faltariam ${formatCentsBRL(projection.shortfallCents ?? 0n)} · precisaria de ${formatCentsBRL(projection.neededMonthlyCents ?? 0n)}/mês`;
    return <Card key={box.id} className="budget-card goal-card">
      <div className="budget-card__top"><OptionTile icon={CategoryPiggyBankIcon} />
        <div className="budget-card__title"><h3>{box.name}</h3><span className="muted">{box.targetDate ? `Data-alvo ${formatCompetence(competenceOfDate(box.targetDate))}` : 'Sem data'}</span></div></div>
      <div className="budget-card__usage"><strong className="budget-card__value">{formatCentsBRL(projection.balanceCents)}</strong>
        <span>{box.targetCents ? `de ${formatCentsBRL(box.targetCents)} · ${percent}%` : 'sem meta'}</span></div>
      {percent !== undefined && <progress className="budget-progress" max={100} value={Math.min(percent, 100)} aria-label={`Quanto de ${box.name} já foi guardado`} />}
      <span className="muted goal-card__note">Aporte: {box.monthlyContributionCents !== undefined ? `${formatCentsBRL(box.monthlyContributionCents)}/mês` : 'não definido'}</span>
      <p className={`budget-card__pace status-tone--${tone}`}>{line}</p>
      <div className="goal-card__actions goal-card__actions--links"><Button size="sm" variant="secondary" onClick={() => setEditing(box)}>Editar</Button>
        <Button size="sm" variant="ghost" onClick={() => setMovements(item)}>Movimentos · {item.movements.length}</Button></div>
    </Card>;
  };

  return <div className="template-page savings-v3">
    <div className="template-heading"><div><p className="eyebrow">RESERVAS</p><h1>Caixinhas</h1><p className="muted">Quanto você guarda, para quê e se chega na data.</p></div>
      <div className="template-heading__actions"><PageAction label="Nova caixinha" shortLabel="Nova" onClick={() => setEditing('new')} />{headerAction}</div></div>
    <DataState status={v3.status === 'idle' ? 'loading' : v3.status} kind="table" rows={3} columns={3} errorDescription={v3.error} onRetry={() => void v3.reload()}>
      {model && <>
        <section className="summary-strip budgets-v3__fixed-summary" aria-label="Resumo das caixinhas">
          <div><span className="muted">Saldo nas caixinhas</span><strong>{formatCentsBRL(model.balanceCents)}</strong><span className="muted">{count} {count === 1 ? 'caixinha' : 'caixinhas'}</span></div>
          <div><span className="muted">Aportes por mês</span><strong>{formatCentsBRL(model.monthlyCents)}</strong><span className="muted">O que você definiu · entra no plano</span></div>
          <div><span className="muted">Movimentos no mês</span><strong className={net > 0n ? 'finance-income' : net < 0n ? 'finance-expense' : undefined}>{net > 0n ? '+ ' : net < 0n ? '– ' : ''}{formatCentsBRL(net < 0n ? -net : net)}</strong>
            <span className="muted">{model.monthCount.in} {model.monthCount.in === 1 ? 'aporte' : 'aportes'} · {model.monthCount.out} {model.monthCount.out === 1 ? 'resgate' : 'resgates'}</span></div>
        </section>
        {count === 0 && <Card><EmptyState title="Nenhuma caixinha ainda" description="Crie uma caixinha para guardar dinheiro para algo e acompanhar se chega na data."
          action={<Button onClick={() => setEditing('new')}>Nova caixinha</Button>} /></Card>}
        {groups.map(group => model[group.key].length > 0 && <section key={group.key} className="status-group" aria-labelledby={`boxes-${group.key}`}>
          <h2 id={`boxes-${group.key}`} className={`status-group__title status-tone--${group.tone}`}><Icon icon={group.icon} size="sm" />{group.title}<span className="muted"> · {model[group.key].length}</span></h2>
          <div className="goal-grid">{model[group.key].map(item => card(item, group.tone))}</div>
        </section>)}
      </>}
    </DataState>
    {snapshot && editing && <BoxDialog box={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} v3={v3} today={today}
      movements={editing === 'new' || !model ? [] : [...model.reaches, ...model.short, ...model.noDate, ...model.done].find(card => card.box.id === editing.id)?.movements ?? []} />}
    {movements && <MovementsDrawer item={model ? [...model.reaches, ...model.short, ...model.noDate, ...model.done].find(card => card.box.id === movements.box.id) ?? movements : movements}
      onClose={() => setMovements(null)} v3={v3} accounts={ledger.data?.accounts ?? []} today={today} />}
  </div>;
}

/** Caixinha (CAI-03): meta, data-alvo, aporte mensal com projeção ao vivo e atalho para o necessário. */
function BoxDialog({ box, onClose, v3, today, movements }: { box?: SavingsBox; onClose: () => void; v3: V3LedgerState; today: string; movements: readonly Entry[] }) {
  const { notify } = useToast();
  const [name, setName] = useState(box?.name ?? '');
  const [target, setTarget] = useState(box?.targetCents !== undefined ? plain(box.targetCents) : '');
  const [date, setDate] = useState(box?.targetDate ?? '');
  const [monthly, setMonthly] = useState(box?.monthlyContributionCents !== undefined ? plain(box.monthlyContributionCents) : '');
  const [opening, setOpening] = useState(box ? plain(box.openingBalanceCents) : '0,00');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const draft: SavingsBox = { id: box?.id ?? 'nova', name, openingBalanceCents: parseBrlCents(opening) ?? 0n,
    ...(parseBrlCents(target) ? { targetCents: parseBrlCents(target)! } : {}), ...(date ? { targetDate: date } : {}),
    ...(monthly && parseBrlCents(monthly) !== null ? { monthlyContributionCents: parseBrlCents(monthly)! } : {}) };
  const projection = projectBox(draft, movements, today);
  const months = draft.targetDate ? Math.max(0, monthsBetween(competenceOfDate(today), competenceOfDate(draft.targetDate)) + 1) : 0;

  async function save(archive = false) {
    if (!archive && name.trim().length < 2) { setError('Dê um nome à caixinha.'); return; }
    setSaving(true); setError('');
    try {
      if (archive && box) await v3.archiveSavingsBox(box.id);
      else await v3.saveSavingsBox({ ...(box ? { id: box.id } : {}), name: name.trim(), openingBalanceCents: draft.openingBalanceCents,
        ...(draft.targetCents !== undefined ? { targetCents: draft.targetCents } : {}), ...(draft.targetDate ? { targetDate: draft.targetDate } : {}),
        ...(draft.monthlyContributionCents !== undefined ? { monthlyContributionCents: draft.monthlyContributionCents } : {}) });
      notify({ message: archive ? 'Caixinha arquivada. O histórico continua.' : 'Caixinha salva.', tone: 'success' });
      onClose();
    } catch { setError('Não foi possível salvar. Tente novamente.'); }
    finally { setSaving(false); }
  }

  return <Dialog open onClose={onClose} title={box ? 'Editar caixinha' : 'Nova caixinha'}
    footer={<>{box && <Button variant="ghost" loading={saving} onClick={() => void save(true)}>Arquivar</Button>}
      <Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={saving} onClick={() => void save()}>Salvar</Button></>}>
    <div className="transaction-form">
      <Input label="Nome" value={name} maxLength={80} required onChange={event => setName(event.target.value)} />
      <div className="new-entry__split-fields">
        <Input label="Meta" startText="R$" inputMode="decimal" value={target} onChange={event => setTarget(event.target.value)} />
        <DateField label="Data-alvo" value={date} min={today} clearable onChange={setDate} />
      </div>
      <Input label="Aporte mensal" startText="R$" inputMode="decimal" value={monthly} onChange={event => setMonthly(event.target.value)}
        hint="Quanto você pretende guardar por mês. Entra no plano do mês em Orçamentos." />
      {draft.targetCents !== undefined && draft.targetDate && <section className={`box-projection${projection.reaches ? ' box-projection--ok' : ''}`} aria-label="Projeção">
        <strong>{projection.reaches ? `Com ${formatCentsBRL(draft.monthlyContributionCents!)} por mês, chega na data`
          : draft.monthlyContributionCents !== undefined ? `Com ${formatCentsBRL(draft.monthlyContributionCents)} por mês, faltariam ${formatCentsBRL(projection.shortfallCents ?? 0n)}`
            : `Para chegar: ${formatCentsBRL(projection.neededMonthlyCents ?? 0n)} por mês`}</strong>
        <div><span>Saldo hoje</span><span className="tabular">{formatCentsBRL(projection.balanceCents)}</span></div>
        {draft.monthlyContributionCents !== undefined && <div><span>+ {months} {months === 1 ? 'mês' : 'meses'} × {formatCentsBRL(draft.monthlyContributionCents)}</span>
          <span className="tabular">{formatCentsBRL(draft.monthlyContributionCents * BigInt(months))}</span></div>}
        {projection.projectedCents !== undefined && <div className="box-projection__total"><span>Em {formatCompetence(competenceOfDate(draft.targetDate))}</span><span className="tabular">{formatCentsBRL(projection.projectedCents)}</span></div>}
        {!projection.reaches && projection.neededMonthlyCents !== undefined && projection.neededMonthlyCents > 0n && <Button size="sm" variant="secondary"
          onClick={() => setMonthly(plain(projection.neededMonthlyCents!))}>Usar {formatCentsBRL(projection.neededMonthlyCents)}</Button>}
      </section>}
      <Input label="Saldo inicial" startText="R$" inputMode="decimal" value={opening} onChange={event => setOpening(event.target.value)}
        hint="O que já havia antes dos aportes registrados no app." />
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </div>
  </Dialog>;
}

/** Movimentos da caixinha (CAI-01/02): lista, aporte e resgate manuais já ligados. */
function MovementsDrawer({ item, onClose, v3, accounts, today }: { item: BoxCard; onClose: () => void; v3: V3LedgerState; accounts: readonly FinancialAccount[]; today: string }) {
  const { notify } = useToast();
  const [form, setForm] = useState(false);
  const [kind, setKind] = useState<'savings_contribution' | 'savings_withdrawal'>('savings_contribution');
  const [accountId, setAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const accountName = (id: string) => accounts.find(account => account.id === id)?.name ?? 'Conta';
  const checking = accounts.filter(account => account.type !== 'credit_card');

  async function save() {
    const cents = parseBrlCents(amount);
    if (!accountId || !cents || cents <= 0n) { setError('Escolha a conta e um valor maior que zero.'); return; }
    if (kind === 'savings_withdrawal' && cents > item.projection.balanceCents) { setError('O resgate deixaria a caixinha com saldo negativo.'); return; }
    setSaving(true); setError('');
    try {
      await v3.createEntries(manualPlan({ kind, accountId, date, amountCents: cents, description: `${kind === 'savings_contribution' ? 'Aporte' : 'Resgate'}: ${item.box.name}`, savingsBoxId: item.box.id }, () => crypto.randomUUID()));
      notify({ message: kind === 'savings_contribution' ? 'Aporte registrado.' : 'Resgate registrado.', tone: 'success' });
      setForm(false); setAmount('');
    } catch { setError('Não foi possível salvar. Tente novamente.'); }
    finally { setSaving(false); }
  }

  return <Dialog open onClose={onClose} className="drawer" title={`Movimentos de ${item.box.name}`}
    description={`Saldo ${formatCentsBRL(item.projection.balanceCents)} · saldo inicial ${formatCentsBRL(item.box.openingBalanceCents)}`}>
    <div className="drawer__body">
      {!form ? <Button variant="secondary" size="sm" onClick={() => setForm(true)}>Registrar aporte ou resgate</Button>
        : <div className="transaction-form box-movement-form">
          <Select label="Tipo" value={kind} onChange={event => setKind(event.target.value as typeof kind)} options={[{ value: 'savings_contribution', label: 'Aporte (saiu da conta)' }, { value: 'savings_withdrawal', label: 'Resgate (voltou para a conta)' }]} />
          <VisualSelect label="Conta" value={accountId} required options={checking.map(account => accountOption(account))} onChange={setAccountId} />
          <Input label="Valor" startText="R$" inputMode="decimal" value={amount} required onChange={event => setAmount(event.target.value)} />
          <DateField label="Data" value={date} max={today} required onChange={setDate} />
          {error && <FormMessage tone="error">{error}</FormMessage>}
          <div className="goal-card__actions"><Button variant="secondary" onClick={() => setForm(false)}>Cancelar</Button><Button loading={saving} onClick={() => void save()}>Salvar</Button></div>
        </div>}
      {item.movements.length === 0 ? <p className="muted">Nenhum aporte ou resgate ainda. Na Revisão, ligue aplicações e resgates do banco a esta caixinha.</p>
        : <ul className="savings-movements" aria-label={`Movimentos de ${item.box.name}`}>{item.movements.map(entry => <li key={entry.id}>
          <span className="savings-movements__date">{formatLocalDate(entry.date)}</span>
          <span className="savings-movements__main"><strong>{entry.nature === 'savings_contribution' ? 'Aporte' : 'Resgate'}</strong><span className="muted savings-movements__account"><InstitutionLogo accountId={entry.accountId} accountName={accountName(entry.accountId)} size="sm" />{accountName(entry.accountId)} · {entry.source === 'manual' ? 'Manual' : 'Importado'} · {entry.description}</span></span>
          <strong className="savings-movements__value">{entry.nature === 'savings_contribution' ? '+' : '−'} {formatCentsBRL(abs(entry.amountCents))}</strong>
        </li>)}</ul>}
    </div>
  </Dialog>;
}
