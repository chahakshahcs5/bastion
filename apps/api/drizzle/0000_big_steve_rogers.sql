CREATE TABLE "global_leaderboard" (
	"id" varchar(64) PRIMARY KEY NOT NULL,
	"user_id" uuid,
	"callsign" varchar(20) NOT NULL,
	"prestige_level" integer DEFAULT 0 NOT NULL,
	"score" integer NOT NULL,
	"kills" integer NOT NULL,
	"headshots" integer NOT NULL,
	"accuracy_percent" integer NOT NULL,
	"mode_id" varchar(32) NOT NULL,
	"world_id" varchar(32) NOT NULL,
	"outcome" varchar(16) NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"is_seeded" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "player_saves" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"progression" jsonb,
	"career" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"token_hash" varchar(64) PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"callsign" varchar(20) NOT NULL,
	"password_hash" text NOT NULL,
	"password_salt" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "global_leaderboard" ADD CONSTRAINT "global_leaderboard_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_saves" ADD CONSTRAINT "player_saves_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_leaderboard_score" ON "global_leaderboard" USING btree ("score" DESC NULLS LAST,"recorded_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_leaderboard_mode" ON "global_leaderboard" USING btree ("mode_id","score" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_sessions_user" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_sessions_expires_at" ON "sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "users_callsign_lower_idx" ON "users" USING btree (lower("callsign"));