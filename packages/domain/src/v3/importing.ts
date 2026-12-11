/**
 * Importação: como um item do provedor vira fato e qual a natureza inicial dele (CON-01, CON-02, IMP-02…07, GER-04).
 * Só regras genéricas e reconhecedores por banco; nada de nome de pessoa.
 */
import type { Cents } from './core.ts';
import type { Nature } from './natures.ts';
import { hasPhrase, normalizeText } from './text.ts';

export type AccountKind = 'checking' | 'savings' | 'investment' | 'credit_card';

/** GER-04: chave única de um item do provedor; chegar de novo nunca cria outro fato. */
export const externalKey = (provider: 'pluggy', externalId: string): string => `${provider}:${externalId}`;

/** Valor do provedor (número ou texto decimal) em centavos, sem ponto flutuante na conta. */
export function centsFromProvider(value: number | string): Cents {
  const decimal = typeof value === 'number' ? value.toFixed(2) : value.trim().replace(',', '.');
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(decimal);
  if (!match) throw new RangeError(`Valor do provedor inválido: ${value}`);
  const cents = BigInt(match[2]!) * 100n + BigInt((match[3] ?? '').padEnd(2, '0'));
  return match[1] === '-' ? -cents : cents;
}

/** CON-01 */
export function accountKind(type: string | null | undefined, subtype: string | null | undefined): AccountKind {
  const text = `${type ?? ''} ${subtype ?? ''}`.toUpperCase();
  if (text.includes('CREDIT')) return 'credit_card';
  if (text.includes('SAVING')) return 'savings';
  if (text.includes('INVEST')) return 'investment';
  return 'checking';
}

export type Bank = { id: number; name: string; aliases?: readonly string[] };
/** Bancos com conector conhecido; amplie a lista ao conectar outro banco por agregador. */
export const knownBanks: readonly Bank[] = [
  { id: 201, name: 'Itaú' }, { id: 219, name: 'Caixa Econômica Federal' }, { id: 203, name: 'Bradesco' },
  { id: 208, name: 'Santander' }, { id: 211, name: 'Banco do Brasil' }, { id: 212, name: 'Nubank', aliases: ['nu pagamentos', 'nu financeira', 'nuconta'] },
  { id: 215, name: 'Banco Inter' }, { id: 226, name: 'C6 Bank' }, { id: 214, name: 'BTG Pactual' },
  { id: 206, name: 'Mercado Pago' }, { id: 202, name: 'XP Investimentos' }
];
const genericWords = new Set(['banco', 'bank', 'conta', 'cartao', 'de', 'do', 'da', 'economica', 'federal']);
const ownWord = (bank: Bank) => normalizeText(bank.name).split(' ').find(word => word.length >= 2 && !genericWords.has(word));

/** CON-02: banco pelo nome da conta; mais de um possível → nenhum. */
export function bankFromAccountName(accountName: string, banks: readonly Bank[] = knownBanks): Bank | undefined {
  const name = normalizeText(accountName);
  const byAlias = banks.filter(bank => bank.aliases?.some(alias => hasPhrase(name, alias)));
  if (byAlias.length === 1) return byAlias[0];
  const words = new Set(name.split(' '));
  const matches = banks.filter(bank => { const word = ownWord(bank); return word !== undefined && words.has(word); });
  return matches.length === 1 ? matches[0] : undefined;
}

/** CON-02: cartão sem banco no nome herda o banco da conta que paga a fatura dele (o primeiro com evidência). */
export const inheritedCardBank = (cardBank: Bank | undefined, payingAccountBanks: readonly (Bank | undefined)[]): Bank | undefined =>
  cardBank ?? payingAccountBanks.find(Boolean);

/** IMP-02 */
export function cleanDescription(value: string | null | undefined): string {
  const text = value?.replace(/\s+/g, ' ').trim();
  return (text || 'Lançamento importado').slice(0, 120);
}

/** IMP-07: instante UTC só quando o provedor manda hora; sem hora, nada (a tela mostra só a data). */
export function occurredAt(value: string): string | undefined {
  if (!/T\d{2}:\d{2}/.test(value)) return undefined;
  const instant = new Date(value);
  return Number.isNaN(instant.getTime()) ? undefined : instant.toISOString();
}

