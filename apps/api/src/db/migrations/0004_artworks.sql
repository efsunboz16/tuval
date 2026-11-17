-- Trigram matching for artworks.search_text (ARCHITECTURE.md §5.9); Neon ships the extension.
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE TABLE "artwork_assets" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"artwork_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"variant" text,
	"format" text NOT NULL,
	"bucket" text NOT NULL,
	"storage_key" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"bytes" integer NOT NULL,
	"sha256" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "artwork_assets_storageKey_unique" UNIQUE("storage_key")
);
--> statement-breakpoint
CREATE TABLE "artworks" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"owner_id" uuid NOT NULL,
	"title" text NOT NULL,
	"slug" text NOT NULL,
	"description" text,
	"year" integer,
	"medium" text NOT NULL,
	"medium_note" text,
	"surface" text,
	"height_cm" numeric,
	"width_cm" numeric,
	"depth_cm" numeric,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"visibility" text NOT NULL,
	"public_consent_at" timestamp with time zone,
	"status" text NOT NULL,
	"position" text COLLATE "C" NOT NULL,
	"aspect_ratio" numeric NOT NULL,
	"dominant_color" text,
	"palette" text[] DEFAULT '{}'::text[] NOT NULL,
	"wall_tint" text,
	"thumbhash" text,
	"digitization" jsonb,
	"upload_session_id" uuid,
	"published_at" timestamp with time zone,
	"featured_at" timestamp with time zone,
	"featured_by" uuid,
	"like_count" integer DEFAULT 0 NOT NULL,
	"view_count" integer DEFAULT 0 NOT NULL,
	"search_text" text NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "likes" (
	"user_id" uuid NOT NULL,
	"artwork_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "likes_user_id_artwork_id_pk" PRIMARY KEY("user_id","artwork_id")
);
--> statement-breakpoint
ALTER TABLE "artwork_assets" ADD CONSTRAINT "artwork_assets_artwork_id_artworks_id_fk" FOREIGN KEY ("artwork_id") REFERENCES "public"."artworks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artworks" ADD CONSTRAINT "artworks_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artworks" ADD CONSTRAINT "artworks_featured_by_user_id_fk" FOREIGN KEY ("featured_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "likes" ADD CONSTRAINT "likes_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "likes" ADD CONSTRAINT "likes_artwork_id_artworks_id_fk" FOREIGN KEY ("artwork_id") REFERENCES "public"."artworks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "artwork_assets_artwork_id_idx" ON "artwork_assets" USING btree ("artwork_id");--> statement-breakpoint
CREATE INDEX "artworks_gallery_idx" ON "artworks" USING btree ("status","visibility","published_at" desc) WHERE "artworks"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "artworks_owner_position_idx" ON "artworks" USING btree ("owner_id","position");--> statement-breakpoint
CREATE INDEX "artworks_tags_idx" ON "artworks" USING gin ("tags");--> statement-breakpoint
CREATE INDEX "artworks_search_text_idx" ON "artworks" USING gin ("search_text" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "likes_artwork_id_idx" ON "likes" USING btree ("artwork_id");