import { useEffect, useId, useState, type FormEvent } from 'react';
import {
  Button, CategoryTagIcon, CategoryTransferIcon, CategoryWalletIcon, Checkbox, DateField, Dialog, FormMessage, Input, Select, VisualSelect, useToast,
  type VisualSelectOption
} from '@personal-finance/ui';
import type { Category, FinancialAccount } from '@personal-finance/domain';
import { manualPlan, type ManualDraft } from '@personal-finance/application';
import { OptionTile, accountOption, categoryOption } from '../components/visual-options';
import { parseBrlCents } from '../lib/transaction-validation';
import { formatCentsPlain } from '../lib/demo-transactions';
import type { V3LedgerState } from './useV3Ledger';

type Kind = 'expense' | 'income' | 'own_transfer';
const OUTSIDE = 'outside';
const kindOptions: VisualSelectOption[] = [
  { value: 'expense', label: 'Despesa', description: 'Um gasto seu', visual: <OptionTile icon={CategoryTagIcon} /> },
  { value: 'income', label: 'Receita', description: 'Dinheiro novo que entrou para você', visual: <OptionTile icon={CategoryWalletIcon} /> },
  { value: 'own_transfer', label: 'Transferência entre suas contas', description: 'Não é gasto nem receita', visual: <OptionTile icon={CategoryTransferIcon} /> }
];

function today() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
const newId = () => crypto.randomUUID();

type Props = { open: boolean; onClose: () => void; v3: V3LedgerState; accounts: readonly FinancialAccount[]; categories: readonly Category[] };

