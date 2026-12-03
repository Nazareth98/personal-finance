// V3-004: toda regra aprovada em docs/v3/REGRAS.md tem pelo menos um teste em packages/domain/test/v3 com o ID no
// nome (`test('COMP-03 …')`). Regras que dependem de banco ou da migração ficam para a fase indicada.
import { readdir, readFile } from 'node:fs/promises';

const later = {};

const catalog = await readFile(new URL('../docs/v3/REGRAS.md', import.meta.url), 'utf8');
const rules = [...new Set([...catalog.matchAll(/^\*\*([A-Z]{3}-\d{2}) /gm)].map(match => match[1]))];
// Testes de domínio e aplicação: `test('COMP-03 …')`; testes do banco: mensagem `'MIG-01: …'` num check.
const sources = [
  ['../packages/domain/test/v3/', /test\('([A-Z]{3}-\d{2}) /g, '.test.ts'],
  ['../packages/application/test/', /test\('([A-Z]{3}-\d{2}) /g, '.test.ts'],
  ['../supabase/tests/', /'([A-Z]{3}-\d{2}):/g, '.test.sql']
];
const tested = new Set();
for (const [path, pattern, suffix] of sources) {
  const dir = new URL(path, import.meta.url);
  for (const file of (await readdir(dir)).filter(name => name.endsWith(suffix))) {
    const source = await readFile(new URL(file, dir), 'utf8');
    for (const match of source.matchAll(pattern)) tested.add(match[1]);
  }
}
const missing = rules.filter(id => !tested.has(id) && !later[id]);
const unknown = [...tested].filter(id => !rules.includes(id));
if (missing.length || unknown.length) {
  if (missing.length) console.error(`✗ Regras sem teste: ${missing.join(', ')}`);
  if (unknown.length) console.error(`✗ Testes com ID fora do catálogo: ${unknown.join(', ')}`);
  process.exitCode = 1;
} else {
  console.log(`✓ ${rules.length - Object.keys(later).length} de ${rules.length} regras com teste.`);
}
