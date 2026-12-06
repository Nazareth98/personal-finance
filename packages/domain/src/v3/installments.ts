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
 * PAR-01: mesma compra = mesmo cartão + descrição sem NN/MM + total de parcelas, valores a até R$ 1,00, e uma destas
 * evidências: data da compra (±3 dias), datas espaçadas mês a mês (data − (N − 1) meses, ±3 dias) ou **sequência de
 * faturas**: a parcela N cai exatamente (N − K) faturas depois da K já agrupada. A sequência cobre bancos que mudam a data
 * no meio da compra (1ª com a data da compra, seguintes com a data do fechamento). Parcelas de mesmo número nunca caem
 * na mesma compra.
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
      && (near(purchase.raw, item.date) || near(purchase.shifted, shifted)
        || purchase.posted.some(posted => addMonths(posted.competence, item.number - posted.number) === item.competence)));
    if (match) {
      match.posted.push(item); match.raw.push(item.date); match.shifted.push(shifted); match.lastAmount = item.amountCents;
      continue;
    }
    purchases.push({ key, cardAccountId: item.cardAccountId, description: item.description.replace(/\s*\d{1,3}\s*\/\s*\d{1,3}\s*$/u, '').trim(),
      total: item.total, date: item.date, posted: [item], raw: [item.date], shifted: [shifted], lastAmount: item.amountCents });
  }
  return purchases.map(({ raw, shifted, lastAmount: _last, ...purchase }) => {
    const sameDay = raw.every(date => Math.abs(daysBetween(raw[0]!, date)) <= DATE_TOLERANCE_DAYS);
    // Com a 1ª parcela, a data dela é a da compra; senão, a mais antiga pelo padrão das datas.
    const first = purchase.posted.find(item => item.number === 1);
    const date = first?.date ?? [...(sameDay ? raw : shifted)].sort()[0]!;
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
  // V3-021 (trava): uma parcela (mesmo cartão, descrição sem NN/MM, total e número) aparece uma vez só, a até uma fatura
  // de distância, mesmo que o PAR-01 tenha partido a compra: a lançada vence a prevista; entre previstas, fica a da parte
  // mais adiantada da compra. A distância separa duas compras iguais feitas em meses diferentes.
  const keyOf = (card: string, description: string, total: number, number: number) => `${card}|${purchaseDescription(description)}|${total}|${number}`;
  const near = (a: Competence, b: Competence) => a === b || a === addMonths(b, -1) || a === addMonths(b, 1);
  const posted = new Map<string, Competence[]>();
  for (const item of purchases.flatMap(purchase => purchase.posted)) {
    const key = keyOf(item.cardAccountId, item.description, item.total, item.number);
    posted.set(key, [...(posted.get(key) ?? []), item.competence]);
  }
  const candidates = purchases.flatMap(purchase => {
    const last = [...purchase.posted].sort((a, b) => b.number - a.number)[0]!;
    const remaining = Array.from({ length: purchase.total - last.number }, (_, index) => last.number + index + 1);
    if (!remaining.length) return [];
    const cancelled = (refundedCents.get(purchase.key) ?? 0n) >= last.amountCents * BigInt(remaining.length);
    const now = currentCompetence.get(purchase.cardAccountId);
    return remaining.map(number => {
      const competence = addMonths(last.competence, number - last.number);
      const status: ProjectedStatus = cancelled ? 'cancelled' : now && competence < now ? 'missing' : 'projected';
      return { key: keyOf(purchase.cardAccountId, last.description, purchase.total, number), lastNumber: last.number,
        item: { purchaseKey: purchase.key, cardAccountId: purchase.cardAccountId, description: purchase.description, number, total: purchase.total,
          competence, amountCents: last.amountCents, status, ...(purchase.categoryId ? { categoryId: purchase.categoryId } : {}) } as ProjectedInstallment };
    });
  });
  return candidates.filter(candidate => !(posted.get(candidate.key) ?? []).some(competence => near(competence, candidate.item.competence))
    && !candidates.some(other => other !== candidate && other.key === candidate.key && near(other.item.competence, candidate.item.competence)
      && (other.lastNumber > candidate.lastNumber || (other.lastNumber === candidate.lastNumber && other.item.purchaseKey < candidate.item.purchaseKey))))
    .map(candidate => candidate.item);
}

/** Só previstas válidas contam em limite, plano e faturas futuras (PAR-04, PAR-06). */
export const countingProjections = (items: readonly ProjectedInstallment[]) => items.filter(item => item.status === 'projected');
export const projectedCents = (items: readonly ProjectedInstallment[]): Cents => sum(countingProjections(items).map(item => item.amountCents));
