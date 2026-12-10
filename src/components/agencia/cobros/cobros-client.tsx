"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast-provider";
import { useEvents } from "@/components/use-events";
import { fechaLegible, type EstadoCobro, type FilaCobro } from "@/lib/cobros";
import { formatMoneyCents } from "@/lib/money";

/**
 * Fork (agencia) — Cobros: quién debe, a quién ya se le recordó, quién avisó
 * que pagó y quién pagó. Los textos de la pantalla son funcionales; el copy
 * de venta vive aparte.
 */

type Cobro = {
  id: string;
  contactId: string;
  nombre: string;
  telefono: string | null;
  concepto: string;
  montoCents: number;
  moneda: string;
  venceEl: string;
  estado: EstadoCobro;
  recordatorios: number;
  ultimoRecordatorioAt: string | null;
  ultimoError: string | null;
  reportadoAt: string | null;
  externo: boolean;
};

type Ajustes = {
  templateId: string | null;
  automatico: boolean;
  diasAntes: number;
  cadaDias: number;
  maximo: number;
};

type Plantilla = { id: string; name: string; language: string; category: string; status: string; body: string };

type Datos = {
  cobros: Cobro[];
  resumen: Record<EstadoCobro, { cantidad: number; montoCents: number }>;
  ajustes: Ajustes;
  tocanHoy: string[];
  moneda: string;
  plantillas: Plantilla[];
};

type Revision = { filas: FilaCobro[]; errores: { linea: number; motivo: string; texto: string }[] };

const ETIQUETA: Record<EstadoCobro, string> = {
  pendiente: "Pendiente",
  reportado: "Avisó que pagó",
  pagado: "Pagado",
  anulado: "Anulado",
};

const VARIANTE: Record<EstadoCobro, "secondary" | "warning" | "success" | "outline"> = {
  pendiente: "secondary",
  reportado: "warning",
  pagado: "success",
  anulado: "outline",
};

const FILTROS: (EstadoCobro | "todos")[] = ["todos", "pendiente", "reportado", "pagado", "anulado"];

async function leerError(res: Response): Promise<string> {
  try {
    const j = (await res.json()) as { error?: { message?: string } };
    return j.error?.message ?? "Algo salió mal";
  } catch {
    return "Algo salió mal";
  }
}

