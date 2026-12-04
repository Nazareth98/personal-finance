import { useSyncExternalStore } from 'react';

/** Até 680 px (celular): o mesmo corte das listas compactas do Design System. */
const query = '(max-width: 680px)';
const subscribe = (notify: () => void) => {
  if (typeof window.matchMedia !== 'function') return () => {};
  const media = window.matchMedia(query);
  media.addEventListener('change', notify);
  return () => media.removeEventListener('change', notify);
};
export const useNarrow = () => useSyncExternalStore(subscribe, () => typeof window.matchMedia === 'function' && window.matchMedia(query).matches, () => false);
