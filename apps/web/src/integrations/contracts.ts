import type { SnapshotJson } from '@personal-finance/application';
import type { StoredImport } from '../lib/migration-report';
export type PluggyConnectionStatus = 'pending' | 'updating' | 'ready' | 'error' | 'login_required';
export type PluggyConnection = {
  id: string;
  institutionName: string;
  /** V3-028: banco das contas desta conexão (pelo MeuPluggy, a conexão em si se chama “MeuPluggy”). */
  bankId?: number;
  status: PluggyConnectionStatus;
  lastSourceUpdatedAt?: string;
  lastAttemptAt?: string;
  lastSuccessAt?: string;
  lastError?: string;
};
export type SyncRun = {
  id: string;
  connectionId: string;
  status: 'pending' | 'running' | 'succeeded' | 'failed';
  trigger: 'initial' | 'manual' | 'webhook' | 'resume';
  /** v3: itens brutos recebidos do provedor na execução. */
  itemsReceived?: number;
  importedAccounts: number;
  importedTransactions: number;
  skippedTransactions: number;
  createdAt: string;
};
/** D-064: o app só sabe se há chaves guardadas, o final do Client ID e quando foram testadas. O segredo nunca chega aqui. */
export type PluggyCredentialsStatus = { configured: boolean; clientIdSuffix?: string; testedAt?: string };
/** V3-025: atualização automática pelo webhook do Pluggy. O segredo nunca chega aqui depois de criado. */
export type WebhookStatus = { configured: boolean; mode?: 'api' | 'manual'; configuredAt?: string; lastEventAt?: string; lastEventType?: string;
  lastEventStatus?: 'received' | 'processing' | 'processed' | 'failed' | 'ignored'; events7d: number };
/** Resposta ao ligar: no modo manual, o que cadastrar no painel do Pluggy (o segredo aparece só aqui). */
export type WebhookSetup = { mode: 'api'; url: string } | { mode: 'manual'; url: string; headerName: string; secret: string; event: string };
export type ConnectionsData = { connections: PluggyConnection[]; runs: SyncRun[]; credentials?: PluggyCredentialsStatus; webhook?: WebhookStatus };
/** Motivo legível de uma falha ao salvar as chaves (D-064). */
export type PluggyCredentialsError = 'format' | 'rejected' | 'unavailable';

export interface ConnectionsRepository {
  load(): Promise<ConnectionsData>;
  createConnectToken(): Promise<string>;
  syncConnection(connectionId: string): Promise<void>;
  syncItem(itemId: string): Promise<void>;
  /** Testa no Pluggy e guarda no cofre do backend. Lança `Error(PluggyCredentialsError)`. */
  saveCredentials(clientId: string, clientSecret: string): Promise<PluggyCredentialsStatus>;
  /** V3-011: última importação da v2 aplicada nesta instância (null se não houve). */
  loadV2Import?(): Promise<StoredImport | null>;
  /** V3-011: livro v3 inteiro, para conferir os totais com a v2 no domínio. */
  loadLedgerSnapshot?(): Promise<SnapshotJson>;
  /** V3-025: liga ou religa (segredo novo) o webhook do Pluggy. */
  setupWebhook?(): Promise<WebhookSetup>;
}
