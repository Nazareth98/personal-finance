// Troca de paleta (V3-003). Uso:
//   pnpm palette                    lista as paletas e mostra a padrão
//   pnpm palette <destaque> [neutro] define a padrão e atualiza CSS, DESIGN.md, ícones, manifesto e tela offline
//   pnpm palette --check            falha se algum arquivo estático divergir da paleta padrão
// As paletas ficam em packages/tokens/src/themes.json (`palettes`); toda combinação já passa no contraste.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { paletteCombinations, resolveTheme, validateTokens } from '../packages/tokens/scripts/validate.mjs';

const root = new URL('../', import.meta.url);
const at = (path) => new URL(path, root);
const TOKENS = 'packages/tokens/src/themes.json';

/** Cores que os arquivos estáticos (sem acesso ao CSS) precisam, a partir da paleta padrão. */
export function brandColors(tokens) {
  const light = resolveTheme(tokens, 'light');
  const dark = resolveTheme(tokens, 'dark');
  return { light, dark, icon: light['action-primary'], chrome: light['action-hover'] };
}

const offlineStyle = ({ light, dark, chrome }) => [
  `:root{--text:${light['text-primary']};--canvas:${light['bg-canvas']};--surface:${light['bg-surface']};--border:${light['border-default']};--muted:${light['text-secondary']};--action:${chrome};--on-action:${light['text-on-action']}}`,
  `@media(prefers-color-scheme:dark){:root{--text:${dark['text-primary']};--canvas:${dark['bg-canvas']};--surface:${dark['bg-surface']};--border:${dark['border-default']};--muted:${dark['text-secondary']}}}`
].join('\n      ');

/** Cada arquivo estático: como reescrever com as cores da paleta padrão. */
const files = [
  ['apps/web/index.html', (text, c) => text
    .replace(/(<meta name="theme-color" content=")#[0-9A-Fa-f]{6}(")/, `$1${c.light['bg-canvas']}$2`)
    .replace(/(theme === 'dark' \? ')#[0-9A-Fa-f]{6}(' : ')#[0-9A-Fa-f]{6}(')/, `$1${c.dark['bg-canvas']}$2${c.light['bg-canvas']}$3`)],
  ['apps/web/public/manifest.webmanifest', (text, c) => text
    .replace(/("background_color": ")#[0-9A-Fa-f]{6}(")/, `$1${c.light['bg-canvas']}$2`)
    .replace(/("theme_color": ")#[0-9A-Fa-f]{6}(")/, `$1${c.chrome}$2`)],
  ['apps/web/public/icons/icon.svg', (text, c) => text.replace(/(<rect width="512" height="512" rx="118" fill=")#[0-9A-Fa-f]{6}(")/, `$1${c.icon}$2`)],
  ['apps/web/public/icons/icon-maskable.svg', (text, c) => text.replace(/(<rect width="512" height="512" fill=")#[0-9A-Fa-f]{6}(")/, `$1${c.icon}$2`)],
  ['apps/web/public/offline.html', (text, c) => text
    .replace(/(<meta name="theme-color" content=")#[0-9A-Fa-f]{6}(")/, `$1${c.chrome}$2`)
    .replace(/(\/\* palette:begin \*\/\n {6})[\s\S]*?(\n {6}\/\* palette:end \*\/)/, `$1${offlineStyle(c)}$2`)],
  ['DESIGN.md', (text, c) => {
    const [before, frontmatter, ...rest] = text.split('---');
    let front = frontmatter.replace(/(\n  primary: ")#[0-9A-Fa-f]{6}(")/, `$1${c.light['action-primary']}$2`);
    for (const [name, value] of Object.entries(c.light)) front = front.replace(new RegExp(`(\\n  ${name}: ")#[0-9A-Fa-f]{6}(")`), `$1${value}$2`);
    const body = rest.join('---').replace(/^\| ((?:`[^`]+`(?:, )?)+) \| `#[0-9A-Fa-f]{6}` \| `#[0-9A-Fa-f]{6}` \|/gm, (row, names) => {
      const first = names.match(/`([^`]+)`/)[1];
      return c.light[first] ? `| ${names} | \`${c.light[first]}\` | \`${c.dark[first]}\` |` : row;
    });
    return [before, front, body].join('---');
  }]
];

