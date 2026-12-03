/**
 * Normalizador do Pluggy: item do provedor → registro bruto (inteiro, IMP-01) + fato normalizado (IMP-02…07).
 * Puro: quem busca na API e grava no banco são os adapters.
 */
import { requireDate, type Cents, type IsoDate } from './core.ts';
import {
  accountKind, bankFromAccountName, cardSignedCents, centsFromProvider, cleanDescription, initialCardNature, occurredAt, type AccountKind, type Bank
} from './importing.ts';

export type PluggyAccount = {
  id: string;
  name?: string | null;
  type?: string | null;
  subtype?: string | null;
  creditData?: {
    balanceCloseDate?: string | number | null; balanceDueDate?: string | number | null;
    closingDate?: string | number | null; dueDate?: string | number | null;
    creditLimit?: number | string | null; availableCreditLimit?: number | string | null;
  } | null;
  [key: string]: unknown;
};

export type PluggyTransaction = {
  id: string;
  description?: string | null;
  amount: number | string;
  date: string;
  type?: string | null;
  operationType?: string | null;
  category?: string | { name?: string | null } | null;
  merchant?: string | { name?: string | null } | null;
  creditCardMetadata?: { installmentNumber?: number | null; totalInstallments?: number | null; billId?: string | null; originalTransactionId?: string | null } | null;
  [key: string]: unknown;
};

export type NormalizedAccount = {
  externalId: string;
  name: string;
  kind: AccountKind;
  bankId?: number;
  cycle?: { closingDay: number; dueDay: number };
  limitCents?: Cents;
  availableCents?: Cents;
  payload: PluggyAccount;
};

/** Dia do mês informado pelo provedor (número, “15” ou data ISO). */
export function providerDay(value: string | number | null | undefined): number | undefined {
  if (typeof value === 'number') return Number.isInteger(value) && value >= 1 && value <= 31 ? value : undefined;
  if (typeof value !== 'string') return undefined;
  const day = /^\d{1,2}$/.test(value) ? Number(value) : Number(/^\d{4}-\d{2}-(\d{2})/.exec(value)?.[1]);
  return day >= 1 && day <= 31 ? day : undefined;
}

/** Conta do provedor → conta do app (CON-01, CON-02, CON-03 do provedor, CON-04). */
export function normalizeAccount(account: PluggyAccount, fallbackName: string, banks?: readonly Bank[]): NormalizedAccount {
  const kind = accountKind(account.type, account.subtype);
  const rawName = account.name?.trim() ?? '';
  const bank = bankFromAccountName(rawName, banks);
  // “Nu Pagamentos S.A. …” vira “Nubank” (o apelido casou, não o nome).
  const name = (bank?.aliases?.some(alias => rawName.toLowerCase().includes(alias)) ? bank.name : rawName || fallbackName).slice(0, 80);
  const credit = account.creditData;
  const closingDay = providerDay(credit?.balanceCloseDate ?? credit?.closingDate);
  const dueDay = providerDay(credit?.balanceDueDate ?? credit?.dueDate);
  const cents = (value: number | string | null | undefined) => (value === null || value === undefined ? undefined : centsFromProvider(value));
  const limitCents = kind === 'credit_card' ? cents(credit?.creditLimit) : undefined;
  const availableCents = kind === 'credit_card' ? cents(credit?.availableCreditLimit) : undefined;
  return {
    externalId: account.id, name: name.length >= 2 ? name : 'Conta importada', kind, ...(bank ? { bankId: bank.id } : {}),
    ...(kind === 'credit_card' && closingDay && dueDay ? { cycle: { closingDay, dueDay } } : {}),
    ...(limitCents !== undefined ? { limitCents } : {}), ...(availableCents !== undefined ? { availableCents } : {}), payload: account
  };
}

export type NormalizedFact = {
  description: string;
  amountCents: Cents;
  date: IsoDate;
  occurredAt?: string;
  providerCategory?: string;
  operationType?: string;
  merchant?: string;
  billExternalId?: string;
  installment?: { number: number; total: number };
  originalExternalId?: string;
};
export type NormalizedItem = { externalId: string; payload: PluggyTransaction; fact: NormalizedFact };

const text = (value: string | { name?: string | null } | null | undefined, max: number) =>
  (typeof value === 'string' ? value : value?.name ?? undefined)?.slice(0, max) || undefined;

/**
 * IMP-01: o item vai inteiro para o bruto; o fato sai normalizado. Valor zero não vira fato (`undefined`).
 * No cartão, o sinal segue a conta (compra negativa, crédito positivo, IMP-05).
 */
export function normalizeTransaction(transaction: PluggyTransaction, kind: AccountKind): NormalizedItem | undefined {
  const amount = centsFromProvider(transaction.amount);
  if (amount === 0n) return undefined;
  const date = requireDate(transaction.date.slice(0, 10));
  const description = cleanDescription(transaction.description);
  const card = kind === 'credit_card';
  const nature = card ? initialCardNature({ description, amountCents: amount, providerType: transaction.type ?? null }) : undefined;
  const metadata = transaction.creditCardMetadata;
  const at = occurredAt(transaction.date);
  const fact: NormalizedFact = {
    description, date,
    amountCents: card ? cardSignedCents({ amountCents: amount }, nature!) : amount,
    ...(at ? { occurredAt: at } : {}),
    ...(text(transaction.category, 120) ? { providerCategory: text(transaction.category, 120)! } : {}),
    ...(transaction.operationType ? { operationType: transaction.operationType.slice(0, 80) } : {}),
    ...(text(transaction.merchant, 120) ? { merchant: text(transaction.merchant, 120)! } : {}),
    ...(card && metadata?.billId ? { billExternalId: metadata.billId } : {}),
    ...(card && metadata?.installmentNumber && metadata.totalInstallments && metadata.installmentNumber <= metadata.totalInstallments
      ? { installment: { number: metadata.installmentNumber, total: metadata.totalInstallments } } : {}),
    ...(card && metadata?.originalTransactionId ? { originalExternalId: metadata.originalTransactionId } : {})
  };
  return { externalId: transaction.id, payload: transaction, fact };
}
