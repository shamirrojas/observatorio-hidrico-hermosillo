// Prueba de extremo a extremo contra `wrangler dev` + mock-wp (datos sintéticos).
// Requiere: node test/mock-wp.mjs 8799 & ; npx wrangler dev --test-scheduled --port 8787
import assert from "node:assert/strict";
import { prepararColonias } from "../public/js/colonias.js";

const W = process.env.W || "http://127.0.0.1:8787";
const H = { "x-ohh": "1", "content-type": "application/json" };
let cookie = "";
const api = async (ruta, opt = {}) => {
  const r = await fetch(W + ruta, { ...opt, headers: { ...H, cookie, ...(opt.headers || {}) } });
  const sc = r.headers.get("set-cookie");
  if (sc) cookie = sc.split(";")[0];
  const t = await r.text();
  try { return { status: r.status, d: JSON.parse(t) }; } catch { return { status: r.status, d: t }; }
};
const cron = () => fetch(W + "/__scheduled?cron=*/15+*+*+*+*");

// Malla sintética 7x6 cerca de Hermosillo; POB nula en una celda para probar NULL
const feats = [];
for (let k = 0; k < 42; k++) {
  const x = -110.99 + (k % 7) * 0.01, y = 29.05 + Math.floor(k / 7) * 0.01;
  feats.push({ type: "Feature", properties: { NOMBRE: `Prueba ${String(k).padStart(2, "0")}`, POB: k === 6 ? null : 1000, VULN: k / 41, DEF: (41 - k) / 41 },
    geometry: { type: "Polygon", coordinates: [[[x, y], [x + 0.01, y], [x + 0.01, y + 0.01], [x, y + 0.01], [x, y]]] } });
}

(async () => {
  assert.equal((await api("/admin/api/estado")).status, 401, "panel sin sesión debe rechazar");
  assert.equal((await api("/admin/login", { method: "POST", body: JSON.stringify({ password: "mala" }) })).status, 401);
  assert.equal((await api("/admin/login", { method: "POST", body: JSON.stringify({ password: "prueba-local-123" }) })).status, 200);

  // Colonias primero (como se haría en producción antes de la carga masiva)
  const prep = prepararColonias({ type: "FeatureCollection", features: feats }, { campoNombre: "NOMBRE", campoPob: "POB", campoVuln: "VULN", campoDef: "DEF", fuente: "SINTÉTICA", version: "prueba" });
  assert.equal((await api("/admin/api/colonias/geojson", { method: "PUT", body: JSON.stringify(prep.geojson) })).status, 200);
  assert.equal((await api("/admin/api/colonias/filas", { method: "POST", body: JSON.stringify({ reemplazar: true, filas: prep.filas }) })).d.insertadas, 42);

  await cron();  // inventario
  let r = (await api("/api/resumen")).d;
  assert.equal(r.boletines.total, 8, "6 de la API + 2 solo en sitemap");
  await cron(); await cron(); await cron(); await cron();  // lotes (incluye reintentos del caído)
  r = (await api("/api/resumen")).d;
  console.log("resumen", JSON.stringify(r.boletines), "eventos", r.eventos_unicos, "fusionados", r.eventos_fusionados);
  assert.equal(r.boletines.extraidos, 7);
  assert.equal(r.boletines.errores, 1, "la URL caída queda en error tras 3 intentos");
  assert.equal(r.boletines.duplicados, 1);
  assert.equal(r.eventos_fusionados, 1, "suspensión + restablecimiento = un evento");

  const ev = (await api("/api/evento/EV-AH-102-1")).d;
  assert.equal(ev.evento_id, "EV-AH-101-1");
  assert.equal(ev.miembros.length, 2);
  const b101 = (await api("/api/boletin/AH-101")).d;
  assert.ok(!b101.texto.includes("Compartir") && !b101.texto.includes("Menú"), "texto sin ruido");
  for (const e of ev.evidencias) assert.ok((await api("/api/boletin/" + e.boletin_id)).d.texto.includes(e.cita_textual));

  const ind = (await api("/api/indicadores")).d;
  const p = Object.fromEntries(ind.colonias.map(c => [c.nombre, c]));
  assert.equal(p["Prueba 01"].frecuencia, 1);
  assert.equal(p["Prueba 01"].respuesta_documentada_pct, 100);
  assert.equal(p["Prueba 30"].frecuencia, 0);
  assert.equal(p["Prueba 30"].respuesta_documentada_pct, null);
  assert.equal(p["Prueba 06"].tasa_x1000, null, "población NULL -> tasa NULL");
  assert.ok(p["Prueba 00"].ivht >= 0 && p["Prueba 00"].ivht <= 100);
  console.log("meses observados", ind.meses_observados, "periodo", ind.periodo);

  const busq = (await api("/api/buscar?q=" + encodeURIComponent("baja presión"))).d;
  assert.equal(busq[0].boletin_id, "AH-105");
  const serie = (await api("/api/serie")).d;
  assert.ok(serie.length >= 3);
  const ori = await fetch(W + "/original/AH-101");
  assert.match(ori.headers.get("content-security-policy"), /sandbox/);
  assert.equal(ori.headers.get("x-ohh-sha256").length, 64);
  const csv = await (await fetch(W + "/api/descargas/incidencias.csv")).text();
  assert.ok(csv.includes("EV-AH-105-1"));

  // Panel: revisión de menciones, validación y métricas
  const men = (await api("/admin/api/menciones?filtro=pendiente")).d;
  assert.ok(men.length > 0);
  const m20 = men.find(x => x.mencion === "Prueba 20");
  assert.equal(m20.tipo_afectacion, "referencia_no_afectacion");
  assert.ok((await api(`/admin/api/mencion/${m20.id}`, { method: "POST", body: JSON.stringify({ accion: "validar" }) })).d.ok);
  const mu = (await api("/admin/api/validacion/muestra", { method: "POST", body: JSON.stringify({ n: 5 }) })).d;
  assert.ok(mu.agregados >= 3);
  const val = (await api("/admin/api/validacion")).d;
  const v105 = val.find(v => v.boletin_id === "AH-105");
  if (v105) await api("/admin/api/validacion/AH-105", { method: "POST", body: JSON.stringify({ oro_tipos: "baja_presion|falla_electrica", oro_colonias: v105.pred_colonias }) });
  console.log("métricas", JSON.stringify((await api("/admin/api/validacion_metricas")).d));

  // Idempotencia: nuevo inventario no duplica
  await api("/admin/api/inventariar", { method: "POST" });
  assert.equal((await api("/api/resumen")).d.boletines.total, 8);
  // Reextracción completa desde R2/D1 conserva resultados
  assert.ok((await api("/admin/api/reextraer", { method: "POST" })).d.marcados >= 6);
  await cron();
  r = (await api("/api/resumen")).d;
  assert.equal(r.eventos_fusionados, 1);
  assert.equal((await api("/admin/api/mencion/999999", { method: "POST", body: "{}" })).status, 404);
  console.log("E2E OK");
})().catch(e => { console.error("FALLO:", e.message); process.exit(1); });
