import { Badge, Button, Dialog, HelpIcon, Icon, StatusAlertIcon } from '@personal-finance/ui';
import type { CategoryComposition } from '../lib/category-composition';
import { formatCentsBRL, formatCompetence } from '../lib/demo-transactions';
import { UNCATEGORIZED } from '../lib/transaction-filters';

/** D-085: o que compõe uma faixa de “Despesas por categoria x receita” — regra aplicada, fixos, parcelas, meta ou lançamentos. */
export function CategoryCompositionDialog({ composition, onClose, onEditBudget }: {
  composition: CategoryComposition | undefined; onClose: () => void; onEditBudget: (categoryId: string) => void;
}) {
  if (!composition) return null;
  const { label, competence, projected } = composition;
  const transactionsHref = `#transactions?period=${competence}&category=${encodeURIComponent(composition.key === 'uncategorized' ? UNCATEGORIZED : composition.key)}`;
  const primary = composition.action === 'review'
    ? <a className="ui-button ui-button--primary ui-button--md" href="#review">Ir para a Revisão</a>
    : <Button onClick={() => { onClose(); onEditBudget(composition.key); }}>{composition.action === 'edit-budget' ? 'Editar meta' : 'Definir meta'}</Button>;
  return <Dialog open onClose={onClose} className="composition-dialog" title={`${label} · ${formatCompetence(competence)}`}
    description={`${projected ? 'Previsto pelo plano' : 'Realizado'} · ${composition.shareLabel} da ${projected || composition.expectedIncome ? 'receita prevista' : 'receita'}`}
    footer={<><a className="composition-dialog__link" href={transactionsHref} onClick={onClose}>Ver lançamentos em Transações</a>{primary}</>}>
    <div className="composition-dialog__total">
      <span className="muted">{projected ? 'Pesa no plano' : 'Gasto no mês'} <Badge tone={projected ? 'transfer' : 'income'}>{projected ? 'Previsto' : 'Realizado'}</Badge></span>
      <strong>{formatCentsBRL(composition.valueCents)}</strong>
    </div>
    <p className={`composition-dialog__rule${composition.rule.tone === 'warning' ? ' is-warning' : ''}`}>
      <Icon icon={composition.rule.tone === 'warning' ? StatusAlertIcon : HelpIcon} size="sm" />{composition.rule.text}</p>
    {composition.groups.map(group => <section key={group.title} className="composition-dialog__group" aria-label={group.title}>
      <h3><span>{group.title}</span><span>{formatCentsBRL(group.totalCents)}</span></h3>
      <ul>{group.items.map((item, index) => <li key={index}>
        <span><span>{item.name}</span><span className="muted">{item.detail}</span></span>
        <strong>{formatCentsBRL(item.valueCents)}</strong></li>)}</ul>
      {group.hiddenCount ? <p className="muted composition-dialog__more">e mais {group.hiddenCount} {group.hiddenCount === 1 ? 'lançamento' : 'lançamentos'} em Transações</p> : null}
    </section>)}
    {!composition.groups.length ? <p className="muted">Nada lançado nesta categoria no mês.</p> : null}
  </Dialog>;
}
