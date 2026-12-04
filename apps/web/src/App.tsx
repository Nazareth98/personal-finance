import { BrandMark, Card } from '@personal-finance/ui';
import { AuthGate } from './auth/AuthGate';
import { createSupabaseClient, SupabaseAuthGateway } from './auth/supabase-auth';
import { DashboardApp } from './DashboardApp';
import { V3TransitionLedgerRepository } from './ledger/v3-transition-ledger';
import { SupabaseConnectionsRepository } from './integrations/supabase-connections';
import { SupabaseV3LedgerRepository } from './v3/supabase-v3';

const demoMode = import.meta.env.MODE === 'test';
const supabase = demoMode ? null : createSupabaseClient();
const authGateway = supabase ? new SupabaseAuthGateway(supabase) : null;
const ledgerRepository = supabase ? new V3TransitionLedgerRepository(supabase) : undefined;
const connectionsRepository = supabase ? new SupabaseConnectionsRepository(supabase) : undefined;
const v3Repository = supabase ? new SupabaseV3LedgerRepository(supabase) : undefined;

export default function App() {
  if (demoMode) return <DashboardApp />;

  if (!authGateway) return <main className="auth-page">
    <Card className="auth-card">
      <BrandMark size={40} className="brand-mark" />
      <h1>Configuração necessária</h1>
      <p className="auth-copy">Defina a URL e a chave pública do Supabase para habilitar o acesso.</p>
    </Card>
  </main>;

  return <AuthGate gateway={authGateway}>
    {(_, signOut) => <DashboardApp onSignOut={signOut} ledgerRepository={ledgerRepository} connectionsRepository={connectionsRepository} v3Repository={v3Repository} />}
  </AuthGate>;
}
