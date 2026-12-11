import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ACCENTS, DEFAULT_PALETTE, NEUTRALS, paletteValue, parsePalette } from './palette.ts';

const tokens = JSON.parse(readFileSync(new URL('../../../../packages/tokens/src/themes.json', import.meta.url), 'utf8')) as {
  palettes: { default: { accent: string; neutral: string }; accent: Record<string, { label: string }>; neutral: Record<string, { label: string }> };
};

test('V3-005 paletas do seletor são as de themes.json, com os mesmos nomes e a mesma padrão', () => {
  assert.deepEqual(ACCENTS.map(item => [item.key, item.label]), Object.entries(tokens.palettes.accent).map(([key, value]) => [key, value.label]));
  assert.deepEqual(NEUTRALS.map(item => [item.key, item.label]), Object.entries(tokens.palettes.neutral).map(([key, value]) => [key, value.label]));
  assert.deepEqual(DEFAULT_PALETTE, tokens.palettes.default);
});

test('V3-005 valor salvo inválido volta para a paleta padrão', () => {
  assert.deepEqual(parsePalette('indigo zinco'), { accent: 'indigo', neutral: 'zinco' });
  assert.deepEqual(parsePalette('rosa zinco'), DEFAULT_PALETTE);
  assert.deepEqual(parsePalette(null), DEFAULT_PALETTE);
  assert.equal(paletteValue({ accent: 'verde-azulado', neutral: 'pedra' }), 'verde-azulado pedra');
});
