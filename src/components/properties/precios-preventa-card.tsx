"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, Pencil, RefreshCw } from "lucide-react";
import {
  FUENTES_TC,
  FUENTE_TC_LABELS,
  TC_VIGENCIA_HORAS,
  formatTc,
  planDePagos,
  tcVigente,
  textoTc,
  usdABs,
  type FuenteTc,
  type Precios,
  type TipoDeCambio,
} from "@/lib/realty/cotizador";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { apiErrorMessage } from "@/components/realty/shared";

const SELECT_CLASS =
  "h-9 max-sm:h-11 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-brand-soft focus-visible:border-brand";

/** Con menos de estas horas de vida, el cambio ofrece «Renovar». */
const AVISO_HORAS = 4;

const ENTERO = new Intl.NumberFormat("es-BO", { maximumFractionDigits: 0 });

/** «11,90» o «11.90» → 11.9. Vacío o inválido → NaN. */
function parseNumero(raw: string): number {
  const limpio = raw.trim().replace(/\s/g, "").replace(",", ".");
  if (limpio === "" || !/^\d*\.?\d*$/.test(limpio)) return NaN;
  return Number(limpio);
}

function horasRestantes(tc: TipoDeCambio, ahora: number): number {
  return Math.max(0, TC_VIGENCIA_HORAS - (ahora - Date.parse(tc.fijadoEn)) / 3_600_000);
}

function textoVence(horas: number): string {
  if (horas < 1) return "vence en menos de 1 h";
  return `vence en ${Math.ceil(horas)} h`;
}

type Form = {
  tc: string;
  fuente: FuenteTc;
  inicial: string;
  cuotas: string;
  recargo: string;
};

function formDe(precios: Precios | null): Form {
  return {
    tc: precios?.tc ? String(precios.tc.bobPorUsd).replace(".", ",") : "",
    fuente: precios?.tc?.fuente ?? "bcb",
    inicial: precios?.plan ? String(precios.plan.inicialPct).replace(".", ",") : "",
    cuotas: precios?.plan ? String(precios.plan.cuotas) : "",
    recargo: precios?.plan ? String(precios.plan.recargoPct).replace(".", ",") : "0",
  };
}

type Validado =
  | { ok: true; tc: { bobPorUsd: number; fuente: FuenteTc } | null; plan: NonNullable<Precios["plan"]> | null }
  | { ok: false; error: string };

function validar(f: Form): Validado {
  let tc: { bobPorUsd: number; fuente: FuenteTc } | null = null;
  if (f.tc.trim() !== "") {
    const valor = parseNumero(f.tc);
    if (!Number.isFinite(valor) || valor <= 0 || valor > 1000) {
      return { ok: false, error: "El cambio debe ser un número mayor que 0, por ejemplo 11,90." };
    }
    tc = { bobPorUsd: valor, fuente: f.fuente };
  }
  let plan: NonNullable<Precios["plan"]> | null = null;
  const hayPlan = f.inicial.trim() !== "" || f.cuotas.trim() !== "";
  if (hayPlan) {
    const inicialPct = parseNumero(f.inicial);
    const cuotas = parseNumero(f.cuotas);
    const recargoPct = f.recargo.trim() === "" ? 0 : parseNumero(f.recargo);
    if (!Number.isFinite(inicialPct) || inicialPct < 0 || inicialPct > 100) {
      return { ok: false, error: "La cuota inicial va de 0 a 100 %." };
    }
    if (!Number.isInteger(cuotas) || cuotas < 1 || cuotas > 240) {
      return { ok: false, error: "Las cuotas son un número entero de 1 a 240." };
    }
    if (!Number.isFinite(recargoPct) || recargoPct < 0 || recargoPct > 100) {
      return { ok: false, error: "El recargo va de 0 a 100 %." };
    }
    plan = { inicialPct, cuotas, recargoPct };
  }
  return { ok: true, tc, plan };
}

/** Ejemplo de USD 100.000 con lo que hay escrito en el formulario. */
function ejemplo(v: Validado): string | null {
  if (!v.ok || (!v.tc && !v.plan)) return null;
  const base = 100_000;
  const tc: TipoDeCambio | null = v.tc ? { ...v.tc, fijadoEn: new Date().toISOString() } : null;
  const aMoneda = (usd: number) => (tc ? `Bs ${ENTERO.format(usdABs(usd, tc))}` : `USD ${ENTERO.format(usd)}`);
  const partes = [`USD ${ENTERO.format(base)}${tc ? ` = ${aMoneda(base)}` : ""}`];
  if (v.plan) {
    const p = planDePagos(base, v.plan);
    partes.push(`inicial ${aMoneda(p.inicial)}`, `${p.cuotas} cuotas de ${aMoneda(p.cuota)}`);
  }
  return partes.join(" · ");
}

