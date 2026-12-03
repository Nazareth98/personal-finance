// Testa a baseline v3 num Postgres local descartável (V3-006): stub mínimo do Supabase → migrations → testes.
// Uso: pnpm db:test. Precisa de `psql` e de um Postgres acessível (PGHOST/PGUSER/PGPASSWORD ou o padrão local).
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

const database = `balanco_v3_test_${process.pid}`;
const psql = (args, options = {}) => execFileSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', ...args], { stdio: 'inherit', ...options });
const migrations = readdirSync('supabase/migrations').filter(name => name.endsWith('.sql')).sort();

psql(['-d', 'postgres', '-q', '-c', `create database ${database}`]);
try {
  psql(['-d', database, '-q', '-f', 'supabase/tests/supabase-stub.sql']);
  for (const file of migrations) psql(['-d', database, '-q', '-f', `supabase/migrations/${file}`]);
  psql(['-d', database, '-o', '/dev/null', '-f', process.env.DB_TEST_FILE ?? 'supabase/tests/v3-baseline.test.sql']);
} finally {
  psql(['-d', 'postgres', '-q', '-c', `drop database if exists ${database}`]);
}
