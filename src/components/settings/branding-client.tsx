"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ACCENT_PRESETS,
  DEFAULT_BRANDING,
  isValidHex,
  resolveAccentSet,
  type Branding,
} from "@/lib/branding";
import { CURRENCIES, DEFAULT_CURRENCY, type Currency } from "@/lib/money";
import { cn } from "@/lib/utils";
import { useResolvedTheme } from "@/components/use-theme";
import { BrandLogo } from "@/components/brand-mark";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";

export function BrandingClient({
  initial = null,
  brandDefault = null,
}: {
  /** La marca ya leída en el servidor: sin ella, la pantalla la pide y muestra un esqueleto. */
  initial?: Branding | null;
  /** El acento y el nombre de la marca del despliegue (Rei), resueltos en el servidor. */
  brandDefault?: { name: string; accent: string; accentLabel: string } | null;
} = {}) {
  const router = useRouter();
  const mode = useResolvedTheme();
  const fallback = brandDefault ?? { name: DEFAULT_BRANDING.name, accent: DEFAULT_BRANDING.accent, accentLabel: "" };
  const [name, setName] = useState(initial?.name ?? "");
  const [accent, setAccent] = useState<string>(initial?.accent ?? fallback.accent);
  const [currency, setCurrency] = useState<Currency>(initial?.currency ?? DEFAULT_CURRENCY);
  const [loaded, setLoaded] = useState(initial !== null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (initial) return;
    fetch("/api/settings/branding")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { branding: Branding } | null) => {
        if (d) {
          setName(d.branding.name);
          setAccent(d.branding.accent);
          if (d.branding.currency) setCurrency(d.branding.currency);
        }
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, [initial]);

  // El acento de la marca del despliegue va primero entre los presets cuando
  // no es ya uno de ellos (la esmeralda de Rei).
  const presets: [string, string][] = [
    ...(brandDefault && !(brandDefault.accent.toLowerCase() in ACCENT_PRESETS)
      ? [[brandDefault.accent.toLowerCase(), brandDefault.accentLabel] as [string, string]]
      : []),
    ...Object.entries(ACCENT_PRESETS).map(([hex, preset]) => [hex, preset.label] as [string, string]),
  ];
  const isPreset = presets.some(([hex]) => hex === accent.toLowerCase());
  // La vista previa muestra el acento tal como se verá en el tema activo: los
  // presets están pensados para fondo claro y en oscuro se aclaran.
  const previewSet = resolveAccentSet(accent, mode);

  async function save() {
    setSaving(true);
    setError(null);
    setSaved(false);
    const res = await fetch("/api/settings/branding", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: name.trim(), accent, currency }),
    }).catch(() => null);
    setSaving(false);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as {
        error?: { message?: string };
      } | null;
      setError(data?.error?.message ?? "No se pudo guardar");
      return;
    }
    setSaved(true);
    // Re-renderiza el árbol server (layout raíz inyecta el acento y el título)
    router.refresh();
  }

  if (!loaded) {
    return (
      <div className="max-w-2xl">
        <Card>
          <CardHeader>
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-4 w-full max-w-md" />
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-1.5">
              <Skeleton className="h-3.5 w-16" />
              <Skeleton className="h-9 w-full max-w-xs" />
            </div>
            <div className="space-y-1.5">
              <Skeleton className="h-3.5 w-32" />
              <Skeleton className="h-9 w-full max-w-xs" />
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-2xl space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Marca del CRM</CardTitle>
          <CardDescription>
            Este CRM es tuyo: ponle el nombre de tu negocio y tu color. Se
            reflejan en toda la interfaz y en la pantalla de inicio de sesión.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="space-y-1.5">
            <Label htmlFor="brand-name">Nombre</Label>
            <Input
              id="brand-name"
              maxLength={30}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nombre del negocio"
              className="max-w-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="brand-currency">Moneda del negocio</Label>
            <select
              id="brand-currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value as Currency)}
              className="h-9 max-w-xs rounded-md border border-input bg-card px-2 text-sm"
            >
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <p className="text-xs text-text-3">
              Es la única que el Pipeline suma. Los montos capturados en otra
              moneda se muestran, pero quedan fuera del total de su columna.
            </p>
          </div>

          <div className="space-y-2">
            <Label>Color de acento</Label>
            <div className="flex flex-wrap items-center gap-2">
              {presets.map(([hex, label]) => (
                <button
                  key={hex}
                  onClick={() => setAccent(hex)}
                  title={label}
                  aria-label={label}
                  className={cn(
                    "flex items-center gap-2 rounded-[var(--chip-radius)] border px-3 py-1.5 text-[12.5px] font-medium transition-colors",
                    accent.toLowerCase() === hex
                      ? "border-text-2 bg-secondary"
                      : "border-border-strong hover:bg-accent"
                  )}
                >
                  <span
                    className="h-4 w-4 rounded-full"
                    style={{ background: resolveAccentSet(hex, mode).accent }}
                  />
                  {label}
                </button>
              ))}
              <label
                className={cn(
                  "flex cursor-pointer items-center gap-2 rounded-[var(--chip-radius)] border px-3 py-1.5 text-[12.5px] font-medium transition-colors",
                  !isPreset ? "border-text-2 bg-secondary" : "border-border-strong hover:bg-accent"
                )}
              >
                <input
                  type="color"
                  value={isValidHex(accent) ? accent : fallback.accent}
                  onChange={(e) => setAccent(e.target.value)}
                  className="h-4 w-4 cursor-pointer appearance-none border-0 bg-transparent p-0"
                />
                Personalizado
              </label>
            </div>
            <p className="text-xs text-text-3">
              Con un color personalizado, los tonos derivados (hover, fondos
              suaves) se calculan solos y se ajusta el contraste.
            </p>
          </div>

          {/* Vista previa. Los tokens del acento se sobreescriben SOLO dentro
              de esta caja, así la marca y el botón se pintan con el color que
              se está eligiendo (aún sin guardar) y con los mismos componentes
              que la barra lateral real. */}
          <div
            className="rounded-md border border-border-strong bg-brand-tint p-4"
            style={
              {
                "--accent": previewSet.accent,
                "--accent-hover": previewSet.hover,
                "--accent-soft": previewSet.soft,
                "--accent-tint": previewSet.tint,
                "--accent-text": previewSet.text,
                "--accent-fg": previewSet.fg,
              } as React.CSSProperties
            }
          >
            <div className="flex items-center gap-2.5">
              <div className="min-w-0">
                <BrandLogo branding={{ name: name.trim() || fallback.name }} />
                <span className="kicker mt-1.5 block">CRM · WhatsApp</span>
              </div>
              <span className="flex-1" />
              <span className="rounded-[var(--btn-radius,9999px)] bg-brand px-3.5 py-1.5 text-xs font-semibold text-brand-fg shadow-sm">
                Botón de ejemplo
              </span>
            </div>
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}
          {saved && <p className="text-sm" style={{ color: previewSet.text }}>Marca guardada ✓</p>}
          <Button disabled={saving || !name.trim()} onClick={() => void save()}>
            {saving ? "Guardando…" : "Guardar marca"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
