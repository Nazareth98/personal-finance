import { useEffect, useState } from 'react';
import { PALETTE_STORAGE_KEY, paletteValue, parsePalette, type Palette } from '../lib/palette';

function safeRead(): Palette {
  try { return parsePalette(window.localStorage.getItem(PALETTE_STORAGE_KEY)); } catch { return parsePalette(null); }
}

/** V3-005: aplica a paleta em `data-palette` (o `index.html` já aplica antes da primeira pintura) e salva no aparelho. */
export function usePalette() {
  const [palette, setPalette] = useState<Palette>(safeRead);
  useEffect(() => {
    document.documentElement.dataset.palette = paletteValue(palette);
    const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (themeMeta) themeMeta.content = getComputedStyle(document.documentElement).getPropertyValue('--color-bg-canvas').trim() || themeMeta.content;
    try { window.localStorage.setItem(PALETTE_STORAGE_KEY, paletteValue(palette)); } catch { /* armazenamento bloqueado */ }
  }, [palette]);
  useEffect(() => {
    const sync = (event: StorageEvent) => { if (event.key === PALETTE_STORAGE_KEY || event.key === null) setPalette(parsePalette(event.newValue)); };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  return { palette, setPalette };
}
