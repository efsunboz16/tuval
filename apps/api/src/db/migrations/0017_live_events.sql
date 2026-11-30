CREATE TABLE "live_event_log" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"event_id" uuid NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_id" uuid,
	"kind" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "live_event_participants" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"event_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"status" text DEFAULT 'joined' NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_event_participants_event_user_unique" UNIQUE("event_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "live_events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"club_id" uuid NOT NULL,
	"type" text NOT NULL,
	"title" text NOT NULL,
	"slug" text NOT NULL,
	"description" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cover_key" text,
	"location" text,
	"audience" text DEFAULT 'club_members' NOT NULL,
	"capacity" integer DEFAULT 30 NOT NULL,
	"settings" jsonb NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"scheduled_at" timestamp with time zone,
	"join_code" text,
	"lobby_opened_at" timestamp with time zone,
	"drawing_started_at" timestamp with time zone,
	"drawing_ends_at" timestamp with time zone,
	"submit_closes_at" timestamp with time zone,
	"voting_started_at" timestamp with time zone,
	"results_at" timestamp with time zone,
	"slide_index" integer,
	"slide_started_at" timestamp with time zone,
	"paused" boolean DEFAULT false NOT NULL,
	"created_by" uuid,
	"published_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_events_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "live_event_id" uuid;--> statement-breakpoint
ALTER TABLE "live_event_log" ADD CONSTRAINT "live_event_log_event_id_live_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."live_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_event_log" ADD CONSTRAINT "live_event_log_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_event_participants" ADD CONSTRAINT "live_event_participants_event_id_live_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."live_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_event_participants" ADD CONSTRAINT "live_event_participants_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_events" ADD CONSTRAINT "live_events_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_events" ADD CONSTRAINT "live_events_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "live_event_log_event_idx" ON "live_event_log" USING btree ("event_id","at");--> statement-breakpoint
CREATE INDEX "live_event_participants_event_idx" ON "live_event_participants" USING btree ("event_id","status","joined_at");--> statement-breakpoint
CREATE INDEX "live_event_participants_user_idx" ON "live_event_participants" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "live_events_club_idx" ON "live_events" USING btree ("club_id","created_at" desc) WHERE "live_events"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "live_events_status_scheduled_idx" ON "live_events" USING btree ("status","scheduled_at") WHERE "live_events"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "live_events_join_code_idx" ON "live_events" USING btree ("join_code") WHERE "live_events"."status" = 'lobby' and "live_events"."deleted_at" is null;--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_live_event_id_live_events_id_fk" FOREIGN KEY ("live_event_id") REFERENCES "public"."live_events"("id") ON DELETE set null ON UPDATE no action;