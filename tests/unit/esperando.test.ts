import { describe, expect, it } from "vitest";
import {
  avisoEsperandoDeCookie,
  claveDeEspera,
  cookieDeAvisoEsperando,
  esperasDe,
  estaEsperando,
  minutosDeEspera,
  MODOS_ESPERANDO,
  nivelDeEspera,
  nuevasParaAvisar,
  textoAviso,
  textoCintillo,
  textoMinutos,
} from "@/lib/esperando";

/**
 * Upstream 077 — Las piezas puras de «Esperando» (semáforo, textos, aviso
 * una vez por espera, cookie). La regla de QUIÉN espera es la del fork
 * (`prioridades.ts`) y se prueba contra Postgres en
 * `esperando-realdb.test.ts`.
 */

const T0 = Date.parse("2026-11-24T12:00:00.000Z");
const min = (m: number) => new Date(T0 + m * 60_000);

describe("lib/esperando", () => {
  const conv = (id: string, desde: number, hasta = 24 * 60) => ({
    id,
    contact: { name: `Cliente ${id}` },
    espera: { desde: min(desde).toISOString(), hasta: min(hasta).toISOString() },
  });

  it("estaEsperando respeta la ventana", () => {
    expect(estaEsperando(conv("a", 0), min(5).getTime())).toBe(true);
    expect(estaEsperando(conv("a", 0, 4), min(5).getTime())).toBe(false);
    expect(estaEsperando({ espera: null }, min(5).getTime())).toBe(false);
  });

  it("semáforo: neutro < 5, ámbar 5–14, rojo ≥ 15", () => {
    expect(nivelDeEspera(4)).toBe("neutro");
    expect(nivelDeEspera(5)).toBe("ambar");
    expect(nivelDeEspera(14)).toBe("ambar");
    expect(nivelDeEspera(15)).toBe("rojo");
  });

  it("minutos y textos", () => {
    expect(minutosDeEspera(min(0).toISOString(), min(7).getTime() + 59_000)).toBe(7);
    expect(minutosDeEspera(min(10).toISOString(), min(7).getTime())).toBe(0);
    expect(textoMinutos(65)).toBe("1 h 05 min");
    expect(textoMinutos(180)).toBe("3 h");
    expect(textoCintillo(1, 3)).toBe("1 cliente espera a una persona · lleva 3 min");
    expect(textoCintillo(3, 42)).toBe("3 clientes esperan a una persona · el que más lleva: 42 min");
  });

  it("esperasDe ordena de la que más lleva a la que menos y deja fuera a las que no esperan", () => {
    const lista = [conv("b", 10), conv("a", 0), { id: "c", contact: { name: "C" }, espera: null }];
    expect(esperasDe(lista, min(20).getTime()).map((e) => e.id)).toEqual(["a", "b"]);
  });

  it("el aviso sale una vez por espera, y otra vez si es una espera nueva", () => {
    const esperas = esperasDe([conv("a", 0), conv("b", 10)], min(20).getTime());
    const nuevas = nuevasParaAvisar(esperas, new Set());
    expect(nuevas.map((e) => e.id)).toEqual(["a"]); // b lleva 10 min
    const vistas = new Set(nuevas.map(claveDeEspera));
    expect(nuevasParaAvisar(esperas, vistas)).toEqual([]);
    const otraVez = esperasDe([conv("a", 2)], min(20).getTime());
    expect(nuevasParaAvisar(otraVez, vistas).map((e) => e.id)).toEqual(["a"]);
    expect(textoAviso(nuevas)).toBe("Cliente a lleva 20 min esperando a una persona");
    expect(textoAviso([...nuevas, ...nuevas])).toBe("2 clientes llevan más de 15 min esperando a una persona");
  });
});

describe("qué ve cada persona de «Esperando» (cookie)", () => {
  it("sin cookie, vacía o manipulada: ve todo y con sonido", () => {
    for (const v of [undefined, null, "", "basura", "a_veces.1", "%E0%A4%A"]) {
      expect(avisoEsperandoDeCookie(v)).toEqual({ modo: "todo", sonido: true });
    }
  });

  it("guardar y leer da lo mismo en todas las combinaciones", () => {
    for (const modo of MODOS_ESPERANDO) {
      for (const sonido of [true, false]) {
        expect(avisoEsperandoDeCookie(cookieDeAvisoEsperando({ modo, sonido }))).toEqual({ modo, sonido });
      }
    }
  });
});

