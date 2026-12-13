// Georreferenciación de menciones contra el catálogo de colonias cargado en D1.
// Exacta > alias > (homónimos: ambigua) > difusa solo como sugerencia. Nunca se asigna por similitud.
import { claveColonia, claveBase, normalizar, similitud, hashCorto } from "./texto.js";

export async function cargarIndice(db) {
  const cols = (await db.prepare("SELECT colonia_id, nombre_oficial, clave FROM colonias").all()).results;
  const alias = (await db.prepare("SELECT alias, colonia_id FROM alias_colonias").all()).results;
  const porClave = new Map(), porAlias = new Map(), porBase = new Map();
  for (const c of cols) {
    if (!porClave.has(c.clave)) porClave.set(c.clave, []);
    porClave.get(c.clave).push(c.colonia_id);
  }
  for (const c of cols) {
    const b = claveBase(c.nombre_oficial);
    if (!porBase.has(b)) porBase.set(b, []);
    porBase.get(b).push(c.colonia_id);
  }
  for (const a of alias) {
    const k = claveColonia(a.alias);
    if (!porAlias.has(k)) porAlias.set(k, []);
    porAlias.get(k).push(a.colonia_id);
  }
  const nombres = cols.filter(c => c.clave.length >= 8 && porClave.get(c.clave).length === 1)
    .map(c => ({ id: c.colonia_id, nombre: c.nombre_oficial, clave: c.clave, rx: new RegExp(`\\b${c.clave.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`) }));
  // Familias: claves que empiezan con la base de otra ("pueblitos cerrada kikapu" -> "pueblitos")
  return { porClave, porAlias, porBase, claves: [...porClave.keys()], nombres, vacio: cols.length === 0 };
}

export function asignar(mencion, ix) {
  const k = claveColonia(mencion);
  const ex = ix.porClave.get(k);
  if (ex && ex.length === 1) return { colonia_id: ex[0], metodo: "exacta" };
  const al = ix.porAlias.get(k);
  if (al && al.length === 1) return { colonia_id: al[0], metodo: "alias" };
  if (ex) return { colonia_id: null, metodo: "ambigua_homonimos", sugerencia: ex.join("|") };
  // Sin sufijos de tipo o sección: "Romanza" -> "Romanza Residencial" (si es único, se asigna)
  const base = claveBase(mencion);
  const pb = ix.porBase?.get(base);
  if (pb && pb.length === 1 && base.length >= 4) return { colonia_id: pb[0], metodo: "exacta_sin_sufijo" };
  if (pb && pb.length > 1) return { colonia_id: null, metodo: "familia_secciones", sugerencia: pb.slice(0, 12).join("|") };
  if (base.length >= 5) {
    const fam = ix.claves.filter(c => c.startsWith(base + " "));
    if (fam.length) return { colonia_id: null, metodo: "familia_secciones", sugerencia: fam.flatMap(c => ix.porClave.get(c)).slice(0, 12).join("|") };
  }
  let mejor = null;
  for (const c of ix.claves) {
    if (Math.abs(c.length - k.length) > 6) continue;
    const s = similitud(k, c);
    if (!mejor || s > mejor.s) mejor = { c, s };
  }
  if (mejor && mejor.s >= 85) return { colonia_id: null, metodo: "difusa_sugerida", sugerencia: ix.porClave.get(mejor.c).join("|"), similitud: Math.round(mejor.s * 10) / 10 };
  return { colonia_id: null, metodo: "no_localizada" };
}

/** Completa ex.evento_colonia con colonia_id y agrega menciones del catálogo halladas sin disparador. */
export function georreferenciar(ex, doc, ix) {
  if (ix.vacio) return;
  for (const r of ex.evento_colonia) {
    const a = asignar(r.mencion, ix);
    r.colonia_id = a.colonia_id;
    r.metodo_geocodificacion = a.metodo;
    r.sugerencia_colonia_id = a.sugerencia || null;
    r.similitud = a.similitud ?? null;
    r.nivel_geo = a.colonia_id ? "poligono_colonia" : "no_localizado";
  }
  const ya = new Set(ex.evento_colonia.filter(r => r.colonia_id).map(r => r.colonia_id));
  const tnorm = normalizar(doc.texto);
  const ent = ex.incidencias[0]?.evento_id || ex.acciones[0]?.accion_id || doc.boletin_id;
  for (const c of ix.nombres) {
    if (ya.has(c.id) || !c.rx.test(tnorm)) continue;
    const i = doc.texto.toLowerCase().indexOf(c.nombre.toLowerCase());
    if (i < 0) continue;  // sin cita literal no se registra
    const cita = doc.texto.slice(i, i + c.nombre.length);
    const eid = "EVD-" + hashCorto(`${doc.boletin_id}|${ent}|catalogo|${c.id}`);
    ex.evidencias.push({ evidencia_id: eid, boletin_id: doc.boletin_id, entidad_id: ent, tipo_entidad: "colonia_mencion", campo: "mencion",
      valor: cita, cita_textual: cita, ubicacion_texto: `${i}:${i + cita.length}`, url: doc.url, metodo: "regla:catalogo_inverso",
      justificacion: "nombre del catálogo hallado sin disparador; rol sin determinar", confianza: 0.5, estado_revision: "pendiente" });
    ex.evento_colonia.push({ evento_id: ent, colonia_id: c.id, mencion: cita, tipo_afectacion: "sin_determinar", confianza: 0.5,
      metodo_geocodificacion: "exacta_catalogo_inverso", nivel_geo: "poligono_colonia", evidencia_id: eid, boletin_id: doc.boletin_id,
      sugerencia_colonia_id: null, similitud: null });
    ya.add(c.id);
  }
  for (const r of ex.evento_colonia) {
    if (r.colonia_id && r.tipo_afectacion === "afectada" && r.evento_id.startsWith("EV-"))
      ex.relaciones.push({ entidad_origen: r.evento_id, predicado: "afecta", entidad_destino: r.colonia_id, evidencia_id: r.evidencia_id, boletin_id: doc.boletin_id });
  }
}
