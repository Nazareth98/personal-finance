import type { ReactNode } from 'react';
import { CategoryReceiptIcon, CategoryTagIcon, CategoryTransferIcon, FinancialValue } from '@personal-finance/ui';
import type { Category } from '@personal-finance/domain';
import { abs, type Entry } from '@personal-finance/domain/v3';
import type { TransactionRow } from '@personal-finance/application';
import { CategoryIdentityIcon } from '../components/CategoryIdentity';
import { OptionTile } from '../components/visual-options';
import { formatCentsBRL } from '../lib/demo-transactions';
import { natureNames } from './review-text';

/** Ícone do lançamento nas listas do celular: o da categoria, ou um neutro pela natureza (V3-013/V3-014). */
export function entryVisual(entry: Entry, categories: readonly Category[]): ReactNode {
  const category = entry.categoryState !== 'none' ? categories.find(item => item.id === entry.categoryId) : undefined;
  if (category && entry.effect !== 'neutral') return <CategoryIdentityIcon iconKey={category.iconKey} colorKey={category.colorKey} />;
  return <OptionTile icon={entry.nature === 'card_payment' ? CategoryReceiptIcon : entry.effect === 'neutral' ? CategoryTransferIcon : CategoryTagIcon} />;
}

const weekday = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
function dayLabel(date: string, today: string): string {
  const label = weekday.format(new Date(`${date}T12:00:00Z`)).replace(/\./g, '').replace(/^\w/, letter => letter.toUpperCase());
  return date === today ? `Hoje · ${label}` : label;
}

type Props = { rows: readonly TransactionRow[]; categories: readonly Category[]; today: string; tags: (row: TransactionRow) => string[]; onOpen: (row: TransactionRow) => void };

/**
 * Transações no celular (V3-014, opção B aprovada): agrupadas por dia; cada lançamento com o ícone da categoria, descrição
 * e “categoria · marcas”, valor alinhado à direita. A conta fica no painel do lançamento.
 */
export function DayGroupedList({ rows, categories, today, tags, onOpen }: Props) {
  const days: { date: string; rows: TransactionRow[] }[] = [];
  for (const row of rows) {
    const last = days.at(-1);
    if (last?.date === row.entry.date) last.rows.push(row); else days.push({ date: row.entry.date, rows: [row] });
  }
  const visual = (row: TransactionRow) => entryVisual(row.entry, categories);
  const subtitle = (row: TransactionRow) => {
    const category = row.entry.categoryState !== 'none' ? categories.find(item => item.id === row.entry.categoryId)?.name : undefined;
    const base = row.entry.effect === 'neutral' || row.entry.nature === 'reimbursement' ? natureNames[row.entry.nature] : category ?? 'Sem categoria';
    return [base, ...tags(row)].join(' · ');
  };
  return <div className="day-list" role="list" aria-label="Lançamentos por dia">
    {days.map(day => <section key={day.date} role="listitem" className="day-list__day" aria-labelledby={`day-${day.date}`}>
      <h3 id={`day-${day.date}`} className="day-list__title">{dayLabel(day.date, today)}</h3>
      <ul className="day-list__items">{day.rows.map(row => <li key={row.entry.id}>
        <button type="button" className="day-list__item" onClick={() => onOpen(row)}>
          {visual(row)}
          <span className="day-list__text"><strong>{row.entry.description}</strong><span>{subtitle(row)}</span></span>
          <span className="day-list__value">{row.entry.effect === 'neutral'
            ? <span className="tabular finance-transfer">{formatCentsBRL(abs(row.entry.amountCents))}</span>
            : <FinancialValue value={formatCentsBRL(abs(row.entry.amountCents))} tone={row.entry.amountCents < 0n ? 'negative' : 'positive'} showSign />}</span>
        </button></li>)}</ul>
    </section>)}
  </div>;
}
