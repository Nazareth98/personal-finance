import type { SupabaseClient } from '@supabase/supabase-js';
import type { ManualPlan, OwnerDecision, SnapshotJson } from '@personal-finance/application';
import type { Budget, FixedItem, SavingsBox } from '@personal-finance/domain/v3';
import { loadV3Snapshot } from '../ledger/v3-snapshot';
import type { V3LedgerRepository } from './contracts';

export class SupabaseV3LedgerRepository implements V3LedgerRepository {
  constructor(private readonly client: SupabaseClient) {}

  loadSnapshot(): Promise<SnapshotJson> { return loadV3Snapshot(this.client); }

  async loadSavingsBoxes(): Promise<SavingsBox[]> {
    const { data, error } = await this.client.from('savings_boxes')
      .select('id,name,opening_balance_cents,target_cents,target_date,monthly_contribution_cents').is('archived_at', null).order('name');
    if (error) throw error;
    type Row = { id: string; name: string; opening_balance_cents: number | string; target_cents: number | string | null; target_date: string | null; monthly_contribution_cents: number | string | null };
    return ((data ?? []) as Row[]).map(row => ({ id: row.id, name: row.name, openingBalanceCents: BigInt(row.opening_balance_cents),
      ...(row.target_cents !== null ? { targetCents: BigInt(row.target_cents) } : {}), ...(row.target_date ? { targetDate: row.target_date } : {}),
      ...(row.monthly_contribution_cents !== null ? { monthlyContributionCents: BigInt(row.monthly_contribution_cents) } : {}) }));
  }

  async loadBudgets(): Promise<Budget[]> {
    const { data, error } = await this.client.from('budgets').select('category_id,monthly_limit_cents');
    if (error) throw error;
    return ((data ?? []) as { category_id: string; monthly_limit_cents: number | string }[]).map(row => ({ categoryId: row.category_id, monthlyLimitCents: BigInt(row.monthly_limit_cents) }));
  }

  async loadRecurringIncomeCategories(): Promise<string[]> {
    const { data, error } = await this.client.from('categories').select('id').eq('recurring_income', true);
    if (error) throw error;
    return ((data ?? []) as { id: string }[]).map(row => row.id);
  }

  async saveBudget(categoryId: string, monthlyLimitCents: bigint | null): Promise<void> {
    const { error } = await this.client.rpc('set_budget', { p_category_id: categoryId, p_monthly_limit_cents: monthlyLimitCents === null ? null : monthlyLimitCents.toString() });
    if (error) throw error;
  }

  async saveFixedItem(item: Omit<FixedItem, 'id'> & { id?: string }): Promise<string> {
    const { data, error } = await this.client.rpc('save_fixed_item', { p_id: item.id ?? null, p_name: item.name, p_nature: item.nature, p_category_id: item.categoryId ?? null,
      p_match_key: item.matchKey, p_expected_cents: item.expectedCents === undefined ? null : item.expectedCents.toString(), p_ended_at: item.endedAt ?? null });
    if (error) throw error;
    return String(data ?? item.id);
  }

  async saveSavingsBox(box: Omit<SavingsBox, 'id'> & { id?: string }): Promise<void> {
    const { error } = await this.client.rpc('save_savings_box', { p_id: box.id ?? null, p_name: box.name, p_opening_balance_cents: box.openingBalanceCents.toString(),
      p_target_cents: box.targetCents?.toString() ?? null, p_target_date: box.targetDate ?? null, p_monthly_contribution_cents: box.monthlyContributionCents?.toString() ?? null });
    if (error) throw error;
  }

  async archiveSavingsBox(id: string): Promise<void> {
    const { error } = await this.client.rpc('set_savings_box_archived', { p_id: id, p_archived: true });
    if (error) throw error;
  }

  async setCardCycle(accountId: string, closingDay: number, dueDay: number, limitCents?: bigint): Promise<void> {
    const { error } = await this.client.rpc('set_card_cycle', { p_account_id: accountId, p_closing_day: closingDay, p_due_day: dueDay,
      p_limit_cents: limitCents === undefined ? null : limitCents.toString() });
    if (error) throw error;
  }

  async exportRules(): Promise<unknown> {
    const { data, error } = await this.client.rpc('export_classification_rules');
    if (error) throw error;
    return data;
  }

  async setStatementSettled(cardAccountId: string, competence: string, settled: boolean): Promise<void> {
    const { error } = await this.client.rpc('set_statement_settled', { p_card_account_id: cardAccountId, p_competence: competence, p_settled: settled });
    if (error) throw error;
  }

  async recordDecisions(rows: readonly OwnerDecision[]): Promise<void> {
    if (!rows.length) return;
    const { error } = await this.client.rpc('record_decisions', { p_items: rows });
    if (error) throw error;
  }

  async saveAlias(categoryId: string, value: string, weightBasisPoints: number): Promise<void> {
    const { error } = await this.client.rpc('save_classification_rule',
      { p_category_id: categoryId, p_kind: 'alias', p_value: value, p_weight_bp: weightBasisPoints, p_origin: 'feedback' });
    if (error) throw error;
  }

  async createManualEntries(plan: ManualPlan): Promise<void> {
    const { error } = await this.client.rpc('create_manual_entries', { p_facts: plan.facts, p_decisions: plan.decisions });
    if (error) throw error;
  }

  async deleteManualFact(factId: string): Promise<void> {
    const { error } = await this.client.rpc('delete_manual_fact', { p_fact_id: factId });
    if (error) throw error;
  }
}
