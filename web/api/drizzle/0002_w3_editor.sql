CREATE TABLE "asset_reviews" (
	"id" text PRIMARY KEY NOT NULL,
	"game_id" text NOT NULL,
	"asset_id" text NOT NULL,
	"version" integer NOT NULL,
	"decision" text NOT NULL,
	"reason" text,
	"by_user" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assets" (
	"game_id" text NOT NULL,
	"asset_id" text NOT NULL,
	"version" integer NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"status" text DEFAULT 'ChoDuyet' NOT NULL,
	"risk" text DEFAULT 'thuong' NOT NULL,
	"round" integer DEFAULT 0 NOT NULL,
	"metrics" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"source" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"images" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"minor_variant" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assets_game_id_asset_id_version_pk" PRIMARY KEY("game_id","asset_id","version")
);
--> statement-breakpoint
CREATE TABLE "change_proposals" (
	"id" text PRIMARY KEY NOT NULL,
	"game_id" text NOT NULL,
	"author_id" text NOT NULL,
	"msg_id" text,
	"task" text NOT NULL,
	"base_version" integer NOT NULL,
	"request" text NOT NULL,
	"summary" text NOT NULL,
	"ops" jsonb NOT NULL,
	"rejected_ops" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"impact" jsonb NOT NULL,
	"major" boolean DEFAULT false NOT NULL,
	"brief_update" jsonb,
	"status" text DEFAULT 'ChoDuyet' NOT NULL,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"applied_ops" jsonb,
	"applied_version" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "edit_locks" (
	"game_id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"session_hash" text NOT NULL,
	"acquired_at" timestamp with time zone NOT NULL,
	"heartbeat_at" timestamp with time zone NOT NULL,
	"last_activity_at" timestamp with time zone NOT NULL,
	"grace_session_hash" text,
	"grace_until" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "relay_calls" ADD COLUMN "meta" jsonb;--> statement-breakpoint
CREATE INDEX "asset_reviews_asset" ON "asset_reviews" USING btree ("game_id","asset_id","version");--> statement-breakpoint
CREATE INDEX "assets_status" ON "assets" USING btree ("game_id","status");--> statement-breakpoint
CREATE INDEX "proposals_game" ON "change_proposals" USING btree ("game_id","created_at");