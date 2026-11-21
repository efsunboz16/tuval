CREATE TABLE "competition_entries" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"competition_id" uuid NOT NULL,
	"artwork_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"statement" text,
	"status" text DEFAULT 'submitted' NOT NULL,
	"shortlisted_at" timestamp with time zone,
	"rank" integer,
	"award" text,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "competition_entries_competition_artwork_unique" UNIQUE("competition_id","artwork_id")
);
--> statement-breakpoint
CREATE TABLE "competitions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"club_id" uuid NOT NULL,
	"title" text NOT NULL,
	"slug" text NOT NULL,
	"cover_key" text,
	"description" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"rules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"prizes" text,
	"eligibility" text DEFAULT 'club_members' NOT NULL,
	"allowed_media" text[],
	"max_entries_per_user" integer DEFAULT 1 NOT NULL,
	"starts_at" timestamp with time zone,
	"submission_deadline" timestamp with time zone,
	"results_at" timestamp with time zone,
	"status" text DEFAULT 'draft' NOT NULL,
	"entries_visibility" text DEFAULT 'after_deadline' NOT NULL,
	"admins_can_enter" boolean DEFAULT false NOT NULL,
	"judges" uuid[] DEFAULT '{}' NOT NULL,
	"created_by" uuid,
	"published_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "competitions_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "competition_entries" ADD CONSTRAINT "competition_entries_competition_id_competitions_id_fk" FOREIGN KEY ("competition_id") REFERENCES "public"."competitions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_entries" ADD CONSTRAINT "competition_entries_artwork_id_artworks_id_fk" FOREIGN KEY ("artwork_id") REFERENCES "public"."artworks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competition_entries" ADD CONSTRAINT "competition_entries_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competitions" ADD CONSTRAINT "competitions_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "competitions" ADD CONSTRAINT "competitions_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "competition_entries_competition_idx" ON "competition_entries" USING btree ("competition_id","status");--> statement-breakpoint
CREATE INDEX "competition_entries_user_idx" ON "competition_entries" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "competition_entries_artwork_idx" ON "competition_entries" USING btree ("artwork_id");--> statement-breakpoint
CREATE INDEX "competitions_status_deadline_idx" ON "competitions" USING btree ("status","submission_deadline") WHERE "competitions"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "competitions_club_idx" ON "competitions" USING btree ("club_id","created_at" desc) WHERE "competitions"."deleted_at" is null;--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_competition_id_competitions_id_fk" FOREIGN KEY ("competition_id") REFERENCES "public"."competitions"("id") ON DELETE set null ON UPDATE no action;