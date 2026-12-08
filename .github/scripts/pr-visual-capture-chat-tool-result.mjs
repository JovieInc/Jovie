export async function prepareChatToolResultCapture(page, timeout) {
  const thread = page.getByTestId('chat-tool-result-render-fixture');
  await thread
    .getByText('Show me the revenue trend.', { exact: true })
    .waitFor({ state: 'visible', timeout });
  await thread
    .getByTestId('entity-mention-span')
    .getByText('Northstar Records', { exact: true })
    .waitFor({ state: 'visible', timeout });
  for (const kind of ['image', 'video']) {
    await thread.getByTestId(`${kind}-attachment-chip-trigger`).waitFor({
      state: 'visible',
      timeout,
    });
  }
  const card = thread.getByTestId('chat-ops-data-card');
  await card.waitFor({ state: 'visible', timeout });
  if ((await card.getAttribute('data-card-kind')) !== 'revenue')
    throw new Error('Expected a revenue tool card in the fixture conversation');
  for (const section of ['hero-delta', 'facts', 'chart']) {
    await card.getByTestId(`chat-ops-data-card-${section}`).waitFor({
      state: 'visible',
      timeout,
    });
  }
  await card.scrollIntoViewIfNeeded({ timeout });
  return { state: 'chat-tool-result', presentationOnly: true };
}
