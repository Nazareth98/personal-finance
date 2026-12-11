import { useState, type CSSProperties } from 'react';
import { Button, Checkbox, Dialog, FormMessage, Input, RadioGroup, VisualSelect, useToast } from '@personal-finance/ui';
import type { Category } from '@personal-finance/domain';
import type { ExpectedValue } from '@personal-finance/domain/v3';
import { categoryAverage, type FixedRow, type LedgerSnapshot } from '@personal-finance/application';
import { CategoryIdentityIcon } from '../components/CategoryIdentity';
import { categoryOption } from '../components/visual-options';
import { formatCentsBRL, formatCentsPlain, formatCompetence } from '../lib/demo-transactions';
import { parseBrlCents } from '../lib/transaction-validation';
import type { V3LedgerState } from './useV3Ledger';

const plain = (cents: bigint) => formatCentsPlain(cents).replace('R$ ', '');
const shortMonth = (competence: string) => formatCompetence(competence).split('/')[0];

/** De onde vem o valor previsto do fixo (FIX-04). */
export function basisLabel(expected: ExpectedValue): string {
  if (expected.basis === 'manual') return 'valor que você definiu';
  if (expected.basis === 'median') return `mediana de ${[...expected.months].sort().map(shortMonth).join(', ')}`;
  if (expected.basis === 'last') return `último mês com valor (${expected.months.map(shortMonth).join('')})`;
  if (expected.basis === 'actual') return 'o que caiu no mês';
  return 'sem valor ainda';
}

type GoalProps = { categoryId?: string; onClose: () => void; v3: V3LedgerState; snapshot: LedgerSnapshot; categories: readonly Category[]; today: string; committedCents?: bigint };

