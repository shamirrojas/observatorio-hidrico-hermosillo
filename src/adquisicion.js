// Fase 1-2 en el Worker: inventario (API WordPress + sitemap), descarga por lotes, HTML original en R2,
// texto limpio con HTMLRewriter, extracción y georreferenciación por documento.
import { ahoraISO, hashCorto, sha256, normalizar } from "./texto.js";
import { extraerDocumento, componerTexto, cuerpoSinTitulo } from "./extraccion.js";
import { cargarIndice, georreferenciar } from "./geo.js";
import { deduplicar } from "./consolidar.js";

const RUIDO = "script, style, noscript, iframe, form, nav, .sharedaddy, .addtoany_share_save_container, .a2a_kit, .jp-relatedposts, .post-navigation, .comments-area, .widget, .tags-links, .cat-links";
const BLOQUES = ["p", "li", "h2", "h3", "h4", "td"];

// ---------- HTTP respetuoso ----------
class Cliente {
  constructor(env) {
    this.env = env;
    this.ua = env.USER_AGENT || "ObservatorioHidricoHermosillo/1.0";
    this.robots = new Map();
    this.log = [];
  }
  async permitido(url) {
    const u = new URL(url);
    if (!this.robots.has(u.origin)) {
      let reglas;
      try {
        const r = await fetch(u.origin + "/robots.txt", { headers: { "User-Agent": this.ua } });
        if (r.status >= 500) reglas = [{ allow: false, path: "/" }];
        else reglas = r.ok ? parsearRobots(await r.text()) : [];
      } catch (e) {
        reglas = [{ allow: false, path: "/" }];
        this.log.push({ url: u.origin + "/robots.txt", estado: "sin_conexion: " + e.message, origen: "robots" });
      }
      this.robots.set(u.origin, reglas);
    }
    // Regla más específica gana; empate: allow
    let mejor = null;
    for (const r of this.robots.get(u.origin)) {
      if (u.pathname.startsWith(r.path) && (!mejor || r.path.length > mejor.path.length || (r.path.length === mejor.path.length && r.allow))) mejor = r;
    }
    return !mejor || mejor.allow;
  }
  async get(url, origen) {
    if (!(await this.permitido(url))) {
      this.log.push({ url, estado: "bloqueado_robots", origen });
      return null;
    }
    for (let intento = 1; intento <= 3; intento++) {
      try {
        const r = await fetch(url, { headers: { "User-Agent": this.ua }, redirect: "follow" });
        this.log.push({ url, estado: String(r.status), origen });
        if ([429, 500, 502, 503, 504].includes(r.status) && intento < 3) { await espera(1000 * 2 ** intento); continue; }
        return r;
      } catch (e) {
        this.log.push({ url, estado: "error: " + e.message, origen });
        if (intento === 3) return null;
        await espera(1000 * 2 ** intento);
      }
    }
    return null;
  }
  async guardarLog(db) {
    const f = ahoraISO();
    const stmts = this.log.slice(-200).map(l => db.prepare("INSERT INTO solicitudes (fecha,url,estado,origen) VALUES (?,?,?,?)").bind(f, l.url, l.estado, l.origen));
    if (stmts.length) await db.batch(stmts);
    await db.prepare("DELETE FROM solicitudes WHERE id < (SELECT MAX(id) - 5000 FROM solicitudes)").run();
  }
}
const espera = ms => new Promise(r => setTimeout(r, ms));

export function parsearRobots(txt) {
  const grupos = [];
  let actual = null, enReglas = false;
  for (const linea of txt.split(/\r?\n/)) {
    const l = linea.replace(/#.*/, "").trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(l);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === "user-agent") {
      if (!actual || enReglas) { actual = { agentes: [], reglas: [] }; grupos.push(actual); enReglas = false; }
      actual.agentes.push(v.toLowerCase());
    } else if ((k === "allow" || k === "disallow") && actual) {
      enReglas = true;
      if (v) actual.reglas.push({ allow: k === "allow", path: v.replace(/\*.*$/, "") });
    }
  }
  const g = grupos.find(g => g.agentes.some(a => a !== "*" && "observatoriohidricohermosillo".includes(a))) || grupos.find(g => g.agentes.includes("*"));
  return g ? g.reglas : [];
}

export const idBoletin = (wpId, url) => wpId ? `AH-${wpId}` : "AH-U" + hashCorto(normUrl(url).replace(/^https?:/, ""), 10);
export function normUrl(u, base = "https://x") {
  const p = new URL(u.trim());
  const esquema = new URL(base).protocol;  // el de BASE_URL (https en producción)
  return `${esquema}//${p.host.toLowerCase()}${p.pathname.endsWith("/") ? p.pathname : p.pathname + "/"}`;
}

