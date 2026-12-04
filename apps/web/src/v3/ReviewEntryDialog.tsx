import { useEffect, useId, useState } from 'react';
import {
  Button, CategoryPiggyBankIcon, CategoryReceiptIcon, CategoryTagIcon, CategoryTransferIcon, CategoryWalletIcon, Dialog, FinancialValue,
  FormMessage, RadioGroup, VisualSelect, useToast, type VisualSelectOption
} from '@personal-finance/ui';
import type { Category, FinancialAccount } from '@personal-finance/domain';
import {
  abs, cardStatements, confirmationPlan, daysBetween, statementKey, type Entry, type Nature, type NatureValue
} from '@personal-finance/domain/v3';
import { aliasFor, categoryDecision, decisionHistory, natureDecision, type LedgerSnapshot, type OwnerDecision } from '@personal-finance/application';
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
export function ReviewEntryDialog({ entry, onClose, snapshot, entries, categories, accounts, savingsBoxes, decide }: Props) {
  const formId = useId();
  const { notify } = useToast();
  const [choice, setChoice] = useState<Choice>('expense');
  const [categoryId, setCategoryId] = useState('');
  const [linkId, setLinkId] = useState('');
  const [scope, setScope] = useState<'one' | 'similar'>('one');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!entry) return;
    setChoice(initialChoice(entry));
    setCategoryId(entry.categoryId ?? '');
    setLinkId(entry.link.linkedToFactId ?? entry.link.counterpartFactId ?? entry.link.savingsBoxId
      ?? (entry.link.statement ? statementKey(entry.link.statement) : entry.link.outsideApp ? OUTSIDE : ''));
    setScope('one'); setError('');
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
      await decide(rows, alias);
      notify({ message: rows.length > 2 ? `${rows.length - 1} lançamentos revisados.` : 'Lançamento revisado.', tone: 'success' });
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
