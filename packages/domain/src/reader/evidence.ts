const collapse = (text: string) => text.replace(/\s+/g, " ").trim();

/** A quote counts as evidence only if it appears in the source verbatim, ignoring runs of whitespace. */
export function evidenceHolds(source: string, quote: string): boolean {
  const needle = collapse(quote);
  return needle.length > 0 && collapse(source).includes(needle);
}
