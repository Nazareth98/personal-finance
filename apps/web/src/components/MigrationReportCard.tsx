import { useEffect, useState } from 'react';
import { Button, Card, DataTable, ErrorState, FinancialValue, type DataTableColumn } from '@personal-finance/ui';
import type { TotalDiff } from '@personal-finance/application';
import type { ConnectionsState } from '../integrations/useConnections';
import { buildMigrationReport, type MigrationReport, type StoredImport } from '../lib/migration-report';
import { formatCentsBRL, formatCompetence, formatDateTime } from '../lib/demo-transactions';

type Props = { migration: NonNullable<ConnectionsState['migration']>; categoryName: (id: string) => string };

const count = (value: number, singular: string, plural: string) => `${value.toLocaleString('pt-BR')} ${value === 1 ? singular : plural}`;

/**
 * V3-011: o que veio da v2 e a conferência dos totais (MIG-01, MIG-03). Só aparece em instância que importou da v2.
 * A conferência carrega o livro inteiro, por isso roda quando a pessoa pede.
 */
export function MigrationReportCard({ migration, categoryName }: Props) {
  const [stored, setStored] = useState<StoredImport | null>(null);
  const [report, setReport] = useState<MigrationReport | null>(null);
  const [status, setStatus] = useState<'idle' | 'checking' | 'error'>('idle');

  useEffect(() => {
    let active = true;
    migration.loadImport().then(value => { if (active) setStored(value); }, () => { /* sem relatório, a tela segue */ });
    return () => { active = false; };
  }, [migration]);

  if (!stored) return null;

  async function check() {
    setStatus('checking');
    try { setReport(buildMigrationReport(stored!, await migration.loadSnapshot())); setStatus('idle'); }
    catch { setStatus('error'); }
  }

  const unmatched = report?.unmatched ?? { category: stored.report.category_unmatched ?? 0, nature: stored.report.nature_unmatched ?? 0, fixed: stored.report.fixed_unmatched ?? 0 };
  const pending = unmatched.category + unmatched.nature + unmatched.fixed;
  const columns: DataTableColumn<TotalDiff>[] = [
    { key: 'month', header: 'Mês', cell: row => formatCompetence(row.competence), sortable: true, sortValue: row => row.competence, mobile: 'primary' },
    { key: 'category', header: 'Categoria', cell: row => `${categoryName(row.category)} · ${row.effect === 'income' ? 'Receita' : 'Despesa'}`, mobile: 'detail' },
    { key: 'v2', header: 'Na v2', align: 'end', cell: row => formatCentsBRL(row.v2Cents), mobile: 'field' },
    { key: 'v3', header: 'Na v3', align: 'end', cell: row => formatCentsBRL(row.v3Cents), mobile: 'field' },
    { key: 'diff', header: 'Diferença', align: 'end', sortable: true, sortValue: row => row.diffCents < 0n ? -row.diffCents : row.diffCents, mobile: 'value',
      cell: row => <FinancialValue value={formatCentsBRL(row.diffCents < 0n ? -row.diffCents : row.diffCents)} tone={row.diffCents > 0n ? 'positive' : 'negative'} showSign /> }
  ];

  return <Card className="migration-report">
    <h2>Dados trazidos da versão anterior</h2>
    <p className="muted">Importado em {formatDateTime(stored.applied_at)}: {count(stored.report.category ?? 0, 'categoria confirmada', 'categorias confirmadas')},{' '}
      {count(stored.report.nature ?? 0, 'decisão de natureza ou vínculo', 'decisões de natureza ou vínculo')} e {count(stored.report.fixed ?? 0, 'vínculo de fixo', 'vínculos de fixo')}.</p>
    <p className="muted">{pending === 0 ? 'Todas as decisões encontraram o lançamento correspondente.'
      : pending === 1 ? '1 decisão ficou sem lançamento correspondente: o banco não devolve mais esse lançamento.' : `${count(pending, 'decisão ficou', 'decisões ficaram')} sem lançamento correspondente: o banco não devolve mais esses lançamentos.`}</p>
    {status === 'error' && <ErrorState title="Não foi possível conferir agora" description="Tente de novo em instantes." onRetry={() => void check()} />}
    {!report && status !== 'error' && <Button variant="secondary" loading={status === 'checking'} onClick={() => void check()}>Conferir totais com a versão anterior</Button>}
    {report && <>
      <p>{report.months.length === 0 ? 'Ainda não há meses completos nas duas versões para comparar.'
        : report.diffs.length === 0 ? `Totais iguais aos da versão anterior em todos os meses de ${formatCompetence(report.months[0]!)} a ${formatCompetence(report.months.at(-1)!)}.`
          : `${count(report.diffs.length, 'total mudou', 'totais mudaram')} entre ${formatCompetence(report.months[0]!)} e ${formatCompetence(report.months.at(-1)!)}. Cada linha mostra onde o total mudou e quanto.`}</p>
      {report.diffs.length > 0 && <DataTable ariaLabel="Totais que mudaram em relação à versão anterior" columns={columns} rows={report.diffs}
        getRowKey={row => `${row.competence}|${row.effect}|${row.category}`} />}
    </>}
  </Card>;
}