/** Meta (MET-01, MET-05): teto mensal por categoria, com a média recente e o já comprometido como referência. */
export function GoalDialog({ categoryId: initial, onClose, v3, snapshot, categories, today, committedCents }: GoalProps) {
  const { notify } = useToast();
  const current = initial ? v3.budgets.find(budget => budget.categoryId === initial) : undefined;
  const [categoryId, setCategoryId] = useState(initial ?? '');
  const [value, setValue] = useState(current ? plain(current.monthlyLimitCents) : '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const average = categoryId ? categoryAverage(snapshot, categoryId, today) : 0n;
  const options = categories.filter(category => category.applicability === 'expense' && !category.archivedAt
    && (category.id === initial || !v3.budgets.some(budget => budget.categoryId === category.id))).map(categoryOption);
  const name = categories.find(category => category.id === categoryId)?.name;

  async function save(remove = false) {
    const cents = parseBrlCents(value);
    if (!categoryId) { setError('Escolha a categoria.'); return; }
    if (!remove && (!cents || cents <= 0n)) { setError('Informe um teto maior que zero.'); return; }
    setSaving(true); setError('');
    try {
      await v3.saveBudget(categoryId, remove ? null : cents);
      notify({ message: remove ? 'Meta removida.' : 'Meta salva.', tone: 'success' });
      onClose();
    } catch { setError('Não foi possível salvar. Tente novamente.'); }
    finally { setSaving(false); }
  }

  return <Dialog open onClose={onClose} title={initial ? `Editar meta de ${name ?? 'categoria'}` : 'Definir meta'}
    description="Um teto em reais por mês. Não acumula de um mês para o outro."
    footer={<>{initial && <Button variant="ghost" loading={saving} onClick={() => void save(true)}>Remover meta</Button>}
      <Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={saving} onClick={() => void save()}>Salvar</Button></>}>
    <div className="transaction-form">
      {!initial && <VisualSelect label="Categoria" value={categoryId} options={options} searchable required onChange={setCategoryId} />}
      <Input label="Teto mensal" startText="R$" inputMode="decimal" value={value} required onChange={event => setValue(event.target.value)}
        hint={categoryId ? `Média dos 3 últimos meses: ${formatCentsBRL(average)}` : undefined} />
      {categoryId && average > 0n && <Button variant="ghost" size="sm" onClick={() => setValue(plain(average))}>Usar a média ({formatCentsBRL(average)})</Button>}
      {committedCents !== undefined && committedCents > 0n && <p className="muted">Já comprometido no mês com fixos e parcelas: <strong>{formatCentsBRL(committedCents)}</strong>.
        {(parseBrlCents(value) ?? 0n) < committedCents ? ' O teto fica abaixo disso.' : ''}</p>}
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </div>
  </Dialog>;
}

type FixedProps = { row: FixedRow; onClose: () => void; v3: V3LedgerState; category?: Category };

/** Fixo (FIX-04, FIX-09): últimos meses, previsto pela mediana ou valor fixo, encerrar. */
export function FixedDialog({ row, onClose, v3, category }: FixedProps) {
  const { notify } = useToast();
  const [mode, setMode] = useState<'median' | 'manual'>(row.item.expectedCents !== undefined ? 'manual' : 'median');
  const [value, setValue] = useState(row.item.expectedCents !== undefined ? plain(row.item.expectedCents) : '');
  const [ended, setEnded] = useState(Boolean(row.item.endedAt));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const top = row.history.reduce((max, item) => item.cents > max ? item.cents : max, 1n);
  const median = row.expected.basis === 'median' ? row.expected : undefined;

  async function save() {
    const cents = mode === 'manual' ? parseBrlCents(value) : undefined;
    if (mode === 'manual' && (!cents || cents <= 0n)) { setError('Informe o valor previsto.'); return; }
    setSaving(true); setError('');
    const { expectedCents: _old, endedAt: _end, ...rest } = row.item;
    try {
      await v3.saveFixedItem({ ...rest, ...(cents ? { expectedCents: cents } : {}), ...(ended ? { endedAt: row.item.endedAt ?? new Date().toISOString().slice(0, 10) } : {}) });
      notify({ message: ended && !row.item.endedAt ? 'Fixo encerrado. O histórico continua.' : 'Fixo salvo.', tone: 'success' });
      onClose();
    } catch { setError('Não foi possível salvar. Tente novamente.'); }
    finally { setSaving(false); }
  }

  return <Dialog open onClose={onClose} title={row.item.name} description={`Fixo de ${row.item.nature === 'income' ? 'receita' : 'despesa'}${category ? ` · ${category.name}` : ''}`}
    footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={saving} onClick={() => void save()}>Salvar</Button></>}>
    <div className="transaction-form">
      {category && <span className="category-inline"><CategoryIdentityIcon iconKey={category.iconKey} colorKey={category.colorKey} />{category.name}</span>}
      {row.history.length > 0 && <section className="fixed-history" aria-label="Valores dos últimos meses">
        <strong>Últimos meses</strong>
        <ol>{row.history.map(item => <li key={item.competence}>
          <span className="fixed-history__track" aria-hidden="true"><span className="fixed-history__bar" style={{ '--share': Math.max(0.08, Number(item.cents * 1000n / top) / 1000) } as CSSProperties} /></span>
          <span className="fixed-history__value tabular">{formatCentsBRL(item.cents)}</span><span className="fixed-history__month muted">{shortMonth(item.competence)}</span></li>)}</ol>
        {median && <p className="muted">Mediana dos 3 últimos meses completos ({[...median.months].sort().map(shortMonth).join(', ')}): <strong>{formatCentsBRL(median.cents!)}</strong>.</p>}
      </section>}
      <RadioGroup legend="Valor previsto" name="fixed-basis" value={mode} onChange={next => setMode(next as 'median' | 'manual')}
        options={[{ value: 'median', label: `Pela mediana${median?.cents !== undefined ? ` · ${formatCentsBRL(median.cents)}` : ''}` }, { value: 'manual', label: 'Valor fixo' }]}
        hint={mode === 'median' ? 'Acompanha a conta sozinho; um mês fora do normal não muda tudo.' : 'Use quando o valor é sempre o mesmo (aluguel, assinatura).'} />
      {mode === 'manual' && <Input label="Valor previsto" startText="R$" inputMode="decimal" value={value} required onChange={event => setValue(event.target.value)} />}
      <Checkbox label="Encerrar este fixo (sai das previsões; o histórico fica)" checked={ended} onChange={event => setEnded(event.target.checked)} />
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </div>
  </Dialog>;
}
