import test from 'node:test';
import assert from 'node:assert/strict';
import { readTokens, validateTokens, contrastRatio, resolveTheme, paletteCombinations } from '../scripts/validate.mjs';

test('tokens Light e Dark seguem contrato e contraste mínimo', async () => {
  const tokens = await readTokens();
  assert.deepEqual(validateTokens(tokens), []);
  assert.match(tokens.typography.family, /^"Inter Variable"/);
});

test('fonte variável é auto-hospedada pelo pacote de tokens', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = await readFile(new URL('../src/fonts.css', import.meta.url), 'utf8');
  assert.match(css, /@fontsource-variable\/inter\/wght\.css/);
});

test('contraste é calculado segundo luminância relativa', () => {
  assert.ok(Math.abs(contrastRatio('#000000', '#FFFFFF') - 21) < 0.001);
  assert.ok(contrastRatio('#FFFFFF', '#FFFFFF') === 1);
});

test('tokens com divergência entre temas são rejeitados', async () => {
  const tokens = await readTokens();
  delete tokens.semantic.dark['bg-canvas'];
  assert.match(validateTokens(tokens).join(' '), /mesmas chaves/);
});

test('cores ilegíveis em botões são rejeitadas', async () => {
  const tokens = await readTokens();
  tokens.semantic.dark['action-primary'] = '#EFF6FF';
  assert.match(validateTokens(tokens).join(' '), /Contraste insuficiente/);
});

test('cores financeiras legíveis em superfícies dos dois temas', async () => {
  const tokens = await readTokens();
  for(const theme of ['light','dark']) {
    const themeTokens=resolveTheme(tokens,theme);
    for(const surface of ['bg-canvas','bg-surface']){
      for(const semantic of ['finance-positive','finance-negative','finance-neutral','finance-transfer']){
        assert.ok(contrastRatio(themeTokens[semantic],themeTokens[surface])>=4.5,`${theme} ${semantic}/${surface}`);
      }
    }
  }
});
test('o CSS gerado permite temas explícitos em containers isolados', async () => {
  const {execFileSync}=await import('node:child_process');
  const {readFile}=await import('node:fs/promises');
  const {fileURLToPath}=await import('node:url');
  const {dirname,resolve}=await import('node:path');
  const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
  execFileSync(process.execPath,[resolve(root,'scripts/build.mjs')],{cwd:root});
  const css=await readFile(resolve(root,'dist/theme.css'),'utf8');
  assert.match(css,/\:root, \[data-theme="light"\]/);
  assert.match(css,/\[data-theme="dark"\]/);
  const tokens=await readTokens();
  for(const key of Object.keys(tokens.semantic.light)){
    const base=css.split('[data-palette=')[0];
    assert.equal((base.match(new RegExp('--color-'+key+':','g'))||[]).length,2,`Token CSS em Light e Dark: ${key}`);
  }
});

test('elevação diverge entre temas e camadas fora de ordem são rejeitadas', async () => {
  const tokens = await readTokens();
  delete tokens.elevation.dark.lg;
  tokens.zIndex.toast = 10;
  const problems = validateTokens(tokens).join(' ');
  assert.match(problems, /Elevação Light e Dark/);
  assert.match(problems, /sticky < dropdown < toast/);
});

test('movimento: durações em ordem, teto de 320 ms e curvas obrigatórias', async () => {
  const tokens = await readTokens();
  assert.deepEqual(validateTokens(tokens), []);
  tokens.motion.duration.slow = 500;
  delete tokens.motion.easing.exit;
  const problems = validateTokens(tokens).join(' ');
  assert.match(problems, /slow ≤ 320 ms/);
  assert.match(problems, /standard, enter e exit/);
});

test('toda paleta resolve todos os tokens e a padrão gera o CSS raiz', async () => {
  const tokens = await readTokens();
  assert.ok(paletteCombinations(tokens).length >= 2);
  for (const palette of paletteCombinations(tokens)) {
    for (const theme of ['light', 'dark']) {
      for (const [name, value] of Object.entries(resolveTheme(tokens, theme, palette))) assert.match(value, /^#[0-9A-F]{6}$/i, `${palette.accent}/${palette.neutral} ${theme} ${name}`);
    }
  }
});

test('paleta com contraste ruim é rejeitada', async () => {
  const tokens = await readTokens();
  tokens.palettes.accent.azul.fill = '#93C5FD';
  assert.match(validateTokens(tokens).join(' '), /azul .*Contraste insuficiente.*action-primary/);
});

test('referência a cor inexistente na paleta é rejeitada', async () => {
  const tokens = await readTokens();
  tokens.semantic.light['action-primary'] = '{accent.nao-existe}';
  assert.match(validateTokens(tokens).join(' '), /Referência inexistente/);
});

test('o CSS gerado troca só os tokens da paleta com data-palette', async () => {
  const { execFileSync } = await import('node:child_process');
  const { readFile } = await import('node:fs/promises');
  const { fileURLToPath } = await import('node:url');
  const { dirname, resolve } = await import('node:path');
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  execFileSync(process.execPath, [resolve(root, 'scripts/build.mjs')], { cwd: root });
  const css = await readFile(resolve(root, 'dist/theme.css'), 'utf8');
  const tokens = await readTokens();
  for (const { accent, neutral } of paletteCombinations(tokens)) {
    assert.ok(css.includes(`[data-palette="${accent} ${neutral}"]:not([data-theme="dark"]) {`));
    assert.ok(css.includes(`[data-palette="${accent} ${neutral}"][data-theme="dark"] {`));
  }
  assert.doesNotMatch(css, /\{(accent|neutral)\./);
});
