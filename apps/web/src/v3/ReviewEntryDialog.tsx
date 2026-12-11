import { useEffect, useId, useState } from 'react';
import {
  Button, CategoryPiggyBankIcon, CategoryReceiptIcon, CategoryRepeatIcon, CategoryTagIcon, CategoryTransferIcon, CategoryWalletIcon, Checkbox, CloseIcon, Dialog,
  FinancialValue, FormMessage, Input, PlusIcon, RadioGroup, VisualSelect, useToast, type VisualSelectOption
} from '@personal-finance/ui';
import type { Category, FinancialAccount } from '@personal-finance/domain';
import {
  abs, cardStatements, confirmationPlan, daysBetween, earlierSimilar, fixedItemFrom, linkedEntries, normalizeText, statementKey, type Entry, type FixedItem, type Nature, type NatureValue
} from '@personal-finance/domain/v3';
import { aliasFor, categoryDecision, decisionHistory, fixedDecision, natureDecision, type LedgerSnapshot, type OwnerDecision } from '@personal-finance/application';
import { OptionTile, categoryOption } from '../components/visual-options';
import { CategoryIdentityIcon } from '../components/CategoryIdentity';
import { InstitutionLogo } from '../components/InstitutionLogo';
import { formatCentsBRL, formatCompetence, formatLocalDate } from '../lib/demo-transactions';
import { natureNames, historyLine } from './review-text';
import type { V3LedgerState } from './useV3Ledger';

type Props = {
  entry: Entry | null;
  onClose: () => void;
  snapshot: LedgerSnapshot;
  entries: readonly Entry[];
  categories: readonly Category[];
  accounts: readonly FinancialAccount[];
  savingsBoxes: V3LedgerState['savingsBoxes'];
  decide: V3LedgerState['decide'];
  createFixedItem: V3LedgerState['createFixedItem'];
};

type Choice = Extract<Nature, 'income' | 'expense' | 'reimbursement' | 'own_transfer' | 'card_payment' | 'savings_contribution' | 'savings_withdrawal' | 'refund'>;

const choiceVisual: Record<Choice, Parameters<typeof OptionTile>[0]['icon']> = {
  income: CategoryWalletIcon, expense: CategoryTagIcon, reimbursement: CategoryWalletIcon, own_transfer: CategoryTransferIcon,
  card_payment: CategoryReceiptIcon, savings_contribution: CategoryPiggyBankIcon, savings_withdrawal: CategoryPiggyBankIcon, refund: CategoryReceiptIcon
};
const choiceHint: Record<Choice, string> = {
  income: 'Dinheiro novo que entrou para você',
  expense: 'Um gasto seu',
  reimbursement: 'Alguém te devolveu parte de um gasto: abate a despesa, não é receita',
  own_transfer: 'Escolha o outro lado ou “conta fora do app”',
  card_payment: 'Pagou uma fatura de cartão',
  savings_contribution: 'Foi para uma caixinha',
  savings_withdrawal: 'Saiu de uma caixinha e voltou para a conta',
  refund: 'Devolução de uma compra no cartão'
};
const OUTSIDE = 'outside';

function choicesFor(entry: Entry): Choice[] {
  if (entry.accountKind === 'credit_card') return entry.amountCents > 0n ? ['refund', 'income'] : ['expense'];
  return entry.amountCents > 0n ? ['income', 'reimbursement', 'own_transfer', 'savings_withdrawal'] : ['expense', 'card_payment', 'own_transfer', 'savings_contribution'];
}

function initialChoice(entry: Entry): Choice {
  return (choicesFor(entry) as Nature[]).includes(entry.nature) ? entry.nature as Choice : choicesFor(entry)[0]!;
}

