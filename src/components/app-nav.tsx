"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Building2,
  CalendarDays,
  ChartColumn,
  CircleHelp,
  CircleUserRound,
  Gauge,
  FlaskConical,
  Inbox,
  Kanban,
  LogOut,
  Settings,
  Sparkles,
  Users,
  X,
  Wallet,
} from "lucide-react";
import type { Branding } from "@/lib/branding";
import type { ThemePreference } from "@/lib/theme";
import type { SaaSPlan } from "@/server/saas/billing";
import { planMeetsTier } from "@/lib/saas-plans";
import { cn, initials } from "@/lib/utils";
import { signOut } from "@/lib/auth/client";
import { useEvents } from "@/components/use-events";
import { pedirRefrescarEsperando } from "@/components/esperando/estado";
import { ThemeToggle } from "@/components/theme-toggle";
import { BrandLogo } from "@/components/brand-mark";
// Capa de agencia: la cabecera del SaaS (all ● k + estado + número).
import { AllokNavHead } from "@/components/agencia/allok/nav-head";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { APP_VERSION, BUILD_COMMIT, versionLabel } from "@/lib/version";

type NavItem = {
  href: string;
  label: string;
  icon: typeof Inbox;
  badge?: boolean;
  /**
   * Capa de agencia: solo el propietario. Un miembro del equipo del cliente
   * que entra a /agent o /lab rebota a Inicio, así que enseñarle el enlace es
   * ofrecerle una puerta cerrada — y de paso le sugiere que hay algo que
   * debería poder tocar.
   */
  owner?: boolean;
};

const NAV: NavItem[] = [
  // Capa de agencia: "Inicio" es el tablero de puesta en marcha
  // (`/api/readiness` + resumen). En una instancia que se entrega a un cliente
  // es la primera pantalla útil — qué falta para poder encender el agente.
  { href: "/overview", label: "Inicio", icon: Gauge },
  { href: "/inbox", label: "Bandeja", icon: Inbox, badge: true },
  { href: "/pipeline", label: "Pipeline", icon: Kanban },
  { href: "/contacts", label: "Contactos", icon: Users },
  { href: "/agent", label: "Agente", icon: Sparkles, owner: true },
  { href: "/lab", label: "Laboratorio", icon: FlaskConical, owner: true },
  // 019 (upstream) — Resultados reemplaza a Analítica: mide lo mismo que le
  // importaba a esa pantalla (y más — origen, ventas, agente) sin la capa de
  // agencia. La pantalla vieja se borró (ver src/app/(app)/analytics/page.tsx,
  // que solo redirige aquí).
  { href: "/results", label: "Resultados", icon: ChartColumn, owner: true },
];

function allokNavItems(): NavItem[] {
  return [
    { href: "/overview", label: "Inicio", icon: Gauge },
    { href: "/inbox", label: "Conversaciones", icon: Inbox, badge: true },
    // 019 §4: "Tu agente" contesta "¿qué sabe y cómo contesta?" (conocimiento
    // y horario). Sin esta entrada, /agent solo se alcanzaba con la URL.
    { href: "/agent", label: "Tu agente", icon: Sparkles, owner: true },
    { href: "/lab", label: "Probar tu agente", icon: FlaskConical, owner: true },
  ];
}

// Decisión de Adrian: Configuración va AL FINAL de todo, después de lo Pro
// (Ventas, Resultados, Agenda, Equipo) — es ajustes, no el destino de nadie.
// Vive aparte de ALLOK_NAV para que un plan gratis (sin ALLOK_PRO_NAV) siga
// viéndola última, y no en medio de la nada.
const CONFIGURACION_ITEM: NavItem = {
  href: "/settings",
  label: "Configuración",
  icon: Settings,
  owner: true,
};

const ALLOK_PRO_NAV: NavItem[] = [
  { href: "/pipeline", label: "Ventas", icon: Kanban },
  // Vertical inmobiliario (parte 1): el catálogo va junto a Ventas —es el
  // inventario del que salen los tratos—, antes de medir. Filtrada por
  // `realty` más abajo, como `/bookings` por `agenda`.
  { href: "/properties", label: "Propiedades", icon: Building2 },
  // 019 (upstream) — "primero se atiende y se organiza [Ventas], luego se
  // mide": no hay una entrada "Contactos" en el nav allok (va dentro de
  // Ventas), así que Resultados va justo después de Ventas y antes de la
  // logística (Agenda, Equipo). Solo dueño, y solo Pro (o superior, Agencia
  // incluida): ya lo filtra `planMeetsTier(saasPlan, "pro")` más abajo.
  { href: "/results", label: "Resultados", icon: ChartColumn, owner: true },
  { href: "/bookings", label: "Agenda", icon: CalendarDays },
  { href: "/settings/team", label: "Equipo", icon: Users, owner: true },
];

