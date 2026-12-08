import { useState } from 'react';
import { Button, Card, Dialog, FormMessage, Icon, Input, LockIcon, OpenIcon, StatusAlertIcon, StatusOkIcon, SyncIcon, useToast } from '@personal-finance/ui';
import type { WebhookSetup, WebhookStatus } from '../integrations/contracts';
import { formatDateTime } from '../lib/demo-transactions';

type Props = { status?: WebhookStatus; onSetup: () => Promise<WebhookSetup> };
type Manual = Extract<WebhookSetup, { mode: 'manual' }>;

function CopyField({ label, value, secret = false }: { label: string; value: string; secret?: boolean }) {
  const { notify } = useToast();
  const copy = () => navigator.clipboard.writeText(value).then(
    () => notify({ message: `${label} copiado.`, tone: 'success' }),
    () => notify({ message: 'Não foi possível copiar. Selecione e copie à mão.', tone: 'error' }));
  return <div>
    <div className="webhook-card__field">
      <Input label={label} readOnly value={value} spellCheck={false} autoComplete="off" onFocus={event => event.currentTarget.select()} />
      <Button variant="secondary" aria-label={`Copiar ${label}`} onClick={() => void copy()}>Copiar</Button>
    </div>
    {secret && <p className="muted webhook-card__hint">Aparece só agora. Se perder, gere outro.</p>}
  </div>;
}

/** V3-025: passo a passo no painel do Pluggy quando a API não deixa o app criar o webhook sozinho. */
function ManualSteps({ setup, onDone }: { setup: Manual; onDone: () => void }) {
  return <div className="webhook-card__manual">
    <ol className="pluggy-guide">
      <li><span className="pluggy-guide__number" aria-hidden="true">1</span><div><strong>Abra o painel do Pluggy</strong>
        <p className="muted">Entre com a mesma conta do MeuPluggy, abra a sua aplicação e vá em <strong>Webhooks</strong>.</p>
        <a href="https://dashboard.pluggy.ai" target="_blank" rel="noreferrer" className="pluggy-guide__link">dashboard.pluggy.ai<Icon icon={OpenIcon} size="sm" /><span className="ui-sr-only"> (abre em nova aba)</span></a></div></li>
      <li><span className="pluggy-guide__number" aria-hidden="true">2</span><div><strong>Crie um webhook com estes dados</strong>
        <p className="muted">Evento: <strong>all</strong> (todos). Em cabeçalhos (headers), um só, com o nome e o valor abaixo.</p></div></li>
      <li><span className="pluggy-guide__number" aria-hidden="true">3</span><div><strong>Salve e volte aqui</strong>
        <p className="muted">Na próxima atualização de um banco, este card mostra o primeiro aviso recebido.</p></div></li>
    </ol>
    <div className="webhook-card__fields">
      <CopyField label="Endereço (URL)" value={setup.url} />
      <CopyField label="Nome do cabeçalho" value={setup.headerName} />
      <CopyField label="Valor do cabeçalho" value={setup.secret} secret />
    </div>
    <p className="pluggy-keys__security muted"><Icon icon={LockIcon} size="sm" /><span>O valor é a senha do webhook: só o Pluggy deve conhecê-lo. O app guarda apenas uma impressão digital dele.</span></p>
    <div className="pluggy-keys__actions"><Button onClick={onDone}>Já cadastrei</Button></div>
  </div>;
}

/** V3-025: “Atualização automática”. Liga o webhook do Pluggy e mostra se os avisos estão chegando. */
export function WebhookCard({ status, onSetup }: Props) {
  const [working, setWorking] = useState(false);
  const [manual, setManual] = useState<Manual | null>(null);
  const [error, setError] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const { notify } = useToast();
  const configured = Boolean(status?.configured);
  const failing = status?.lastEventStatus === 'failed';

  async function setup() {
    setConfirming(false); setWorking(true); setError(false);
    try {
      const result = await onSetup();
      if (result.mode === 'manual') setManual(result);
      else notify({ message: 'Atualização automática ligada.', tone: 'success' });
    } catch { setError(true); }
    finally { setWorking(false); }
  }

  const summary = !configured ? 'Hoje o app busca as novidades quando você abre. Ligue para os lançamentos chegarem assim que o banco atualizar.'
    : status?.lastEventAt ? `Último aviso em ${formatDateTime(status.lastEventAt)} · ${status.events7d.toLocaleString('pt-BR')} nos últimos 7 dias.`
      : status?.mode === 'manual' ? 'Ligada no app. Falta o primeiro aviso do Pluggy: confira se o webhook foi cadastrado no painel.'
        : 'Ligada. Aguardando o primeiro aviso do Pluggy (chega na próxima atualização de um banco).';

  return <Card className={`pluggy-keys ${manual ? '' : 'pluggy-keys--compact'} webhook-card`}>
    <div className="pluggy-keys__head">
      <span className={`pluggy-keys__icon ${configured && !failing ? 'pluggy-keys__icon--ok' : ''}`} aria-hidden="true">
        <Icon icon={failing ? StatusAlertIcon : configured ? StatusOkIcon : SyncIcon} size="sm" /></span>
      <div className="pluggy-keys__summary">
        <h2>{configured ? 'Atualização automática ligada' : 'Atualização automática'}</h2>
        <p className="muted">{summary}</p>
        {failing && <p className="status-tone--approaching">O último aviso não foi processado. Os próximos tentam de novo; “Sincronizar agora” busca na hora.</p>}
      </div>
      {!manual && <Button variant={configured ? 'secondary' : 'primary'} size="sm" loading={working} onClick={() => configured ? setConfirming(true) : void setup()}>{configured ? 'Gerar novo segredo' : 'Ligar'}</Button>}
    </div>
    {error && <FormMessage tone="error">Não foi possível ligar agora. Confira se as chaves do Pluggy estão salvas e tente de novo.</FormMessage>}
    {manual && <ManualSteps setup={manual} onDone={() => setManual(null)} />}
    {confirming && <Dialog open onClose={() => setConfirming(false)} title="Gerar novo segredo?"
      description="O segredo atual deixa de valer na hora. Se o webhook foi cadastrado à mão no painel do Pluggy, você vai precisar trocar o valor lá."
      footer={<><Button variant="secondary" onClick={() => setConfirming(false)}>Cancelar</Button><Button onClick={() => void setup()}>Gerar</Button></>}>
      <p className="muted">Use quando trocar as chaves do Pluggy ou se o segredo tiver sido exposto.</p>
    </Dialog>}
  </Card>;
}
