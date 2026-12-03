"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, ImagePlus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

/**
 * Capa de agencia — «Lo que tu agente puede mandar»: imágenes o PDF que el
 * agente manda por WhatsApp cuando el cliente pregunta por eso (la oferta del
 * mes, un folleto). Ver `server/agencia/materiales.ts`.
 */

type Material = {
  id: string;
  title: string;
  whenToSend: string;
  kind: "image" | "document";
  caption: string | null;
  enabled: boolean;
  mediaAssetId: string;
};

const ACCEPT = "image/jpeg,image/png,image/webp,application/pdf";

export function MaterialesAgente() {
  const [materials, setMaterials] = useState<Material[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [whenToSend, setWhenToSend] = useState("");
  const [caption, setCaption] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/agent/materials", { cache: "no-store" }).catch(() => null);
    if (!res?.ok) {
      setMaterials([]);
      return;
    }
    const data = (await res.json()) as { materials: Material[] };
    setMaterials(data.materials);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function upload() {
    if (!file || !title.trim() || !whenToSend.trim()) return;
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.set("file", file);
    form.set("title", title.trim());
    form.set("whenToSend", whenToSend.trim());
    if (caption.trim()) form.set("caption", caption.trim());
    const res = await fetch("/api/agent/materials", { method: "POST", body: form }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const body = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(body?.error?.message ?? "No se pudo subir. Vuelve a intentarlo.");
      return;
    }
    setFile(null);
    setTitle("");
    setWhenToSend("");
    setCaption("");
    if (fileRef.current) fileRef.current.value = "";
    await load();
  }

  async function patch(id: string, body: Partial<Pick<Material, "enabled">>) {
    setError(null);
    const res = await fetch(`/api/agent/materials/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    if (!res?.ok) setError("No se pudo guardar el cambio.");
    await load();
  }

  async function remove(id: string) {
    setError(null);
    const res = await fetch(`/api/agent/materials/${id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) setError("No se pudo borrar.");
    await load();
  }

  return (
    <Card id="materiales">
      <CardHeader>
        <CardTitle>Lo que tu agente puede mandar</CardTitle>
        <CardDescription>
          Sube una imagen o un PDF (la oferta del mes, un folleto) y dile cuándo mandarlo. Tu agente lo
          manda por WhatsApp solo cuando el cliente pregunta por eso, una vez por conversación.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && (
          <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint px-3 py-2 text-sm text-danger-text">
            {error}
          </p>
        )}

        {materials === null ? (
          <p className="text-sm text-muted-foreground">Cargando…</p>
        ) : materials.length > 0 ? (
          <ul className="space-y-2">
            {materials.map((m) => (
              <li key={m.id} className="flex items-start gap-3 rounded-md border p-3">
                {m.kind === "image" ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/media/${m.mediaAssetId}`}
                    alt=""
                    className="h-16 w-16 shrink-0 rounded-md border object-cover"
                  />
                ) : (
                  <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-md border">
                    <FileText className="h-6 w-6 text-muted-foreground" aria-hidden="true" />
                  </span>
                )}
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-medium">{m.title}</p>
                  <p className="mt-0.5 text-muted-foreground">Cuándo: {m.whenToSend}</p>
                  {m.caption && <p className="mt-0.5 text-muted-foreground">Texto: {m.caption}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Switch
                    checked={m.enabled}
                    label={`Mandar ${m.title}`}
                    onCheckedChange={(v) => void patch(m.id, { enabled: v })}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Borrar ${m.title}`}
                    className="h-11 w-11"
                    onClick={() => void remove(m.id)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">Todavía no hay nada. Tu agente solo responde con texto.</p>
        )}

        <div className="space-y-3 rounded-md border p-3">
          <p className="text-sm font-medium">Agregar imagen o PDF</p>
          <div className="space-y-1.5">
            <Label htmlFor="material-file">Archivo</Label>
            <Input
              id="material-file"
              ref={fileRef}
              type="file"
              accept={ACCEPT}
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
            <p className="text-xs text-muted-foreground">JPG, PNG o WebP hasta 5 MB, o PDF hasta 10 MB.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="material-title">Nombre</Label>
            <Input
              id="material-title"
              placeholder="Oferta de diciembre"
              maxLength={80}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="material-when">Cuándo mandarlo</Label>
            <Textarea
              id="material-when"
              rows={2}
              maxLength={300}
              placeholder="Cuando pregunten por la oferta, la preventa o los precios de diciembre"
              value={whenToSend}
              onChange={(e) => setWhenToSend(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="material-caption">Texto que acompaña (opcional)</Label>
            <Input
              id="material-caption"
              maxLength={1024}
              placeholder="Esta es la oferta vigente de diciembre"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
            />
          </div>
          <Button
            size="sm"
            className="min-h-11"
            onClick={() => void upload()}
            disabled={busy || !file || !title.trim() || !whenToSend.trim()}
          >
            <ImagePlus className="h-4 w-4" /> {busy ? "Subiendo…" : "Agregar"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