/** Revisar um lançamento (V3-013): natureza, vínculo exigido, categoria (com os iguais) e histórico de decisões. */
export function ReviewEntryDialog({ entry, onClose, snapshot, entries, categories, accounts, savingsBoxes, decide, createFixedItem }: Props) {
  const formId = useId();
  const { notify } = useToast();
  const [choice, setChoice] = useState<Choice>('expense');
  const [categoryId, setCategoryId] = useState('');
  const [linkId, setLinkId] = useState('');
  const [scope, setScope] = useState<'one' | 'similar'>('one');
  const [fixedChoice, setFixedChoice] = useState('');
  const [fixedName, setFixedName] = useState('');
  const [linkEarlier, setLinkEarlier] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!entry) return;
    setChoice(initialChoice(entry));
    setCategoryId(entry.categoryId ?? '');
    setLinkId(entry.link.linkedToFactId ?? entry.link.counterpartFactId ?? entry.link.savingsBoxId
      ?? (entry.link.statement ? statementKey(entry.link.statement) : entry.link.outsideApp ? OUTSIDE : ''));
    setScope('one'); setError('');
    setFixedChoice(entry.fixedState === 'confirmed' ? entry.fixedItemId ?? '' : ''); setFixedName(fixedItemFrom(entry, '').name); setLinkEarlier(false);
  }, [entry]);

  if (!entry) return <Dialog open={false} onClose={onClose} title="Revisar lançamento"><span /></Dialog>;
  const current = entry;
  const accountName = (id: string) => accounts.find(account => account.id === id)?.name ?? 'Conta';
  const magnitude = abs(current.amountCents);
  const plain = entries.filter(item => item.id === item.factId);

  const entryOption = (item: Entry, extra?: Partial<VisualSelectOption>): VisualSelectOption => ({
    value: item.factId, label: item.description, description: `${formatLocalDate(item.date)} · ${accountName(item.accountId)}`,
    aside: <strong>{formatCentsBRL(abs(item.amountCents))}</strong>, keywords: accountName(item.accountId),
    visual: <InstitutionLogo accountId={item.accountId} accountName={accountName(item.accountId)} />, ...extra
  });
  const near = (item: Entry) => Math.abs(daysBetween(item.date, current.date));
  const effect = choice === 'income' || choice === 'reimbursement' || choice === 'savings_withdrawal' ? 'income' : 'expense';
  const categoryChoices = categories.filter(category => !category.archivedAt && category.applicability === (choice === 'income' ? 'income' : 'expense'));

  // Reembolso: despesas com “a receber” primeiro, depois as mais próximas em data e valor.
  const expenses = plain.filter(item => item.nature === 'expense' && item.date <= current.date && daysBetween(item.date, current.date) <= 120)
    .sort((a, b) => Number(Boolean(snapshot.decisions.get(b.factId)?.receivable?.length)) - Number(Boolean(snapshot.decisions.get(a.factId)?.receivable?.length))
      || near(a) - near(b) || Number(abs(abs(a.amountCents) - magnitude) - abs(abs(b.amountCents) - magnitude)));
  const counterparts = plain.filter(item => item.accountId !== current.accountId && item.accountKind !== 'credit_card'
    && item.amountCents === -current.amountCents && near(item) <= 7);
  const purchases = plain.filter(item => item.accountId === current.accountId && item.amountCents < 0n && item.date <= current.date)
    .sort((a, b) => Number(abs(abs(a.amountCents) - magnitude) - abs(abs(b.amountCents) - magnitude)) || near(a) - near(b)).slice(0, 60);
  const statements = snapshot.accounts.filter(account => account.kind === 'credit_card')
    .flatMap(card => cardStatements(card, entries, snapshot.settled).map(statement => ({ card, statement })))
    .sort((a, b) => (b.statement.dueDate ?? b.statement.competence).localeCompare(a.statement.dueDate ?? a.statement.competence)).slice(0, 24);

  const link: { label: string; required: boolean; options: VisualSelectOption[] } | undefined =
    choice === 'reimbursement' ? { label: 'Qual despesa ele devolve?', required: true, options: expenses.slice(0, 60).map(item => entryOption(item, {
      ...(snapshot.decisions.get(item.factId)?.receivable?.length ? { badge: { label: 'A receber', tone: 'accent' as const } } : {}) })) }
    : choice === 'own_transfer' ? { label: 'Outro lado da transferência', required: true, options: [
      ...counterparts.map(item => entryOption(item)),
      { value: OUTSIDE, label: 'Conta fora do app', description: 'Uma conta sua que não está conectada', visual: <OptionTile icon={CategoryTransferIcon} /> }] }
    : choice === 'card_payment' ? { label: 'Fatura paga', required: true, options: statements.map(({ card, statement }) => ({
      value: statementKey(statement), label: `${accountName(card.id)} · ${formatCompetence(statement.competence)}`,
      description: statement.dueDate ? `Vence ${formatLocalDate(statement.dueDate)}` : 'Vencimento estimado',
      aside: <strong>{formatCentsBRL(statement.openCents)}</strong>,
      ...(statement.openCents === magnitude ? { badge: { label: 'Mesmo valor', tone: 'accent' as const } } : {}),
      visual: <InstitutionLogo accountId={card.id} accountName={accountName(card.id)} /> })) }
    : choice === 'savings_contribution' || choice === 'savings_withdrawal' ? { label: 'Caixinha', required: true,
      options: savingsBoxes.map(box => ({ value: box.id, label: box.name, visual: <OptionTile icon={CategoryPiggyBankIcon} /> })) }
    : choice === 'refund' ? { label: 'Compra estornada (opcional)', required: false, options: purchases.map(item => entryOption(item)) }
    : undefined;

  const needsCategory = choice === 'income' || choice === 'expense';
  const similar = needsCategory ? confirmationPlan(entries, { ...current, effect }, categoryId || 'x', 'allSimilar').confirm.length - 1 : 0;
  const expense = choice === 'reimbursement' ? plain.find(item => item.factId === linkId) : undefined;
  const expenseCategory = expense?.categoryId ? categories.find(category => category.id === expense.categoryId) : undefined;
  const history = decisionHistory(snapshot, current.factId);

  // FIX-01/02: lançamento fixo (receita ou despesa). Primeiro o de mesma descrição, depois os da categoria.
  const currentFixed = current.fixedState === 'confirmed' ? current.fixedItemId ?? '' : '';
  const key = normalizeText(current.description);
  const lastOf = (id: string) => linkedEntries(entries, id).reduce<Entry | undefined>((last, item) => !last || item.date > last.date ? item : last, undefined);
  const fixedOptions: VisualSelectOption[] = needsCategory ? [
    { value: '', label: 'Não é fixo', visual: <OptionTile icon={CloseIcon} /> },
    ...snapshot.fixedItems.filter(item => !item.endedAt && item.nature === effect)
      .sort((a, b) => Number(b.matchKey === key) - Number(a.matchKey === key) || Number(b.categoryId === categoryId) - Number(a.categoryId === categoryId)
        || a.name.localeCompare(b.name, 'pt-BR'))
      .map(item => {
        const last = lastOf(item.id);
        return { value: item.id, label: item.name, visual: <OptionTile icon={CategoryRepeatIcon} />,
          description: last ? `Último: ${formatCentsBRL(abs(last.amountCents))} em ${formatCompetence(last.competence)}` : 'Sem lançamentos ainda',
          ...(item.matchKey === key || (current.fixedState === 'suggested' && current.fixedItemId === item.id) ? { badge: { label: 'Sugerido', tone: 'accent' as const } } : {}),
          group: item.categoryId && item.categoryId === categoryId ? 'Fixos desta categoria' : 'Outros fixos' };
      }),
    { value: 'new', label: `Criar fixo “${fixedName.trim() || 'Novo fixo'}”`, visual: <OptionTile icon={PlusIcon} />,
      description: 'Os próximos iguais chegam como “provável fixo” na Revisão', group: 'Novo' }
  ] : [];
  const draftFixed: FixedItem = { ...fixedItemFrom({ ...current, effect }, 'new'), name: fixedName.trim(), ...(categoryId ? { categoryId } : {}) };
  const fixedTarget = fixedChoice === 'new' ? draftFixed : snapshot.fixedItems.find(item => item.id === fixedChoice);
  const earlier = needsCategory && fixedTarget ? earlierSimilar(entries.filter(item => item.id === item.factId), fixedTarget, current) : [];

  function value(): NatureValue {
    if (choice === 'reimbursement' || choice === 'refund') return { nature: choice, ...(linkId ? { linkedToFactId: linkId } : {}) };
    if (choice === 'own_transfer') return linkId === OUTSIDE ? { nature: choice, outsideApp: true } : { nature: choice, counterpartFactId: linkId };
    if (choice === 'card_payment') {
      const found = statements.find(({ statement }) => statementKey(statement) === linkId)?.statement;
      return { nature: choice, ...(found ? { statement: { cardAccountId: found.cardAccountId, competence: found.competence } } : {}) };
    }
    if (choice === 'savings_contribution' || choice === 'savings_withdrawal') return { nature: choice, savingsBoxId: linkId };
    return { nature: choice };
  }

  async function save() {
    if (link?.required && !linkId) { setError(`Escolha: ${link.label.toLowerCase()}`); return; }
    if (needsCategory && !categoryId) { setError('Escolha a categoria.'); return; }
    if (needsCategory && fixedChoice === 'new' && fixedName.trim().length < 2) { setError('Dê um nome ao fixo com pelo menos 2 letras.'); return; }
    setSaving(true); setError('');
    try {
      const rows: OwnerDecision[] = [];
      if (choice !== current.nature || link) rows.push(natureDecision(current.factId, value()));
      let alias;
      if (needsCategory) {
        const ids = scope === 'similar' ? confirmationPlan(entries, { ...current, effect }, categoryId, 'allSimilar').confirm : [current.factId];
        rows.push(...ids.map(id => categoryDecision(id, categoryId)));
        const learned = aliasFor(current.description, categoryId);
        if (learned) alias = { categoryId, ...learned };
      }
      const fixedRows = (id: string) => [fixedDecision(current.factId, id), ...(linkEarlier ? earlier.map(item => fixedDecision(item.factId, id)) : [])];
      let fixedMessage = '';
      if (needsCategory && fixedChoice === 'new') {
        const { id: _id, ...item } = draftFixed;
        await createFixedItem(item, fixedRows, rows, alias);
        fixedMessage = ` Fixo “${item.name}” criado${linkEarlier && earlier.length ? ` com mais ${earlier.length} ${earlier.length === 1 ? 'lançamento' : 'lançamentos'}` : ''}.`;
      } else {
        if (needsCategory && fixedChoice && (fixedChoice !== currentFixed || (linkEarlier && earlier.length))) { rows.push(...fixedRows(fixedChoice)); fixedMessage = ' Vinculado ao fixo.'; }
        else if (needsCategory && !fixedChoice && currentFixed) { rows.push(fixedDecision(current.factId, null)); fixedMessage = ' Desvinculado do fixo.'; }
        await decide(rows, alias);
      }
      const reviewed = rows.filter(row => row.kind !== 'fixed').length;
      notify({ message: (reviewed > 2 ? `${reviewed - 1} lançamentos revisados.` : 'Lançamento revisado.') + fixedMessage, tone: 'success' });
      onClose();
    } catch {
      setError('Não foi possível salvar. Tente novamente.');
    } finally { setSaving(false); }
  }

  const natureOptions: VisualSelectOption[] = choicesFor(current).map(item => ({
    value: item, label: natureNames[item], description: choiceHint[item], visual: <OptionTile icon={choiceVisual[item]} /> }));

  return <Dialog open onClose={onClose} title="Revisar lançamento"
    description={`${current.description} · ${formatLocalDate(current.date)} · ${accountName(current.accountId)}`}
    footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button loading={saving} onClick={() => void save()}>Salvar</Button></>}>
    <div className="review-v3-form">
      <p className="review-v3-form__amount"><FinancialValue value={formatCentsBRL(magnitude)} tone={current.amountCents < 0n ? 'negative' : 'positive'} showSign /></p>
      <VisualSelect label="O que é este lançamento?" value={choice} options={natureOptions} required
        onChange={next => { setChoice(next as Choice); setLinkId(''); setError(''); }} />
      {link && <VisualSelect label={link.label} value={linkId} options={link.options} required={link.required} searchable={link.options.length > 8}
        placeholder={link.options.length ? 'Escolha' : 'Nenhuma opção encontrada'} onChange={setLinkId}
        {...(choice === 'reimbursement' ? { hint: 'Primeiro as despesas com valor a receber e as mais próximas em data e valor.' } : {})} />}
      {needsCategory && <VisualSelect label="Categoria" value={categoryId} required searchable options={categoryChoices.map(categoryOption)} onChange={setCategoryId} />}
      {needsCategory && similar > 0 && <RadioGroup legend="Aplicar a" name={`${formId}-scope`} value={scope} onChange={next => setScope(next as 'one' | 'similar')}
        options={[{ value: 'one', label: 'Só este' }, { value: 'similar', label: `Este e os iguais (${similar})` }]} />}
      {needsCategory && <VisualSelect label="Lançamento fixo" value={fixedChoice} options={fixedOptions} searchable={fixedOptions.length > 8}
        hint="Fixo é o que se repete todo mês (aluguel, luz, salário), mesmo com valor diferente. Entra no plano do mês pela mediana."
        onChange={next => { setFixedChoice(next); setLinkEarlier(false); setError(''); }} />}
      {needsCategory && fixedChoice === 'new' && <Input label="Nome do fixo" value={fixedName} required maxLength={80} onChange={event => setFixedName(event.target.value)} />}
      {earlier.length > 0 && <Checkbox checked={linkEarlier} onChange={event => setLinkEarlier(event.target.checked)}
        label={`Vincular também ${earlier.length === 1 ? 'o lançamento igual anterior' : `os ${earlier.length} lançamentos iguais anteriores`}`}
        hint={`${earlier.slice(0, 4).map(item => `${formatCentsBRL(abs(item.amountCents))} em ${formatLocalDate(item.date)}`).join(', ')}${earlier.length > 4 ? '…' : ''}. Desmarcado, só este entra no fixo.`} />}
      {expense && <section className="review-v3-form__outcome" aria-label="Como fica">
        <strong>Como fica</strong>
        <div><span>Despesa original</span><span className="tabular">− {formatCentsBRL(abs(expense.amountCents))}</span></div>
        <div><span>Este reembolso</span><span className="tabular finance-income">+ {formatCentsBRL(magnitude)}</span></div>
        <div className="review-v3-form__total"><span className="category-inline">Conta em {expenseCategory
          ? <><CategoryIdentityIcon iconKey={expenseCategory.iconKey} colorKey={expenseCategory.colorKey} />{expenseCategory.name}</> : 'Sem categoria'} · {formatCompetence(expense.competence)}</span>
          <span className="tabular">− {formatCentsBRL(abs(expense.amountCents) > magnitude ? abs(expense.amountCents) - magnitude : 0n)}</span></div>
        <span className="muted">Abate no mês da despesa, mesmo que o dinheiro chegue depois.</span>
      </section>}
      {error && <FormMessage tone="error">{error}</FormMessage>}
      {history.length > 0 && <details className="review-v3-form__history">
        <summary>Histórico deste lançamento · {history.length}</summary>
        <ol>{history.map((item, index) => <li key={index}>{historyLine(item, categories)}</li>)}</ol>
      </details>}
    </div>
  </Dialog>;
}
