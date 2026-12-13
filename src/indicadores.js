// Indicadores por colonia e IVHT preliminar, calculados al vuelo desde D1.
// Miden eventos COMUNICADOS. 0 = sin eventos comunicados en el periodo; null = sin información para calcular.

export const PESOS_IVHT = { frecuencia: 0.30, duracion: 0.25, vulnerabilidad_socioeconomica: 0.20, recurrencia: 0.15, deficit_infraestructura: 0.10 };
const EST_ORDEN = "CASE i.estado WHEN 'restablecimiento_comunicado' THEN 4 WHEN 'concluido' THEN 3 WHEN 'en_ejecucion' THEN 2 WHEN 'anunciado' THEN 1 ELSE 0 END";

// Eventos canónicos (tras deduplicar) con fecha del primer boletín, mayor duración y mayor avance de estado del grupo
export const CTE_EVENTOS = `
  g AS (SELECT COALESCE(i.fusionado_en, i.evento_id) canon, i.evento_id, i.fecha_publicacion, i.duracion_horas, ${EST_ORDEN} est, i.tipo FROM incidencias i),
  ge AS (SELECT canon, MIN(fecha_publicacion) fecha, MAX(duracion_horas) dur, MAX(est) est, GROUP_CONCAT(tipo, '|') tipos FROM g GROUP BY canon)`;

function filtros(q) {
  const w = [], p = [];
  if (q.anio) { w.push("substr(ge.fecha,1,4) = ?"); p.push(String(q.anio)); }
  if (q.tipo) { w.push("('|' || ge.tipos || '|') LIKE ?"); p.push(`%|${q.tipo}|%`); }
  return { where: w.length ? "WHERE " + w.join(" AND ") : "", params: p };
}

export async function mesesObservados(db, anio) {
  const r = await db.prepare(`SELECT COUNT(DISTINCT substr(fecha_publicacion,1,7)) n, MIN(fecha_publicacion) desde, MAX(fecha_publicacion) hasta
    FROM boletines WHERE duplicado_de IS NULL AND texto IS NOT NULL AND fecha_publicacion IS NOT NULL ${anio ? "AND substr(fecha_publicacion,1,4)=?" : ""}`)
    .bind(...(anio ? [String(anio)] : [])).first();
  return r;
}

const minmax = vals => {
  const v = vals.filter(x => x != null);
  if (!v.length) return vals.map(() => null);
  const lo = Math.min(...v), hi = Math.max(...v);
  return vals.map(x => (x == null ? null : hi === lo ? 0 : (x - lo) / (hi - lo)));
};

export async function indicadoresColonia(db, q = {}, pesos = PESOS_IVHT) {
  const f = filtros(q);
  const obs = await mesesObservados(db, q.anio);
  const ag = (await db.prepare(`WITH ${CTE_EVENTOS},
    ec2 AS (SELECT DISTINCT g.canon, ec.colonia_id FROM evento_colonia ec JOIN g ON g.evento_id = ec.evento_id
            WHERE ec.colonia_id IS NOT NULL AND ec.tipo_afectacion = 'afectada' AND ec.revision <> 'rechazado')
    SELECT ec2.colonia_id, COUNT(*) frecuencia, COUNT(DISTINCT substr(ge.fecha,1,7)) meses_con_eventos,
      SUM(COALESCE(ge.dur,0)) horas_documentadas, COUNT(ge.dur) eventos_con_duracion, SUM(ge.est >= 3) eventos_con_respuesta
    FROM ec2 JOIN ge ON ge.canon = ec2.canon ${f.where} GROUP BY ec2.colonia_id`).bind(...f.params).all()).results;
  const porId = new Map(ag.map(r => [r.colonia_id, r]));
  const cols = (await db.prepare("SELECT colonia_id, nombre_oficial, poblacion, vuln_socio, deficit_infra FROM colonias").all()).results;
  const meses = Math.max(1, obs?.n || 0);
  const filas = cols.map(c => {
    const a = porId.get(c.colonia_id) || { frecuencia: 0, meses_con_eventos: 0, horas_documentadas: 0, eventos_con_duracion: 0, eventos_con_respuesta: 0 };
    return {
      colonia_id: c.colonia_id, nombre: c.nombre_oficial, poblacion: c.poblacion,
      frecuencia: a.frecuencia, recurrencia: a.meses_con_eventos / meses, horas_documentadas: a.horas_documentadas,
      cobertura_duracion: a.frecuencia ? a.eventos_con_duracion / a.frecuencia : null,
      respuesta_documentada_pct: a.frecuencia ? 100 * a.eventos_con_respuesta / a.frecuencia : null,
      tasa_x1000: c.poblacion > 0 ? 1000 * a.frecuencia / c.poblacion : null,
      vuln_socio: c.vuln_socio, deficit_infra: c.deficit_infra,
    };
  });
  // IVHT: se calcula solo con las cinco dimensiones presentes; no se imputa
  const dims = {
    frecuencia: minmax(filas.map(r => r.frecuencia)), duracion: minmax(filas.map(r => r.horas_documentadas)),
    vulnerabilidad_socioeconomica: minmax(filas.map(r => r.vuln_socio)), recurrencia: minmax(filas.map(r => r.recurrencia)),
    deficit_infraestructura: minmax(filas.map(r => r.deficit_infra)),
  };
  filas.forEach((r, i) => {
    const faltan = Object.keys(dims).filter(d => dims[d][i] == null);
    r.ivht = faltan.length ? null : 100 * Object.keys(dims).reduce((s, d) => s + pesos[d] * dims[d][i], 0);
    r.ivht_dims_faltantes = faltan.join("|") || null;
  });
  return { meses_observados: obs?.n || 0, periodo: [obs?.desde?.slice(0, 7) || null, obs?.hasta?.slice(0, 7) || null], filtros: q, pesos, colonias: filas };
}

