/**
 * Fork — el alta no verifica el correo, así que un «gmial.com» deja al dueño
 * sin recuperar su contraseña ni recibir sus recibos. Si el dominio está a un
 * tropiezo (una letra de más, de menos, cambiada o dos invertidas) de uno
 * común, se sugiere el bueno. Nunca se corrige solo: un dominio propio parecido
 * es legítimo.
 */
const DOMINIOS = [
  "gmail.com", "hotmail.com", "outlook.com", "yahoo.com", "icloud.com", "live.com", "msn.com", "me.com",
  "hotmail.es", "outlook.es", "yahoo.es", "yahoo.com.mx", "hotmail.com.mx", "live.com.mx", "outlook.com.mx",
  "yahoo.com.ar", "hotmail.com.ar", "hotmail.com.br", "yahoo.com.br", "outlook.com.br", "bol.com.br", "uol.com.br", "terra.com.br", "mail.com", "email.com", "ymail.com", "protonmail.com", "proton.me", "aol.com", "gmx.com",
];

/** Distancia de edición con transposición (OSA): «gmial» está a 1 de «gmail». */
function distancia(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const costo = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + costo);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2]![j - 2]! + 1);
      d[i]![j] = v;
    }
  }
  return d[a.length]![b.length]!;
}

export function correoSugerido(email: string): string | null {
  const limpio = email.trim();
  const at = limpio.lastIndexOf("@");
  if (at < 1) return null;
  const dominio = limpio.slice(at + 1).toLowerCase();
  if (!dominio || DOMINIOS.includes(dominio)) return null;
  const cerca = DOMINIOS.find((d) => distancia(dominio, d) === 1);
  return cerca ? `${limpio.slice(0, at)}@${cerca}` : null;
}
