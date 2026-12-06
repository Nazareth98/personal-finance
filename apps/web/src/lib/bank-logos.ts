import { bankFromAccountName, knownBanks } from '@personal-finance/domain/v3';

/**
 * V3-024: logo local por banco. As imagens ficam em `src/assets/banks/<id do banco>.<svg|png|webp>`; o Vite empacota
 * as que existirem. Sem rede de terceiros: funciona offline e não conta a ninguém quais bancos você usa.
 */
const files = import.meta.glob('../assets/banks/*.{svg,png,webp}', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const byId = new Map(Object.entries(files).flatMap(([path, url]) => {
  const id = Number(path.split('/').pop()!.split('.')[0]);
  return Number.isInteger(id) ? [[id, url] as const] : [];
}));

export const bankLogoUrl = (bankId?: number): string | undefined => (bankId === undefined ? undefined : byId.get(bankId));
export const bankName = (bankId?: number): string | undefined => knownBanks.find(bank => bank.id === bankId)?.name;

/** Banco da conta: o `bank_id` da sincronização ou, sem ele, o nome que a conta tem no app (ex.: renomeada na v2). */
export const bankIdOf = (bankId: number | null | undefined, accountName: string): number | undefined =>
  bankId ?? bankFromAccountName(accountName)?.id;
