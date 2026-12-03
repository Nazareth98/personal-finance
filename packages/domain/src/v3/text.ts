/** CLA-01: normalização de descrições, base da classificação, de fixos e dos reconhecedores. */

const stopWords = new Set(['a', 'ao', 'da', 'das', 'de', 'do', 'dos', 'e', 'em', 'no', 'nos', 'na', 'nas', 'para', 'por']);

/** Sem acentos, minúsculas, números de 3+ dígitos fora, pontuação vira espaço, espaços únicos. */
export function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\b\d{3,}\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** Palavras de 2+ caracteres fora da lista de palavras vazias, sem repetição. */
export function textTokens(value: string): string[] {
  return [...new Set(normalizeText(value).split(' ').filter(token => token.length >= 2 && !stopWords.has(token)))];
}

/** Contém a frase como palavras inteiras (texto já normalizado dos dois lados). */
export const hasPhrase = (normalized: string, phrase: string): boolean => ` ${normalized} `.includes(` ${phrase} `);
