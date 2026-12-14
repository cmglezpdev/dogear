// A PDF selection has a line break at the end of every printed line. A hyphen between two small
// letters there almost always splits one word. Before a capital or a digit it belongs to the text,
// as in "Anglo-Saxon" or "1990-1995", so only the line break goes.
export const joinHyphens = (text: string): string =>
  text
    .replace(/­(?:[^\S\n]*\n[^\S\n]*)?/g, '')
    .replace(/(?<=\p{Ll})[-‐][^\S\n]*\n[^\S\n]*(?=\p{Ll})/gu, '')
    .replace(/(?<=[\p{L}\p{N}][-‐])[^\S\n]*\n[^\S\n]*(?=[\p{L}\p{N}])/gu, '')
