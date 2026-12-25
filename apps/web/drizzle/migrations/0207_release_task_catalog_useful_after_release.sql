ALTER TABLE "release_task_catalog" ADD COLUMN "useful_after_release" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Credits, rights registrations, lyrics, Canvas and the smart link still help
-- once the music is out. Every pitch, press, cover, date and distributor
-- delivery task stays false, so plans for released music leave them out.
UPDATE "release_task_catalog" SET "useful_after_release" = true WHERE "slug" IN (
  'pro-work-registration',
  'mlc-registration',
  'soundexchange-registration',
  'split-sheets',
  'knowledge-graph-update',
  'spotify-canvas',
  'lyrics-to-distributor',
  'lyrics-genius-musixmatch',
  'smart-link-create'
);
