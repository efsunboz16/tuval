CREATE TABLE "live_event_votes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"event_id" uuid NOT NULL,
	"submission_id" uuid NOT NULL,
	"voter_id" uuid NOT NULL,
	"score" smallint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_event_votes_submission_voter_unique" UNIQUE("submission_id","voter_id"),
	CONSTRAINT "live_event_votes_score_check" CHECK ("live_event_votes"."score" between 1 and 5)
);
--> statement-breakpoint
ALTER TABLE "live_events" ADD COLUMN "slide_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "live_events" ADD COLUMN "paused_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "live_events" ADD COLUMN "previous_slide_ended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "live_event_votes" ADD CONSTRAINT "live_event_votes_event_id_live_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."live_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_event_votes" ADD CONSTRAINT "live_event_votes_submission_id_live_event_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."live_event_submissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_event_votes" ADD CONSTRAINT "live_event_votes_voter_id_user_id_fk" FOREIGN KEY ("voter_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "live_event_votes_event_idx" ON "live_event_votes" USING btree ("event_id","submission_id");