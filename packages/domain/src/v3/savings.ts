/** Caixinhas: saldo pelos vínculos e o aporte que você define (CAI-01…04). */
import { abs, ceilDiv, competenceOfDate, monthsBetween, sum, type Cents, type Competence, type IsoDate } from './core.ts';
import type { Entry } from './ledger.ts';

export type SavingsBox = { id: string; name: string; openingBalanceCents: Cents; targetCents?: Cents; targetDate?: IsoDate; monthlyContributionCents?: Cents };

const movementsOf = (entries: readonly Entry[], boxId: string) =>
  entries.filter(entry => entry.link.savingsBoxId === boxId && (entry.nature === 'savings_contribution' || entry.nature === 'savings_withdrawal'));

/** CAI-01: saldo = inicial + aportes − resgates vinculados. */
export function boxBalance(box: SavingsBox, entries: readonly Entry[]): Cents {
  return movementsOf(entries, box.id).reduce((total, entry) => total + (entry.nature === 'savings_contribution' ? abs(entry.amountCents) : -abs(entry.amountCents)), box.openingBalanceCents);
}

/** CAI-01: vincular este movimento deixaria o saldo negativo? Então é recusado. */
export function linkProblem(box: SavingsBox, entries: readonly Entry[], movement: Entry): string | undefined {
  const after = boxBalance(box, [...entries.filter(entry => entry.id !== movement.id), { ...movement, link: { ...movement.link, savingsBoxId: box.id } }]);
  return after < 0n ? 'O resgate deixaria a caixinha com saldo negativo.' : undefined;
}

export type BoxProjection = {
  balanceCents: Cents;
  /** Meses até a data-alvo, incluindo o atual. */
  months: number;
  projectedCents?: Cents;
  reaches?: boolean;
  /** “Faltariam R$ X” na data-alvo com o aporte definido. */
  shortfallCents?: Cents;
  /** Aporte mensal necessário para chegar (arredondado para cima). */
  neededMonthlyCents?: Cents;
};

/**
 * CAI-03: projeção na data-alvo = saldo + aporte × meses (incluindo o atual). Chega se ≥ meta; senão, a falta e o aporte
 * necessário (falta ÷ meses, para cima). Sem aporte definido, só o necessário.
 */
export function projectBox(box: SavingsBox, entries: readonly Entry[], today: IsoDate): BoxProjection {
  const balanceCents = boxBalance(box, entries);
  if (box.targetCents === undefined || !box.targetDate) return { balanceCents, months: 0 };
  const months = Math.max(0, monthsBetween(competenceOfDate(today), competenceOfDate(box.targetDate)) + 1);
  const remaining = box.targetCents > balanceCents ? box.targetCents - balanceCents : 0n;
  const neededMonthlyCents = months ? ceilDiv(remaining, BigInt(months)) : remaining;
  if (box.monthlyContributionCents === undefined) return { balanceCents, months, neededMonthlyCents };
  const projectedCents = balanceCents + box.monthlyContributionCents * BigInt(months);
  const reaches = projectedCents >= box.targetCents;
  return { balanceCents, months, projectedCents, reaches, neededMonthlyCents, ...(reaches ? {} : { shortfallCents: box.targetCents - projectedCents }) };
}

/** CAI-04: aporte que entra no plano do mês: o definido, até a data-alvo (sem data, sempre). */
export function plannedContribution(box: SavingsBox, competence: Competence): Cents {
  if (!box.monthlyContributionCents) return 0n;
  return !box.targetDate || competence <= competenceOfDate(box.targetDate) ? box.monthlyContributionCents : 0n;
}

export const plannedContributions = (boxes: readonly SavingsBox[], competence: Competence): Cents => sum(boxes.map(box => plannedContribution(box, competence)));
