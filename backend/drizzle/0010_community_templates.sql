CREATE TABLE "community_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"author_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"tags" text[] DEFAULT ARRAY[]::text[] NOT NULL,
	"data" jsonb NOT NULL,
	"v" integer NOT NULL,
	"min_app" text,
	"likes_count" integer DEFAULT 0 NOT NULL,
	"reports_count" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'visible' NOT NULL,
	"search" "tsvector" DEFAULT ''::tsvector NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "community_templates_status_chk" CHECK ("community_templates"."status" in ('visible', 'hidden', 'removed'))
);
--> statement-breakpoint
CREATE TABLE "template_likes" (
	"user_id" uuid NOT NULL,
	"template_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "template_likes_user_id_template_id_pk" PRIMARY KEY("user_id","template_id")
);
--> statement-breakpoint
CREATE TABLE "template_reports" (
	"user_id" uuid NOT NULL,
	"template_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "template_reports_user_id_template_id_pk" PRIMARY KEY("user_id","template_id")
);
--> statement-breakpoint
ALTER TABLE "community_templates" ADD CONSTRAINT "community_templates_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_likes" ADD CONSTRAINT "template_likes_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_likes" ADD CONSTRAINT "template_likes_template_id_community_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."community_templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_reports" ADD CONSTRAINT "template_reports_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "template_reports" ADD CONSTRAINT "template_reports_template_id_community_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."community_templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "community_templates_status_created_idx" ON "community_templates" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "community_templates_status_likes_idx" ON "community_templates" USING btree ("status","likes_count");--> statement-breakpoint
CREATE INDEX "community_templates_search_idx" ON "community_templates" USING gin ("search");--> statement-breakpoint
CREATE INDEX "community_templates_tags_idx" ON "community_templates" USING gin ("tags");--> statement-breakpoint
CREATE INDEX "community_templates_author_idx" ON "community_templates" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX "template_likes_template_idx" ON "template_likes" USING btree ("template_id");--> statement-breakpoint
CREATE INDEX "template_reports_template_idx" ON "template_reports" USING btree ("template_id");