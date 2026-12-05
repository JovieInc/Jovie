---
frame: settings-creator-stats
route: /app/settings/profile
context: settings, profile, model, stats, visibility
model: claude-opus-5-5
---
Design where a model enters and controls their stats and comp card in Jovie, inside the existing profile settings page, desktop 1440 wide and mobile 390 wide, dark mode first (Tim, 2026-12-05: "data like that should be something Jovie that you can set to on request or available").

The app shell and the settings page stay exactly as they are. Add one section, "Model", after the existing profile fields. It only appears once the person has said they model; a profile can hold more than one role at once (a model who also acts and makes music sees a section for each), so draw the section header with a small chip row of the person's roles above it, "Artist", "Model", with an "Add role" chip at the end.

Inside the section, one row per stat: the label on the left ("Height", "Bust", "Waist", "Hips", "Inseam", "Shoes", "Dress", "Suit", "Hair", "Eyes"), the value field in the middle, and on the right a compact segmented control with three choices, "Public", "On request" and "Private". Measurement fields take either unit; a small "in / cm" toggle at the top of the section sets which unit the person types in and sees first. Shoes take a size and a system (US, UK, EU). The Bust row's label is a quiet dropdown that also offers "Chest", so the person picks the word that fits them. Empty rows stay short and quiet; nothing is required.

Under the stats, a "Comp card" row: a small preview of the generated card's front, a "Choose photos" button that picks from the profile's approved press photos, and a quiet "Upload your agency card instead" link that takes a PDF or image.

Draw three frames: the section empty, for someone who just added the Model role; the section filled in with a mix of Public and On request; and mobile, where each row stacks the label over the field with the visibility control beside the field.

Compose every piece from the components already in this file, placed as instances of the design system's own input, segmented control, chip, select and button components with their text and variants set; never redraw a control by hand or detach an instance (Tim, 2026-11-15: "make sure we compose from real atoms"). No grid lines between rows; spacing groups them ("no grid lines ever"). Fill backgrounds with solid colours or plain gradients only (Tim, 2026-11-15: "gradient bgs dont render"). Take any colour from the file's variables (ASR-058).
