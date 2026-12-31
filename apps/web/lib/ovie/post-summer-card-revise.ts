/** Founder edits the outbound draft on a pending customer-voice-reply card. */
export async function postCustomerVoiceReplyRevise(
  cardId: string,
  text: string
): Promise<Response> {
  return fetch(
    `/api/ovie/summer-cards/${encodeURIComponent(cardId)}/revise-body`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text }),
      cache: 'no-store',
    }
  );
}
