CREATE TABLE "announcements" (
	"id" text PRIMARY KEY NOT NULL,
	"text" varchar(200) NOT NULL,
	"level" text NOT NULL,
	"show_from" timestamp with time zone NOT NULL,
	"show_until" timestamp with time zone NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "events_outbox" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"channel" text NOT NULL,
	"type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "game_heads" (
	"game_id" text PRIMARY KEY NOT NULL,
	"version" integer NOT NULL,
	"data" jsonb NOT NULL,
	"data_hash" text NOT NULL,
	"bytes" integer DEFAULT 0 NOT NULL,
	"patch_bytes_since_full" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "game_plans" (
	"game_id" text PRIMARY KEY NOT NULL,
	"data_version" integer NOT NULL,
	"data_hash" text NOT NULL,
	"plan" jsonb NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "game_status_cache" (
	"game_id" text PRIMARY KEY NOT NULL,
	"data_version" integer NOT NULL,
	"key" text DEFAULT '' NOT NULL,
	"stage" text DEFAULT 'TaoMoi' NOT NULL,
	"flags" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"report" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job_reports" (
	"job_id" text NOT NULL,
	"step" text NOT NULL,
	"report" jsonb NOT NULL,
	CONSTRAINT "job_reports_job_id_step_pk" PRIMARY KEY("job_id","step")
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"game_id" text NOT NULL,
	"type" text NOT NULL,
	"params" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'Cho' NOT NULL,
	"result" text,
	"progress" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"requested_by" text NOT NULL,
	"worker_id" text,
	"attempt" integer DEFAULT 0 NOT NULL,
	"estimate_s" integer DEFAULT 60 NOT NULL,
	"priority" integer DEFAULT 50 NOT NULL,
	"data_version" integer NOT NULL,
	"data_hash" text NOT NULL,
	"snapshot_ref" text NOT NULL,
	"singleton_key" text,
	"cache_hits" integer DEFAULT 0 NOT NULL,
	"output_ref" text,
	"error" text,
	"run_after" timestamp with time zone DEFAULT now() NOT NULL,
	"lease_until" timestamp with time zone,
	"cancel_requested" boolean DEFAULT false NOT NULL,
	"retry_of" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "jobs_status" CHECK ("jobs"."status" in ('Cho','DangChay','Xong','Loi','DaHuy'))
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"game_id" text,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"count" integer DEFAULT 1 NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"group_key" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ops_heartbeats" (
	"key" text PRIMARY KEY NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"ok" boolean NOT NULL,
	"note" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE "perf_samples" (
	"id" text PRIMARY KEY NOT NULL,
	"game_id" text NOT NULL,
	"build_id" text NOT NULL,
	"sample" jsonb NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "storage_usage" (
	"game_id" text PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"bytes" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "upgrade_candidates" (
	"job_id" text PRIMARY KEY NOT NULL,
	"game_id" text NOT NULL,
	"base_version" integer NOT NULL,
	"candidate_ref" text NOT NULL,
	"report" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'cho' NOT NULL,
	"decided_by" text,
	"decided_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "worker_status" (
	"worker_id" text PRIMARY KEY NOT NULL,
	"host" text NOT NULL,
	"doctor" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"ready" boolean DEFAULT false NOT NULL,
	"slots" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"heartbeat_at" timestamp with time zone DEFAULT now() NOT NULL,
	"version" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "game_versions" ALTER COLUMN "data" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "game_versions" ADD COLUMN "kind" text DEFAULT 'full' NOT NULL;--> statement-breakpoint
ALTER TABLE "game_versions" ADD COLUMN "patch" jsonb;--> statement-breakpoint
ALTER TABLE "game_versions" ADD COLUMN "patch_bytes" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "game_versions" ADD COLUMN "prev_n" integer;--> statement-breakpoint
ALTER TABLE "game_versions" ADD COLUMN "name" text;--> statement-breakpoint
ALTER TABLE "game_versions" ADD COLUMN "starred" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "quotas" ADD COLUMN "ai_usd_per_day" numeric DEFAULT '5' NOT NULL;--> statement-breakpoint
CREATE INDEX "outbox_channel" ON "events_outbox" USING btree ("channel","id");--> statement-breakpoint
CREATE INDEX "jobs_game" ON "jobs" USING btree ("game_id","created_at");--> statement-breakpoint
CREATE INDEX "jobs_queue" ON "jobs" USING btree ("status","priority","created_at");--> statement-breakpoint
CREATE INDEX "jobs_active_user" ON "jobs" USING btree ("requested_by") WHERE status in ('Cho','DangChay');--> statement-breakpoint
CREATE INDEX "notif_user" ON "notifications" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "perf_game" ON "perf_samples" USING btree ("game_id","at");--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_singleton_active" ON "jobs" USING btree ("singleton_key") WHERE status in ('Cho','DangChay') and singleton_key is not null;--> statement-breakpoint
INSERT INTO "game_heads" ("game_id", "version", "data", "data_hash", "bytes")
SELECT v.game_id, v.n, v.data, v.data_hash, octet_length(v.data::text)
FROM "game_versions" v JOIN "games" g ON g.id = v.game_id AND g.current_version = v.n
ON CONFLICT DO NOTHING;
