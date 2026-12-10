# 020 · allok v2 en el CRM + fricción para vender

Rama `feat/comercial-ready` · 2026-12-08 · pedido de Adrian: «make allok a
minimalistic great product and bring the new design system and logo to the crm
uxui» + «cerrar todos los gaps para comercializar, quitar toda fricción».
EN/PT quedó fuera por decisión de Adrian (08-12).

## Fuente de diseño

El sistema de allok.fun desde #61 (11-11): concepto «De problema a sistema»
(`CreativOS/05_Assets/Brand/allok/2026-10-29/allok-brand/DIRECTION.md`,
`allok-fun/src/styles/allok/tokens.json` v2).

- Cuatro colores: Ink `#0b0d0e`, Cloud `#f7f8f8`, Electric Blue `#315cff`,
  Steel `#697278` (+ steel-deep `#586168`, ground-2 `#e9edef`, line `#d9dddf`).
- Azul = la acción principal, el foco y la palabra del resultado. Nunca un estado.
- Geist (ya cargada como `--font-grotesk`). JetBrains Mono para etiquetas/cifras.
- Superficies cuadradas; controles 4 px; nunca píldora; sin sombras salvo lo que flota.
- Logo: wordmark DIBUJADO (geometría 282×116, trazo 13) monocromo y estable;
  el símbolo es el lazo abierto + punto. El estado vivo sale del logo y va a
  indicadores propios. Sin puntos verdes decorativos.

## Alcance

### A. Sistema y logo (solo allok; Rei y Vocero sin marca no cambian)
1. `globals.css`: bloque `:root[data-saas="true"]:not([data-brand="rei"])` con
   los valores v2 (texto, grounds, líneas, radios 0/4, botón 4 px, sombras
   planas, foco azul). Oscuro: mismo patrón.
2. `lib/branding.ts`: `SAAS_BRANDING.accent` → `#315cff` (preset ya existe).
   Negocios con acento elegido conservan el suyo.
3. `components/agencia/allok/mark.tsx`: `AllokWordmark` dibujado (SVG,
   currentColor) sin estado; `AllokMark` (lazo + punto azul).
   `nav-head.tsx`: el estado queda en su tarjeta/punto, no en el logo.
4. Íconos: `lib/favicon.ts` (`ALLOK_MARK` → geometría v2; favicon vivo: punto
   azul en reposo, ámbar si «te toca», steel en pausa), `app/icon.svg`,
   `app/apple-icon.png`, `public/icon-512.png`, `public/icon-maskable-512.png`,
   `opengraph-image.tsx`; `tests/unit/favicon.test.ts` re-pinneado.
5. Entrada (`auth-frame.tsx`): panel tinta mínimo (wordmark, frase de dos
   líneas con la segunda en azul, una línea de apoyo, etiqueta mono); sin
   lista de puntos verdes ni `NightBoard`. Formulario sobre Cloud.
6. Barra lateral: activo con radio 4, «Ayuda» (soporte de la marca) y «Mi
   cuenta» visibles en el SaaS allok (Rei sin cambios).
7. Formas por token, definidos solo en allok y con respaldo en el uso (Rei y
   Vocero quedan idénticos): `--chip-radius` (píldoras → 4 px),
   `--bar-radius` (barras de datos → 0), `--surface-radius` (tarjetas de
   Inicio → 0), `--control-radius` (filtros, buscador, compositor → 4 px),
   `--surface-shadow` (la tarjeta destacada, plana).
8. Copy: «Conversaciones» también como título de la bandeja en el SaaS;
   Facturación dice «Tu plan» (no «allok SaaS»).

### B. Fricción (de la auditoría, P1 + P2 baratos)
1. Registro: «Al continuar aceptas Términos y Privacidad» con enlaces; radios
   de plan con nombre accesible.
2. Cobro fallido: `past_due` mantiene al agente 7 días desde el primer fallo
   (`pastDueSince` en el estado de cobro, lo pone `saveOrganizationBilling`).
3. Bandeja vacía en SaaS: sin «Cargar datos de demostración» (gastaba el tope
   de la prueba con datos falsos); lleva a Probar / Conectar WhatsApp.
4. Soporte: número de allok desde `CONTACT_WHATSAPP` si está (como Rei), con
   el valor actual de respaldo.
5. Checkout: email del dueño al cliente de Stripe, `locale: "es"`,
   `tax_id_collection`.
6. Vacíos de Ventas y Agenda: una frase + enlace (no texto plano «Ajustes → Agenda»).
7. Login en SaaS: «¿Primera vez aquí? Prueba 7 días gratis» en vez de «Crear la cuenta inicial».

### C. Infra de desarrollo (ya hecho)
- `ALLOK_ROOT_DOMAIN=allok.localhost` funciona en el navegador (la cookie
  `.localhost` la rechaza Chrome): `tenantSlugFromHost`/`isKnownAllokHost`
  prueban la raíz configurada antes que `.localhost`; `tenantOrigin` la respeta.

## Fuera (decisión de Adrian o de otro repo)
- Precio: allok.fun dice «desde US$99»; la app vende Esencial a US$49.
- Esencial promete 3 usuarios pero solo deja al dueño.
- Términos SaaS en allok.fun (repo creativ3) y nombre «SAMER» en el popup de Meta.
- Verificación de correo, Google login, exportar/borrar cuenta, tope de IA en planes pagos.

## Verificación
- `pnpm typecheck && pnpm lint && pnpm test`; `pnpm build` con el dev apagado.
- Navegador: registro → Inicio → Tu agente → Probar → Bandeja → Facturación,
  en 375 px y 1280 px, antes/después. Rei intacto (BRAND=rei, una captura).
- `pnpm test:e2e` con mocks.
