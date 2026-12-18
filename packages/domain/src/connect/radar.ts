const RISK =
  /strike|port (?:closure|congestion|delay|shutdown)|customs (?:delay|hold|rule)|shortage|typhoon|earthquake|flood|fire|sanction|tariff|factory (?:shutdown|closure)|shipping (?:delay|disruption)|export ban|war/i;

/** Does any of these snippets read like a supply-chain risk? */
export function looksRisky(texts: string[]): boolean {
  return texts.some((text) => RISK.test(text));
}
