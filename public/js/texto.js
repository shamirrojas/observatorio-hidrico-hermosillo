// Utilidades de texto compartidas por la extracción, la georreferenciación y la búsqueda.

export function normalizar(s) {
  if (!s) return "";
  return s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
}

const ABREV = [
  [/\bcol\b/g, "colonia"], [/\bfracc\b/g, "fraccionamiento"], [/\bres\b/g, "residencial"],
  [/\bsta\b/g, "santa"], [/\bsn\b/g, "san"], [/\bgral\b/g, "general"], [/\bprol\b/g, "prolongacion"],
  [/\bblvd\b/g, "bulevar"], [/\bboulevard\b/g, "bulevar"], [/\bav\b/g, "avenida"], [/\bampl\b/g, "ampliacion"],
  [/\bsect\b/g, "sector"],
];
const PREFIJOS = ["colonias ", "colonia ", "fraccionamientos ", "fraccionamiento ", "residenciales ", "residencial ", "privadas ", "privada ", "barrio ", "ejido "];

/** Clave de cotejo de colonias: normaliza, expande abreviaturas y quita el prefijo de tipo. */
export function claveColonia(s) {
  let n = normalizar(s);
  for (const [p, r] of ABREV) n = n.replace(p, r);
  for (const pre of PREFIJOS) if (n.startsWith(pre)) { n = n.slice(pre.length); break; }
  return n.trim();
}

const SUFIJOS = /\s+(residencial|residenciales|privada|privadas|fraccionamiento|condominio|seccion|secc|etapa|sector)(\s+(\d+|[ivxl]+))?$|\s+(\d+|[ivxl]+)$/;
/** Clave base: clave de colonia sin sufijos de tipo, sección o numeración ("Puerta Real Residencial III" -> "puerta real"). */
export function claveBase(s) {
  let k = claveColonia(s), prev;
  do { prev = k; k = k.replace(SUFIJOS, ""); } while (k !== prev && k.length > 3);
  return k;
}

export async function sha256(datos) {
  const buf = typeof datos === "string" ? new TextEncoder().encode(datos) : datos;
  const h = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join("");
}

/** Hash corto síncrono (FNV-1a de 64 bits en hex) para IDs estables. No es criptográfico. */
export function hashCorto(s, largo = 12) {
  let h1 = 0xcbf29ce4, h2 = 0x84222325;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x01000193) >>> 0;
  }
  return (h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0")).slice(0, largo);
}

/** Similitud 0-100 entre cadenas (Levenshtein normalizado sobre tokens ordenados). */
export function similitud(a, b) {
  a = a.split(" ").sort().join(" ");
  b = b.split(" ").sort().join(" ");
  if (!a.length && !b.length) return 100;
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return 100 * (1 - prev[n] / Math.max(m, n));
}

/** Coeficiente de Jaccard entre conjuntos de tokens (para la deduplicación). */
export function jaccard(a, b) {
  const A = new Set(normalizar(a).split(" ").filter(t => t.length > 2));
  const B = new Set(normalizar(b).split(" ").filter(t => t.length > 2));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

export function ahoraISO() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}
