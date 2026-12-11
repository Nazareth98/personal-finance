import { Button, Dialog, VisualSelect, type VisualSelectOption } from '@personal-finance/ui';
import { ACCENTS, DEFAULT_PALETTE, NEUTRALS, paletteValue, type Palette } from '../lib/palette';

/** Amostra pintada pelos próprios tokens da paleta: o CSS gerado vale para qualquer elemento com `data-palette`. */
const swatch = (palette: Palette, theme: 'light' | 'dark', kind: 'accent' | 'neutral') =>
  <span className={`palette-swatch palette-swatch--${kind}`} data-palette={paletteValue(palette)} data-theme={theme} aria-hidden="true" />;

/** V3-005: cor de destaque e tom neutro, salvos neste aparelho. A mudança aparece na hora. */
export function PaletteDialog({ open, onClose, palette, onChange, theme }: {
  open: boolean; onClose: () => void; palette: Palette; onChange: (palette: Palette) => void; theme: 'light' | 'dark';
}) {
  const accentOptions: VisualSelectOption[] = ACCENTS.map(item => ({ value: item.key, label: item.label,
    visual: swatch({ ...palette, accent: item.key }, theme, 'accent'), ...(item.key === DEFAULT_PALETTE.accent ? { description: 'Padrão' } : {}) }));
  const neutralOptions: VisualSelectOption[] = NEUTRALS.map(item => ({ value: item.key, label: item.label,
    visual: swatch({ ...palette, neutral: item.key }, theme, 'neutral'), ...(item.key === DEFAULT_PALETTE.neutral ? { description: 'Padrão' } : {}) }));
  const isDefault = palette.accent === DEFAULT_PALETTE.accent && palette.neutral === DEFAULT_PALETTE.neutral;
  return <Dialog open={open} onClose={onClose} title="Cores do app" description="Vale só neste aparelho, como o tema. Receitas, despesas e categorias mantêm as cores de sempre."
    footer={<>{!isDefault && <Button variant="ghost" onClick={() => onChange(DEFAULT_PALETTE)}>Voltar ao padrão</Button>}<Button onClick={onClose}>Pronto</Button></>}>
    <div className="transaction-form">
      <VisualSelect label="Cor de destaque" value={palette.accent} options={accentOptions} hint="Botões, links e o item ativo do menu."
        onChange={accent => onChange({ ...palette, accent })} />
      <VisualSelect label="Tom neutro" value={palette.neutral} options={neutralOptions} hint="Fundo, bordas e textos secundários."
        onChange={neutral => onChange({ ...palette, neutral })} />
    </div>
  </Dialog>;
}
