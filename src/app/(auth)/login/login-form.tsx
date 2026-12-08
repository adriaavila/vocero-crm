"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signIn } from "@/lib/auth/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function LoginForm({
  saasClosed,
  saasMode = saasClosed,
  resetEnabled = false,
  brandName,
  startUrl,
  helpUrl,
  channelSuffix,
  reiBrand = false,
}: {
  saasClosed: boolean;
  /** Despliegue SaaS, abierto o cerrado: ahí no hay "propietario" a quien pedirle la contraseña. */
  saasMode?: boolean;
  /** Conector de correo encendido: "olvidé mi contraseña" se resuelve solo en /forgot-password. */
  resetEnabled?: boolean;
  /** Rei no tiene "cuenta inicial": quien no tiene cuenta escribe a Rei. */
  reiBrand?: boolean;
  /** Resueltos en el servidor: ver el comentario en register-form.tsx. */
  brandName: string;
  startUrl: string;
  helpUrl: string;
  /** "por WhatsApp" / "por correo" — el canal que de verdad tiene configurado esta marca. */
  channelSuffix: string;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const { error: err } = await signIn.email({ email, password });
    setLoading(false);
    if (err) {
      setError(
        err.status === 429
          ? "Demasiados intentos. Espera unos minutos."
          : "Correo o contraseña incorrectos."
      );
      return;
    }
    const tenant = await fetch("/api/saas/tenant").then((response) =>
      response.ok ? response.json().catch(() => null) : null
    ).catch(() => null) as { url?: string | null } | null;
    if (tenant?.url && new URL(tenant.url).origin !== window.location.origin) {
      window.location.assign(`${tenant.url}/overview`);
      return;
    }
    router.push("/overview");
    router.refresh();
  }

  const contactRecovery = saasClosed || saasMode || reiBrand;
  const forgot = resetEnabled ? (
    <Link href="/forgot-password" className="inline-flex min-h-11 items-center text-primary underline underline-offset-4">
      ¿Olvidaste tu contraseña?
    </Link>
  ) : contactRecovery ? (
    <>
      ¿Olvidaste tu contraseña?{" "}
      <a href={helpUrl} className="inline-flex min-h-11 items-center text-primary hover:underline">
        Escríbenos {channelSuffix}
      </a>
    </>
  ) : (
    "¿Perdiste el acceso? Pide al propietario que restablezca tu contraseña."
  );

  return (
    <Card className="shadow-md">
      <CardHeader>
        <CardTitle>Iniciar sesión</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="email">Correo</Label>
            <Input
              className="min-h-11"
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="password">Contraseña</Label>
            <Input
              className="min-h-11"
              id="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <Button type="submit" className="min-h-11 w-full" disabled={loading}>
            {loading ? "Entrando…" : "Entrar"}
          </Button>
          <p className="text-center text-xs text-muted-foreground">{forgot}</p>
          {saasClosed || reiBrand ? (
            <>
              <p className="text-center text-sm text-muted-foreground">
                ¿Aún no tienes {brandName}?{" "}
                <a href={startUrl} className="inline-flex min-h-11 items-center text-primary hover:underline">
                  Te lo dejamos andando
                </a>
              </p>
            </>
          ) : (
            <>
              <p className="text-center text-sm text-muted-foreground">
                ¿Primera vez aquí?{" "}
                <Link href="/register" className="inline-flex min-h-11 items-center text-primary hover:underline">
                  {saasMode ? "Prueba 7 días gratis" : "Crear la cuenta inicial"}
                </Link>
              </p>
            </>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
