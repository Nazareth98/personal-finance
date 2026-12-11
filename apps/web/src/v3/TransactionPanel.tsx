import { useEffect, useRef, useState } from 'react';
import { Badge, Button, Dialog, FinancialValue, FormMessage, Input, useToast } from '@personal-finance/ui';
import type { Category, FinancialAccount } from '@personal-finance/domain';
import { abs, type Entry } from '@personal-finance/domain/v3';
import {
  adjustedAmount, adjustmentPlan, currentSplit, decisionHistory, splitDecision, type LedgerSnapshot, type TransactionRow
} from '@personal-finance/application';
import { InstitutionLogo } from '../components/InstitutionLogo';
import { formatCentsBRL, formatCentsPlain, formatCompetence, formatLocalDate } from '../lib/demo-transactions';
import { parseBrlCents } from '../lib/transaction-validation';
import { CategoryName } from './ReviewV3Page';
import { historyLine, natureNames } from './review-text';
import type { V3LedgerState } from './useV3Ledger';

type Props = {
  row: TransactionRow | null;
  onClose: () => void;
  onReview: (entry: Entry) => void;
  snapshot: LedgerSnapshot;
  v3: V3LedgerState;
  accounts: readonly FinancialAccount[];
  categories: readonly Category[];
};
type Sheet = 'split' | 'adjust' | 'delete' | null;