// ---------- Inventario ----------
export async function inventariar(env) {
  const db = env.DB, base = env.BASE_URL.replace(/\/$/, ""), api = base + "/wp-json/wp/v2";
  const http = new Cliente(env);
  const res = { api_total: null, api_paginas: 0, nuevos: 0, modificados: 0, solo_sitemap: 0, fuente_accesible: false };
  const rc = await http.get(api + "/categories?per_page=100&_fields=id,name", "api_categorias");
  const cats = rc?.ok ? Object.fromEntries((await rc.json()).map(c => [c.id, c.name])) : {};
  const existentes = new Map((await db.prepare("SELECT boletin_id, fecha_modificacion, url FROM boletines").all()).results.map(r => [r.boletin_id, r]));
  const urlsApi = new Set();
  const stmts = [];
  for (let pagina = 1; pagina <= 50; pagina++) {
    const r = await http.get(`${api}/posts?per_page=100&page=${pagina}&orderby=date&order=asc&_fields=id,date,modified,link,title,categories,author`, `api_pagina_${pagina}`);
    if (!r || r.status === 400 || !r.ok) break;
    res.fuente_accesible = true;
    res.api_total = r.headers.get("X-WP-Total");
    const lote = await r.json();
    if (!lote.length) break;
    res.api_paginas = pagina;
    for (const p of lote) {
      const bid = idBoletin(p.id, p.link), url = normUrl(p.link, base);
      urlsApi.add(url);
      const titulo = (p.title?.rendered || "").replace(/<[^>]+>/g, "").replace(/&#8211;/g, "–").replace(/&#8220;|&#8221;/g, '"').replace(/&amp;/g, "&").replace(/&#\d+;/g, " ").replace(/[\uFEFF\u200B-\u200D]/g, "").replace(/\s+/g, " ").trim();
      const categoria = (p.categories || []).map(c => cats[c] || String(c)).join("|");
      const prev = existentes.get(bid);
      if (!prev) {
        res.nuevos++;
        stmts.push(db.prepare(`INSERT INTO boletines (boletin_id, wp_id, url, titulo, fecha_publicacion, fecha_modificacion, categoria, en_api, origen, estado_proceso)
          VALUES (?,?,?,?,?,?,?,1,'api','pendiente') ON CONFLICT(url) DO UPDATE SET wp_id=excluded.wp_id, en_api=1`).bind(bid, p.id, url, titulo, p.date, p.modified, categoria));
      } else if (prev.fecha_modificacion !== p.modified) {
        res.modificados++;
        stmts.push(db.prepare("UPDATE boletines SET titulo=?, fecha_modificacion=?, categoria=?, en_api=1, estado_proceso='pendiente', intentos=0 WHERE boletin_id=?").bind(titulo, p.modified, categoria, bid));
      } else {
        stmts.push(db.prepare("UPDATE boletines SET en_api=1 WHERE boletin_id=? AND en_api=0").bind(bid));
      }
    }
    const totalPag = +r.headers.get("X-WP-TotalPages") || 0;
    if (totalPag && pagina >= totalPag) break;
  }
  // Sitemap: contraste y huérfanos
  const rs = await http.get(base + "/sitemap_index.xml", "sitemap_index");
  if (rs?.ok) {
    res.fuente_accesible = true;
    const subs = [...(await rs.text()).matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map(m => m[1]).filter(s => s.includes("post-sitemap"));
    for (const s of subs) {
      const r = await http.get(normUrl(s, base).replace(/\/$/, ""), "sitemap_posts");
      if (!r?.ok) continue;
      for (const [, u] of (await r.text()).matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)) {
        if (u.includes("/wp-content/")) continue;
        const url = normUrl(u, base);
        if (urlsApi.has(url)) { stmts.push(db.prepare("UPDATE boletines SET en_sitemap=1 WHERE url=?").bind(url)); continue; }
        const bid = idBoletin(null, url);
        if (!existentes.has(bid)) res.solo_sitemap++;
        stmts.push(db.prepare(`INSERT INTO boletines (boletin_id, url, en_sitemap, origen, estado_proceso) VALUES (?,?,1,'sitemap','pendiente')
          ON CONFLICT(url) DO UPDATE SET en_sitemap=1`).bind(bid, url));
      }
    }
  }
  for (let i = 0; i < stmts.length; i += 80) await db.batch(stmts.slice(i, i + 80));
  await http.guardarLog(db);
  await db.prepare("INSERT OR REPLACE INTO ajustes (k,v) VALUES ('ultimo_inventario', ?)").bind(ahoraISO()).run();
  return res;
}

// ---------- Texto desde HTML (streaming) ----------
export async function textoDesdeHTML(html) {
  const st = { ruido: 0, bloques: [], actual: null, titulo: "", enTitulo: false, fecha: null, autor: "", enAutor: false, enCuerpo: 0 };
  // Los manejadores de elemento solo llevan el estado; el texto se reparte con un único manejador de documento
  const rw = new HTMLRewriter()
    .on('meta[property="article:published_time"]', { element(e) { st.fecha = e.getAttribute("content"); } })
    .on("h1.entry-title", { element(e) { st.enTitulo = true; e.onEndTag(() => { st.enTitulo = false; }); } })
    .on(".byline .author, .author.vcard, a[rel=author]", { element(e) { st.enAutor = true; e.onEndTag(() => { st.enAutor = false; }); } })
    .on(RUIDO, { element(e) { st.ruido++; e.onEndTag(() => { st.ruido--; }); } })
    .on(BLOQUES.map(b => ".entry-content " + b).join(", "), {
      element(e) {
        const b = { t: "" }; st.bloques.push(b); const prev = st.actual; st.actual = b;
        e.onEndTag(() => { st.actual = prev; });
      },
    })
    .onDocument({
      text(t) {
        if (st.enTitulo) st.titulo += t.text;
        if (st.enAutor) st.autor += t.text;
        if (!st.ruido && st.actual) st.actual.t += t.text;
      },
    });
  await rw.transform(new Response(html)).arrayBuffer();
  const limpiar = s => decodificar(s).replace(/ /g, " ").replace(/[ \t\r\n]+/g, " ").trim();
  const parrafos = st.bloques.map(b => limpiar(b.t)).filter(Boolean);
  // Quitar bloques contenidos literalmente en el siguiente (li dentro de td, etc.)
  const unicos = parrafos.filter((p, i) => !(i + 1 < parrafos.length && parrafos[i + 1].includes(p) && parrafos[i + 1] !== p));
  return { texto: unicos.join("\n\n"), titulo: limpiar(st.titulo) || null, fecha: st.fecha, autor: limpiar(st.autor) || null };
}

function decodificar(s) {
  return s.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#039;|&#8217;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#8220;|&#8221;/g, '"').replace(/&#8211;/g, "–")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&([a-z]+)acute;/gi, (m, l) => ({ a: "á", e: "é", i: "í", o: "ó", u: "ú", A: "Á", E: "É", I: "Í", O: "Ó", U: "Ú" })[l] || m)
    .replace(/&ntilde;/g, "ñ").replace(/&Ntilde;/g, "Ñ");
}

// ---------- Lote ----------
export async function procesarLote(env, n = +(env.LOTE || 8)) {
  const db = env.DB, http = new Cliente(env);
  const pend = (await db.prepare("SELECT * FROM boletines WHERE estado_proceso='pendiente' AND intentos < 3 ORDER BY fecha_publicacion IS NULL, fecha_publicacion LIMIT ?").bind(n).all()).results;
  const res = { procesados: 0, errores: 0, duplicados: 0, eventos: 0 };
  if (!pend.length) return res;
  const indice = await cargarIndice(db);
  const nuevosEventos = [];
  for (const b of pend) {
    try {
      const r = await http.get(b.url, "html_boletin");
      if (!r || !r.ok) {
        await db.prepare("UPDATE boletines SET intentos=intentos+1, error=?, estado_proceso=CASE WHEN intentos+1>=3 THEN 'error' ELSE 'pendiente' END WHERE boletin_id=?")
          .bind(`HTTP ${r ? r.status : "sin respuesta"}`, b.boletin_id).run();
        res.errores++;
        continue;
      }
      const bytes = await r.arrayBuffer();
      const hHtml = await sha256(bytes);
      const clave = `html/${b.boletin_id}.html`;
      let version = b.version || 1;
      if (b.hash_html && b.hash_html !== hHtml) {
        const viejo = await env.R2.get(clave);
        if (viejo) await env.R2.put(`html/versiones/${b.boletin_id}_v${version}_${b.hash_html.slice(0, 8)}.html`, viejo.body);
        version++;
      }
      await env.R2.put(clave, bytes, { httpMetadata: { contentType: "text/html; charset=utf-8" }, customMetadata: { url: b.url, sha256: hHtml, consultado: ahoraISO() } });
      const d = await textoDesdeHTML(new TextDecoder().decode(bytes));
      let texto = d.texto;
      if (!texto && b.wp_id) {  // respaldo: contenido de la API
        const ra = await http.get(`${env.BASE_URL.replace(/\/$/, "")}/wp-json/wp/v2/posts/${b.wp_id}?_fields=content`, "api_contenido");
        if (ra?.ok) texto = (await textoDesdeHTML(`<div class="entry-content">${(await ra.json()).content?.rendered || ""}</div>`)).texto;
      }
      const tituloLimpio = (b.titulo || d.titulo || "").replace(/[\uFEFF\u200B-\u200D]/g, "").trim() || null;
      const hTexto = await sha256(texto.replace(/\s+/g, " ").trim());  // huella del cuerpo, sin título
      texto = componerTexto(tituloLimpio, texto);
      const fecha = b.fecha_publicacion || (d.fecha ? d.fecha.slice(0, 19) : null);
      let alerta = null;
      if (b.fecha_publicacion && d.fecha && Math.abs(Date.parse(b.fecha_publicacion.slice(0, 19) + "Z") - Date.parse(d.fecha.slice(0, 19) + "Z")) > 86400000) alerta = `api=${b.fecha_publicacion} html=${d.fecha}`;
      const dup = texto ? await db.prepare("SELECT boletin_id FROM boletines WHERE hash=? AND boletin_id<>? AND duplicado_de IS NULL AND (fecha_publicacion < ? OR (fecha_publicacion = ? AND boletin_id < ?)) LIMIT 1")
        .bind(hTexto, b.boletin_id, fecha || "", fecha || "", b.boletin_id).first() : null;
      const doc = { ...b, texto, titulo: tituloLimpio, fecha_publicacion: fecha };
      const stmts = [
        db.prepare(`UPDATE boletines SET titulo=?, autor=?, fecha_publicacion=?, fecha_consulta=?, texto=?, hash=?, hash_html=?, alerta_fecha=?,
          duplicado_de=?, r2_html=?, version=?, estado_proceso='extraido', error=?, intentos=intentos+1 WHERE boletin_id=?`)
          .bind(doc.titulo, d.autor, fecha, ahoraISO(), texto, hTexto, hHtml, alerta, dup?.boletin_id || null, clave, version, texto ? null : "texto vacío", b.boletin_id),
        db.prepare("DELETE FROM boletines_fts WHERE boletin_id=?").bind(b.boletin_id),
        db.prepare("INSERT INTO boletines_fts (boletin_id, titulo, texto) VALUES (?,?,?)").bind(b.boletin_id, doc.titulo || "", texto),
        ...borrarExtraccion(db, b.boletin_id),
      ];
      if (dup) res.duplicados++;
      else if (texto) {
        const ex = extraerDocumento(doc);
        georreferenciar(ex, doc, indice);
        stmts.push(...insertarExtraccion(db, ex));
        nuevosEventos.push(...ex.incidencias.map(i => i.evento_id));
        res.eventos += ex.incidencias.length;
      }
      await db.batch(stmts);
      res.procesados++;
    } catch (e) {
      await db.prepare("UPDATE boletines SET intentos=intentos+1, error=? WHERE boletin_id=?").bind(String(e.message || e).slice(0, 300), b.boletin_id).run();
      res.errores++;
    }
  }
  if (nuevosEventos.length) res.dedup = await deduplicar(env, nuevosEventos);
  await http.guardarLog(db);
  return res;
}

export function borrarExtraccion(db, bid) {
  return [
    db.prepare("DELETE FROM incidencias WHERE evento_id = ?").bind(`EV-${bid}-1`),
    db.prepare("UPDATE incidencias SET fusionado_en=NULL WHERE fusionado_en = ?").bind(`EV-${bid}-1`),
    db.prepare("DELETE FROM acciones WHERE boletin_id = ?").bind(bid),
    db.prepare("DELETE FROM inversiones WHERE accion_id = ?").bind(`AC-${bid}-1`),
    db.prepare("DELETE FROM evidencias WHERE boletin_id = ?").bind(bid),
    db.prepare("DELETE FROM relaciones WHERE boletin_id = ?").bind(bid),
    db.prepare("DELETE FROM evento_colonia WHERE boletin_id = ? AND revision <> 'validado'").bind(bid),
    db.prepare("DELETE FROM revision WHERE boletin_id = ? AND resuelto = 0").bind(bid),
    db.prepare("DELETE FROM dedup_pendientes WHERE evento_a = ? OR evento_b = ?").bind(`EV-${bid}-1`, `EV-${bid}-1`),
  ];
}

const ins = (db, tabla, fila) => {
  const k = Object.keys(fila);
  return db.prepare(`INSERT OR REPLACE INTO ${tabla} (${k.join(",")}) VALUES (${k.map(() => "?").join(",")})`).bind(...k.map(c => fila[c] ?? null));
};

export function insertarExtraccion(db, ex) {
  const s = [];
  for (const f of ex.incidencias) s.push(ins(db, "incidencias", f));
  for (const f of ex.acciones) s.push(ins(db, "acciones", f));
  for (const f of ex.inversiones) s.push(ins(db, "inversiones", f));
  for (const f of ex.evidencias) s.push(ins(db, "evidencias", f));
  for (const f of ex.relaciones) s.push(db.prepare("INSERT INTO relaciones (entidad_origen,predicado,entidad_destino,evidencia_id,boletin_id) VALUES (?,?,?,?,?)").bind(f.entidad_origen, f.predicado, f.entidad_destino, f.evidencia_id, f.boletin_id));
  for (const f of ex.evento_colonia) s.push(db.prepare(`INSERT INTO evento_colonia (evento_id,colonia_id,mencion,tipo_afectacion,confianza,metodo_geocodificacion,nivel_geo,evidencia_id,boletin_id,sugerencia_colonia_id,similitud)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`).bind(f.evento_id, f.colonia_id, f.mencion, f.tipo_afectacion, f.confianza, f.metodo_geocodificacion, f.nivel_geo, f.evidencia_id, f.boletin_id, f.sugerencia_colonia_id, f.similitud));
  for (const f of ex.infraestructura) s.push(db.prepare(`INSERT INTO infraestructura (infra_id,tipo,nombre,estado,precision,fuente) VALUES (?,?,?,?,?,?)
    ON CONFLICT(infra_id) DO UPDATE SET estado=COALESCE(excluded.estado, infraestructura.estado)`).bind(f.infra_id, f.tipo, f.nombre, f.estado, f.precision, f.fuente));
  for (const f of ex.revision) s.push(db.prepare("INSERT INTO revision (boletin_id, motivo) VALUES (?,?)").bind(f.boletin_id, f.motivo));
  return s;
}

/** Marca todo para reextracción a partir del HTML ya guardado en R2 (sin volver a descargar). */
export async function reextraerLote(env, n = +(env.LOTE || 8)) {
  const db = env.DB;
  const docs = (await db.prepare("SELECT * FROM boletines WHERE estado_proceso='reextraer' LIMIT ?").bind(n).all()).results;
  if (!docs.length) return { reextraidos: 0 };
  const indice = await cargarIndice(db);
  const nuevos = [];
  for (const b of docs) {
    const stmts = [...borrarExtraccion(db, b.boletin_id), db.prepare("UPDATE boletines SET estado_proceso='extraido' WHERE boletin_id=?").bind(b.boletin_id)];
    if (b.texto) {
      const titulo = (b.titulo || "").replace(/[\uFEFF\u200B-\u200D]/g, "").trim() || null;
      const nuevo = componerTexto(titulo, b.texto);
      if (nuevo !== b.texto || titulo !== b.titulo) {
        b.texto = nuevo; b.titulo = titulo;
        b.hash = await sha256(cuerpoSinTitulo(titulo, nuevo).replace(/\s+/g, " ").trim());
        stmts.push(db.prepare("UPDATE boletines SET texto=?, titulo=?, hash=? WHERE boletin_id=?").bind(nuevo, titulo, b.hash, b.boletin_id),
          db.prepare("DELETE FROM boletines_fts WHERE boletin_id=?").bind(b.boletin_id),
          db.prepare("INSERT INTO boletines_fts (boletin_id, titulo, texto) VALUES (?,?,?)").bind(b.boletin_id, titulo || "", nuevo));
      }
    }
    if (!b.duplicado_de && b.texto) {
      const ex = extraerDocumento(b);
      georreferenciar(ex, b, indice);
      stmts.push(...insertarExtraccion(db, ex));
      nuevos.push(...ex.incidencias.map(i => i.evento_id));
    }
    await db.batch(stmts);
  }
  if (nuevos.length) await deduplicar(env, nuevos);
  // Infraestructura que ya ninguna evidencia respalda (nombres de reglas anteriores) se elimina
  const limpieza = await db.prepare(`DELETE FROM infraestructura WHERE infra_id NOT IN
    (SELECT entidad_id FROM evidencias WHERE tipo_entidad='infraestructura')`).run();
  return { reextraidos: docs.length, infraestructura_huerfana_eliminada: limpieza.meta.changes };
}

export { normalizar };
