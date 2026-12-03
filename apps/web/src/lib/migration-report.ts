import { buildLedger } from '@personal-finance/domain/v3';
import { compareTotals, fromSnapshotJson, type SnapshotJson, type TotalDiff, type V2Total } from '@personal-finance/application';

/** O que o banco guarda da última importação da v2 (`v2_import_report`). */
export type StoredImport = {
  applied_at: string;
  report: { category_unmatched?: number; nature_unmatched?: number; fixed_unmatched?: number; category?: number; nature?: number; fixed?: number };
  totals: V2Total[];
};

export type MigrationReport = {
  appliedAt: string;
  applied: { category: number; nature: number; fixed: number };
  unmatched: { category: number; nature: number; fixed: number };
  /** Meses com histórico completo nas duas versões. */
  months: string[];
  /** Diferenças por mês, categoria e efeito, da maior para a menor. */
  diffs: TotalDiff[];
};

/**
 * MIG-03 na web: calcula o livro v3 pelo domínio e compara com os totais que a v2 mostrava. O primeiro mês da v3 fica
 * de fora porque o banco só devolve o histórico a partir de um dia no meio dele.
 */
export function buildMigrationReport(stored: StoredImport, snapshot: SnapshotJson): MigrationReport {
  const ledger = fromSnapshotJson(snapshot);
  const entries = buildLedger({ accounts: ledger.accounts, facts: ledger.facts, decisions: ledger.decisions, categories: ledger.categories });
  const v3Months = [...new Set(entries.map(entry => entry.competence))].sort();
  const v2Months = new Set(stored.totals.map(([competence]) => competence));
  const months = v3Months.slice(1).filter(month => v2Months.has(month));
  return {
    appliedAt: stored.applied_at,
    applied: { category: stored.report.category ?? 0, nature: stored.report.nature ?? 0, fixed: stored.report.fixed ?? 0 },
    unmatched: { category: stored.report.category_unmatched ?? 0, nature: stored.report.nature_unmatched ?? 0, fixed: stored.report.fixed_unmatched ?? 0 },
    months,
    diffs: compareTotals(stored.totals, entries, { months: new Set(months) })
  };
}
