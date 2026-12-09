/** "shipping:pr-open" → "Shipping · PR Open"; unknown shapes pass through. */
export function stageLabel(stage: string): string {
  const words = (part: string) =>
    part
      .split(/[-_]/)
      .filter(Boolean)
      .map(word =>
        /^(pr|ci|mq)$/i.test(word)
          ? word.toUpperCase()
          : word.charAt(0).toUpperCase() + word.slice(1)
      )
      .join(' ');
  return stage
    .split(':')
    .map(part => part.split('->').map(words).join(' → '))
    .join(' · ');
}
