// Extracción semántica por reglas. Puerto fiel de la versión Python (ohh/extraccion.py).
// Solo hechos explícitos; cada valor lleva cita literal, desplazamiento en el texto y URL.
// Fechas relativas o sin año se resuelven contra la fecha del boletín y se marcan como derivadas.
import { normalizar, hashCorto } from "./texto.js";

const MESES = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8,
  septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };

// --- Vocabularios sobre texto normalizado (minúsculas, sin acentos) ---
export const REGLAS_INCIDENCIA = {
  baja_presion: /baja(s)? (de |en la )?presion|poca presion|presion baja/,
  fuga: /\bfugas?\b|derrame (del vital liquido|de agua potable|de agua)/,
  falla_electrica: /falla(s)? electrica|apagon|variacion(es)? de voltaje|corte de (energia|luz)|suministro (de energia )?electric|\bcfe\b/,
  averia: /\baveria|ruptura|rotura|se rompio|dano(s)? en (la|el) (linea|tuberia|equipo|bomba)|falla mecanica|falla en (el|la|los) (equipo|bomba|motor|transformador|tablero)|descompostura/,
  sequia: /\bsequia|estiaje|escasez de agua|bajo(s)? nivel(es)? (de|del) (la )?(presa|acuifero|pozo)|abatimiento/,
  calidad_agua: /calidad del agua|agua turbia|turbiedad|coloracion|potabilidad|arsenico|cloro residual|no apta para/,
};
const SUSPENSION = /suspension (temporal )?(del|de) (servicio|suministro)|sin (servicio|agua|suministro)|falta de agua|desabasto|interrupcion (del|en el) (servicio|suministro)|corte (del|de) (servicio|agua|suministro)|se suspendera|suspendera el servicio|se vera(n)? afectad|quedara(n)? sin/;
const PROGRAMADO = /programad|se realizaran trabajos|realizara trabajos|trabajos de (mantenimiento|conexion|interconexion)|por (los )?trabajos|para realizar/;
const HIPOTETICO = /en caso de|cualquier\b|si se presenta|para evitar|evitar (fallas|fugas)|prevenir (fallas|fugas)/;
// Lista antes de la palabra: "A, B y C, son las colonias que…" / "A y B, colonias afectadas"
const LISTA_PREVIA = /,?\s+(?:son|fueron|seran|serán|serian|serían)\s+(?:las\s+)?colonias|,\s+colonias\s+(?:afectadas|que)/i;
const DRENAJE = /drenaje|colector|alcantarillado|aguas negras|aguas residuales|red sanitaria/;
const DRENAJE_FALLA = /brote|colaps|socavon|derrame|tapon|obstru|hundimiento|azolv|desbord/;

export const REGLAS_ACCION = {
  mantenimiento: /mantenimiento|rehabilita|repara|desazolve|limpieza de|sustitucion|reposicion|cambio de (tuberia|valvula|bomba|equipo)/,
  ampliacion_infraestructura: /nuevo(s)? pozo|perforacion|construccion de|ampliacion de|nueva (linea|red)|introduccion de (red|agua|drenaje)|equipamiento|interconexion|obra(s)? (nueva|hidraulica)/,
  inversion: /inversion|millones de pesos|\$\s?\d/,
  gestion_comercial: /descuento|recargos|adeudo|convenio de pago|cajas|tarifa|recibo|ponte al corriente|pago (oportuno|anual|en linea)|padron de usuarios/,
  programas_sociales: /programa social|apoyo(s)? (a|para)|jornada aguah|adultos mayores|tercera edad|jubilad|pensionad|discapacidad|vulnerab/,
  prevencion: /recomienda|exhorta|llamado a|cuidado del agua|cultura del agua|uso responsable|almacenar agua|prevenir|prevencion/,
  comunicacion_institucional: /\bprecisa\b|aclara|desmiente|rueda de prensa|conferencia|reunion con|comparecencia|informe de/,
};
const RESTABLECIDO = /restablecid|se restablecio|restablecieron|se normalizo|normalizad[oa]|regulariz(o|ado|ada) el servicio|se reanudo|reanudaron|quedo reparad/;
const FUTURO = /\bse \w+(ara|era|ira)n?\b/;
export const ESTADO_REGLAS = [
  ["restablecimiento_comunicado", RESTABLECIDO],
  ["concluido", /conclu(yo|ye|ido|ida|yeron|sion)|termin(o|aron|ados?)|finaliz(o|aron|ado)/],
  ["en_ejecucion", /avance|trabaja(n|mos)? en|se realizan|continua(n)? (los|con)|en proceso|personal (de|del) .{0,40}(atiende|labora|trabaja)/],
  ["anunciado", new RegExp(/realizara|iniciara|se llevara a cabo|anuncia|se suspendera|programad|proxim|/.source + FUTURO.source)],
];
const CTX_NO_AFECTA = /oficina|modulo|sucursal|cajero|acudir|acuda|sede|domicilio|instalaciones de|kiosco|caja(s)? de cobro|jornada de regularizacion/;
const CTX_AFECTA = /verse afectad|pueden verse|sin (el )?(servicio|agua)|baja presion|afectad|suspension|suspend|corte|restablec|fuga|interrupcion|se vera/;
const CTX_OBRA = /obra|rehabilita|construccion|beneficia|introduccion|sustitucion|perforacion/;