export async function serieMensual(db, q = {}) {
  const f = filtros({ tipo: q.tipo });
  const ev = (await db.prepare(`WITH ${CTE_EVENTOS} SELECT substr(ge.fecha,1,7) mes, COUNT(*) eventos,
      SUM(ge.est >= 3) con_respuesta FROM ge ${f.where} GROUP BY mes`).bind(...f.params).all()).results;
  const bol = (await db.prepare(`SELECT substr(fecha_publicacion,1,7) mes, COUNT(*) boletines FROM boletines
      WHERE duplicado_de IS NULL AND texto IS NOT NULL AND fecha_publicacion IS NOT NULL GROUP BY mes ORDER BY mes`).all()).results;
  const m = new Map(ev.map(r => [r.mes, r]));
  return bol.map(b => ({ mes: b.mes, boletines: b.boletines, eventos: m.get(b.mes)?.eventos || 0, con_respuesta: m.get(b.mes)?.con_respuesta || 0 }));
}

// Serie mes a mes por colonia para el time lapse del mapa. Cuenta eventos canónicos (tras deduplicar);
// el tipo de cada evento es el del registro canónico. Con filtro de tipo se incluyen los grupos que contengan ese tipo.
export async function lapsoMensual(db, q = {}) {
  const f = filtros({ tipo: q.tipo });
  const cte = `WITH ${CTE_EVENTOS},
    gc AS (SELECT canon, tipo FROM g WHERE evento_id = canon),
    ec2 AS (SELECT DISTINCT g.canon, ec.colonia_id FROM evento_colonia ec JOIN g ON g.evento_id = ec.evento_id
            WHERE ec.colonia_id IS NOT NULL AND ec.tipo_afectacion = 'afectada' AND ec.revision <> 'rechazado')`;
  const filas = (await db.prepare(`${cte}
    SELECT substr(ge.fecha,1,7) mes, ec2.colonia_id, COALESCE(gc.tipo,'sin_tipo') tipo, COUNT(*) n
    FROM ec2 JOIN ge ON ge.canon = ec2.canon LEFT JOIN gc ON gc.canon = ge.canon
    ${f.where ? f.where + " AND" : "WHERE"} ge.fecha IS NOT NULL GROUP BY mes, ec2.colonia_id, tipo`).bind(...f.params).all()).results;
  const eventos = (await db.prepare(`${cte}
    SELECT substr(ge.fecha,1,7) mes, COUNT(*) eventos, SUM(ge.canon IN (SELECT canon FROM ec2)) localizados
    FROM ge ${f.where ? f.where + " AND" : "WHERE"} ge.fecha IS NOT NULL GROUP BY mes`).bind(...f.params).all()).results;
  const bol = (await db.prepare(`SELECT substr(fecha_publicacion,1,7) mes, COUNT(*) boletines FROM boletines
    WHERE duplicado_de IS NULL AND texto IS NOT NULL AND fecha_publicacion IS NOT NULL GROUP BY mes`).all()).results;
  return { tipo: q.tipo || null, boletines_mes: bol, eventos_mes: eventos, filas: filas.map(r => [r.mes, r.colonia_id, r.tipo, r.n]) };
}
