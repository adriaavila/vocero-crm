ALTER TABLE "cobro" ADD COLUMN "externo_id" text;--> statement-breakpoint
ALTER TABLE "cobro_ajustes" ADD COLUMN "api_key_hash" text;--> statement-breakpoint
ALTER TABLE "cobro_ajustes" ADD COLUMN "api_key_ultimos4" text;--> statement-breakpoint
ALTER TABLE "cobro_ajustes" ADD COLUMN "api_key_creada_at" timestamp;--> statement-breakpoint
CREATE UNIQUE INDEX "cobro_org_externo_uq" ON "cobro" USING btree ("organization_id","externo_id") WHERE "cobro"."externo_id" is not null;--> statement-breakpoint
CREATE INDEX "cobro_org_updated_idx" ON "cobro" USING btree ("organization_id","updated_at");--> statement-breakpoint
ALTER TABLE "cobro_ajustes" ADD CONSTRAINT "cobro_ajustes_api_key_hash_unique" UNIQUE("api_key_hash");