const CAUSA = /(debido a|a causa de|por motivo de|derivado de|ocasionad[ao]s? por|provocad[ao]s? por|originad[ao]s? por|como consecuencia de)\s+((?:[^.;\n]|\.(?=\d)|(?<=\b(?:[Aa]ve|[Aa]v|[Bb]lvd|[Nn]o|[Cc]ol|[Ff]racc|[Ss]r|[Ii]ng|[Ll]ic|[Dd]r))\.){5,200})/i;
const TRIGGER_COLONIA = /\b(colonias?|fraccionamientos?|fracc\.|col\.|residenciales?|privadas?|sectores?|barrios?|ejidos?)\s+([A-ZÁÉÍÓÚÑ0-9"“][^.;:\n()]{1,300})/gi;
const TIPO_INFRA_RX = /\b(pozos?|tanques?|rebombeos?|subcolector(?:es)?|colector(?:es)?|acueductos?|planta potabilizadora|planta de tratamiento|ptar|l[ií]nea de conducci[oó]n|presa|c[aá]rcamo|bombas?)\s+/gi;
const TIPO_INFRA = [["pozo", "pozo"], ["tanque", "tanque"], ["rebombeo", "rebombeo"], ["subcolector", "colector"],
  ["colector", "colector"], ["acueducto", "acueducto"], ["planta potabilizadora", "planta_potabilizadora"],
  ["planta de tratamiento", "ptar"], ["ptar", "ptar"], ["linea", "linea"], ["presa", "presa"],
  ["carcamo", "rebombeo"], ["bomba", "otro"]];
const MONTO = /\$\s?(\d[\d.,]*)\s*(millones|mdp|mil(?!lones))?|(\d[\d.,]*)\s*(millones|mil)\s+de\s+pesos/gi;
const POBLACION = /(\d[\d,.]*)\s+(usuarios|habitantes|familias|viviendas|tomas|hogares|personas)/i;
const FECHA = /\b(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)(?:\s+(?:de|del)\s+(\d{4}))?/i;
const RANGO_HORA = /(?:de\s+(?:las\s+)?|entre\s+(?:las\s+)?)(\d{1,2})(?::(\d{2}))?\s*(a\.?\s?m\.?|p\.?\s?m\.?|horas|hrs\.?)?\s+(?:a|y|hasta)\s+(?:las\s+)?(\d{1,2})(?::(\d{2}))?\s*(a\.?\s?m\.?|p\.?\s?m\.?|horas|hrs\.?)?/i;
const DURACION = /(?:durante|por espacio de|por un lapso de|aproximadamente|aproximado de|alrededor de)\s+(\d{1,3})\s+(?:horas|hrs\.?)/i;
const RELATIVOS = [["pasado manana", 2], ["este dia", 0], ["hoy", 0], ["manana", 1], ["ayer", -1]];
const CONECTORES = new Set(["de", "del", "la", "las", "los", "el", "y", "e"]);
// Palabras que, al inicio, no forman un nombre propio de infraestructura
const GENERICOS = new Set(["drenaje", "agua", "potable", "acero", "pvc", "concreto", "diametro", "captacion", "distribucion", "alcantarillado", "saneamiento", "operacion", "agua potable"]);
// Abreviaturas tras las que un punto no termina la frase
const ABREVIATURAS = new Set(["no", "núm", "num", "blvd", "bvd", "av", "ave", "col", "fracc", "sr", "sra", "lic", "ing", "arq", "dr", "dra", "prof", "c", "aprox", "hrs", "hr", "mts", "m", "km", "lts", "gral", "prol", "esq", "cd", "edo", "tel", "ext", "ma", "sta", "sto", "pte", "nte", "ote", "mtro", "mtra"]);

// --- Utilidades ---
export function frases(texto) {
  // Corta en [.!?]+ seguido de espacio o fin, salvo tras abreviaturas (No., Blvd., Av.) o iniciales
  const out = [];
  const empuja = (a, z) => {
    const raw = texto.slice(a, z), t = raw.trim();
    if (!t) return;
    const ini = a + (raw.length - raw.trimStart().length);
    out.push({ texto: t, ini, fin: ini + t.length, norm: normalizar(t) });
  };
  let inicio = 0;
  const rx = /[.!?]+(?=\s|$)|\n/g;
  let m;
  while ((m = rx.exec(texto))) {
    if (m[0] !== "\n") {
      const previa = (/([A-Za-zÁÉÍÓÚÑáéíóúñ]+)$/.exec(texto.slice(inicio, m.index)) || [])[1] || "";
      if (m[0] === "." && (ABREVIATURAS.has(previa.toLowerCase()) || (previa.length === 1 && previa === previa.toUpperCase()))) continue;
      empuja(inicio, m.index + m[0].length);
    } else empuja(inicio, m.index);
    inicio = m.index + m[0].length;
  }
  empuja(inicio, texto.length);
  return out;
}

/** Texto que se guarda y analiza: título (h1 del HTML) + cuerpo, sin repetir el título si el cuerpo ya lo trae. */
export function componerTexto(titulo, cuerpo) {
  const t = (titulo || "").replace(/[\uFEFF\u200B-\u200D]/g, "").replace(/\s+/g, " ").trim();
  const c = (cuerpo || "").replace(/[\uFEFF\u200B-\u200D]/g, "");
  if (!t) return c;
  if (normalizar(c).startsWith(normalizar(t).slice(0, 60))) return c;
  return t + "\n\n" + c;
}

/** Cuerpo sin el título antepuesto (para detectar duplicados exactos aunque cambie el título). */
export function cuerpoSinTitulo(titulo, texto) {
  const t = (titulo || "").replace(/[\uFEFF\u200B-\u200D]/g, "").replace(/\s+/g, " ").trim();
  return t && texto.startsWith(t + "\n\n") ? texto.slice(t.length + 2) : texto;
}

export function numMx(s) {
  s = s.trim().replace(/[.,]+$/, "");
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
  else if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");
  else s = (s.split(",").length === 2 && !s.includes(".")) ? s.replace(",", ".") : s.replace(/,/g, "");
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function hora(h, mi, p) {
  let hh = +h; const mm = +(mi || 0);
  p = (p || "").toLowerCase().replace(/[\s.]/g, "");
  if (p === "pm" && hh < 12) hh += 12;
  if (p === "am" && hh === 12) hh = 0;
  return hh >= 0 && hh <= 24 && mm >= 0 && mm < 60 ? [hh, mm] : null;
}

const pad = n => String(n).padStart(2, "0");
const isoFecha = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const isoFechaHora = d => `${isoFecha(d)}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:00`;
const dias = (a, b) => Math.round((a - b) / 86400000);

/** Primera fecha del texto que no sea el encabezado de lugar y fecha del boletín. */
export function primeraFecha(t) {
  const rx = new RegExp(FECHA.source, "gi");
  let m;
  while ((m = rx.exec(t))) {
    const antes = t.slice(Math.max(0, m.index - 25), m.index), despues = t.slice(m.index + m[0].length, m.index + m[0].length + 3);
    if (/sonora,?\s+(a\s+)?$/i.test(antes) || /^\s*\.?-/.test(despues)) continue;
    return m;
  }
  return null;
}

export function resolverFecha(m, pub) {
  const d = +m[1], mes = MESES[normalizar(m[2])];
  let anio = m[3] ? +m[3] : pub.getUTCFullYear();
  const derivada = !m[3];
  let f = new Date(Date.UTC(anio, mes - 1, d));
  if (f.getUTCDate() !== d) return [null, false];
  if (derivada && dias(f, pub) > 180) f = new Date(Date.UTC(anio - 1, mes - 1, d));
  else if (derivada && dias(pub, f) > 180) f = new Date(Date.UTC(anio + 1, mes - 1, d));
  return [f, derivada];
}

/** Toma palabras mientras sean nombre propio, número o conector; corta en la primera palabra común. */
export function cortarLista(bloque) {
  let fin = 0;
  const rx = /[^\s,]+/g;
  let m;
  while ((m = rx.exec(bloque))) {
    const w = m[0].replace(/^["“”]+|["“”]+$/g, "");
    if (!w) continue;
    const c = w[0];
    if (c !== c.toLowerCase() || /\d/.test(c) || CONECTORES.has(w.toLowerCase())) {
      if (!CONECTORES.has(w.toLowerCase())) fin = m.index + m[0].length;
      continue;
    }
    break;
  }
  return bloque.slice(0, fin);
}

function nombreInfra(resto) {
  // Conectores iniciales permitidos y hasta 4 palabras con mayúscula o número
  const toks = resto.match(/^(?:(?:de|del|la|el|los|No\.|n[uú]mero)\s+)?/i)[0];
  let pos = toks.length, cuenta = 0, fin = pos;
  const rx = /[^\s,.;:()]+/y;
  while (cuenta < 4) {
    rx.lastIndex = pos;
    const m = rx.exec(resto);
    if (!m) break;
    const w = m[0].replace(/^["“”]+|["“”]+$/g, "");
    if (/^\d+(\.\d+)?\s*(["”″'’]|pulg|mm|cm|m$|metros|km)/i.test(m[0]) || /^\d+["”″]/.test(m[0])) break;
    if (/^\d/.test(m[0]) && /^,\d/.test(resto.slice(m.index + m[0].length))) break;  // 26,400 litros: cantidad
    if (cuenta === 0 && GENERICOS.has(normalizar(w))) break;
    const esConector = CONECTORES.has(w.toLowerCase());
    const esNombre = w && !esConector && (w[0] !== w[0].toLowerCase() || /\d/.test(w[0]));
    if (esNombre) { cuenta++; fin = m.index + m[0].length; }
    else if (!(cuenta > 0 && esConector)) break;
    pos = m.index + m[0].length;
    const sp = /^\s+/.exec(resto.slice(pos));
    if (!sp) break;
    pos += sp[0].length;
  }
  return cuenta ? resto.slice(0, fin).replace(/["“”]+$/, "") : null;
}

// --- Extractor ---
export function extraerDocumento(b) {
  const bid = b.boletin_id, texto = b.texto || "";
  const frs = frases(texto);
  const normDoc = normalizar((b.titulo || "") + " " + texto);
  const pub = b.fecha_publicacion ? new Date(Date.UTC(+b.fecha_publicacion.slice(0, 4), +b.fecha_publicacion.slice(5, 7) - 1, +b.fecha_publicacion.slice(8, 10))) : null;
  const out = { incidencias: [], acciones: [], inversiones: [], infraestructura: [], evento_colonia: [],
    evidencias: [], relaciones: [], revision: [] };

  const evid = (entidad, tipo, campo, valor, fr, metodo, justif = "", conf = 0.8, ini = null, fin = null) => {
    const a = ini ?? fr?.ini ?? null, z = fin ?? fr?.fin ?? null;
    if (fr && texto.slice(fr.ini, fr.fin) !== fr.texto) throw new Error("cita no literal en " + bid);
    const id = "EVD-" + hashCorto(`${bid}|${entidad}|${campo}|${valor}|${a}`);
    out.evidencias.push({ evidencia_id: id, boletin_id: bid, entidad_id: entidad, tipo_entidad: tipo, campo,
      valor: valor == null ? null : String(valor), cita_textual: fr ? fr.texto : "", ubicacion_texto: a != null ? `${a}:${z}` : null,
      url: b.url, metodo, justificacion: justif, confianza: Math.round(conf * 100) / 100, estado_revision: "pendiente" });
    return id;
  };
  const rel = (o, p, d, e) => out.relaciones.push({ entidad_origen: o, predicado: p, entidad_destino: d, evidencia_id: e, boletin_id: bid });

  const clasificar = (reglas, extra, lista = frs) => {
    const enc = {};
    for (const fr of lista) {
      for (const [cat, rx] of Object.entries(reglas)) if (!(cat in enc) && rx.test(fr.norm)) enc[cat] = fr;
      if (extra) for (const [cat, f2] of Object.entries(extra(fr))) if (!(cat in enc)) enc[cat] = f2;
    }
    return enc;
  };
  const frsReales = frs.filter(fr => !HIPOTETICO.test(fr.norm));
  const inc = clasificar(REGLAS_INCIDENCIA, fr => {
    const r = {};
    if (SUSPENSION.test(fr.norm)) r[PROGRAMADO.test(normDoc) ? "corte_programado" : "corte_imprevisto"] = fr;
    if (DRENAJE.test(fr.norm) && DRENAJE_FALLA.test(fr.norm)) r.drenaje_colectores = fr;
    return r;
  }, frsReales);
  for (const cat of Object.keys(REGLAS_INCIDENCIA)) if (inc[cat] && HIPOTETICO.test(inc[cat].norm)) delete inc[cat];
  const acc = clasificar(REGLAS_ACCION);

  let est = null, frEst = null;
  buscar: for (const [e, rx] of ESTADO_REGLAS) for (const fr of frs) if (rx.test(fr.norm)) { est = e; frEst = fr; break buscar; }

  let eid = null;
  if (Object.keys(inc).length) {
    eid = `EV-${bid}-1`;
    for (const [cat, fr] of Object.entries(inc)) evid(eid, "incidencia", "tipo", cat, fr, `regla:${cat}`, "coincidencia de vocabulario", 0.75);
    let causa = null;
    for (const fr of frs) {
      const m = CAUSA.exec(fr.texto);
      if (m) {
        causa = m[2].trim();
        if (m.index < 3 && causa.includes(",")) causa = causa.split(",")[0].trim();
        const e = evid(eid, "causa", "causa", causa, fr, "regla:causa_explicita", `conector '${m[1]}'`, 0.7);
        rel(eid, "tiene_causa", "CA-" + hashCorto(normalizar(causa), 8), e);
        break;
      }
    }
    const f = { inicio: null, fin: null, fecha_derivada: 0, duracion_horas: null };
    if (pub) {
      for (const fr of frs) {
        const restab = RESTABLECIDO.test(fr.norm);
        if (!(SUSPENSION.test(fr.norm) || restab || fr.norm.includes("horario"))) continue;
        let fecha = null, derivada = false, origen = null;
        const m = primeraFecha(fr.texto);
        if (m) { [fecha, derivada] = resolverFecha(m, pub); origen = "fecha_explicita" + (derivada ? "_anio_derivado" : ""); }
        else for (const [k, delta] of RELATIVOS) if (new RegExp(`\\b${k}\\b`).test(fr.norm)) {
          fecha = new Date(pub.getTime() + delta * 86400000); derivada = true; origen = `relativa:${k}`; break;
        }
        const rh = RANGO_HORA.exec(fr.texto);
        if (fecha && rh && f.inicio === null) {
          const h1 = hora(rh[1], rh[2], rh[3] || rh[6]), h2 = hora(rh[4], rh[5], rh[6]);
          if (h1 && h2) {
            const ini = new Date(fecha.getTime() + (Math.min(h1[0], 23) * 60 + h1[1]) * 60000);
            let fin = new Date(fecha.getTime() + (Math.min(h2[0], 23) * 60 + h2[1]) * 60000);
            if (fin <= ini) fin = new Date(fin.getTime() + 86400000);
            Object.assign(f, { inicio: isoFechaHora(ini), fin: isoFechaHora(fin), fecha_derivada: derivada ? 1 : 0,
              duracion_horas: Math.round((fin - ini) / 36000) / 100 });
            evid(eid, "fecha", "inicio", f.inicio, fr, "regla:fecha_rango_horario", `${origen}; rango horario resuelto respecto a ${isoFecha(pub)}`, derivada ? 0.7 : 0.85);
            evid(eid, "fecha", "fin", f.fin, fr, "regla:fecha_rango_horario", `${origen}; rango horario`, derivada ? 0.7 : 0.85);
          }
        } else if (fecha && f.inicio === null && !restab) {
          f.inicio = isoFecha(fecha); f.fecha_derivada = derivada ? 1 : 0;
          evid(eid, "fecha", "inicio", f.inicio, fr, "regla:fecha", origen, derivada ? 0.6 : 0.75);
        }
        if (fecha && restab && f.fin === null) {
          f.fin = isoFecha(fecha);
          evid(eid, "fecha", "fin", f.fin, fr, "regla:fecha_restablecimiento", origen, 0.6);
        }
      }
    }
    if (pub && f.duracion_horas === null) {
      const frInc = new Set(Object.values(inc));
      for (const fr of frs) {
        if (!frInc.has(fr) && !/se presento|se tuvo|se registro|ocurrio|se suscito|colaps|falla|fuga/.test(fr.norm)) continue;
        if (RESTABLECIDO.test(fr.norm) || /conclu|termin/.test(fr.norm)) continue;
        const m = primeraFecha(fr.texto);
        if (!m) continue;
        const [fe, der] = resolverFecha(m, pub);
        if (fe && fe <= pub && (f.inicio === null || isoFecha(fe) < f.inicio.slice(0, 10))) {
          f.inicio = isoFecha(fe); f.fecha_derivada = der ? 1 : 0;
          evid(eid, "fecha", "inicio", f.inicio, fr, "regla:fecha_incidencia", "fecha explícita en la frase que describe la incidencia" + (der ? "; año derivado" : ""), der ? 0.6 : 0.7);
          break;
        }
      }
    }
    if (f.inicio && f.fin && f.duracion_horas === null && f.inicio.length === 10 && f.fin.length === 10 && f.fin >= f.inicio) {
      // Solo fechas (sin hora): la duración se reporta en días completos como cota, no se inventan horas
      evid(eid, "fecha", "intervalo_dias", `${(Date.parse(f.fin) - Date.parse(f.inicio)) / 86400000}`, null, "regla:intervalo_fechas", "inicio y fin sin hora: duracion_horas queda NULL", 0.5);
    }
    if (f.duracion_horas === null) for (const fr of frs) {
      const m = DURACION.exec(fr.texto);
      if (m) { f.duracion_horas = +m[1]; evid(eid, "fecha", "duracion_horas", m[1], fr, "regla:duracion_declarada", "duración expresada en el texto (puede ser estimada), no calculada", 0.7); break; }
    }
    let pob = null, unidad = null;
    for (const fr of frs) {
      const m = POBLACION.exec(fr.texto);
      if (m && /afect|sin (el )?(servicio|agua)|se vera|quedara|impact|suspension|baja presion|presenta/.test(fr.norm)) {
        pob = Math.round(numMx(m[1]) || 0) || null; unidad = m[2].toLowerCase();
        evid(eid, "poblacion", "poblacion_afectada", `${pob} ${unidad}`, fr, "regla:poblacion_explicita",
          "cifra expresada junto a verbo de afectación", 0.75, fr.ini + m.index, fr.ini + m.index + m[0].length);
        break;
      }
    }
    if (est) evid(eid, "incidencia", "estado", est, frEst, "regla:estado", "primera regla de estado que coincide", 0.6);
    out.incidencias.push({ evento_id: eid, tipo: Object.keys(inc).sort().join("|"), causa, ...f, estado: est,
      poblacion_afectada: pob, unidad_poblacion: unidad, descripcion: (frs[0]?.texto || "").slice(0, 500),
      boletines: bid, fecha_publicacion: b.fecha_publicacion, revision: "pendiente" });
    rel(bid, "documenta", eid, evid(eid, "incidencia", "documenta", bid, frs[0] || null, "regla:documento", "", 1.0));
  }

  let aid = null;
  const nuevaAccion = (tipo, estado) => {
    aid = `AC-${bid}-1`;
    out.acciones.push({ accion_id: aid, evento_id: null, tipo, estado, fecha_anuncio: b.fecha_publicacion?.slice(0, 10) || null,
      fecha_ejecucion: null, infra_id: null, boletin_id: bid });
    return out.acciones[out.acciones.length - 1];
  };
  if (Object.keys(acc).length) {
    const a = nuevaAccion(Object.keys(acc).sort().join("|"), ["anunciado", "en_ejecucion", "concluido"].includes(est) ? est : null);
    for (const [cat, fr] of Object.entries(acc)) evid(aid, "accion", "tipo", cat, fr, `regla:${cat}`, "coincidencia de vocabulario", 0.7);
    if (pub) for (const fr of frs) {
      if (!/conclu|termin|realizo|ejecut/.test(fr.norm)) continue;
      const m = primeraFecha(fr.texto);
      if (m) {
        const [fe, der] = resolverFecha(m, pub);
        if (fe) { a.fecha_ejecucion = isoFecha(fe); evid(aid, "fecha", "fecha_ejecucion", a.fecha_ejecucion, fr, "regla:fecha_ejecucion", der ? "año derivado" : "fecha explícita", 0.6); break; }
      }
    }
    if (eid && (acc.mantenimiento || acc.ampliacion_infraestructura)) {
      const fr = acc.mantenimiento || acc.ampliacion_infraestructura;
      rel(aid, "atiende", eid, evid(aid, "accion", "atiende", eid, fr, "regla:coocurrencia_boletin", "acción e incidencia en el mismo boletín; requiere revisión", 0.5));
      a.evento_id = eid;
    }
  }

  // Infraestructura
  const vistos = new Set();
  for (const fr of frs) {
    TIPO_INFRA_RX.lastIndex = 0;
    let m;
    while ((m = TIPO_INFRA_RX.exec(fr.texto))) {
      const nombreProp = nombreInfra(fr.texto.slice(m.index + m[0].length));
      if (!nombreProp) continue;
      const tnorm = normalizar(m[1]);
      const tipo = (TIPO_INFRA.find(([k]) => tnorm.startsWith(k)) || [0, "otro"])[1];
      const nombre = `${m[1]} ${nombreProp}`.replace(/\s+/g, " ").trim();
      const iid = "IF-" + hashCorto(`${tipo}|${normalizar(nombreProp)}`, 8);
      if (vistos.has(iid)) continue;
      vistos.add(iid);
      const estI = (ESTADO_REGLAS.find(([, rx]) => rx.test(fr.norm)) || [null])[0];
      const ini = fr.ini + m.index;
      const e = evid(iid, "infraestructura", "nombre", nombre, fr, "regla:infraestructura", "tipo + nombre propio", 0.65, ini, ini + m[0].length + nombreProp.length);
      out.infraestructura.push({ infra_id: iid, tipo, nombre, estado: estI, ubicacion: null, precision: "no_localizado", fuente: bid });
      if (aid) {
        rel(aid, "interviene", iid, e);
        const a = out.acciones[out.acciones.length - 1];
        if (!a.infra_id) a.infra_id = iid;
      }
    }
  }

  // Inversiones (no se reparten entre colonias)
  let nInv = 0;
  for (const fr of frs) {
    MONTO.lastIndex = 0;
    let m;
    while ((m = MONTO.exec(fr.texto))) {
      const n = numMx(m[1] || m[3]);
      const mult = (m[2] || m[4] || "").toLowerCase();
      if (n === null) continue;
      const importe = n * (mult === "millones" || mult === "mdp" ? 1e6 : mult === "mil" ? 1e3 : 1);
      if (importe < 1000 && !mult) continue;
      if (/descuento|recargo|adeudo|tarifa|pago|cuota|multa/.test(fr.norm)) continue;
      const tipoM = /invirtio|se invirtieron|ejerci|se destinaron|costo de|con una inversion de .{0,60}(concluy|termin)/.test(fr.norm) ? "ejercido"
        : (new RegExp(/invertira|se invertiran|destinara|contempla|programad|se autoriz|anuncia|proyecta|/.source + FUTURO.source)).test(fr.norm) ? "anunciado" : null;
      nInv++;
      const inid = `IN-${bid}-${nInv}`;
      if (!aid) nuevaAccion("inversion", null);
      const e = evid(inid, "inversion", "importe", importe, fr, "regla:monto", `'${m[0].trim()}' -> ${importe.toFixed(2)} MXN; tipo_monto=${tipoM}`, 0.75, fr.ini + m.index, fr.ini + m.index + m[0].length);
      rel(inid, "financia", aid, e);
      out.inversiones.push({ inversion_id: inid, accion_id: aid, importe, moneda: "MXN", alcance: fr.texto.slice(0, 300), n_colonias: null,
        fecha: b.fecha_publicacion?.slice(0, 10) || null, tipo_monto: tipoM });
    }
  }

  // Menciones de colonias (la asignación a polígono ocurre en geo.js)
  const destino = eid || aid;
  for (const fr of frs) {
    TRIGGER_COLONIA.lastIndex = 0;
    let m;
    while ((m = TRIGGER_COLONIA.exec(fr.texto))) {
      const bloque = cortarLista(m[2]);
      const partes = bloque.split(/,\s*|\s+y\s+|\s+e\s+/);
      let pos = fr.ini + m.index + m[0].length - m[2].length;
      for (let p of partes) {
        p = p.replace(/^[\s"“”]+|[\s"“”]+$/g, "");
        const off = p ? texto.indexOf(p, pos) : -1;
        if (!p || p.split(" ").length > 6 || !/^[A-ZÁÉÍÓÚÑ0-9]/.test(p) || off < 0) continue;
        pos = off + p.length;
        const ctx = normalizar(texto.slice(Math.max(0, off - 120), off + p.length + 120));
        let rol, conf;
        if (CTX_NO_AFECTA.test(ctx) && !CTX_AFECTA.test(ctx)) [rol, conf] = ["referencia_no_afectacion", 0.6];
        else if (eid && CTX_AFECTA.test(ctx)) [rol, conf] = ["afectada", 0.75];
        else if (CTX_OBRA.test(ctx)) [rol, conf] = ["beneficiada_obra", 0.65];
        else if (eid) [rol, conf] = ["afectada", 0.5];
        else [rol, conf] = ["referencia_no_afectacion", 0.4];
        const ent = destino || bid;
        const e = evid(ent, "colonia_mencion", "mencion", p, fr, "regla:mencion_colonia", `lista tras '${m[1]}'; rol por contexto ±120 car.`, conf, off, off + p.length);
        out.evento_colonia.push({ evento_id: ent, colonia_id: null, mencion: p, tipo_afectacion: rol, confianza: conf,
          metodo_geocodificacion: "no_localizada", nivel_geo: "no_localizado", evidencia_id: e, boletin_id: bid,
          sugerencia_colonia_id: null, similitud: null });
      }
    }
  }
  for (const fr of frs) {
    const m = LISTA_PREVIA.exec(fr.texto);
    if (!m) continue;
    const antes = fr.texto.slice(0, m.index);
    const partes = antes.split(/,\s*|\s+y\s+|\s+e\s+/);
    const nombres = [];
    for (let k = partes.length - 1; k >= 0; k--) {  // desde el final, mientras sean nombres propios
      const p = partes[k].replace(/^[\s"“”]+|[\s"“”]+$/g, "");
      if (!p || p.split(" ").length > 6 || !/^[A-ZÁÉÍÓÚÑ0-9]/.test(p)) break;
      nombres.unshift(p);
    }
    let pos = fr.ini + (antes.length - antes.trimStart().length);
    for (const p of nombres) {
      const off = texto.indexOf(p, pos);
      if (off < 0 || off > fr.fin) continue;
      pos = off + p.length;
      const ctx = fr.norm;
      const rol = eid && CTX_AFECTA.test(ctx) ? "afectada" : CTX_OBRA.test(ctx) ? "beneficiada_obra" : eid ? "afectada" : "referencia_no_afectacion";
      const conf = rol === "afectada" && CTX_AFECTA.test(ctx) ? 0.75 : 0.5;
      const ent = destino || bid;
      const e = evid(ent, "colonia_mencion", "mencion", p, fr, "regla:mencion_colonia_lista_previa", "lista antes de 'colonias'; rol por contexto de la frase", conf, off, off + p.length);
      out.evento_colonia.push({ evento_id: ent, colonia_id: null, mencion: p, tipo_afectacion: rol, confianza: conf,
        metodo_geocodificacion: "no_localizada", nivel_geo: "no_localizado", evidencia_id: e, boletin_id: bid, sugerencia_colonia_id: null, similitud: null });
    }
  }
  const vistosEC = new Set();
  out.evento_colonia = out.evento_colonia.filter(c => { const k = `${c.evento_id}|${normalizar(c.mencion)}|${c.tipo_afectacion}`; if (vistosEC.has(k)) return false; vistosEC.add(k); return true; });
  const afectadas = new Set(out.evento_colonia.filter(c => c.tipo_afectacion === "afectada").map(c => c.mencion));
  if (eid && afectadas.size > 1 && Object.keys(inc).length > 1) out.revision.push({ boletin_id: bid, motivo: "posibles varios eventos en un boletín (varias colonias y tipos)" });
  if (!Object.keys(inc).length && !Object.keys(acc).length) out.revision.push({ boletin_id: bid, motivo: "sin clasificación por reglas" });
  return out;
}
