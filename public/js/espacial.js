// Autocorrelación espacial en el navegador: contigüidad Queen por vértices compartidos,
// Moran global e I local (LISA) con permutaciones condicionales y corrección FDR (Benjamini-Hochberg).

function anillos(g) {
  if (g.type === "Polygon") return g.coordinates;
  if (g.type === "MultiPolygon") return g.coordinates.flat();
  return [];
}

/** Vecinos Queen: dos polígonos son vecinos si comparten al menos un vértice (redondeado a 1e-6 grados). */
export function vecinosQueen(features) {
  const porVertice = new Map();
  features.forEach((f, i) => {
    for (const anillo of anillos(f.geometry)) for (const [x, y] of anillo) {
      const k = `${Math.round(x * 1e6)},${Math.round(y * 1e6)}`;
      if (!porVertice.has(k)) porVertice.set(k, new Set());
      porVertice.get(k).add(i);
    }
  });
  const vec = features.map(() => new Set());
  for (const s of porVertice.values()) if (s.size > 1) for (const a of s) for (const b of s) if (a !== b) vec[a].add(b);
  return vec.map(s => [...s]);
}

function rng(semilla) {
  let s = semilla >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

export function moranLISA(valores, vecinos, perms = 999, semilla = 1) {
  const idx = valores.map((v, i) => (v == null || vecinos[i].length === 0 ? -1 : i)).filter(i => i >= 0);
  const n = idx.length;
  if (n < 30) return { error: `Se necesitan al menos 30 colonias con valor y vecinos (hay ${n}).` };
  const pos = new Map(idx.map((i, k) => [i, k]));
  const y = idx.map(i => valores[i]);
  const media = y.reduce((a, b) => a + b, 0) / n;
  const z = y.map(v => v - media);
  const m2 = z.reduce((a, b) => a + b * b, 0) / n;
  if (m2 === 0) return { error: "El indicador no varía entre colonias." };
  const W = idx.map(i => vecinos[i].filter(j => pos.has(j)).map(j => pos.get(j)));
  const lag = (zz, k) => (W[k].length ? W[k].reduce((a, j) => a + zz[j], 0) / W[k].length : 0);
  const Iglobal = zz => zz.reduce((a, zi, k) => a + zi * lag(zz, k), 0) / n / m2;
  const I = Iglobal(z);
  const azar = rng(semilla);
  // Moran global: permutación total
  let mayores = 0;
  const zp = z.slice();
  for (let p = 0; p < perms; p++) {
    for (let i = n - 1; i > 0; i--) { const j = Math.floor(azar() * (i + 1)); [zp[i], zp[j]] = [zp[j], zp[i]]; }
    if (Math.abs(Iglobal(zp)) >= Math.abs(I)) mayores++;
  }
  const pGlobal = (mayores + 1) / (perms + 1);
  // LISA: permutación condicional (bilateral)
  const Ii = z.map((zi, k) => (zi / m2) * lag(z, k));
  const pLocal = z.map((zi, k) => {
    const kv = W[k].length;
    if (!kv) return 1;
    let ext = 0;
    const otros = z.filter((_, j) => j !== k);
    for (let p = 0; p < perms; p++) {
      let s = 0;
      for (let t = 0; t < kv; t++) s += otros[Math.floor(azar() * otros.length)];
      if (Math.abs((zi / m2) * (s / kv)) >= Math.abs(Ii[k])) ext++;
    }
    return (ext + 1) / (perms + 1);
  });
  // FDR Benjamini-Hochberg al 5 %
  const orden = pLocal.map((p, k) => [p, k]).sort((a, b) => a[0] - b[0]);
  let umbral = 0;
  orden.forEach(([p], r) => { if (p <= 0.05 * (r + 1) / n) umbral = p; });
  const cluster = new Array(valores.length).fill(null);
  idx.forEach((i, k) => {
    if (pLocal[k] > umbral || umbral === 0) { cluster[i] = "no_significativo"; return; }
    const l = lag(z, k);
    cluster[i] = z[k] > 0 ? (l > 0 ? "alto-alto" : "alto-bajo") : (l > 0 ? "bajo-alto" : "bajo-bajo");
  });
  return { n, I, pGlobal, umbralFDR: umbral, cluster, aislados: valores.length - n };
}
