/**
 * A reply that opens with a number and a period ("41. That's the count.") is
 * a sentence, not item 41 of a list. It stays a list only when it starts at 1
 * or the next number follows it.
 */
export function replyMarkdown(content: string): string {
  const [, number] = /^(\d{1,9})[.)]\s/.exec(content) ?? [];
  if (!number || number === '1') return content;
  const next = new RegExp(`^${Number(number) + 1}[.)]\\s`, 'm');
  if (next.test(content)) return content;
  return `${number}\\${content.slice(number.length)}`;
}
