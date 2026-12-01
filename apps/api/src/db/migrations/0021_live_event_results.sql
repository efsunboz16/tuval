ALTER TABLE "live_events" ADD COLUMN "results_revealed" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "live_event_submissions" ADD COLUMN "rank" integer;--> statement-breakpoint
ALTER TABLE "live_event_submissions" ADD COLUMN "vote_count" integer;--> statement-breakpoint
ALTER TABLE "live_event_submissions" ADD COLUMN "score_sum" integer;--> statement-breakpoint
ALTER TABLE "live_event_submissions" ADD COLUMN "five_count" integer;