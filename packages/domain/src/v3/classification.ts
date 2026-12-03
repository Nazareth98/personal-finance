/** R10 — Classificação: regras do dono, pontuação 90/70, aprendizado e explicação (CLA-01…06). */
import type { Entry } from './ledger.ts';
import type { Nature } from './natures.ts';
import { normalizeText, textTokens } from './text.ts';

export const classifierVersion = 'rules-v3';
export type EvidenceKind = 'merchant' | 'alias' | 'token' | 'account' | 'nature';
export type ClassificationRule = { id: string; categoryId: string; kind: EvidenceKind; value: string; weightBasisPoints: number; origin?: 'feedback' | 'manual' };
export type Candidate = { description: string; merchant?: string; accountId: string; nature: Nature };
export type Evidence = { ruleId: string; kind: EvidenceKind; value: string; weightBasisPoints: number };
export type Classification = {
  categoryId?: string;
  confidenceBasisPoints: number;
  status: 'automatic' | 'suggested' | 'uncategorized';
  /** CLA-06: o suficiente para reproduzir o resultado. */
  explanation: { normalizedDescription: string; evidence: Evidence[]; version: string };
};

function matches(rule: ClassificationRule, candidate: Candidate, normalized: string, tokens: Set<string>): boolean {
  if (rule.kind === 'account') return candidate.accountId === rule.value;
  if (rule.kind === 'nature') return candidate.nature === rule.value;
  const value = normalizeText(rule.value);
  if (!value) return false;
  if (rule.kind === 'merchant') return normalizeText(candidate.merchant ?? '') === value;
  if (rule.kind === 'alias') return normalized === value;
  return tokens.has(value);
}

/** CLA-02: soma dos pesos por categoria (máx. 100%); ≥ 90% automática, 70–89% sugerida; empate no topo → sem categoria. */
export function classify(candidate: Candidate, rules: readonly ClassificationRule[]): Classification {
  const normalized = normalizeText(candidate.description);
  const tokens = new Set(textTokens(candidate.description));
  const byCategory = new Map<string, Evidence[]>();
  for (const rule of rules) {
    if (!Number.isInteger(rule.weightBasisPoints) || rule.weightBasisPoints < 1 || rule.weightBasisPoints > 10000) throw new RangeError('Peso da regra inválido.');
    if (!matches(rule, candidate, normalized, tokens)) continue;
    byCategory.set(rule.categoryId, [...(byCategory.get(rule.categoryId) ?? []), { ruleId: rule.id, kind: rule.kind, value: rule.value, weightBasisPoints: rule.weightBasisPoints }]);
  }
  const ranked = [...byCategory].map(([categoryId, evidence]) => ({ categoryId, evidence, score: Math.min(10000, evidence.reduce((total, item) => total + item.weightBasisPoints, 0)) }))
    .sort((a, b) => b.score - a.score || a.categoryId.localeCompare(b.categoryId));
  const [winner, second] = ranked;
  const none: Classification = { confidenceBasisPoints: 0, status: 'uncategorized', explanation: { normalizedDescription: normalized, evidence: [], version: classifierVersion } };
  if (!winner || (second && second.score === winner.score)) return none;
  const status = winner.score >= 9000 ? 'automatic' : winner.score >= 7000 ? 'suggested' : 'uncategorized';
  return { ...(status === 'uncategorized' ? {} : { categoryId: winner.categoryId }), confidenceBasisPoints: winner.score, status,
    explanation: { normalizedDescription: normalized, evidence: winner.evidence, version: classifierVersion } };
}

/** CLA-03: confirmar cria (ou move) o alias da descrição com peso 90%. */
export function learnAlias(rules: readonly ClassificationRule[], description: string, categoryId: string, newId: string): ClassificationRule[] {
  const alias = normalizeText(description);
  if (!alias) return [...rules];
  const kept = rules.filter(rule => !(rule.kind === 'alias' && normalizeText(rule.value) === alias));
  return [...kept, { id: newId, categoryId, kind: 'alias', value: alias, weightBasisPoints: 9000, origin: 'feedback' }];
}

/** Mesma descrição normalizada e mesmo efeito: o “igual” da Revisão e dos fixos. */
export const isSimilar = (a: Pick<Entry, 'description' | 'effect' | 'id'>, b: Pick<Entry, 'description' | 'effect' | 'id'>): boolean =>
  a.id !== b.id && a.effect === b.effect && normalizeText(a.description) !== '' && normalizeText(a.description) === normalizeText(b.description);

/**
 * CLA-03/CLA-04: quem muda ao confirmar a categoria de `target`.
 * - `onlyThis`: os iguais não confirmados recebem a categoria como automática (`automatic`).
 * - `allSimilar`: os iguais ficam confirmados; os confirmados em outra categoria só se `includeConfirmedElsewhere`.
 */
export function confirmationPlan(entries: readonly Entry[], target: Entry, categoryId: string, scope: 'onlyThis' | 'allSimilar', includeConfirmedElsewhere = false):
  { confirm: string[]; automatic: string[] } {
  const similar = entries.filter(entry => isSimilar(entry, target));
  const open = similar.filter(entry => entry.categoryState !== 'confirmed');
  const elsewhere = similar.filter(entry => entry.categoryState === 'confirmed' && entry.categoryId !== categoryId);
  if (scope === 'onlyThis') return { confirm: [target.factId], automatic: open.map(entry => entry.factId) };
  return { confirm: [target.factId, ...open.map(entry => entry.factId), ...(includeConfirmedElsewhere ? elsewhere.map(entry => entry.factId) : [])], automatic: [] };
}

/** CLA-06: regras e correções exportáveis (JSON estável, sem ids internos de banco). */
export function exportRules(rules: readonly ClassificationRule[]): string {
  const rows = rules.map(({ categoryId, kind, value, weightBasisPoints, origin }) => ({ categoryId, kind, value, weightBasisPoints, origin: origin ?? 'manual' }))
    .sort((a, b) => a.categoryId.localeCompare(b.categoryId) || a.kind.localeCompare(b.kind) || a.value.localeCompare(b.value));
  return JSON.stringify({ version: classifierVersion, rules: rows }, null, 2);
}