/**
 * El nav allok completo, en el orden que decidió Adrian: Configuración
 * SIEMPRE al final, incluso sin Pro (donde no hay nada de `ALLOK_PRO_NAV`
 * que la empuje). Exportada y pura para poder probar el orden sin renderizar
 * el componente — ver tests/unit/app-nav-order.test.ts.
 *
 * `realty` (parte 1 del vertical inmobiliario) es un flag POR ORGANIZACIÓN
 * (`organization.metadata.vertical`), no de instancia como `agenda`: un
 * mismo despliegue de Rei sirve a varias agencias. Por eso llega aparte
 * y no se deduce de `pro` — una organización Pro sin el vertical no debe ver
 * "Propiedades".
 */
export function buildAllokNav(
  pro: boolean,
  agenda: boolean,
  realty: boolean = false,
  // Se conserva por compatibilidad de llamada: ya no se usa (la pantalla de
  // pruebas se llama igual en todas partes: «Probar tu agente»).
  _productLabel = "allok"
): NavItem[] {
  return [
    ...allokNavItems(),
    ...(pro
      ? ALLOK_PRO_NAV.filter(
          (item) =>
            (item.href !== "/bookings" || agenda) &&
            (item.href !== "/properties" || realty)
        )
      : []),
    CONFIGURACION_ITEM,
  ];
}

/** 015 — "Citas" solo existe si esta instancia encendió la agenda. */
const AGENDA_ITEM: NavItem = {
  href: "/bookings",
  label: "Citas",
  icon: CalendarDays,
};

/** Fork — Cobros: existe solo con la bandera `COBROS` de la instancia. */
const COBROS_ITEM: NavItem = {
  href: "/cobros",
  label: "Cobros",
  icon: Wallet,
};

/** Vertical inmobiliario (parte 1) — solo en una instancia SIN `saasMode`. */
const PROPERTIES_ITEM: NavItem = {
  href: "/properties",
  label: "Propiedades",
  icon: Building2,
};

/**
 * Un renglón del menú, como el `side-item` del mockup de la landing: texto
 * semibold, esquinas de 9px y, activo, lavado del acento con tinta azul.
 */
function navItemClass(active: boolean) {
  return cn(
    "flex min-h-11 items-center gap-[10px] rounded-sm px-2.5 py-2.5 text-[13.5px] font-semibold transition-colors lg:min-h-10 lg:py-2",
    active
      ? "bg-brand-tint text-brand-text"
      : "text-text-2 hover:bg-accent hover:text-foreground"
  );
}