/** Arquivos estáticos fora da paleta padrão (vazio = tudo certo). */
export async function staticDrift(tokens) {
  const colors = brandColors(tokens);
  const drift = [];
  for (const [path, rewrite] of files) {
    const text = await readFile(at(path), 'utf8');
    if (rewrite(text, colors) !== text) drift.push(path);
  }
  return drift;
}

async function renderPngIcons(colors) {
  let chromium;
  // @playwright/test do projeto; senão um playwright global (NODE_PATH).
  try { ({ chromium } = await import('@playwright/test')); } catch {
    try { ({ chromium } = createRequire(import.meta.url)('playwright')); } catch { return false; }
  }
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const targets = [['icon.svg', 'icon-192.png', 192], ['icon.svg', 'icon-512.png', 512], ['icon-maskable.svg', 'apple-touch-icon.png', 180],
      ['icon-maskable.svg', 'icon-maskable-512.png', 512]];
    for (const [svg, png, size] of targets) {
      const markup = await readFile(at(`apps/web/public/icons/${svg}`), 'utf8');
      await page.setViewportSize({ width: size, height: size });
      await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${markup}`);
      await page.locator('svg').screenshot({ path: fileURLToPath(at(`apps/web/public/icons/${png}`)), omitBackground: true });
    }
  } finally { await browser.close(); }
  return colors.icon;
}

async function main(args) {
  const tokens = JSON.parse(await readFile(at(TOKENS), 'utf8'));
  if (args[0] === '--check') {
    const drift = await staticDrift(tokens);
    if (drift.length) {
      console.error(`✗ Fora da paleta padrão: ${drift.join(', ')}. Rode: pnpm palette ${tokens.palettes.default.accent} ${tokens.palettes.default.neutral}`);
      process.exitCode = 1;
    } else console.log('✓ Arquivos estáticos na paleta padrão.');
    return;
  }
  if (!args.length) {
    const current = tokens.palettes.default;
    for (const kind of ['accent', 'neutral']) {
      console.log(kind === 'accent' ? 'Destaque:' : 'Neutro:');
      for (const [id, value] of Object.entries(tokens.palettes[kind])) console.log(`  ${id === current[kind] ? '●' : '○'} ${id} — ${value.label}`);
    }
    console.log(`\n${paletteCombinations(tokens).length} combinações, todas validadas. Trocar: pnpm palette <destaque> [neutro]`);
    return;
  }
  const [accent, neutral = tokens.palettes.default.neutral] = args;
  for (const [kind, id] of [['accent', accent], ['neutral', neutral]]) {
    if (!tokens.palettes[kind][id]) throw new Error(`Paleta de ${kind === 'accent' ? 'destaque' : 'neutro'} desconhecida: ${id}. Opções: ${Object.keys(tokens.palettes[kind]).join(', ')}`);
  }
  const previousIcon = brandColors(tokens).icon;
  const previous = { ...tokens.palettes.default };
  tokens.palettes.default = { accent, neutral };
  const problems = validateTokens(tokens);
  if (problems.length) throw new Error(problems.join('\n'));
  await writeFile(at(TOKENS), `${JSON.stringify(tokens, null, 2)}\n`);
  const colors = brandColors(tokens);
  for (const [path, rewrite] of files) await writeFile(at(path), rewrite(await readFile(at(path), 'utf8'), colors));
  execFileSync(process.execPath, [fileURLToPath(at('packages/tokens/scripts/build.mjs'))], { stdio: 'inherit' });
  // PNG só é refeito quando a cor do ícone muda (evita diferença binária à toa).
  const icons = colors.icon === previousIcon || await renderPngIcons(colors);
  console.log(`✓ Paleta padrão: ${accent} + ${neutral}.${icons ? '' : ' Ícones PNG não regenerados (Playwright indisponível).'}`);
  if (previous.accent !== accent || previous.neutral !== neutral) console.log('  Mudança visual: atualize os baselines com [update visual baselines] no commit.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main(process.argv.slice(2)).catch((error) => { console.error(`✗ ${error.message}`); process.exitCode = 1; });
}
