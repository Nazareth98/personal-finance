/**
 * MIG-03: conferência da migração. Compara os totais que a v2 mostrava (exportados) com os da v3 pelas regras novas,
 * por competência, efeito e categoria. A diferença não é erro por si: o relatório aponta quanto mudou e onde.
 */
import { abs, type Entry } from '../../domain/src/v3/index.ts';

export type V2Total = [competence: string, effect: 'income' | 'expense', category: string, cents: string];
export type TotalDiff = { competence: string; effect: 'income' | 'expense'; category: string; v2Cents: bigint; v3Cents: bigint; diffCents: bigint };

const keyOf = (competence: string, effect: string, category: string) => `${competence}|${effect}|${category}`;

/** Totais da v3 no mesmo formato da v2: soma assinada dos lançamentos com efeito de receita ou despesa. */
export function v3Totals(entries: readonly Entry[]): Map<string, bigint> {
  const totals = new Map<string, bigint>();
  for (const entry of entries) {
    if (entry.effect === 'neutral') continue;
    const category = entry.categoryState !== 'none' && entry.categoryId ? entry.categoryId : 'uncategorized';
    const key = keyOf(entry.competence, entry.effect, category);
    totals.set(key, (totals.get(key) ?? 0n) + entry.amountCents);
  }
  return totals;
}

/** Diferenças acima da tolerância (padrão: R$ 0,00), da maior para a menor; meses fora de `months` ficam de fora. */
export function compareTotals(v2: readonly V2Total[], entries: readonly Entry[], options: { months?: ReadonlySet<string>; toleranceCents?: bigint } = {}): TotalDiff[] {
  const v3 = v3Totals(entries);
  const v2Map = new Map(v2.map(([competence, effect, category, cents]) => [keyOf(competence, effect, category), BigInt(cents)]));
  const keys = new Set([...v2Map.keys(), ...v3.keys()]);
  const diffs: TotalDiff[] = [];
  for (const key of keys) {
    const [competence, effect, category] = key.split('|') as [string, 'income' | 'expense', string];
    if (options.months && !options.months.has(competence)) continue;
    const v2Cents = v2Map.get(key) ?? 0n;
    const v3Cents = v3.get(key) ?? 0n;
    const diffCents = v3Cents - v2Cents;
    if (abs(diffCents) > (options.toleranceCents ?? 0n)) diffs.push({ competence, effect, category, v2Cents, v3Cents, diffCents });
  }
  return diffs.sort((a, b) => (abs(b.diffCents) > abs(a.diffCents) ? 1 : abs(b.diffCents) < abs(a.diffCents) ? -1 : a.competence.localeCompare(b.competence)));
}
