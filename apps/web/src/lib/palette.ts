/**
 * V3-005: paleta escolhida no aparelho (destaque + neutro de V3-003), como o tema. As chaves e os nomes espelham
 * `palettes` de `packages/tokens/src/themes.json` (o teste confere); as cores vêm do CSS gerado (`data-palette`).
 */
export const PALETTE_STORAGE_KEY = 'pf-palette';
export const ACCENTS = [
  { key: 'azul', label: 'Azul' }, { key: 'indigo', label: 'Índigo' }, { key: 'violeta', label: 'Violeta' }, { key: 'verde-azulado', label: 'Verde-azulado' }
] as const;
export const NEUTRALS = [{ key: 'ardosia', label: 'Ardósia' }, { key: 'zinco', label: 'Zinco' }, { key: 'pedra', label: 'Pedra' }] as const;
export type Palette = { accent: string; neutral: string };
export const DEFAULT_PALETTE: Palette = { accent: 'azul', neutral: 'ardosia' };

export function parsePalette(value: string | null | undefined): Palette {
  const [accent, neutral] = (value ?? '').split(' ');
  return ACCENTS.some(item => item.key === accent) && NEUTRALS.some(item => item.key === neutral) ? { accent: accent!, neutral: neutral! } : DEFAULT_PALETTE;
}
export const paletteValue = (palette: Palette) => `${palette.accent} ${palette.neutral}`;
