import type { SupabaseClient } from '@supabase/supabase-js';
import type { OwnerDecision, SnapshotJson } from '@personal-finance/application';
import { loadV3Snapshot } from '../ledger/v3-snapshot';
import type { V3LedgerRepository } from './contracts';

export class SupabaseV3LedgerRepository implements V3LedgerRepository {
  constructor(private readonly client: SupabaseClient) {}

  loadSnapshot(): Promise<SnapshotJson> { return loadV3Snapshot(this.client); }

  async loadSavingsBoxes(): Promise<{ id: string; name: string }[]> {
    const { data, error } = await this.client.from('savings_boxes').select('id,name').is('archived_at', null).order('name');
    if (error) throw error;
    return (data ?? []) as { id: string; name: string }[];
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
}