export function AppNav({
  branding,
  userName,
  role,
  theme,
  commit,
  agenda = false,
  cobros = false,
  realty = false,
  saasMode = false,
  allokBrand = false,
  productLabel = "allok",
  helpHref = null,
  saasPlan = null,
  open = false,
  onClose,
}: {
  branding: Branding;
  userName: string;
  role: string;
  theme: ThemePreference;
  /**
   * Commit resuelto en el servidor. Gana al de build porque puede venir de la
   * plataforma cuando quien construyó no lo pasó como build-arg.
   */
  commit?: string;
  /**
   * 015 — ¿hay agenda en esta instancia? Viene del servidor por prop y no se
   * deduce de los datos: una instancia con la agenda encendida pero sin citas
   * todavía debe ver la entrada igual.
   */
  agenda?: boolean;
  /** Fork — ¿esta instancia tiene Cobros (bandera `COBROS`)? */
  cobros?: boolean;
  /**
   * Vertical inmobiliario (parte 1) — ¿esta ORGANIZACIÓN tiene el vertical
   * activo? A diferencia de `agenda` (bandera de instancia), viene de
   * `organization.metadata.vertical`: dos agencias del mismo despliegue de
   * Rei pueden diferir.
   */
  realty?: boolean;
  saasMode?: boolean;
  /** El diseño allok (barra de tinta, all ● k con el estado). Solo la marca allok. */
  allokBrand?: boolean;
  /** Nombre del producto para el nav ("allok" / "Rei"). Resuelto en el servidor. */
  productLabel?: string;
  /** Soporte de la marca, resuelto en el servidor. Sin él no hay «Ayuda». */
  helpHref?: string | null;
  saasPlan?: SaaSPlan | null;
  /** Solo aplica por debajo de `lg`: en escritorio el lateral es fijo. */
  open?: boolean;
  onClose?: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [unread, setUnread] = useState(0);

  const unreadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function refetchUnread() {
    const res = await fetch("/api/conversations/unread").catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json()) as { unread: number };
    setUnread(data.unread);
  }

  // Una ráfaga de eventos (mensaje nuevo + marcado leído + cambio de estado)
  // es UNA consulta, no tres.
  function scheduleUnread() {
    if (unreadTimer.current) clearTimeout(unreadTimer.current);
    unreadTimer.current = setTimeout(() => {
      void refetchUnread();
      // Upstream 077 — el cintillo de «Esperando» relee con el mismo evento:
      // así no abre otra conexión en vivo.
      pedirRefrescarEsperando();
    }, 400);
  }

  useEffect(() => {
    void refetchUnread();
    return () => {
      if (unreadTimer.current) clearTimeout(unreadTimer.current);
    };
  }, []);

  useEvents({
    onMessageNew: scheduleUnread,
    onConversationUpdated: scheduleUnread,
    // Tras un corte, lo que pasó mientras tanto cambia quién espera.
    onReconnect: scheduleUnread,
  });

  const sha = commit || BUILD_COMMIT;
  const settingsActive = pathname.startsWith("/settings");
  // Citas va después de Pipeline: es el paso siguiente de un trato, no una
  // sección aparte.
  const esPropietario = role === "owner";
  const allokNav = saasMode
    ? buildAllokNav(planMeetsTier(saasPlan, "pro"), agenda, realty, productLabel)
    : NAV;
  // Fork — Cobros va justo después de Conversaciones en el nav allok; en el
  // legacy entra con los demás extras.
  const sourceNav =
    saasMode && cobros ? [...allokNav.slice(0, 2), COBROS_ITEM, ...allokNav.slice(2)] : allokNav;
  // Legacy (sin saasMode): Citas y Propiedades se insertan a mano en el mismo
  // lugar (justo después de Bandeja) en vez de vivir en `ALLOK_PRO_NAV`, que
  // solo aplica al nav allok.
  const legacyExtras = [
    ...(cobros ? [COBROS_ITEM] : []),
    ...(agenda ? [AGENDA_ITEM] : []),
    ...(realty ? [PROPERTIES_ITEM] : []),
  ];
  const items = (legacyExtras.length > 0 && !saasMode
    ? [...sourceNav.slice(0, 2), ...legacyExtras, ...sourceNav.slice(2)]
    : sourceNav
  ).filter((item) => !item.owner || esPropietario);
  // Gana la ruta más específica: en /settings/team no se encienden a la vez
  // Configuración y Equipo.
  const activeHref = items
    .map((item) => item.href)
    .filter((href) => pathname === href || pathname.startsWith(`${href}/`))
    .sort((a, b) => b.length - a.length)[0];

  return (
    <aside
      // Móvil: cajón que se desliza desde la izquierda (siempre montado, así
      // la transición corre en ambos sentidos). Escritorio: columna fija.
      // `visibility` va en la transición a propósito: al cerrar mantiene el
      // cajón visible mientras se desliza y recién entonces lo oculta, que es
      // lo que lo saca del orden de tabulación en móvil.
      // Capa de agencia: en el SaaS la barra es de tinta en los dos temas.
      data-allok-nav={allokBrand || undefined}
      className={cn(
        "fixed inset-y-0 left-0 z-50 flex w-[17rem] shrink-0 flex-col overflow-y-auto border-r bg-subtle px-3 pb-3.5 pt-4 transition-[transform,visibility] duration-200",
        // Escritorio: la columna hace scroll propio. Si desborda, el foco en
        // sus botones de abajo corría el shell entero y dejaba blanco debajo.
        "lg:static lg:visible lg:z-auto lg:w-56 lg:translate-x-0 lg:transition-none",
        open ? "visible translate-x-0 shadow-pop" : "invisible -translate-x-full"
      )}
    >
      {/* Marca: mosaico con la inicial + nombre del negocio (Configuración → Marca) */}
      <div className="mb-5 flex items-start gap-1.5 px-2 pt-0.5">
        {/* En móvil el cajón necesita su propio cierre: el velo no siempre es
            alcanzable con el pulgar. */}
        <button
          onClick={onClose}
          aria-label="Cerrar el menú"
          className="-ml-1 mt-0.5 rounded-md p-1.5 text-text-3 hover:bg-accent hover:text-foreground lg:hidden"
        >
          <X className="h-[18px] w-[18px]" strokeWidth={1.8} />
        </button>
        {allokBrand ? (
          <AllokNavHead businessName={branding.name} />
        ) : (
          <div className="min-w-0">
            <BrandLogo branding={branding} />
            <span className="kicker mt-2 block">CRM · WhatsApp</span>
          </div>
        )}
      </div>

      <nav className="flex flex-col gap-0.5">
        {items.map((item) => {
          const active = item.href === activeHref;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={navItemClass(active)}
            >
              <item.icon
                className={cn("h-[17px] w-[17px]", active ? "text-brand" : "text-text-3")}
                strokeWidth={1.8}
              />
              <span className="flex-1">{item.label}</span>
              {item.badge && unread > 0 && (
                <span className="flex h-[18px] min-w-[18px] items-center justify-center rounded-[var(--chip-radius)] bg-brand px-1.5 text-[10.5px] font-bold text-brand-fg">
                  {unread}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      <div className="flex-1" />

      {/* Capa de agencia: cada miembro del equipo del cliente cambia aquí su
          nombre y su contraseña, sin pasar por la agencia. En el SaaS allok
          también: sin esto, cambiar la contraseña no tenía puerta. */}
      {(!saasMode || allokBrand) && <Link href="/account" className={navItemClass(pathname.startsWith("/account"))}>
        <CircleUserRound
          className={cn(
            "h-[17px] w-[17px]",
            pathname.startsWith("/account") ? "text-brand" : "text-text-3"
          )}
          strokeWidth={1.8}
        />
        Mi cuenta
      </Link>}

      {helpHref && (
        <a href={helpHref} target="_blank" rel="noopener noreferrer" className={navItemClass(false)}>
          <CircleHelp className="h-[17px] w-[17px] text-text-3" strokeWidth={1.8} />
          Ayuda
        </a>
      )}

      {esPropietario && !saasMode && (
      <Link href="/settings" className={navItemClass(settingsActive)}>
        <Settings
          className={cn("h-[17px] w-[17px]", settingsActive ? "text-brand" : "text-text-3")}
          strokeWidth={1.8}
        />
        Ajustes
      </Link>
      )}

      <div className="mt-1 flex items-center gap-2.5 rounded-sm px-2.5 py-2 hover:bg-accent">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-bold text-brand-text">
          {initials(userName)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-semibold">{userName}</span>
          <span className="block truncate text-[11px] text-text-3">
            {esPropietario ? "Propietario" : "Equipo"} · En línea
          </span>
        </span>
        <ThemeToggle initial={theme} />
        <TooltipProvider delayDuration={300}>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                aria-label="Cerrar sesión"
                className="flex min-h-11 min-w-11 items-center justify-center rounded text-text-3 hover:text-foreground"
                onClick={async () => {
                  await signOut();
                  router.push("/login");
                  router.refresh();
                }}
              >
                <LogOut className="h-4 w-4" strokeWidth={1.7} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">Cerrar sesión</TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>

      {/* Qué versión está corriendo. Discreta pero siempre visible: la duda
          "¿ya se desplegó?" aparece justo cuando algo no funciona, y mandar a
          alguien a comparar commits en el servidor significa que no lo hará. */}
      {/* `text-2` y no `text-3`: a 10.5px, el gris más claro no pasa AA contra
          el fondo de la barra. Discreta sí, ilegible no. */}
      {/* El nombre sale de la marca, no de una constante: esto es white-label,
          y una instancia rebautizada que dice "Vocero" en el tooltip delata el
          producto de debajo justo donde el operador la mira todos los días. */}
      <p
        className="mt-2 px-2.5 font-mono text-[10.5px] tracking-[0.06em] text-text-2"
        title={
          sha
            ? `${branding.name} ${APP_VERSION}, construido del commit ${sha}`
            : `${branding.name} ${APP_VERSION}`
        }
      >
        {versionLabel(sha)}
      </p>
    </aside>
  );
}
