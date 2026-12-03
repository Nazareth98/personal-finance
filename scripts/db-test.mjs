// Testa as migrations da v3 num Postgres local descartável (V3-007): para cada arquivo de teste, um banco novo com o
// stub mínimo do Supabase, todas as migrations e o teste. Uso: pnpm db:test (precisa de psql e de um Postgres
// acessível por PGHOST/PGUSER/PGPASSWORD). DB_TEST_FILE roda só um arquivo.
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

const psql = (args) => execFileSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', ...args], { stdio: 'inherit' });
const migrations = readdirSync('supabase/migrations').filter(name => name.endsWith('.sql')).sort();
const tests = process.env.DB_TEST_FILE ? [process.env.DB_TEST_FILE]
  : readdirSync('supabase/tests').filter(name => name.endsWith('.test.sql')).sort().map(name => `supabase/tests/${name}`);

for (const file of tests) {
  const database = `balanco_v3_test_${process.pid}`;
  psql(['-d', 'postgres', '-q', '-c', `create database ${database}`]);
  try {
    psql(['-d', database, '-q', '-f', 'supabase/tests/supabase-stub.sql']);
    for (const migration of migrations) psql(['-d', database, '-q', '-f', `supabase/migrations/${migration}`]);
    psql(['-d', database, '-o', '/dev/null', '-f', file]);
  } finally {
    psql(['-d', 'postgres', '-q', '-c', `drop database if exists ${database}`]);
  }
}
