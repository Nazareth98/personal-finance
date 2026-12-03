/**
 * R2 — Compra parcelada: quais parcelas são da mesma compra (PAR-01) e as que ainda vão cair (PAR-02…06).
 * Previstas são calculadas a cada leitura e nunca guardadas.
 */
import { abs, addMonths, addMonthsToDate, daysBetween, sum, type Cents, type Competence, type IsoDate } from './core.ts';

/** PAR-01: descrição sem o “NN/MM” final (colado, como no Itaú, ou com espaço), sem diferenciar maiúsculas. */
export const purchaseDescription = (description: string): string =>
  description.replace(/\s*\d{1,3}\s*\/\s*\d{1,3}\s*$/u, '').trim().toLocaleLowerCase('pt-BR');

/** Parcela lançada (veio do banco), já com competência e categoria decididas no livro. */
export type PostedInstallment = {
  id: string;
  cardAccountId: string;
  description: string;
  /** Valor da parcela, positivo. */
  amountCents: Cents;
  date: IsoDate;
  competence: Competence;
  number: number;
  total: number;
  categoryId?: string;
  /** Quando a categoria foi decidida (para PAR-05: vale a mais recente). */
  categoryDecidedAt?: string;
};

export type Purchase = {
  key: string;
  cardAccountId: string;
  description: string;
  total: number;
  /** Data da compra (PAR-01). */
  date: IsoDate;
  posted: PostedInstallment[];
  categoryId?: string;
};

const DATE_TOLERANCE_DAYS = 3;
const AMOUNT_TOLERANCE_CENTS = 100n;

/**
 * PAR-01: mesma compra = mesmo cartão + descrição sem NN/MM + total de parcelas + data da compra (±3 dias), valores a até
 * R$ 1,00. A data da compra é a da parcela (o banco manda todas com a data da compra) ou, quando as datas vêm espaçadas
 * mês a mês, a data da parcela − (N − 1) meses. Parcelas de mesmo número nunca caem na mesma compra.
 */
export function groupPurchases(items: readonly PostedInstallment[]): Purchase[] {
  const purchases: (Purchase & { raw: IsoDate[]; shifted: IsoDate[]; lastAmount: Cents })[] = [];
  const sorted = [...items].sort((a, b) => a.number - b.number || a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  for (const item of sorted) {
    const key = `${item.cardAccountId}|${purchaseDescription(item.description)}|${item.total}`;
    const shifted = addMonthsToDate(item.date, 1 - item.number);
    const near = (dates: IsoDate[], date: IsoDate) => dates.some(other => Math.abs(daysBetween(other, date)) <= DATE_TOLERANCE_DAYS);
    const match = purchases.find(purchase => purchase.key === key
      && !purchase.posted.some(posted => posted.number === item.number)
      && abs(purchase.lastAmount - item.amountCents) <= AMOUNT_TOLERANCE_CENTS
      && (near(purchase.raw, item.date) || near(purchase.shifted, shifted)));
    if (match) {
      match.posted.push(item); match.raw.push(item.date); match.shifted.push(shifted); match.lastAmount = item.amountCents;
      continue;
    }
    purchases.push({ key, cardAccountId: item.cardAccountId, description: item.description.replace(/\s*\d{1,3}\s*\/\s*\d{1,3}\s*$/u, '').trim(),
      total: item.total, date: item.date, posted: [item], raw: [item.date], shifted: [shifted], lastAmount: item.amountCents });
  }
  return purchases.map(({ raw, shifted, lastAmount: _last, ...purchase }) => {
    const sameDay = raw.every(date => Math.abs(daysBetween(raw[0]!, date)) <= DATE_TOLERANCE_DAYS);
    const date = [...(sameDay ? raw : shifted)].sort()[0]!;
    // PAR-05: a categoria decidida mais recente entre as parcelas lançadas.
    const decided = purchase.posted.filter(item => item.categoryId).sort((a, b) => (b.categoryDecidedAt ?? '').localeCompare(a.categoryDecidedAt ?? ''))[0];
    return { ...purchase, key: `${purchase.key}|${date}`, date, ...(decided?.categoryId ? { categoryId: decided.categoryId } : {}) };
  });
}

export type ProjectedStatus = 'projected' | 'missing' | 'cancelled';
export type ProjectedInstallment = {
  purchaseKey: string;
  cardAccountId: string;
  description: string;
  number: number;
  total: number;
  competence: Competence;
  amountCents: Cents;
  status: ProjectedStatus;
  categoryId?: string;
};

/**
 * PAR-02…06: parcelas K+1…N da maior lançada K, cada uma um mês depois, com o valor da última lançada.
 * - `missing` (PAR-04): a fatura dela já passou (`currentCompetence` = competência de uma compra feita hoje) e o banco não
 *   mandou: aparece para conferência, não conta.
 * - `cancelled` (PAR-06): estornos ligados à compra cobrem o valor das que faltam.
 * `refundedCents` por chave de compra: soma dos estornos ligados a qualquer parcela dela.
 */
export function projectInstallments(purchases: readonly Purchase[], currentCompetence: ReadonlyMap<string, Competence>,
  refundedCents: ReadonlyMap<string, Cents> = new Map()): ProjectedInstallment[] {
  return purchases.flatMap(purchase => {
    const last = [...purchase.posted].sort((a, b) => b.number - a.number)[0]!;
    const remaining = Array.from({ length: purchase.total - last.number }, (_, index) => last.number + index + 1);
    if (!remaining.length) return [];
    const cancelled = (refundedCents.get(purchase.key) ?? 0n) >= last.amountCents * BigInt(remaining.length);
    const now = currentCompetence.get(purchase.cardAccountId);
    return remaining.map(number => {
      const competence = addMonths(last.competence, number - last.number);
      const status: ProjectedStatus = cancelled ? 'cancelled' : now && competence < now ? 'missing' : 'projected';
      return { purchaseKey: purchase.key, cardAccountId: purchase.cardAccountId, description: purchase.description, number, total: purchase.total,
        competence, amountCents: last.amountCents, status, ...(purchase.categoryId ? { categoryId: purchase.categoryId } : {}) };
    });
  });
}

/** Só previstas válidas contam em limite, plano e faturas futuras (PAR-04, PAR-06). */
export const countingProjections = (items: readonly ProjectedInstallment[]) => items.filter(item => item.status === 'projected');
export const projectedCents = (items: readonly ProjectedInstallment[]): Cents => sum(countingProjections(items).map(item => item.amountCents));