export type ProviderText = { description?: string | null; providerCategory?: string | null; operationType?: string | null };
const evidenceOf = (item: ProviderText) => normalizeText(`${item.providerCategory ?? ''} ${item.operationType ?? ''} ${item.description ?? ''}`);
const savingsWords = /\b(?:cofrinhos?|caixinhas?|reservas?|savings?|rdb|cdb|lci|lca|tesouro|investimentos?)\b/;
const cardPaymentWords = /\b(?:credit card payment|pagamento (?:de )?fatura|pagamento (?:de )?cartao)\b/;

/** IMP-03 (e IMP-04: “transferência” do provedor não muda nada aqui; só a evidência de titularidade, LIV-02). */
export function initialAccountNature(item: ProviderText & { amountCents: Cents }): Nature {
  if (item.amountCents === 0n) throw new RangeError('Lançamento não pode ser zero.');
  const text = evidenceOf(item);
  if (cardPaymentWords.test(text)) return 'card_payment';
  const inflow = item.amountCents > 0n;
  if (inflow && /\bvalor recebido de investimentos?\b/.test(text)) return 'savings_withdrawal';
  if (inflow && savingsWords.test(text) && /\b(?:resgate|withdrawal)\b/.test(text)) return 'savings_withdrawal';
  if (!inflow && savingsWords.test(text) && /\b(?:aporte|aplicacao|deposito)\b/.test(text)) return 'savings_contribution';
  return inflow ? 'income' : 'expense';
}

/** Linha informativa do cartão que repete o total anterior (IMP-05.1). */
export const isStatementCarryover = (description: string): boolean =>
  /\b(?:total da fatura anterior|saldo (?:da )?fatura anterior|saldo anterior da fatura)\b/.test(normalizeText(description));

/**
 * IMP-05: crédito/débito pelo tipo do provedor; sem tipo, pelo sinal (no cartão, o provedor manda a compra positiva e o
 * crédito negativo, ou informa `CREDIT`).
 */
export function initialCardNature(item: ProviderText & { amountCents: Cents; providerType?: string | null }): Nature {
  if (item.amountCents === 0n) throw new RangeError('Lançamento não pode ser zero.');
  const description = item.description ?? '';
  if (isStatementCarryover(description)) return 'adjustment';
  const credit = item.providerType ? item.providerType.toUpperCase() === 'CREDIT' : item.amountCents < 0n;
  // “PAG*LOJA” é estabelecimento: só “pagamento/pagto/pgto” como palavra inteira é espelho do pagamento. A Caixa manda
  // “AUT. PGTO. BOLETO REGISTRADO” (autorização do pagamento do boleto da fatura): o “aut” antes não muda o sentido.
  if (credit && (/^(?:aut )?(?:pagamento|pagto|pgto)\b/.test(normalizeText(description)) || cardPaymentWords.test(evidenceOf(item)))) return 'adjustment';
  return credit ? 'refund' : 'expense';
}

/** No cartão, o sinal guardado segue a conta: compra negativa (sai dinheiro), estorno positivo (IMP-05). */
export function cardSignedCents(item: { amountCents: Cents; providerType?: string | null }, nature: Nature): Cents {
  const magnitude = item.amountCents < 0n ? -item.amountCents : item.amountCents;
  return nature === 'expense' ? -magnitude : magnitude;
}

/** IMP-06: reconhecedores por banco. Cada um devolve a decisão automática e o motivo. */
export type Recognition = { categoryId: string; confidence: number; reason: string };
export function recognizeByBank(item: { description: string; amountCents: Cents; bankId?: number }): Recognition | undefined {
  const text = normalizeText(item.description);
  // Itaú: salário em conta corrente.
  if (item.bankId === 201 && item.amountCents > 0n && /(^| )(salario|pagto salario|folha pagamento|credito salario)( |$)/.test(text)) {
    return { categoryId: 'salary', confidence: 9500, reason: 'IMP-06:itau-salario' };
  }
  return undefined;
}

/** IMP-06/LIV-04: lado do “Pix pago com cartão” na conta corrente (Itaú e Nubank). */
export function cardFundedPixSide(description: string): 'out' | 'in' | undefined {
  const text = normalizeText(description);
  if (/^pix enviado com cartao\b/.test(text)) return 'out';
  if (/^credito liberado para pix\b/.test(text) || /^valor adicionado na conta por cartao de credito\b/.test(text)) return 'in';
  return undefined;
}

/** LIV-02: descrição de Pix ou transferência (inclui “Transferência recebida | NOME” do Nubank). */
export const isTransferText = (description: string): boolean => /(^| )(pix|transferencia|transf)( |$)/.test(normalizeText(description));