export function CobrosClient({ esDueno }: { esDueno: boolean }) {
  const notify = useToast();
  const [datos, setDatos] = useState<Datos | null>(null);
  const [filtro, setFiltro] = useState<EstadoCobro | "todos">("todos");
  const [cargando, setCargando] = useState<string | null>(null);
  const [mostrarCarga, setMostrarCarga] = useState(false);
  const [mostrarAjustes, setMostrarAjustes] = useState(false);

  const cargar = useCallback(async () => {
    const q = filtro === "todos" ? "" : `?estado=${filtro}`;
    const res = await fetch(`/api/cobros${q}`, { cache: "no-store" });
    if (res.ok) setDatos((await res.json()) as Datos);
  }, [filtro]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  // Un «ya pagué» que llega mientras la pantalla está abierta la mueve sola.
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEvents({
    onMessageNew: () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void cargar(), 800);
    },
  });

  async function cambiarEstado(id: string, accion: "pagado" | "pendiente" | "anulado") {
    setCargando(id);
    const res = await fetch(`/api/cobros/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ accion }),
    });
    setCargando(null);
    if (!res.ok) return notify(await leerError(res), "error");
    await cargar();
  }

  async function recordar(body: { ids: string[] } | { queTocanHoy: true }, clave: string) {
    setCargando(clave);
    const res = await fetch("/api/cobros/recordar", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    setCargando(null);
    if (!res.ok) return notify(await leerError(res), "error");
    const r = (await res.json()) as { enviados: number; fallidos: number; resultados: { ok: boolean; error?: string }[] };
    if (r.fallidos > 0) {
      const motivo = r.resultados.find((x) => !x.ok)?.error ?? "";
      notify(`Enviados: ${r.enviados}. Fallaron: ${r.fallidos}. ${motivo}`, "error");
    } else {
      notify(r.enviados === 1 ? "Recordatorio enviado" : `${r.enviados} recordatorios enviados`);
    }
    await cargar();
  }

  if (!datos) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const plantillaElegida = datos.plantillas.find((p) => p.id === datos.ajustes.templateId) ?? null;
  const money = (cents: number, moneda = datos.moneda) => formatMoneyCents(cents, moneda, "es-BO") ?? String(cents / 100);

  return (
    <div className="space-y-5" data-testid="cobros">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {(["pendiente", "reportado", "pagado", "anulado"] as const).map((e) => (
          <button
            key={e}
            type="button"
            onClick={() => setFiltro(e)}
            className="rounded-md border bg-card p-3 text-left hover:border-foreground"
            data-testid={`resumen-${e}`}
          >
            <p className="text-xs font-semibold text-text-3">{ETIQUETA[e]}</p>
            <p className="text-lg font-bold">{datos.resumen[e].cantidad}</p>
            <p className="text-xs text-text-3">{money(datos.resumen[e].montoCents)}</p>
          </button>
        ))}
      </div>

      {esDueno && !plantillaElegida && (
        <div className="rounded-md border border-warning-soft bg-warning-tint p-3 text-sm text-warning-text" data-testid="aviso-plantilla">
          Para enviar recordatorios, elige o crea la plantilla en Ajustes de cobros.
        </div>
      )}
      {esDueno && plantillaElegida && plantillaElegida.status !== "approved" && (
        <div className="rounded-md border border-warning-soft bg-warning-tint p-3 text-sm text-warning-text">
          La plantilla «{plantillaElegida.name}» está {plantillaElegida.status === "rejected" ? "rechazada" : "en revisión de Meta"}. Los recordatorios salen cuando esté aprobada.
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {esDueno && (
          <>
            <Button size="sm" onClick={() => setMostrarCarga((v) => !v)} data-testid="abrir-carga">
              Cargar lista
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={datos.tocanHoy.length === 0 || cargando !== null}
              onClick={() => void recordar({ queTocanHoy: true }, "hoy")}
              data-testid="recordar-hoy"
            >
              Recordar a los que toca hoy ({datos.tocanHoy.length})
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setMostrarAjustes((v) => !v)} data-testid="abrir-ajustes">
              Ajustes de cobros
            </Button>
          </>
        )}
        <div className="ml-auto flex flex-wrap gap-1">
          {FILTROS.map((f) => (
            <Button key={f} size="sm" variant={filtro === f ? "secondary" : "ghost"} onClick={() => setFiltro(f)}>
              {f === "todos" ? "Todos" : ETIQUETA[f]}
            </Button>
          ))}
        </div>
      </div>

      {esDueno && mostrarCarga && (
        <CargaLista
          moneda={datos.moneda}
          onGuardado={async () => {
            setMostrarCarga(false);
            await cargar();
          }}
        />
      )}
      {esDueno && mostrarAjustes && (
        <>
          <AjustesCobros datos={datos} onGuardado={cargar} />
          <ConectarApp />
        </>
      )}

      {datos.cobros.length === 0 ? (
        <div className="rounded-md border border-dashed p-8 text-center text-sm text-text-3" data-testid="cobros-vacio">
          {filtro === "todos" ? "Todavía no hay cobros. Carga tu lista para empezar." : "No hay cobros en este estado."}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <table className="w-full text-sm" data-testid="tabla-cobros">
            <thead className="bg-subtle text-left text-xs text-text-3">
              <tr>
                <th className="px-3 py-2">Nombre</th>
                <th className="px-3 py-2">Concepto</th>
                <th className="px-3 py-2 text-right">Monto</th>
                <th className="px-3 py-2">Vence</th>
                <th className="px-3 py-2">Estado</th>
                <th className="px-3 py-2">Recordatorios</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y">
              {datos.cobros.map((c) => (
                <tr key={c.id} data-testid="fila-cobro" data-estado={c.estado} data-nombre={c.nombre}>
                  <td className="px-3 py-2">
                    <Link href={`/inbox?contact=${c.contactId}`} className="font-semibold hover:underline">
                      {c.nombre}
                    </Link>
                    {c.telefono && <p className="text-xs text-text-3">+{c.telefono}</p>}
                  </td>
                  <td className="px-3 py-2">{c.concepto}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{money(c.montoCents, c.moneda)}</td>
                  <td className="px-3 py-2 tabular-nums">{fechaLegible(c.venceEl)}</td>
                  <td className="px-3 py-2">
                    <Badge variant={VARIANTE[c.estado]}>{ETIQUETA[c.estado]}</Badge>
                    {c.externo && <p className="mt-1 text-[11px] text-text-3">Desde tu app</p>}
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {c.recordatorios}
                    {c.ultimoRecordatorioAt && (
                      <span className="text-text-3"> · último {new Date(c.ultimoRecordatorioAt).toLocaleDateString("es-BO")}</span>
                    )}
                    {c.ultimoError && (
                      <p className="text-danger-text" data-testid="error-cobro">
                        {c.ultimoError}
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex justify-end gap-1">
                      {c.estado === "pendiente" && esDueno && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={cargando !== null}
                          onClick={() => void recordar({ ids: [c.id] }, c.id)}
                          data-testid="recordar"
                        >
                          Recordar
                        </Button>
                      )}
                      {c.estado === "reportado" && (
                        <>
                          {c.externo ? (
                            <span className="self-center text-xs text-text-3" data-testid="confirmar-en-app">
                              Confírmalo en tu app
                            </span>
                          ) : (
                            <Button size="sm" disabled={cargando !== null} onClick={() => void cambiarEstado(c.id, "pagado")} data-testid="confirmar-pago">
                              Confirmar pago
                            </Button>
                          )}
                          <Button size="sm" variant="ghost" disabled={cargando !== null} onClick={() => void cambiarEstado(c.id, "pendiente")}>
                            No era
                          </Button>
                        </>
                      )}
                      {!c.externo && c.estado === "pendiente" && (
                        <Button size="sm" variant="ghost" disabled={cargando !== null} onClick={() => void cambiarEstado(c.id, "pagado")} data-testid="marcar-pagado">
                          Pagado
                        </Button>
                      )}
                      {!c.externo && (c.estado === "pendiente" || c.estado === "reportado") && (
                        <Button size="sm" variant="ghost" disabled={cargando !== null} onClick={() => void cambiarEstado(c.id, "anulado")}>
                          Anular
                        </Button>
                      )}
                      {!c.externo && (c.estado === "pagado" || c.estado === "anulado") && (
                        <Button size="sm" variant="ghost" disabled={cargando !== null} onClick={() => void cambiarEstado(c.id, "pendiente")}>
                          Reabrir
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function CargaLista({ moneda, onGuardado }: { moneda: string; onGuardado: () => Promise<void> }) {
  const notify = useToast();
  const [texto, setTexto] = useState("");
  const [codigoPais, setCodigoPais] = useState("591");
  const [revision, setRevision] = useState<Revision | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function enviar(soloRevisar: boolean) {
    setOcupado(true);
    const res = await fetch("/api/cobros", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ texto, soloRevisar, codigoPais }),
    });
    setOcupado(false);
    if (!res.ok) return notify(await leerError(res), "error");
    if (soloRevisar) {
      setRevision((await res.json()) as Revision);
      return;
    }
    const r = (await res.json()) as { creados: number; actualizados: number; omitidos: number };
    notify(`Guardado: ${r.creados} nuevos, ${r.actualizados} actualizados${r.omitidos ? `, ${r.omitidos} sin tocar (ya no estaban pendientes)` : ""}`);
    setTexto("");
    setRevision(null);
    await onGuardado();
  }

  return (
    <div className="space-y-3 rounded-md border bg-card p-4" data-testid="carga-lista">
      <div>
        <p className="text-sm font-semibold">Pega tu lista</p>
        <p className="text-xs text-text-3">
          Copia desde Excel o Google Sheets cinco columnas, en este orden: nombre, teléfono, concepto, monto ({moneda}) y
          fecha de vencimiento (día/mes/año). Una persona por fila.
        </p>
      </div>
      <Textarea
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value);
          setRevision(null);
        }}
        rows={6}
        placeholder={"Ana Pérez\t70012345\tMensualidad diciembre\t350\t10/12/2026"}
        data-testid="texto-lista"
      />
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-28">
          <Label htmlFor="codigo-pais" className="text-xs">
            Código de país
          </Label>
          <Input id="codigo-pais" value={codigoPais} onChange={(e) => setCodigoPais(e.target.value.replace(/\D/g, "").slice(0, 3))} />
        </div>
        <Button size="sm" variant="outline" disabled={!texto.trim() || ocupado} onClick={() => void enviar(true)} data-testid="revisar-lista">
          Revisar
        </Button>
        {revision && revision.filas.length > 0 && (
          <Button size="sm" disabled={ocupado} onClick={() => void enviar(false)} data-testid="guardar-lista">
            Guardar {revision.filas.length} {revision.filas.length === 1 ? "cobro" : "cobros"}
          </Button>
        )}
      </div>
      {revision && (
        <div className="space-y-2 text-xs" data-testid="revision">
          <p>
            {revision.filas.length} filas listas
            {revision.errores.length > 0 && `, ${revision.errores.length} con problemas (no se guardan)`}.
          </p>
          {revision.errores.length > 0 && (
            <ul className="space-y-1 text-danger-text" data-testid="errores-lista">
              {revision.errores.slice(0, 20).map((e) => (
                <li key={e.linea}>
                  Línea {e.linea}: {e.motivo} — <span className="text-text-3">{e.texto}</span>
                </li>
              ))}
            </ul>
          )}
          {revision.filas.length > 0 && (
            <table className="w-full">
              <tbody className="divide-y">
                {revision.filas.slice(0, 10).map((f, i) => (
                  <tr key={i}>
                    <td className="py-1">{f.nombre}</td>
                    <td className="py-1">+{f.telefono}</td>
                    <td className="py-1">{f.concepto}</td>
                    <td className="py-1 text-right">{formatMoneyCents(f.montoCents, moneda, "es-BO")}</td>
                    <td className="py-1">{fechaLegible(f.venceEl)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}

function AjustesCobros({ datos, onGuardado }: { datos: Datos; onGuardado: () => Promise<void> }) {
  const notify = useToast();
  const [a, setA] = useState<Ajustes>(datos.ajustes);
  const [ocupado, setOcupado] = useState(false);
  const elegibles = datos.plantillas.filter((p) => p.status !== "rejected");

  async function guardar(siguiente: Ajustes = a) {
    setOcupado(true);
    const res = await fetch("/api/cobros/ajustes", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(siguiente),
    });
    setOcupado(false);
    if (!res.ok) return notify(await leerError(res), "error");
    notify("Ajustes guardados");
    await onGuardado();
  }

  async function crearRecomendada() {
    setOcupado(true);
    const res = await fetch("/api/cobros/ajustes", { method: "POST" });
    setOcupado(false);
    if (!res.ok) return notify(await leerError(res), "error");
    const { plantilla } = (await res.json()) as { plantilla: { id: string; status: string } };
    setA((x) => ({ ...x, templateId: plantilla.id }));
    notify(plantilla.status === "approved" ? "Plantilla lista" : "Plantilla enviada a Meta para revisión");
    await onGuardado();
  }

  const num = (k: "diasAntes" | "cadaDias" | "maximo", v: string) =>
    setA((x) => ({ ...x, [k]: Math.max(0, Math.min(30, Number(v.replace(/\D/g, "")) || 0)) }));

  return (
    <div className="space-y-4 rounded-md border bg-card p-4" data-testid="ajustes-cobros">
      <div className="space-y-1">
        <Label htmlFor="plantilla-cobro" className="text-xs">
          Plantilla del recordatorio
        </Label>
        <div className="flex flex-wrap gap-2">
          <select
            id="plantilla-cobro"
            className="h-9 min-w-56 rounded-md border bg-background px-2 text-sm"
            value={a.templateId ?? ""}
            onChange={(e) => setA((x) => ({ ...x, templateId: e.target.value || null }))}
            data-testid="select-plantilla"
          >
            <option value="">Elige una plantilla</option>
            {elegibles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.language}){p.status === "approved" ? "" : " — en revisión"}
              </option>
            ))}
          </select>
          <Button size="sm" variant="outline" disabled={ocupado} onClick={() => void crearRecomendada()} data-testid="crear-plantilla">
            Crear plantilla recomendada
          </Button>
        </div>
        <p className="text-xs text-text-3">
          Usa una plantilla de utilidad con 4 variables: nombre, concepto, monto y fecha de vencimiento.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-4">
        <div className="w-28">
          <Label className="text-xs">Días antes</Label>
          <Input value={String(a.diasAntes)} onChange={(e) => num("diasAntes", e.target.value)} />
        </div>
        <div className="w-28">
          <Label className="text-xs">Repetir cada (días)</Label>
          <Input value={String(a.cadaDias)} onChange={(e) => num("cadaDias", e.target.value)} />
        </div>
        <div className="w-28">
          <Label className="text-xs">Máximo</Label>
          <Input value={String(a.maximo)} onChange={(e) => num("maximo", e.target.value)} />
        </div>
        <div className="flex items-center gap-2 pb-1">
          <Switch
            checked={a.automatico}
            onCheckedChange={(v) => setA((x) => ({ ...x, automatico: v }))}
            label="Enviar recordatorios automáticamente"
          />
          <span className="text-sm">Enviar solos</span>
        </div>
        <Button size="sm" disabled={ocupado || a.cadaDias < 1 || a.maximo < 1} onClick={() => void guardar()} data-testid="guardar-ajustes">
          Guardar
        </Button>
      </div>
    </div>
  );
}

/**
 * La clave con la que la otra app del negocio (p. ej. la de clases) manda
 * sus cobros y lee los avisos de pago. Se muestra UNA vez al generarla.
 */
function ConectarApp() {
  const notify = useToast();
  const [estado, setEstado] = useState<{ ultimos4: string; creadaAt: string } | null | undefined>(undefined);
  const [nueva, setNueva] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    void fetch("/api/cobros/clave", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { clave: null }))
      .then((j: { clave: { ultimos4: string; creadaAt: string } | null }) => setEstado(j.clave));
  }, []);

  async function generar() {
    if (estado && !window.confirm("La clave actual dejará de funcionar. ¿Generar una nueva?")) return;
    setOcupado(true);
    const res = await fetch("/api/cobros/clave", { method: "POST" });
    setOcupado(false);
    if (!res.ok) return notify(await leerError(res), "error");
    const j = (await res.json()) as { clave: string; ultimos4: string };
    setNueva(j.clave);
    setEstado({ ultimos4: j.ultimos4, creadaAt: new Date().toISOString() });
  }

  async function revocar() {
    if (!window.confirm("Tu app dejará de poder enviar cobros. ¿Desconectar?")) return;
    setOcupado(true);
    const res = await fetch("/api/cobros/clave", { method: "DELETE" });
    setOcupado(false);
    if (!res.ok) return notify(await leerError(res), "error");
    setNueva(null);
    setEstado(null);
  }

  return (
    <div className="space-y-3 rounded-md border bg-card p-4" data-testid="conectar-app">
      <div>
        <p className="text-sm font-semibold">Conectar tu app</p>
        <p className="text-xs text-text-3">
          Si tus alumnos y pagos viven en otra app, esa app puede mandar aquí sus cobros y leer quién avisó que pagó. El
          pago se confirma en tu app.
        </p>
      </div>
      {nueva && (
        <div className="space-y-1 rounded-md border border-warning-soft bg-warning-tint p-3 text-xs text-warning-text">
          <p>Cópiala ahora: no se vuelve a mostrar.</p>
          <code className="block break-all font-mono text-[12px] text-foreground" data-testid="clave-nueva">
            {nueva}
          </code>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {estado === undefined ? null : estado ? (
          <span className="text-text-3" data-testid="clave-activa">
            Clave activa ···{estado.ultimos4}
          </span>
        ) : (
          <span className="text-text-3">Sin conectar</span>
        )}
        <Button size="sm" variant="outline" disabled={ocupado} onClick={() => void generar()} data-testid="generar-clave">
          {estado ? "Generar clave nueva" : "Generar clave"}
        </Button>
        {estado && (
          <Button size="sm" variant="ghost" disabled={ocupado} onClick={() => void revocar()}>
            Desconectar
          </Button>
        )}
      </div>
    </div>
  );
}
