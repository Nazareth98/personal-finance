import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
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

/**
 * V3-023: o banco ainda é da versão 2? O app v3 lê `profile` (view da v3). Num banco da v2 essa tabela não existe e o
 * PostgREST responde PGRST205 antes de qualquer permissão, então dá para saber sem login. Erro de rede não conta.
 */
async function databaseIsV2(client: SupabaseClient): Promise<boolean> {
  const { error } = await client.from('profile').select('id').limit(1);
  return error?.code === 'PGRST205';
}

function PendingUpgrade() {
  return <main className="auth-page">
    <Card className="auth-card upgrade-card">
      <BrandMark size={40} className="brand-mark" />
      <h1>Atualização pendente</h1>
      <p className="auth-copy">O Balanço foi atualizado para a versão 3, que usa um banco de dados novo. Seus dados continuam guardados no
        banco atual: nada foi apagado.</p>
      <p className="auth-copy">Para voltar a usar, siga o guia <strong>Virada para a v3</strong>: no GitHub da sua cópia do projeto, abra
        <code> docs/VIRADA_V3.md</code>. Leva cerca de uma hora, com pausas para o banco sincronizar.</p>
      <p className="auth-copy muted">Se outra pessoa instalou o app para você, peça ajuda a ela.</p>
    </Card>
  </main>;
}

export default function App() {
  const [schema, setSchema] = useState<'checking' | 'ok' | 'v2'>(supabase ? 'checking' : 'ok');
  useEffect(() => {
    if (!supabase) return;
    let alive = true;
    databaseIsV2(supabase).then(v2 => { if (alive) setSchema(v2 ? 'v2' : 'ok'); }, () => { if (alive) setSchema('ok'); });
    return () => { alive = false; };
  }, []);
  if (demoMode) return <DashboardApp />;
  if (schema === 'v2') return <PendingUpgrade />;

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
