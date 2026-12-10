import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { brand } from "@/lib/brand";
import { isAllokSaaSMode, isKnownAllokHost } from "@/lib/tenant-host";
import { AllokWordmark } from "@/components/agencia/allok/mark";

/**
 * Fork (agencia): los términos y la privacidad del SaaS de allok, los que
 * acepta quien se da de alta. Rei tiene los suyos en /terminos y /privacidad
 * (grupo `(marketing)`); fuera de allok en modo SaaS, esto no existe.
 */
export default async function AllokLegalLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  if (brand().id !== "allok" || !isAllokSaaSMode() || !isKnownAllokHost(host)) notFound();

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="border-b border-border">
        <div className="mx-auto flex h-16 max-w-2xl items-center justify-between gap-3 px-5">
          <a href="https://allok.fun" className="inline-flex min-h-11 items-center">
            <AllokWordmark width={84} className="text-foreground" />
          </a>
          <Link href="/login" className="inline-flex min-h-11 items-center rounded-md px-3 text-sm font-medium text-brand-text transition-colors hover:bg-brand-tint">
            Ingresar
          </Link>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t border-border bg-subtle">
        <nav aria-label="Legal" className="mx-auto flex max-w-2xl flex-wrap items-center gap-x-5 px-5 py-6 text-sm text-text-3">
          <Link href="/legal/terminos" className="inline-flex min-h-11 items-center hover:text-foreground">Términos</Link>
          <Link href="/legal/privacidad" className="inline-flex min-h-11 items-center hover:text-foreground">Privacidad</Link>
          <span>ALLOK LLC</span>
        </nav>
      </footer>
    </div>
  );
}
