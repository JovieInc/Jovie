---
frame: media-deck
route: /app
context: app shell, media player, context deck, photo culling, multitrack, video review, mini player, full-duplex voice
model: claude-opus-5-5
---
Design how media lives in the Jovie app shell, desktop 1440 by 900 and mobile 390, dark mode first. Media is what Jovie is about, so it looks gorgeous everywhere. The bar is a dailies review room: a director looking at the day's footage, with the room dimmed and the picture doing all the talking. Think of a professional review and pick system, not a consumer media app.

The rule (Tim, 2026-12-05): playback lives at the bottom, under the canvas, where a video editor puts its timeline. Call it the deck. The deck shows only the top controls for the work at hand and changes with it, like a loop deck: music opens the music player, multitrack slides the tracks in, culling or reviewing photos turns it into a photo strip, reviewing video turns it into a shot strip with timecode. Jovie does most of the work, so the deck collapses away. When it is collapsed, playback becomes the mini player in the bottom-left of the sidebar, inside the living Jovie O: a faded O that plays and pauses, and that opens full-duplex voice with Jovie when you want to talk. Audio and video keep playing whatever page you are on. A playing video collapses into a small rounded-corner tile in the sidebar. Every change between these states is one clean, quick motion; nothing jumps.

Draw nine frames, each 1440 by 900 unless noted:
1. Music deck: a track open on the canvas with its artwork large and contained, the deck below with transport, a thin waveform, the playhead and section markers.
2. Multitrack deck: the same track with its stems sliding in under the canvas as stacked lanes, one row per stem, names on the left, mute and solo as quiet text toggles.
3. Photo deck: one photo large on the canvas, the deck as a filmstrip of the shoot with the current photo marked, and pick and reject on each thumbnail.
4. Video review deck: a cut playing on the canvas, the deck as a shot strip with timecode, and comment markers on the strip for notes at a moment.
5. Lights down: the same video in full screen; everything except the picture and a minimal transport falls to near black.
6. Deck collapsed: the music track still playing while the canvas shows a Releases table; the deck is gone and the mini player sits in the bottom-left of the sidebar as the faded O with the track name and play or pause.
7. Voice on: the O in the bottom-left opened into the full-duplex voice state, Jovie listening, the canvas untouched.
8. Video mini player: a video still playing as a small 16:9 tile with rounded corners at the bottom of the sidebar while the canvas shows another page.
9. Mobile 390: the music deck collapsed to a single bar above the tab bar, and the same screen with it expanded.

Flat buttons, never fake 3D; shadow only to separate a floating layer like the video tile. No bevels, no grid lines between lanes or thumbnails (use spacing, and dividers that fade out at their ends), no coloured text apart from entity chips, and no colour on numbers or timecode. Keep at least 90% of each frame grayscale; one accent at most, as a thin playhead or a marker. Media fills are photographs and artwork in image components, contained, never stretched or cropped through a face. Compose every piece from instances of the file's own shell, sidebar, O, button, chip and waveform components; never redraw or detach. Fill backgrounds with solid colours or plain linear or radial gradients only, never image, noise, mesh or shader fills on frames. Learn from a pro review tool, a photo culling filmstrip, a DAW's track lanes, a DJ deck and a music app's mini player, but copy none of their chrome, icons or layouts.
