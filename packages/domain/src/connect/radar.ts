const RISK =
  /\b(?:strikes?|port (?:closure|congestion|delays?|shutdown)|customs (?:delays?|holds?|rules?)|shortages?|typhoons?|earthquakes?|floods?|fires?|sanctions?|tariffs?|factory (?:shutdown|closure)|shipping (?:delays?|disruption)|export bans?|wars?)\b/i;

/** Does any of these snippets read like a supply-chain risk? */
export function looksRisky(texts: string[]): boolean {
  return texts.some((text) => RISK.test(text));
}
