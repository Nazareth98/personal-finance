import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

import { paletteCombinations, paletteTokenNames, resolveTheme, validateTokens } from './validate.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tokens = JSON.parse(await readFile(resolve(root, 'src/themes.json'), 'utf8'));
const problems = validateTokens(tokens);
if (problems.length) throw new Error(problems.join('\n'));
const light = resolveTheme(tokens, 'light');
const dark = resolveTheme(tokens, 'dark');

const keys = Object.keys(light).sort();
if (keys.join('|') !== Object.keys(dark).sort().join('|')) {
  throw new Error('Light e Dark precisam expor exatamente os mesmos tokens.');
}
const elevation = (values) => Object.entries(values).map(([key, value]) => key === 'backdrop'
  ? `  --overlay-backdrop: ${value};` : `  --shadow-${key}: ${value};`);
const declarations = (values, theme) => [...keys.map((key) => `  --color-${key}: ${values[key]};`), ...elevation(tokens.elevation[theme])].join('\n');
const geometry = [
  ...Object.entries(tokens.spacing).map(([k, value]) => `  --spacing-${k}: ${value}px;`),
  ...Object.entries(tokens.radius).map(([k, value]) => `  --radius-${k}: ${value}px;`),
  ...Object.entries(tokens.controlHeight).map(([k, value]) => `  --control-height-${k}: ${value}px;`),
  ...Object.entries(tokens.typography.scale).map(([k, value]) => `  --font-size-${k}: ${value}px;`),
  ...Object.entries(tokens.zIndex).map(([k, value]) => `  --z-${k}: ${value};`),
  ...Object.entries(tokens.motion.duration).map(([k, value]) => `  --motion-${k}: ${value}ms;`),
  ...Object.entries(tokens.motion.easing).map(([k, value]) => `  --ease-${k}: ${value};`),
  `  --font-family-sans: ${tokens.typography.family};`
].join('\n');
// Paletas: o padrão vale sem atributo; `data-palette="destaque neutro"` (no mesmo elemento de `data-theme`) troca só os
// tokens que referenciam a paleta. Ex.: <html data-theme="dark" data-palette="violeta zinco">.
const paletteBlocks = paletteCombinations(tokens).flatMap((palette) => {
  const id = `${palette.accent} ${palette.neutral}`;
  return ['light', 'dark'].flatMap((theme) => {
    const values = resolveTheme(tokens, theme, palette);
    const names = paletteTokenNames(tokens, theme);
    const selector = theme === 'dark' ? `[data-palette="${id}"][data-theme="dark"]` : `[data-palette="${id}"]:not([data-theme="dark"])`;
    return [`${selector} {`, ...names.map((name) => `  --color-${name}: ${values[name]};`), '}'];
  });
});
const css = [
  '/* Gerado por packages/tokens/scripts/build.mjs. Não edite manualmente. */',
  ':root, [data-theme="light"] {', declarations(light, 'light'), geometry, '  color-scheme: light;', '}',
  '[data-theme="dark"] {', declarations(dark, 'dark'), '  color-scheme: dark;', '}',
  ...paletteBlocks,
  ''
].join('\n');
await mkdir(resolve(root, 'dist'), { recursive: true });
await writeFile(resolve(root, 'dist/theme.css'), css);
console.log(`Corporate UI: Light/Dark CSS gerado (paleta padrão ${tokens.palettes.default.accent} + ${tokens.palettes.default.neutral}).`);
