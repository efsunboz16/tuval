CREATE TABLE "club_artworks" (
	"club_id" uuid NOT NULL,
	"artwork_id" uuid NOT NULL,
	"added_by" uuid,
	"status" text DEFAULT 'approved' NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_artworks_club_id_artwork_id_pk" PRIMARY KEY("club_id","artwork_id")
);
--> statement-breakpoint
ALTER TABLE "club_artworks" ADD CONSTRAINT "club_artworks_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_artworks" ADD CONSTRAINT "club_artworks_artwork_id_artworks_id_fk" FOREIGN KEY ("artwork_id") REFERENCES "public"."artworks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_artworks" ADD CONSTRAINT "club_artworks_added_by_user_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "club_artworks_club_idx" ON "club_artworks" USING btree ("club_id","added_at" desc);--> statement-breakpoint
CREATE INDEX "club_artworks_artwork_idx" ON "club_artworks" USING btree ("artwork_id");