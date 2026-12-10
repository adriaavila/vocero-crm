import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Los términos y la privacidad del SaaS de allok: solo existen con la marca
 * allok en modo SaaS (Rei tiene los suyos), y dicen las cifras del producto.
 */
const { host } = vi.hoisted(() => ({ host: { value: "app.allok.fun" } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: host.value }) }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

import AllokLegalLayout from "@/app/legal/layout";
import AllokTerminosPage from "@/app/legal/terminos/page";
import AllokPrivacidadPage from "@/app/legal/privacidad/page";
import { telefonoVisible } from "@/app/legal/legal-allok";
import { PLAN_CATALOG } from "@/lib/saas-plans";

const layout = () => AllokLegalLayout({ children: "contenido" });

describe("/legal: quién lo ve", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("allok en modo SaaS, en su host: sí", async () => {
    vi.stubEnv("BRAND", "allok");
    vi.stubEnv("ALLOK_SAAS_MODE", "true");
    host.value = "app.allok.fun";
    expect(renderToStaticMarkup(await layout())).toContain("contenido");
  });

  it("Rei (tiene los suyos en /terminos), una instancia sin SaaS o un host ajeno: 404", async () => {
    vi.stubEnv("BRAND", "rei");
    vi.stubEnv("ALLOK_SAAS_MODE", "true");
    await expect(layout()).rejects.toThrow("NEXT_NOT_FOUND");
    vi.stubEnv("BRAND", "allok");
    vi.stubEnv("ALLOK_SAAS_MODE", "false");
    await expect(layout()).rejects.toThrow("NEXT_NOT_FOUND");
    vi.stubEnv("ALLOK_SAAS_MODE", "true");
    host.value = "evil.example.com";
    await expect(layout()).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

describe("/legal: dice lo que el producto hace", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("términos: prueba, tope, precio, gracia, Wyoming y el contacto de la marca", () => {
    vi.stubEnv("BRAND", "allok");
    const html = renderToStaticMarkup(AllokTerminosPage());
    expect(html).toContain("7 días gratis del plan Completo");
    expect(html).toContain("hasta 300 mensajes");
    expect(html).toContain(`US$${PLAN_CATALOG.pro.priceUsd} al mes`);
    expect(html).toContain("tienes 7 días para resolverlo");
    expect(html).toContain("Wyoming");
    expect(html).toContain('href="/legal/privacidad#tus-derechos"');
    expect(html).toContain('href="https://wa.me/13479745199"');
    expect(html).toContain("+1 347 974 5199");
    expect(html).toContain("mailto:hi@allok.fun");
  });

  it("privacidad: el ancla para borrar datos y los proveedores", () => {
    vi.stubEnv("BRAND", "allok");
    const html = renderToStaticMarkup(AllokPrivacidadPage());
    expect(html).toContain('id="tus-derechos"');
    for (const proveedor of ["Meta", "OpenAI", "Stripe", "Resend", "Hostinger"]) expect(html).toContain(proveedor);
  });

  it("el teléfono se lee como teléfono", () => {
    expect(telefonoVisible("13479745199")).toBe("+1 347 974 5199");
    expect(telefonoVisible("584220000000")).toBe("+584220000000");
  });
});
