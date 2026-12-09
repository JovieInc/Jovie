CREATE TABLE "release_face_approvals" (
	"release_id" uuid PRIMARY KEY NOT NULL,
	"faces" jsonb NOT NULL,
	"revision" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "release_face_approvals" ADD CONSTRAINT "release_face_approvals_release_id_discog_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."discog_releases"("id") ON DELETE cascade ON UPDATE no action;