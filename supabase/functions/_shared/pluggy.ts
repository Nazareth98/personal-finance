/** Cliente da API do Pluggy: implementa a porta do provedor do caso de uso de sincronização. */
import type { ProviderBill, ProviderItem, ProviderPort } from '../../../packages/application/src/index.ts';
import type { PluggyAccount, PluggyTransaction } from '../../../packages/domain/src/v3/index.ts';

const BASE_URL = 'https://api.pluggy.ai';

/** Testa as chaves como o cliente faz ao autenticar. 4xx = recusadas; outras falhas = Pluggy indisponível. */
export async function pluggyAcceptsCredentials(clientId: string, clientSecret: string): Promise<boolean> {
  const response = await fetch(`${BASE_URL}/auth`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ clientId, clientSecret }) });
  if (response.status >= 400 && response.status < 500) return false;
  if (!response.ok) throw new Error('pluggy_unavailable');
  const body = await response.json().catch(() => null) as { apiKey?: string } | null;
  return Boolean(body?.apiKey);
}

export class PluggyClient implements ProviderPort {
  private apiKey: string | undefined;
  constructor(private readonly clientId: string, private readonly clientSecret: string) {}

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    if (!this.apiKey) {
      const auth = await fetch(`${BASE_URL}/auth`, { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ clientId: this.clientId, clientSecret: this.clientSecret }) });
      if (!auth.ok) throw new Error(`pluggy_auth_${auth.status}`);
      this.apiKey = ((await auth.json()) as { apiKey?: string }).apiKey;
      if (!this.apiKey) throw new Error('pluggy_auth_invalid_response');
    }
    const response = await fetch(`${BASE_URL}${path}`, { ...init, headers: { 'content-type': 'application/json', 'x-api-key': this.apiKey, ...init.headers } });
    if (!response.ok) throw new Error(`pluggy_request_${response.status}`);
    return await response.json() as T;
  }

  createConnectToken(clientUserId: string): Promise<{ accessToken: string }> {
    return this.request('/connect_token', { method: 'POST', body: JSON.stringify({ options: { clientUserId } }) });
  }

  getItem(itemId: string): Promise<ProviderItem> {
    return this.request(`/items/${encodeURIComponent(itemId)}`);
  }

  getAccounts(itemId: string, page: number): Promise<{ results: PluggyAccount[]; totalPages?: number }> {
    return this.request(`/accounts?${new URLSearchParams({ itemId, page: String(page), pageSize: '100' })}`);
  }

  getTransactions(accountId: string, createdAtFrom: string | undefined, cursor: string | null): Promise<{ results: PluggyTransaction[]; next: string | null }> {
    if (cursor && !cursor.startsWith('?')) throw new Error('pluggy_invalid_cursor');
    const query = new URLSearchParams({ accountId });
    if (createdAtFrom) query.set('createdAtFrom', createdAtFrom);
    return this.request(`/v2/transactions${cursor ?? `?${query}`}`);
  }

  /** IMP-09: `ids` separados por vírgula, até 500 por pedido; segue o cursor até o fim. */
  async getTransactionsByIds(accountId: string, ids: readonly string[]): Promise<PluggyTransaction[]> {
    if (!ids.length) return [];
    const results: PluggyTransaction[] = [];
    let cursor: string | null = null;
    do {
      if (cursor && !cursor.startsWith('?')) throw new Error('pluggy_invalid_cursor');
      const page: { results?: PluggyTransaction[]; next?: string | null } =
        await this.request(`/v2/transactions${cursor ?? `?${new URLSearchParams({ accountId, ids: ids.join(',') })}`}`);
      results.push(...(page.results ?? []));
      cursor = page.next ?? null;
    } while (cursor);
    return results;
  }

  async getBills(accountId: string): Promise<ProviderBill[]> {
    const page = await this.request<{ results?: ProviderBill[] }>(`/bills?${new URLSearchParams({ accountId })}`);
    return page.results ?? [];
  }

  /* V3-025: webhooks. Criar e apagar pela API só funcionam com “API management” liberado pelo Pluggy (senão 403). */
  async listWebhooks(): Promise<{ id: string; url: string; event: string }[]> {
    const page = await this.request<{ results?: { id: string; url: string; event: string }[] }>('/webhooks');
    return page.results ?? [];
  }

  createWebhook(event: string, url: string, headers: Record<string, string>): Promise<{ id: string }> {
    return this.request('/webhooks', { method: 'POST', body: JSON.stringify({ event, url, headers }) });
  }

  deleteWebhook(id: string): Promise<unknown> {
    return this.request(`/webhooks/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }
}
