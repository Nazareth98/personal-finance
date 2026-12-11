import type { ReactNode } from 'react';
import { Dialog, HelpIcon, Icon } from '@personal-finance/ui';

export type KpiCompositionItem = { key: string; name: string; detail?: string; value: string; visual?: ReactNode; href?: string };
export type KpiCompositionGroup = { title: string; total: string; items: KpiCompositionItem[]; empty?: string };
export type KpiComposition = {
  title: string;
  description: string;
  totalLabel: string;
  total: string;
  /** Regra que monta o número, em uma frase. */
  rule: string;
  groups: KpiCompositionGroup[];
  link?: { href: string; label: string };
};

/**
 * GER-07: o que compõe um indicador. Mesmo desenho do “Composição da categoria” (D-085): total, regra e grupos com
 * subtotal; cada linha pode levar aos lançamentos dela.
 */
export function KpiCompositionDialog({ composition, onClose }: { composition: KpiComposition | null; onClose: () => void }) {
  if (!composition) return null;
  return <Dialog open onClose={onClose} className="composition-dialog" title={composition.title} description={composition.description}
    footer={composition.link ? <a className="composition-dialog__link" href={composition.link.href} onClick={onClose}>{composition.link.label}</a> : undefined}>
    <div className="composition-dialog__total"><span className="muted">{composition.totalLabel}</span><strong>{composition.total}</strong></div>
    <p className="composition-dialog__rule"><Icon icon={HelpIcon} size="sm" />{composition.rule}</p>
    {composition.groups.map(group => <section key={group.title} className="composition-dialog__group" aria-label={group.title}>
      <h3><span>{group.title}</span><span>{group.total}</span></h3>
      {group.items.length ? <ul>{group.items.map(item => {
        const body = <>
          <span className="kpi-composition__name">{item.visual}<span><span>{item.name}</span>{item.detail ? <span className="muted">{item.detail}</span> : null}</span></span>
          <strong>{item.value}</strong></>;
        return <li key={item.key}>{item.href ? <a className="kpi-composition__row" href={item.href} onClick={onClose}>{body}</a> : body}</li>;
      })}</ul> : <p className="muted composition-dialog__more">{group.empty ?? 'Nada no período.'}</p>}
    </section>)}
  </Dialog>;
}
