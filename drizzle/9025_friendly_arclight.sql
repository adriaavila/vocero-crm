CREATE TABLE "cobro" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"contact_id" text NOT NULL,
	"concepto" text NOT NULL,
	"monto_cents" integer NOT NULL,
	"moneda" text NOT NULL,
	"vence_el" date NOT NULL,
	"estado" text DEFAULT 'pendiente' NOT NULL,
	"recordatorios" integer DEFAULT 0 NOT NULL,
	"ultimo_recordatorio_at" timestamp,
	"ultimo_error" text,
	"reportado_at" timestamp,
	"reportado_message_id" text,
	"pagado_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cobro_ajustes" (
	"organization_id" text PRIMARY KEY NOT NULL,
	"template_id" text,
	"automatico" boolean DEFAULT false NOT NULL,
	"dias_antes" integer DEFAULT 1 NOT NULL,
	"cada_dias" integer DEFAULT 3 NOT NULL,
	"maximo" integer DEFAULT 3 NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cobro" ADD CONSTRAINT "cobro_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cobro" ADD CONSTRAINT "cobro_contact_id_contact_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contact"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cobro_ajustes" ADD CONSTRAINT "cobro_ajustes_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cobro_ajustes" ADD CONSTRAINT "cobro_ajustes_template_id_template_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."template"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "cobro_org_contact_concepto_uq" ON "cobro" USING btree ("organization_id","contact_id","concepto");--> statement-breakpoint
CREATE INDEX "cobro_org_estado_idx" ON "cobro" USING btree ("organization_id","estado","vence_el");--> statement-breakpoint
CREATE INDEX "cobro_contact_idx" ON "cobro" USING btree ("contact_id");