// Observatorio de Gestión Hídrica de Hermosillo: Worker principal.
// Público: /api/* y archivos de /public. Privado: /admin/api/* (sesión firmada con ADMIN_PASSWORD).
// Tarea programada: inventario diario + lotes de descarga/extracción cada 15 minutos.
import { inventariar, procesarLote, reextraerLote } from "./adquisicion.js";
import { indicadoresColonia, serieMensual, lapsoMensual, CTE_EVENTOS } from "./indicadores.js";
import { ahoraISO, claveColonia } from "./texto.js";
import { deduplicar } from "./consolidar.js";

const JSONH = { "content-type": "application/json; charset=utf-8" };
const json = (d, status = 200, extra = {}) => new Response(JSON.stringify(d), { status, headers: { ...JSONH, ...extra } });
const err = (msg, status = 400) => json({ error: msg }, status);

// ---------- Sesión ----------
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function clave(env) {
  return crypto.subtle.importKey("raw", new TextEncoder().encode("ohh-sesion:" + env.ADMIN_PASSWORD), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}
async function firmar(env, payload) {
  const p = b64u(new TextEncoder().encode(JSON.stringify(payload)));
  return p + "." + b64u(await crypto.subtle.sign("HMAC", await clave(env), new TextEncoder().encode(p)));
}
async function sesionValida(env, req) {
  if (!env.ADMIN_PASSWORD) return false;
  const tok = (req.headers.get("cookie") || "").match(/(?:^|;\s*)ohh_sesion=([^;]+)/)?.[1];
  if (!tok) return false;
  const [p, f] = tok.split(".");
  const esperado = b64u(await crypto.subtle.sign("HMAC", await clave(env), new TextEncoder().encode(p)));
  if (esperado !== f) return false;
  try { return JSON.parse(atob(p.replace(/-/g, "+").replace(/_/g, "/"))).exp > Date.now(); } catch { return false; }
}
function igualTiempoConstante(a, b) {
  const A = new TextEncoder().encode(a), B = new TextEncoder().encode(b);
  let d = A.length ^ B.length;
  for (let i = 0; i < Math.max(A.length, B.length); i++) d |= (A[i] || 0) ^ (B[i] || 0);
  return d === 0;
}

// ---------- CSV ----------
const TABLAS_PUBLICAS = {
  boletines: "SELECT boletin_id, wp_id, url, titulo, autor, fecha_publicacion, fecha_modificacion, fecha_consulta, categoria, hash, hash_html, duplicado_de, alerta_fecha, en_api, en_sitemap, estado_proceso, texto FROM boletines ORDER BY fecha_publicacion",
  incidencias: "SELECT * FROM incidencias ORDER BY fecha_publicacion",
  colonias: "SELECT * FROM colonias ORDER BY nombre_oficial",
  evento_colonia: "SELECT * FROM evento_colonia ORDER BY id",
  infraestructura: "SELECT * FROM infraestructura",
  acciones: "SELECT * FROM acciones",
  inversiones: "SELECT * FROM inversiones",
  evidencias: "SELECT * FROM evidencias",
  relaciones: "SELECT * FROM relaciones",
};
function csv(filas) {
  if (!filas.length) return "";
  const cols = Object.keys(filas[0]);
  const esc = v => (v == null ? "" : /[",\n\r]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return "﻿" + [cols.join(","), ...filas.map(f => cols.map(c => esc(f[c])).join(","))].join("\r\n");
}

// ---------- API pública ----------
async function resumen(env) {
  const db = env.DB;
  const [b, ev, col, anios, tipos, inv, ult] = await db.batch([
    db.prepare(`SELECT COUNT(*) total, SUM(estado_proceso='extraido') extraidos, SUM(estado_proceso='pendiente') pendientes,
      SUM(estado_proceso='error') errores, SUM(duplicado_de IS NOT NULL) duplicados, SUM(en_api) en_api, SUM(en_sitemap) en_sitemap,
      MIN(fecha_publicacion) desde, MAX(fecha_publicacion) hasta FROM boletines`),
    db.prepare("SELECT COUNT(*) eventos, SUM(fusionado_en IS NOT NULL) fusionados FROM incidencias"),
    db.prepare("SELECT COUNT(*) n FROM colonias"),
    db.prepare(`SELECT substr(fecha_publicacion,1,4) anio, COUNT(*) boletines, SUM(estado_proceso='extraido') extraidos FROM boletines
      WHERE fecha_publicacion IS NOT NULL GROUP BY anio ORDER BY anio`),
    db.prepare(`WITH RECURSIVE t(evento_id, resto, tipo) AS (
        SELECT evento_id, tipo || '|', '' FROM incidencias WHERE fusionado_en IS NULL
        UNION ALL SELECT evento_id, substr(resto, instr(resto,'|')+1), substr(resto, 1, instr(resto,'|')-1) FROM t WHERE resto <> '')
      SELECT tipo, COUNT(*) n FROM t WHERE tipo <> '' GROUP BY tipo ORDER BY n DESC`),
    db.prepare("SELECT tipo_monto, COUNT(*) n, SUM(importe) total FROM inversiones GROUP BY tipo_monto"),
    db.prepare("SELECT v FROM ajustes WHERE k='ultimo_inventario'"),
  ]);
  return { boletines: b.results[0], eventos_unicos: ev.results[0].eventos - (ev.results[0].fusionados || 0), eventos_fusionados: ev.results[0].fusionados || 0,
    colonias_cargadas: col.results[0].n, por_anio: anios.results, por_tipo: tipos.results, inversiones: inv.results,
    ultimo_inventario: ult.results[0]?.v || null };
}

async function listarEventos(env, u) {
  const q = Object.fromEntries(u.searchParams);
  const w = [], p = [];
  if (q.anio) { w.push("substr(ge.fecha,1,4)=?"); p.push(q.anio); }
  if (q.tipo) { w.push("('|'||ge.tipos||'|') LIKE ?"); p.push(`%|${q.tipo}|%`); }
  if (q.colonia) { w.push("ge.canon IN (SELECT g.canon FROM evento_colonia ec JOIN g ON g.evento_id=ec.evento_id WHERE ec.colonia_id=? AND ec.tipo_afectacion='afectada')"); p.push(q.colonia); }
  if (q.sin_seguimiento === "1") w.push("ge.est < 3");
  const pagina = Math.max(0, +(q.pagina || 0));
  const r = await env.DB.prepare(`WITH ${CTE_EVENTOS}
    SELECT ge.canon evento_id, ge.fecha, ge.tipos, ge.dur duracion_horas, ge.est,
      (SELECT descripcion FROM incidencias WHERE evento_id=ge.canon) descripcion,
      (SELECT COUNT(*) FROM g WHERE g.canon=ge.canon) n_boletines,
      (SELECT GROUP_CONCAT(DISTINCT COALESCE(c.nombre_oficial, ec.mencion)) FROM evento_colonia ec JOIN g ON g.evento_id=ec.evento_id
         LEFT JOIN colonias c ON c.colonia_id=ec.colonia_id WHERE g.canon=ge.canon AND ec.tipo_afectacion='afectada') colonias
    FROM ge ${w.length ? "WHERE " + w.join(" AND ") : ""} ORDER BY ge.fecha DESC LIMIT 50 OFFSET ?`).bind(...p, pagina * 50).all();
  const est = ["sin_seguimiento_documentado", "anunciado", "en_ejecucion", "concluido", "restablecimiento_comunicado"];
  return r.results.map(e => ({ ...e, tipos: [...new Set(e.tipos.split("|"))].join("|"), estado: est[e.est] }));
}

async function ficha(env, id) {
  const db = env.DB;
  const ev = await db.prepare("SELECT COALESCE(fusionado_en, evento_id) canon FROM incidencias WHERE evento_id=?").bind(id).first();
  if (!ev) return null;
  const miembros = (await db.prepare("SELECT * FROM incidencias WHERE evento_id=? OR fusionado_en=? ORDER BY fecha_publicacion").bind(ev.canon, ev.canon).all()).results;
  const bids = miembros.map(m => m.boletines);
  const ph = bids.map(() => "?").join(",");
  const [bol, evid, cols, acc, inv] = await db.batch([
    db.prepare(`SELECT boletin_id, titulo, url, fecha_publicacion, r2_html FROM boletines WHERE boletin_id IN (${ph})`).bind(...bids),
    db.prepare(`SELECT * FROM evidencias WHERE boletin_id IN (${ph}) ORDER BY boletin_id, tipo_entidad`).bind(...bids),
    db.prepare(`SELECT ec.*, c.nombre_oficial FROM evento_colonia ec LEFT JOIN colonias c ON c.colonia_id=ec.colonia_id WHERE ec.boletin_id IN (${ph})`).bind(...bids),
    db.prepare(`SELECT * FROM acciones WHERE boletin_id IN (${ph})`).bind(...bids),
    db.prepare(`SELECT i.* FROM inversiones i JOIN acciones a ON a.accion_id=i.accion_id WHERE a.boletin_id IN (${ph})`).bind(...bids),
  ]);
  return { evento_id: ev.canon, miembros, boletines: bol.results, evidencias: evid.results, colonias: cols.results, acciones: acc.results, inversiones: inv.results };
}

async function buscar(env, q) {
  const limpio = q.replace(/["*^():]/g, " ").trim().split(/\s+/).filter(Boolean).map(t => `"${t}"`).join(" ");
  if (!limpio) return [];
  return (await env.DB.prepare(`SELECT f.boletin_id, b.titulo, b.url, b.fecha_publicacion,
      snippet(boletines_fts, 2, '[[', ']]', ' … ', 24) fragmento, bm25(boletines_fts) puntaje
    FROM boletines_fts f JOIN boletines b ON b.boletin_id=f.boletin_id WHERE boletines_fts MATCH ? ORDER BY puntaje LIMIT 30`).bind(limpio).all()).results;
}

// ---------- Panel ----------
async function admin(env, req, u) {
  const db = env.DB, ruta = u.pathname.replace("/admin/api/", ""), m = req.method;
  const cuerpo = async () => (m === "GET" ? {} : await req.json().catch(() => ({})));
  if (ruta === "estado") {
    const [ej, errs, sol, rev, dd, men] = await db.batch([
      db.prepare("SELECT * FROM ejecuciones ORDER BY id DESC LIMIT 15"),
      db.prepare("SELECT boletin_id, url, error, intentos FROM boletines WHERE error IS NOT NULL ORDER BY intentos DESC LIMIT 30"),
      db.prepare("SELECT fecha, url, estado, origen FROM solicitudes ORDER BY id DESC LIMIT 30"),
      db.prepare("SELECT COUNT(*) n FROM revision WHERE resuelto=0"),
      db.prepare("SELECT COUNT(*) n FROM dedup_pendientes"),
      db.prepare(`SELECT SUM(revision='pendiente') pendientes, SUM(colonia_id IS NULL) sin_colonia, SUM(sugerencia_colonia_id IS NOT NULL AND colonia_id IS NULL) con_sugerencia,
        SUM(revision='validado') validadas, SUM(revision='rechazado') rechazadas FROM evento_colonia`),
    ]);
    return json({ resumen: await resumen(env), ejecuciones: ej.results, errores: errs.results, solicitudes: sol.results,
      revision_pendiente: rev.results[0].n, dedup_pendientes: dd.results[0].n, menciones: men.results[0] });
  }
  if (ruta === "inventariar" && m === "POST") return json(await registrar(env, "inventario_manual", () => inventariar(env)));
  if (ruta === "lote" && m === "POST") {
    const reext = await db.prepare("SELECT COUNT(*) n FROM boletines WHERE estado_proceso='reextraer'").first();
    return json(await registrar(env, reext.n ? "reextraccion_manual" : "lote_manual", () => (reext.n ? reextraerLote(env) : procesarLote(env))));
  }
  if (ruta === "reextraer" && m === "POST") {
    const r = await db.prepare("UPDATE boletines SET estado_proceso='reextraer' WHERE estado_proceso='extraido'").run();
    return json({ marcados: r.meta.changes, nota: "Se reprocesan en lotes con la tarea programada o con 'Procesar lote'." });
  }
  if (ruta === "reintentar_errores" && m === "POST") {
    const r = await db.prepare("UPDATE boletines SET estado_proceso='pendiente', intentos=0 WHERE estado_proceso='error'").run();
    return json({ marcados: r.meta.changes });
  }
  if (ruta === "colonias/geojson" && m === "PUT") {
    await env.R2.put("colonias.geojson", req.body, { httpMetadata: { contentType: "application/geo+json" } });
    return json({ ok: true });
  }
  if (ruta === "colonias/filas" && m === "POST") {
    const { reemplazar, filas = [] } = await cuerpo();
    const s = reemplazar ? [db.prepare("DELETE FROM colonias")] : [];
    for (const f of filas) s.push(db.prepare(`INSERT OR REPLACE INTO colonias (colonia_id,nombre_oficial,clave,alias,fuente,version_cartografica,poblacion,vuln_socio,deficit_infra)
      VALUES (?,?,?,?,?,?,?,?,?)`).bind(f.colonia_id, f.nombre_oficial, claveColonia(f.nombre_oficial), f.alias ?? null, f.fuente ?? null, f.version_cartografica ?? null,
      num(f.poblacion), num(f.vuln_socio), num(f.deficit_infra)));
    for (let i = 0; i < s.length; i += 90) await db.batch(s.slice(i, i + 90));
    return json({ insertadas: filas.length });
  }
  if (ruta === "menciones") {
    const filtro = u.searchParams.get("filtro") || "pendiente";
    const cond = { pendiente: "ec.revision='pendiente'", sin_colonia: "ec.colonia_id IS NULL AND ec.revision='pendiente'",
      sugerida: "ec.sugerencia_colonia_id IS NOT NULL AND ec.colonia_id IS NULL AND ec.revision='pendiente'", validado: "ec.revision='validado'", rechazado: "ec.revision='rechazado'" }[filtro] || "1=1";
    return json((await db.prepare(`SELECT ec.*, c.nombre_oficial, e.cita_textual, b.url, b.titulo, b.fecha_publicacion FROM evento_colonia ec
      LEFT JOIN colonias c ON c.colonia_id=ec.colonia_id LEFT JOIN evidencias e ON e.evidencia_id=ec.evidencia_id LEFT JOIN boletines b ON b.boletin_id=ec.boletin_id
      WHERE ${cond} ORDER BY ec.confianza, ec.id LIMIT 100`).all()).results);
  }
  if (ruta.startsWith("mencion/") && m === "POST") {
    const id = +ruta.split("/")[1], d = await cuerpo();
    const fila = await db.prepare("SELECT * FROM evento_colonia WHERE id=?").bind(id).first();
    if (!fila) return err("no existe", 404);
    const colonia = d.colonia_id !== undefined ? d.colonia_id || null : fila.colonia_id;
    const s = [db.prepare(`UPDATE evento_colonia SET revision=?, colonia_id=?, tipo_afectacion=?, metodo_geocodificacion=?, nivel_geo=? WHERE id=?`)
      .bind(d.accion === "rechazar" ? "rechazado" : "validado", colonia, d.tipo_afectacion || fila.tipo_afectacion,
        d.colonia_id !== undefined && d.colonia_id !== fila.colonia_id ? "manual" : fila.metodo_geocodificacion, colonia ? "poligono_colonia" : "no_localizado", id),
      db.prepare("UPDATE evidencias SET estado_revision=? WHERE evidencia_id=?").bind(d.accion === "rechazar" ? "rechazado" : "validado", fila.evidencia_id)];
    if (d.crear_alias && colonia) s.push(db.prepare("INSERT OR REPLACE INTO alias_colonias (alias, colonia_id) VALUES (?,?)").bind(fila.mencion, colonia));
    await db.batch(s);
    return json({ ok: true });
  }
  if (ruta === "colonias/buscar") {
    const t = "%" + claveColonia(u.searchParams.get("q") || "") + "%";
    return json((await db.prepare("SELECT colonia_id, nombre_oficial FROM colonias WHERE clave LIKE ? ORDER BY nombre_oficial LIMIT 20").bind(t).all()).results);
  }
  if (ruta === "dedup") {
    if (m === "POST") {
      const { a, b, accion } = await cuerpo();
      if (accion === "fusionar") {
        const [x, y] = [a, b].sort();
        await db.batch([db.prepare("UPDATE incidencias SET fusionado_en=? WHERE evento_id=? OR fusionado_en=?").bind(x, y, y),
          db.prepare("INSERT INTO relaciones (entidad_origen,predicado,entidad_destino) VALUES (?,?,?)").bind(y, "mismo_evento", x)]);
      }
      await db.prepare("DELETE FROM dedup_pendientes WHERE evento_a=? AND evento_b=?").bind(...[a, b].sort()).run();
      return json({ ok: true });
    }
    return json((await db.prepare(`SELECT d.*, ia.descripcion desc_a, ib.descripcion desc_b, ia.fecha_publicacion fecha_a, ib.fecha_publicacion fecha_b
      FROM dedup_pendientes d JOIN incidencias ia ON ia.evento_id=d.evento_a JOIN incidencias ib ON ib.evento_id=d.evento_b LIMIT 50`).all()).results);
  }
  if (ruta === "revision") {
    if (m === "POST") { const { boletin_id } = await cuerpo(); await db.prepare("UPDATE revision SET resuelto=1 WHERE boletin_id=?").bind(boletin_id).run(); return json({ ok: true }); }
    return json((await db.prepare("SELECT r.boletin_id, r.motivo, b.titulo, b.url FROM revision r JOIN boletines b USING(boletin_id) WHERE r.resuelto=0 LIMIT 100").all()).results);
  }
  if (ruta === "validacion/muestra" && m === "POST") {
    const { n = 60 } = await cuerpo();
    const docs = (await db.prepare(`SELECT b.boletin_id, substr(b.fecha_publicacion,1,4) anio,
        CASE WHEN EXISTS(SELECT 1 FROM incidencias i WHERE i.evento_id='EV-'||b.boletin_id||'-1') THEN 'incidencia'
             WHEN EXISTS(SELECT 1 FROM acciones a WHERE a.boletin_id=b.boletin_id) THEN 'accion' ELSE 'otro' END estrato,
        (SELECT tipo FROM incidencias WHERE evento_id='EV-'||b.boletin_id||'-1') tipos,
        (SELECT GROUP_CONCAT(DISTINCT colonia_id) FROM evento_colonia ec WHERE ec.boletin_id=b.boletin_id AND ec.tipo_afectacion='afectada' AND colonia_id IS NOT NULL) colonias
      FROM boletines b WHERE b.estado_proceso='extraido' AND b.duplicado_de IS NULL AND b.boletin_id NOT IN (SELECT boletin_id FROM validacion)`).all()).results;
    const grupos = {};
    for (const d of docs) (grupos[`${d.anio}|${d.estrato}`] ||= []).push(d);
    const sel = [];
    let semilla = 20261213;
    const azar = () => ((semilla = (semilla * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (const g of Object.values(grupos)) {
      const k = Math.max(1, Math.round(n * g.length / Math.max(1, docs.length)));
      g.sort(() => azar() - 0.5);
      sel.push(...g.slice(0, k));
    }
    const s = sel.map(d => db.prepare("INSERT OR IGNORE INTO validacion (boletin_id, estrato, pred_tipos, pred_colonias) VALUES (?,?,?,?)")
      .bind(d.boletin_id, `${d.anio}|${d.estrato}`, d.tipos || "", (d.colonias || "").split(",").filter(Boolean).join("|")));
    for (let i = 0; i < s.length; i += 90) await db.batch(s.slice(i, i + 90));
    return json({ agregados: sel.length });
  }
  if (ruta === "validacion") {
    return json((await db.prepare(`SELECT v.*, b.titulo, b.url, b.texto FROM validacion v JOIN boletines b USING(boletin_id)
      ORDER BY v.anotado_en IS NOT NULL, v.estrato LIMIT 200`).all()).results);
  }
  if (ruta.startsWith("validacion/") && m === "POST" && ruta !== "validacion/muestra") {
    const bid = decodeURIComponent(ruta.split("/")[1]), d = await cuerpo();
    await db.prepare("UPDATE validacion SET oro_tipos=?, oro_colonias=?, notas=?, anotado_en=? WHERE boletin_id=?")
      .bind(d.oro_tipos ?? "", d.oro_colonias ?? "", d.notas ?? null, ahoraISO(), bid).run();
    return json({ ok: true });
  }
  if (ruta === "validacion_metricas") {
    const filas = (await db.prepare("SELECT * FROM validacion WHERE anotado_en IS NOT NULL").all()).results;
    const met = {};
    for (const [campo, pred, oro] of [["tipos_incidencia", "pred_tipos", "oro_tipos"], ["colonias_afectadas", "pred_colonias", "oro_colonias"]]) {
      let tp = 0, fp = 0, fn = 0;
      for (const f of filas) {
        const P = new Set((f[pred] || "").split("|").filter(Boolean)), O = new Set((f[oro] || "").split("|").filter(Boolean));
        for (const x of P) O.has(x) ? tp++ : fp++;
        for (const x of O) if (!P.has(x)) fn++;
      }
      const p = tp + fp ? tp / (tp + fp) : null, r = tp + fn ? tp / (tp + fn) : null;
      met[campo] = { anotados: filas.length, tp, fp, fn, precision: p, exhaustividad: r, f1: p && r ? 2 * p * r / (p + r) : null };
    }
    return json(met);
  }
  return err("ruta desconocida", 404);
}
const num = v => (v === "" || v == null || isNaN(+v) ? null : +v);

async function registrar(env, tipo, fn) {
  const inicio = ahoraISO();
  let r;
  try { r = await fn(); } catch (e) { r = { error: String(e.message || e) }; }
  await env.DB.prepare("INSERT INTO ejecuciones (inicio, fin, tipo, resumen) VALUES (?,?,?,?)").bind(inicio, ahoraISO(), tipo, JSON.stringify(r)).run();
  return r;
}

// ---------- Entrada ----------
export default {
  async fetch(req, env, ctx) {
    const u = new URL(req.url);
    const p = u.pathname;
    try {
      if (p.startsWith("/admin/api/") || p === "/admin/login" || p === "/admin/logout") {
        if (req.method !== "GET" && req.headers.get("x-ohh") !== "1") return err("falta cabecera x-ohh", 403);  // CSRF
        if (p === "/admin/login") {
          if (!env.ADMIN_PASSWORD) return err("Configura el secreto ADMIN_PASSWORD en Cloudflare para activar el panel.", 503);
          const { password = "" } = await req.json().catch(() => ({}));
          if (!igualTiempoConstante(password, env.ADMIN_PASSWORD)) { await new Promise(r => setTimeout(r, 1200)); return err("contraseña incorrecta", 401); }
          const tok = await firmar(env, { exp: Date.now() + 12 * 3600e3 });
          return json({ ok: true }, 200, { "set-cookie": `ohh_sesion=${tok}; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=43200` });
        }
        if (p === "/admin/logout") return json({ ok: true }, 200, { "set-cookie": "ohh_sesion=; Path=/admin; Max-Age=0; HttpOnly; Secure; SameSite=Strict" });
        if (!(await sesionValida(env, req))) return err("no autorizado", 401);
        return await admin(env, req, u);
      }
      if (p.startsWith("/api/")) {
        const r = p.slice(5), q = Object.fromEntries(u.searchParams);
        if (r === "resumen") return json(await resumen(env));
        if (r === "indicadores") return json(await indicadoresColonia(env.DB, { anio: q.anio, tipo: q.tipo }), 200, { "cache-control": "public, max-age=300" });
        if (r === "lapso") return json(await lapsoMensual(env.DB, { tipo: q.tipo }), 200, { "cache-control": "public, max-age=300" });
        if (r === "serie") return json(await serieMensual(env.DB, { tipo: q.tipo }), 200, { "cache-control": "public, max-age=300" });
        if (r === "eventos") return json(await listarEventos(env, u));
        if (r.startsWith("evento/")) { const f = await ficha(env, decodeURIComponent(r.slice(7))); return f ? json(f) : err("no existe", 404); }
        if (r.startsWith("boletin/")) {
          const b = await env.DB.prepare("SELECT boletin_id, titulo, url, fecha_publicacion, fecha_consulta, categoria, texto, hash, hash_html, duplicado_de FROM boletines WHERE boletin_id=?").bind(decodeURIComponent(r.slice(8))).first();
          return b ? json(b) : err("no existe", 404);
        }
        if (r === "buscar") return json(await buscar(env, q.q || ""));
        if (r === "colonias.geojson") {
          const o = await env.R2.get("colonias.geojson");
          return o ? new Response(o.body, { headers: { "content-type": "application/geo+json", "cache-control": "public, max-age=600" } }) : err("Aún no se carga la capa de colonias", 404);
        }
        if (r.startsWith("descargas/")) {
          const t = r.slice(10).replace(/\.csv$/, "");
          if (!TABLAS_PUBLICAS[t]) return err("tabla no disponible", 404);
          const filas = (await env.DB.prepare(TABLAS_PUBLICAS[t]).all()).results;
          return new Response(csv(filas), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${t}.csv"` } });
        }
        return err("ruta desconocida", 404);
      }
      if (p.startsWith("/original/")) {
        const o = await env.R2.get(`html/${decodeURIComponent(p.slice(10)).replace(/[^A-Za-z0-9-]/g, "")}.html`);
        if (!o) return err("no existe", 404);
        return new Response(o.body, { headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": "sandbox; default-src 'none'; img-src * data:; style-src 'unsafe-inline' *",
          "x-ohh-sha256": o.customMetadata?.sha256 || "", "x-ohh-url": o.customMetadata?.url || "", "x-ohh-consultado": o.customMetadata?.consultado || "" } });
      }
      return env.ASSETS.fetch(req);
    } catch (e) {
      return err("error interno: " + (e.message || e), 500);
    }
  },

  async scheduled(evento, env, ctx) {
    const ult = (await env.DB.prepare("SELECT v FROM ajustes WHERE k='ultimo_inventario'").first())?.v;
    if (!ult || Date.now() - Date.parse(ult) > 20 * 3600e3) {
      await registrar(env, "inventario_programado", () => inventariar(env));
      return;  // un paso pesado por ejecución
    }
    const pendReext = await env.DB.prepare("SELECT COUNT(*) n FROM boletines WHERE estado_proceso='reextraer'").first();
    if (pendReext.n) { await registrar(env, "reextraccion_programada", () => reextraerLote(env)); return; }
    const pend = await env.DB.prepare("SELECT COUNT(*) n FROM boletines WHERE estado_proceso='pendiente' AND intentos < 3").first();
    if (pend.n) await registrar(env, "lote_programado", () => procesarLote(env));
  },
};

export { deduplicar };
