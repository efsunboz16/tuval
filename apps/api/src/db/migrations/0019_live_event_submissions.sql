CREATE TABLE "live_event_submissions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"artwork_id" uuid NOT NULL,
	"submitted_at" timestamp with time zone NOT NULL,
	"replaced_at" timestamp with time zone,
	"preview_key" text NOT NULL,
	"slide_order" integer,
	"hidden_at" timestamp with time zone,
	"hidden_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_event_submissions_event_user_unique" UNIQUE("event_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "artworks" ADD COLUMN "live_event_id" uuid;--> statement-breakpoint
ALTER TABLE "live_event_submissions" ADD CONSTRAINT "live_event_submissions_event_id_live_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."live_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_event_submissions" ADD CONSTRAINT "live_event_submissions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_event_submissions" ADD CONSTRAINT "live_event_submissions_artwork_id_artworks_id_fk" FOREIGN KEY ("artwork_id") REFERENCES "public"."artworks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_event_submissions" ADD CONSTRAINT "live_event_submissions_hidden_by_user_id_fk" FOREIGN KEY ("hidden_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "live_event_submissions_event_idx" ON "live_event_submissions" USING btree ("event_id","submitted_at");--> statement-breakpoint
CREATE INDEX "live_event_submissions_artwork_idx" ON "live_event_submissions" USING btree ("artwork_id");--> statement-breakpoint
ALTER TABLE "artworks" ADD CONSTRAINT "artworks_live_event_id_live_events_id_fk" FOREIGN KEY ("live_event_id") REFERENCES "public"."live_events"("id") ON DELETE set null ON UPDATE no action;