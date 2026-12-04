import type { ReactNode } from 'react';
import type { ConnectionsState } from '../integrations/useConnections';
import type { LedgerState } from '../ledger/useLedger';
import type { V3LedgerState } from '../v3/useV3Ledger';

export type PageProps = {
  ledger?: LedgerState;
  connections?: ConnectionsState;
  /** Livro v3 (V3-010/V3-013): telas já migradas leem daqui. */
  v3?: V3LedgerState;
  headerAction?: ReactNode;
  /** Conteúdo logo abaixo do título (ex.: Primeiros passos na Visão geral, D-067). */
  intro?: ReactNode;
};
