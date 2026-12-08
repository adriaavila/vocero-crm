import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }) }));
vi.mock("@/lib/auth/client", () => ({ signUp: { email: vi.fn() } }));

import RegisterForm from "@/app/(auth)/register/register-form";
import type { SaaSPlan } from "@/server/saas/billing";

/**
 * «Al continuar aceptas los Términos» es el contrato del servicio: lo firma
 * quien se da de alta solo. Una instancia propia (Vocero sin SaaS) y el alta
 * que hace el operador no lo muestran.
 */
const allok = { id: "allok" as const, Name: "Allok", pricingHref: "https://allok.fun/precios" };
const rei = { id: "rei" as const, Name: "Rei", pricingHref: "/precios" };
const render = (props: { selfServe?: boolean; adminMode?: boolean; brand: typeof allok | typeof rei }) =>
  renderToStaticMarkup(
    createElement(RegisterForm, {
      soldPlans: ["pro"] as SaaSPlan[],
      exampleHost: "clinica.allok.fun",
      rootDomain: "allok.fun",
      ...props,
    }),
  );

describe("registro: aceptar los términos", () => {
  it("el autoservicio de allok enlaza los de allok.fun", () => {
    const html = render({ selfServe: true, brand: allok });
    expect(html).toContain("Al continuar aceptas");
    expect(html).toContain('href="https://allok.fun/terminos"');
    expect(html).toContain('href="https://allok.fun/privacidad"');
  });

  it("el autoservicio de Rei enlaza sus propias páginas", () => {
    expect(render({ selfServe: true, brand: rei })).toContain('href="/terminos"');
  });

  it("sin autoservicio, o en el alta del operador, no aparece", () => {
    expect(render({ brand: allok })).not.toContain("Al continuar aceptas");
    expect(render({ adminMode: true, brand: allok })).not.toContain("Al continuar aceptas");
  });
});