/** Nova movimentação (V3-014, LIV-08): despesa (parcelada no cartão, com rateio), receita ou transferência com o outro lado. */
export function NewEntryDialog({ open, onClose, v3, accounts, categories }: Props) {
  const formId = useId();
  const { notify } = useToast();
  const [kind, setKind] = useState<Kind>('expense');
  const [accountId, setAccountId] = useState('');
  const [targetId, setTargetId] = useState('');
  const [date, setDate] = useState(today);
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [installments, setInstallments] = useState('1');
  const [categoryId, setCategoryId] = useState('');
  const [splitting, setSplitting] = useState(false);
  const [splitCents, setSplitCents] = useState('');
  const [splitPercent, setSplitPercent] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setKind('expense'); setAccountId(''); setTargetId(''); setDate(today()); setDescription(''); setAmount(''); setInstallments('1');
    setCategoryId(''); setSplitting(false); setSplitCents(''); setSplitPercent(''); setError('');
  }, [open]);

  const active = accounts.filter(account => account.type !== 'investment');
  const account = active.find(item => item.id === accountId);
  const card = account?.type === 'credit_card';
  const cents = parseBrlCents(amount);
  const parts = card && kind === 'expense' ? Number(installments) : 1;
  const split = splitCents ? parseBrlCents(splitCents) : undefined;
  const percent = splitPercent ? Number(splitPercent.replace(',', '.')) : undefined;
  const receivable = !splitting || !cents ? undefined : split ?? (percent ? cents * BigInt(Math.round(percent * 100)) / 10000n : undefined);
  const categoryOptions = categories.filter(category => !category.archivedAt && category.applicability === (kind === 'income' ? 'income' : 'expense')).map(categoryOption);
  const targets: VisualSelectOption[] = [...active.filter(item => item.id !== accountId && item.type !== 'credit_card').map(item => accountOption(item)),
    { value: OUTSIDE, label: 'Conta fora do app', description: 'Uma conta sua que não está conectada', visual: <OptionTile icon={CategoryTransferIcon} /> }];

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!accountId || !date || !cents || cents <= 0n) { setError('Preencha conta, data e um valor maior que zero.'); return; }
    if (kind !== 'own_transfer' && (description.trim().length < 2 || !categoryId)) { setError('Preencha a descrição e a categoria.'); return; }
    if (kind === 'own_transfer' && !targetId) { setError('Escolha para onde foi o dinheiro.'); return; }
    if (splitting && (!receivable || receivable <= 0n || receivable > cents)) { setError('O valor a receber precisa ser maior que zero e até o total.'); return; }
    const draft: ManualDraft = kind === 'own_transfer'
      ? { kind, accountId, date, amountCents: cents, description: description.trim() || 'Transferência entre contas', target: targetId === OUTSIDE ? 'outside' : { accountId: targetId } }
      : { kind, accountId, date, amountCents: cents, description, categoryId, ...(parts > 1 ? { installments: parts } : {}),
        ...(kind === 'expense' && splitting && receivable ? { split: split ? { cents: receivable } : { basisPoints: Math.round((percent ?? 0) * 100) } } : {}) };
    setSaving(true); setError('');
    try {
      await v3.createEntries(manualPlan(draft, newId));
      notify({ message: kind === 'own_transfer' ? 'Transferência registrada nas duas pontas.' : parts > 1 ? 'Compra registrada. As próximas parcelas aparecem como previstas.' : 'Movimentação salva.', tone: 'success' });
      onClose();
    } catch {
      setError('Não foi possível salvar. Tente novamente.');
    } finally { setSaving(false); }
  }

  return <Dialog open={open} onClose={onClose} title="Nova movimentação"
    description="Registre o que o banco ainda não mostrou. Se ele mostrar depois, o app pergunta se é o mesmo."
    footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button>{active.length > 0 && <Button type="submit" form={formId} loading={saving}>Salvar</Button>}</>}>
    {!active.length ? <FormMessage tone="error">Conecte um banco ou crie uma conta antes de lançar movimentações.</FormMessage>
      : <form id={formId} onSubmit={submit} noValidate className="transaction-form">
        <VisualSelect label="O que é?" value={kind} options={kindOptions} required onChange={value => { setKind(value as Kind); setCategoryId(''); setTargetId(''); setError(''); }} />
        <VisualSelect label={kind === 'own_transfer' ? 'De' : 'Conta'} value={accountId} required searchable={active.length > 8}
          options={active.filter(item => kind !== 'own_transfer' || item.type !== 'credit_card').map(item => accountOption(item))} onChange={value => { setAccountId(value); setInstallments('1'); }} />
        {kind === 'own_transfer' && <VisualSelect label="Para" value={targetId} options={targets} required onChange={setTargetId}
          hint="Ou “Conta fora do app”, para uma conta sua que não está conectada" />}
        <DateField label="Data" value={date} required max={today()} onChange={setDate} />
        <Input label="Descrição" value={description} maxLength={120} required={kind !== 'own_transfer'} onChange={event => setDescription(event.target.value)} />
        <Input label={parts > 1 ? 'Valor total' : 'Valor'} startText="R$" inputMode="decimal" placeholder="123,45" value={amount} required onChange={event => setAmount(event.target.value)} />
        {card && kind === 'expense' && <Select label="Parcelas" value={installments} onChange={event => setInstallments(event.target.value)}
          options={Array.from({ length: 24 }, (_, index) => ({ value: String(index + 1), label: index === 0 ? 'À vista' : `${index + 1} vezes` }))}
          hint={parts > 1 && cents ? `${parts} × R$ ${formatCentsPlain(cents / BigInt(parts)).replace('R$ ', '')} · as próximas aparecem como previstas no cartão` : undefined} />}
        {kind !== 'own_transfer' && <VisualSelect label="Categoria" value={categoryId} options={categoryOptions} searchable required onChange={setCategoryId} />}
        {kind === 'expense' && <fieldset className="new-entry__split">
          <legend>Rateio</legend>
          <Checkbox label="Vou dividir com outras pessoas" checked={splitting} onChange={event => setSplitting(event.target.checked)} />
          {splitting && <div className="new-entry__split-fields">
            <Input label="Quanto volta para você" startText="R$" inputMode="decimal" value={splitCents} onChange={event => { setSplitCents(event.target.value); setSplitPercent(''); }} />
            <Input label="Ou em percentual" endText="%" inputMode="decimal" value={splitPercent} onChange={event => { setSplitPercent(event.target.value); setSplitCents(''); }} />
          </div>}
          {splitting && receivable && receivable > 0n && <p className="muted">Fica <strong>a receber {formatCentsPlain(receivable)}</strong>. A meta só abate quando o dinheiro chegar.</p>}
        </fieldset>}
        {error && <FormMessage tone="error">{error}</FormMessage>}
      </form>}
  </Dialog>;
}