export function PreciosPreventaCard() {
  const [precios, setPrecios] = useState<Precios | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [ahora, setAhora] = useState(() => Date.now());

  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<Form>(() => formDe(null));
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/properties/precios").catch(() => null);
    if (!res || !res.ok) {
      setLoadError(await apiErrorMessage(res, "No se pudo cargar el cambio y el plan"));
      setLoading(false);
      return;
    }
    const json = (await res.json()) as { precios: Precios };
    setPrecios(json.precios);
    setLoadError(null);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Para que «vence en N h» y el vencimiento no dependan de recargar la página.
  useEffect(() => {
    const id = setInterval(() => setAhora(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!saved) return;
    const id = setTimeout(() => setSaved(false), 4000);
    return () => clearTimeout(id);
  }, [saved]);

  const validado = useMemo(() => validar(form), [form]);
  const vista = useMemo(() => ejemplo(validado), [validado]);

  async function put(tc: { bobPorUsd: number; fuente: FuenteTc } | null, plan: Precios["plan"]) {
    setSaving(true);
    setFormError(null);
    const res = await fetch("/api/properties/precios", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tc, plan }),
    }).catch(() => null);
    setSaving(false);
    if (!res || !res.ok) {
      setFormError(await apiErrorMessage(res, "No se pudo guardar"));
      return false;
    }
    const json = (await res.json()) as { precios: Precios };
    setPrecios(json.precios);
    setAhora(Date.now());
    setSaved(true);
    return true;
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (!validado.ok) {
      setFormError(validado.error);
      return;
    }
    if (await put(validado.tc, validado.plan)) setEditing(false);
  }

  async function renovar() {
    if (!precios?.tc) return;
    const { bobPorUsd, fuente } = precios.tc;
    await put({ bobPorUsd, fuente }, precios.plan);
  }

  function abrir() {
    setForm(formDe(precios));
    setFormError(null);
    setEditing(true);
  }

  const wrap = "border-b bg-muted px-4 py-2.5 sm:px-6";

  if (loading) {
    return (
      <div className={wrap} aria-busy="true" aria-label="Cargando cambio y plan">
        <Skeleton className="h-5 w-full max-w-md" />
      </div>
    );
  }

  if (loadError && !precios) {
    return (
      <div className={cn(wrap, "flex flex-wrap items-center gap-x-3 gap-y-1 text-xs")} role="alert">
        <span className="text-destructive-text">{loadError}</span>
        <Button
          variant="ghost"
          size="sm"
          className="max-sm:h-11"
          onClick={() => {
            setLoading(true);
            void load();
          }}
        >
          Reintentar
        </Button>
      </div>
    );
  }

  const tc = precios?.tc ?? null;
  const plan = precios?.plan ?? null;
  const vigente = tcVigente(tc, new Date(ahora));
  const vencido = tc !== null && !vigente;
  const horas = tc && vigente ? horasRestantes(tc, ahora) : 0;
  const porVencer = vigente && horas <= AVISO_HORAS;
  const planTexto = plan
    ? `Plan: ${ENTERO.format(plan.inicialPct)}% inicial + ${plan.cuotas} cuotas${plan.recargoPct > 0 ? ` (recargo ${ENTERO.format(plan.recargoPct)}%)` : ""}`
    : null;

  let estado: React.ReactNode;
  let accion = "Editar";
  if (vigente && tc) {
    estado = (
      <>
        <span className="font-medium text-foreground">{textoTc(tc)}</span>
        <span className={porVencer ? "text-warning-text" : "text-text-3"}> · {textoVence(horas)}</span>
        {planTexto && <span className="text-text-2"> · {planTexto}</span>}
      </>
    );
  } else if (vencido) {
    accion = "Fijar cambio de hoy";
    estado = (
      <>
        <span className="font-medium text-warning-text">El cambio venció: el agente cotiza solo en dólares</span>
        {planTexto && <span className="text-text-2"> · {planTexto}</span>}
      </>
    );
  } else if (plan) {
    estado = (
      <>
        <span className="text-text-2">Sin cambio: el agente cotiza solo en dólares</span>
        <span className="text-text-2"> · {planTexto}</span>
      </>
    );
    accion = "Fijar cambio de hoy";
  } else {
    accion = "Configurar";
    estado = <span className="text-text-2">Sin cambio ni plan: el agente cotiza solo el precio del catálogo</span>;
  }

  return (
    <section aria-label="Cambio del día y plan de pagos" className={wrap}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p className="min-w-0 text-xs" aria-live="polite">
          {estado}
          {saved && (
            <span className="ml-2 inline-flex items-center gap-1 text-success-text">
              <Check className="h-3 w-3" aria-hidden /> Guardado
            </span>
          )}
        </p>
        {!editing && (
          <div className="flex items-center gap-1">
            {(vencido || porVencer) && tc && (
              <Button variant="outline" size="sm" className="max-sm:h-11" onClick={renovar} disabled={saving}>
                <RefreshCw className="h-3.5 w-3.5" aria-hidden /> {saving ? "Renovando…" : `Renovar TC ${formatTc(tc)}`}
              </Button>
            )}
            <Button
              variant={vencido && !tc ? "default" : "ghost"}
              size="sm"
              className="max-sm:h-11"
              onClick={abrir}
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden /> {accion}
            </Button>
          </div>
        )}
      </div>
      {formError && !editing && (
        <p className="mt-1 text-xs text-destructive-text" role="alert">
          {formError}
        </p>
      )}

      {editing && (
        <form onSubmit={guardar} className="mt-3 space-y-4 pb-1" noValidate>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <div className="space-y-1.5 lg:col-span-2">
              <Label htmlFor="pp-tc" className="text-xs">
                Cambio de hoy (Bs por 1 USD)
              </Label>
              <Input
                id="pp-tc"
                inputMode="decimal"
                placeholder="11,90"
                value={form.tc}
                onChange={(e) => setForm({ ...form, tc: e.target.value })}
                className="max-sm:h-11"
              />
            </div>
            <div className="space-y-1.5 lg:col-span-2">
              <Label htmlFor="pp-fuente" className="text-xs">
                Fuente del cambio
              </Label>
              <select
                id="pp-fuente"
                className={SELECT_CLASS}
                value={form.fuente}
                onChange={(e) => setForm({ ...form, fuente: e.target.value as FuenteTc })}
              >
                {FUENTES_TC.map((f) => (
                  <option key={f} value={f}>
                    {FUENTE_TC_LABELS[f]}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end lg:col-span-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="max-sm:h-11"
                onClick={() => setForm({ ...form, tc: "" })}
                disabled={form.tc === ""}
              >
                Quitar el cambio
              </Button>
            </div>

            <div className="space-y-1.5 lg:col-span-2">
              <Label htmlFor="pp-inicial" className="text-xs">
                Cuota inicial (%)
              </Label>
              <Input
                id="pp-inicial"
                inputMode="decimal"
                placeholder="30"
                value={form.inicial}
                onChange={(e) => setForm({ ...form, inicial: e.target.value })}
                className="max-sm:h-11"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pp-cuotas" className="text-xs">
                Cuotas mensuales
              </Label>
              <Input
                id="pp-cuotas"
                inputMode="numeric"
                placeholder="24"
                value={form.cuotas}
                onChange={(e) => setForm({ ...form, cuotas: e.target.value })}
                className="max-sm:h-11"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pp-recargo" className="text-xs">
                Recargo (%)
              </Label>
              <Input
                id="pp-recargo"
                inputMode="decimal"
                placeholder="0"
                value={form.recargo}
                onChange={(e) => setForm({ ...form, recargo: e.target.value })}
                className="max-sm:h-11"
              />
            </div>
            <div className="flex items-end lg:col-span-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="max-sm:h-11"
                onClick={() => setForm({ ...form, inicial: "", cuotas: "", recargo: "0" })}
                disabled={form.inicial === "" && form.cuotas === ""}
              >
                Quitar el plan
              </Button>
            </div>
          </div>

          <p className="text-xs text-text-3">
            El agente solo cotiza en bolivianos con un cambio fijado hace menos de {TC_VIGENCIA_HORAS} horas. Pasado ese
            tiempo, cotiza solo en dólares hasta que lo vuelvas a fijar.
          </p>

          {vista && (
            <p className="rounded-md border bg-card px-3 py-2 text-xs text-text-2" aria-live="polite">
              <span className="text-text-3">Ejemplo: </span>
              {vista}
            </p>
          )}

          {formError && (
            <p className="text-xs text-destructive-text" role="alert">
              {formError}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" className="max-sm:h-11" disabled={saving}>
              {saving ? "Guardando…" : "Guardar"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="max-sm:h-11"
              onClick={() => setEditing(false)}
              disabled={saving}
            >
              Cancelar
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