/** Detalhe do lançamento em painel lateral (V3-014): como conta hoje, rateio, ajustes e histórico de decisões. */
export function TransactionPanel({ row, onClose, onReview, snapshot, v3, accounts, categories }: Props) {
  const { notify } = useToast();
  const [sheet, setSheet] = useState<Sheet>(null);
  const [value, setValue] = useState('');
  const [percent, setPercent] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const cancelDelete = useRef<HTMLButtonElement>(null);
  useEffect(() => { setSheet(null); setError(''); }, [row]);
  useEffect(() => {
    if (sheet !== 'delete') return;
    const frame = requestAnimationFrame(() => cancelDelete.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [sheet]);
  if (!row) return null;
  const { entry } = row;
  const accountName = accounts.find(account => account.id === entry.accountId)?.name ?? 'Conta';
  const category = entry.categoryId ? categories.find(item => item.id === entry.categoryId) : undefined;
  const history = decisionHistory(snapshot, entry.factId);
  const split = currentSplit(snapshot, entry.factId);
  const expense = entry.nature === 'expense' && entry.id === entry.factId;
  const total = adjustedAmount(row);
  const received = row.receivable?.receivedCents ?? 0n;
  const counted = expense ? abs(total) - (received > abs(total) ? abs(total) : received) : undefined;

  function openSheet(next: Sheet) {
    setError('');
    if (next === 'split') { setValue(split?.cents ? formatCentsPlain(split.cents).replace('R$ ', '') : ''); setPercent(split?.basisPoints ? String(split.basisPoints / 100).replace('.', ',') : ''); }
    if (next === 'adjust') setValue(formatCentsPlain(abs(total)).replace('R$ ', ''));
    setSheet(next);
  }
  async function run(action: () => Promise<void>, message: string) {
    setSaving(true); setError('');
    try { await action(); notify({ message, tone: 'success' }); setSheet(null); }
    catch { setError('Não foi possível salvar. Tente novamente.'); }
    finally { setSaving(false); }
  }
  function saveSplit(remove = false) {
    const cents = value ? parseBrlCents(value) : undefined;
    const basisPoints = percent ? Math.round(Number(percent.replace(',', '.')) * 100) : undefined;
    if (!remove && !(cents && cents > 0n && cents <= abs(total)) && !(basisPoints && basisPoints > 0 && basisPoints <= 10000)) {
      setError('Informe quanto volta para você (até o valor da despesa) ou um percentual de 1 a 100.'); return;
    }
    void run(() => v3.decide([splitDecision(entry.factId, remove ? null : cents ? { cents } : { basisPoints: basisPoints! })]), remove ? 'Rateio removido.' : 'Rateio salvo.');
  }
  function saveAdjust() {
    const cents = parseBrlCents(value);
    if (!cents) { setError('Informe o valor correto.'); return; }
    const plan = adjustmentPlan(row!, entry.amountCents < 0n ? -cents : cents, () => crypto.randomUUID());
    if (!plan) { setError('O valor é o mesmo de hoje.'); return; }
    void run(() => v3.createEntries(plan), 'Ajuste registrado. O lançamento do banco não muda.');
  }

  const badges = [
    entry.source === 'manual' ? 'Manual' : undefined, row.suggested ? 'Sugerida' : undefined,
    entry.installment ? `Parcela ${entry.installment.number} de ${entry.installment.total}` : undefined,
    entry.competenceEstimated ? 'Competência estimada' : undefined
  ].filter(Boolean) as string[];

  return <>
    <Dialog open={!sheet} onClose={onClose} className="drawer transaction-panel" title={entry.description}
      description={`${accountName} · ${formatLocalDate(entry.date)}${entry.statementCompetence ? ` · fatura ${formatCompetence(entry.statementCompetence)}` : ''}`}
      footer={<>
        {entry.source === 'manual' && <Button variant="ghost" onClick={() => openSheet('delete')}>Excluir</Button>}
        {expense && <Button variant="secondary" onClick={() => openSheet('adjust')}>Ajustar valor</Button>}
        {expense && <Button variant="secondary" onClick={() => openSheet('split')}>{split ? 'Editar rateio' : 'Dividir com alguém'}</Button>}
        {(entry.source === 'pluggy' || entry.nature === 'income' || entry.nature === 'expense') && <Button variant="secondary" onClick={() => onReview(entry)}>Revisar</Button>}
      </>}>
      <div className="transaction-panel__body">
        <p className="transaction-panel__value"><span className="muted">Valor</span>
          <FinancialValue value={formatCentsBRL(abs(entry.amountCents))} tone={entry.amountCents < 0n ? 'negative' : 'positive'} showSign /></p>
        {badges.length > 0 && <p className="transaction-panel__badges">{badges.map(label => <Badge key={label}>{label}</Badge>)}</p>}
        <section aria-labelledby="tp-now" className="transaction-panel__facts">
          <h3 id="tp-now">Como conta hoje</h3>
          <div><span className="muted">Tipo</span><strong>{natureNames[entry.nature]}</strong></div>
          <div><span className="muted">Categoria</span><strong>{entry.effect === 'neutral' ? 'Não se aplica' : <CategoryName category={category} />}</strong></div>
          <div><span className="muted">Competência</span><strong>{formatCompetence(entry.competence)}{entry.competenceEstimated ? ' (estimada)' : ''}</strong></div>
          {counted !== undefined && <div><span className="muted">Conta na meta</span><strong className="tabular">− {formatCentsBRL(counted)}</strong>
            {(received > 0n || row.adjustments.length > 0) && <span className="muted">{[row.adjustments.length ? `com ${row.adjustments.length} ajuste${row.adjustments.length === 1 ? '' : 's'}` : '', received ? `${formatCentsBRL(received)} devolvidos` : ''].filter(Boolean).join(' · ')}</span>}</div>}
          {row.reimburses && <div><span className="muted">Abate</span><strong>{row.reimburses.description}</strong><span className="muted">{formatLocalDate(row.reimburses.date)}</span></div>}
          {row.adjusts && <div><span className="muted">Ajusta</span><strong>{row.adjusts.description}</strong><span className="muted">{formatLocalDate(row.adjusts.date)}</span></div>}
        </section>
        {row.receivable && <section aria-labelledby="tp-split" className="transaction-panel__split">
          <h3 id="tp-split">Rateio</h3>
          <div><span>Esperado de volta</span><span className="tabular">{formatCentsBRL(row.receivable.expectedCents)}</span></div>
          <div><span>Recebido</span><span className="tabular finance-income">+ {formatCentsBRL(row.receivable.receivedCents)}</span></div>
          <progress max={Number(row.receivable.expectedCents)} value={Number(row.receivable.receivedCents > row.receivable.expectedCents ? row.receivable.expectedCents : row.receivable.receivedCents)}
            aria-label="Quanto do rateio já voltou" />
          <span className="muted">{row.receivable.pendingCents > 0n ? `Falta receber ${formatCentsBRL(row.receivable.pendingCents)}. A meta só abate quando chegar.` : 'Tudo recebido. O que passar do esperado vira receita.'}</span>
        </section>}
        {row.adjustments.length > 0 && <section aria-labelledby="tp-adj" className="transaction-panel__split">
          <h3 id="tp-adj">Ajustes</h3>
          {row.adjustments.map(item => <div key={item.id}><span>{formatLocalDate(item.date)} · {item.description}</span>
            <FinancialValue value={formatCentsBRL(abs(item.amountCents))} tone={item.amountCents < 0n ? 'negative' : 'positive'} showSign /></div>)}
        </section>}
        <details className="review-v3-form__history" open={history.length <= 4}>
          <summary>Histórico de decisões · {history.length}</summary>
          <p className="muted">{entry.source === 'pluggy' ? 'O lançamento do banco nunca muda; cada decisão fica registrada com quem e quando.' : 'Lançamento criado por você.'}</p>
          {history.length ? <ol className="transaction-panel__history">{history.map((item, index) => <li key={index}>{historyLine(item, categories)}</li>)}</ol>
            : <p className="muted">Nenhuma decisão ainda.</p>}
        </details>
        <span className="muted transaction-panel__account"><InstitutionLogo accountId={entry.accountId} accountName={accountName} size="sm" />{accountName}</span>
      </div>
    </Dialog>
    <Dialog open={sheet === 'split'} onClose={() => setSheet(null)} title={split ? 'Editar rateio' : 'Dividir com alguém'}
      description={`${entry.description} · ${formatCentsBRL(abs(total))}`}
      footer={<>{split && <Button variant="ghost" loading={saving} onClick={() => saveSplit(true)}>Remover rateio</Button>}
        <Button variant="secondary" onClick={() => setSheet(null)}>Cancelar</Button><Button loading={saving} onClick={() => saveSplit()}>Salvar</Button></>}>
      <div className="transaction-form">
        <Input label="Quanto volta para você" startText="R$" inputMode="decimal" value={value} onChange={event => { setValue(event.target.value); setPercent(''); }} />
        <Input label="Ou em percentual" endText="%" inputMode="decimal" value={percent} onChange={event => { setPercent(event.target.value); setValue(''); }} />
        <p className="muted">Fica a receber até chegar. Quando chegar, marque o recebimento como reembolso desta despesa na Revisão.</p>
        {error && <FormMessage tone="error">{error}</FormMessage>}
      </div>
    </Dialog>
    <Dialog open={sheet === 'adjust'} onClose={() => setSheet(null)} title="Ajustar valor" description={`${entry.description} · hoje ${formatCentsBRL(abs(total))}`}
      footer={<><Button variant="secondary" onClick={() => setSheet(null)}>Cancelar</Button><Button loading={saving} onClick={saveAdjust}>Salvar</Button></>}>
      <div className="transaction-form">
        <Input label="Valor correto" startText="R$" inputMode="decimal" value={value} required onChange={event => setValue(event.target.value)}
          hint="A diferença vira um ajuste ligado a este lançamento, na mesma categoria e mês. O lançamento do banco não muda." />
        {error && <FormMessage tone="error">{error}</FormMessage>}
      </div>
    </Dialog>
    <Dialog open={sheet === 'delete'} onClose={() => setSheet(null)} title="Excluir lançamento"
      footer={<><Button ref={cancelDelete} variant="secondary" onClick={() => setSheet(null)}>Cancelar</Button>
        <Button variant="danger" loading={saving} onClick={() => void run(async () => { await v3.deleteManual(entry.factId); onClose(); }, 'Lançamento excluído.')}>Excluir</Button></>}>
      <p className="ui-dialog__question">Excluir “{entry.description}”?</p>
      <p className="muted">Só lançamentos criados por você podem ser excluídos. Ajustes e decisões ligados a ele também saem.</p>
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </Dialog>
  </>;
}
