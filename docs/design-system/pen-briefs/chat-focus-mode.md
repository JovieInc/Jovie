---
frame: chat-focus-mode
route: /app/chat
context: chat, app shell, composer
model: claude-opus-5-5
---
Design focus mode for the signed-in Jovie chat, desktop 1440 wide and mobile 390 wide, dark mode first. When the creator works on one thing, that thing is in the spotlight and everything else steps back (Tim, 2026-12-05: "the side panels... animate out of space and you know the lights dim... we almost like vignette the frame and put a spotlight on the document... in the most subtle and precision way like that linear would do").

Draw the same drafted release announcement from the chat-editorial-canvas brief in three frames:

1. Before: the chat page with the sidebar and the right-side panel open, the draft as one block in the conversation.
2. Focus: the sidebar and side panel are gone, the draft is lifted to the centre at a comfortable editing width (about 760), the rest of the conversation is dimmed far back, and a very soft radial vignette darkens the frame edges so the document sits in light. The vignette is subtle: the frame corners only a few steps darker than the canvas, never a visible spotlight edge. A small quiet "Exit focus" control and the floating format toolbar, hidden until text is selected, are the only chrome.
3. Mobile focus: the draft fills the screen with the same dim and vignette, the composer docked below it.

Beside the frames, add a short motion note as text in the file: side panels slide out and fade over about 240ms on the house cinematic ease, the dim and vignette fade in over the same time, the document scales up a few percent from its place in the conversation, and leaving focus reverses it slightly faster. Nothing bounces.

Compose every piece from the components already in this file, placed as instances of the design system's own button, input, chip, card and sidebar components with their text and variants set; never redraw a control by hand or detach an instance (Tim, 2026-11-15: "make sure we compose from real atoms"). Fill backgrounds with solid colours or plain linear or radial gradients only, never image, noise, mesh or shader fills, which come out as a blank checkerboard in the exported picture (Tim, 2026-11-15: "gradient bgs dont render").

Colour is open in this draft (Tim, 2026-12-05: "don't block creative, but obviously you can't ship"). When you use colour, take it from the file's variables, so a note at ship time is fixed in the token or component and the screen is rebuilt, not repainted (ASR-058).
