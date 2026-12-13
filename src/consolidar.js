// Deduplicación de eventos entre boletines (no destructiva: marca incidencias.fusionado_en).
// Fusión automática si: publicación a <= VENTANA días, >= 1 tipo en común, >= 1 colonia asignada en común
// Y similitud de Jaccard entre textos >= UMBRAL. Si solo se cumple una de las dos últimas: a revisión.
import { jaccard } from "./texto.js";

export async function deduplicar(env, eventos) {
  const db = env.DB;
  const ventana = +(env.DEDUP_VENTANA_DIAS || 3), umbral = +(env.DEDUP_UMBRAL_JACCARD || 0.3);
  const umbralSoloTexto = +(env.DEDUP_UMBRAL_REVISION || 0.5);  // sin colonia común, el texto debe parecerse mucho
  const res = { evaluados: 0, fusionados: 0, pendientes: 0 };
  for (const id of eventos) {
    const e = await db.prepare(`SELECT i.evento_id, i.tipo, i.fecha_publicacion, i.fusionado_en, b.texto FROM incidencias i
      JOIN boletines b ON b.boletin_id = substr(i.evento_id, 4, length(i.evento_id) - 5) WHERE i.evento_id = ?`).bind(id).first();
    if (!e || !e.fecha_publicacion) continue;
    const cand = (await db.prepare(`SELECT i.evento_id, i.tipo, i.fecha_publicacion, COALESCE(i.fusionado_en, i.evento_id) canon, b.texto
      FROM incidencias i JOIN boletines b ON b.boletin_id = substr(i.evento_id, 4, length(i.evento_id) - 5)
      WHERE i.evento_id <> ? AND abs(julianday(substr(i.fecha_publicacion,1,10)) - julianday(substr(?,1,10))) <= ?`)
      .bind(id, e.fecha_publicacion, ventana).all()).results;
    const misCol = new Set((await db.prepare("SELECT colonia_id FROM evento_colonia WHERE evento_id=? AND colonia_id IS NOT NULL AND tipo_afectacion IN ('afectada','sin_determinar')").bind(id).all()).results.map(r => r.colonia_id));
    const tipos = new Set(e.tipo.split("|"));
    for (const c of cand) {
      const comunes = c.tipo.split("|").filter(t => tipos.has(t));
      if (!comunes.length) continue;
      res.evaluados++;
      const susCol = (await db.prepare("SELECT colonia_id FROM evento_colonia WHERE evento_id=? AND colonia_id IS NOT NULL AND tipo_afectacion IN ('afectada','sin_determinar')").bind(c.evento_id).all()).results;
      const lugar = susCol.some(r => misCol.has(r.colonia_id));
      const s = jaccard(e.texto || "", c.texto || "");
      const [a, b] = [id, c.evento_id].sort((x, y) => (x < y ? -1 : 1));
      if (lugar && s >= umbral) {
        // El evento más antiguo (por fecha, luego ID) es el canónico del grupo
        const primero = (e.fecha_publicacion < c.fecha_publicacion || (e.fecha_publicacion === c.fecha_publicacion && id < c.evento_id)) ? id : c.canon;
        const otro = primero === id ? c.evento_id : id;
        await db.batch([
          db.prepare("UPDATE incidencias SET fusionado_en=? WHERE evento_id=? OR fusionado_en=?").bind(primero, otro, otro),
          db.prepare("UPDATE incidencias SET fusionado_en=NULL WHERE evento_id=?").bind(primero),
          db.prepare("DELETE FROM dedup_pendientes WHERE evento_a=? AND evento_b=?").bind(a, b),
          db.prepare("INSERT INTO relaciones (entidad_origen,predicado,entidad_destino,evidencia_id,boletin_id) VALUES (?,?,?,NULL,NULL)").bind(otro, "mismo_evento", primero),
        ]);
        res.fusionados++;
      } else if (lugar || s >= umbralSoloTexto) {
        await db.prepare("INSERT OR REPLACE INTO dedup_pendientes VALUES (?,?,?,?,?,?)").bind(a, b, comunes.join("|"), lugar ? 1 : 0, Math.round(s * 1000) / 1000, "cumple solo un criterio de fusión").run();
        res.pendientes++;
      }
    }
  }
  return res;
}
