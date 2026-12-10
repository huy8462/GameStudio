CREATE TABLE "asset_usages" (
	"game_id" text NOT NULL,
	"asset_id" text NOT NULL,
	"version" integer NOT NULL,
	"owner_game_id" text NOT NULL,
	"added_by" text NOT NULL,
	"used_at" timestamp with time zone NOT NULL,
	CONSTRAINT "asset_usages_game_id_asset_id_version_pk" PRIMARY KEY("game_id","asset_id","version")
);
--> statement-breakpoint
CREATE TABLE "import_checks" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"upload_id" text NOT NULL,
	"uploaded_by" text NOT NULL,
	"report" jsonb NOT NULL,
	"game_id" text,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "publications" (
	"id" text PRIMARY KEY NOT NULL,
	"public_id" text NOT NULL,
	"game_id" text NOT NULL,
	"n" integer NOT NULL,
	"job_id" text NOT NULL,
	"data_version" integer NOT NULL,
	"publish_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"not_met" boolean DEFAULT false NOT NULL,
	"qa" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"confirmed_at" timestamp with time zone,
	"credits" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"changes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"changes_more" integer DEFAULT 0 NOT NULL,
	"previous_id" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"taken_down_at" timestamp with time zone,
	"taken_down_by" text,
	"takedown_reason" text,
	CONSTRAINT "publications_public_id_unique" UNIQUE("public_id")
);
--> statement-breakpoint
CREATE TABLE "share_links" (
	"id" text PRIMARY KEY NOT NULL,
	"game_id" text NOT NULL,
	"publication_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"token_hint" text NOT NULL,
	"mode" text DEFAULT 'coDinh' NOT NULL,
	"expires_at" timestamp with time zone,
	"require_login" boolean DEFAULT false NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by" text,
	"revoke_reason" text,
	"last_used_at" timestamp with time zone,
	CONSTRAINT "share_links_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "uploads" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"parts" integer DEFAULT 0 NOT NULL,
	"bytes" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'DangTai' NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "tags" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "object_key" text;--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "sha256" text;--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN "replacement_ref" text;--> statement-breakpoint
CREATE INDEX "asset_usages_owner" ON "asset_usages" USING btree ("owner_game_id","asset_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "publications_game_n" ON "publications" USING btree ("game_id","n");--> statement-breakpoint
CREATE INDEX "share_links_game_mode" ON "share_links" USING btree ("game_id","mode");