// Preparación de la capa de colonias en el navegador (el Worker no parsea GeoJSON grandes).
// Asigna colonia_id estable: COL-<campo id oficial> o COL-<hash de clave normalizada>, con sufijo -2, -3 para homónimos.
import { claveColonia, hashCorto } from "./texto.js";

function primerVertice(g) {
  let c = g?.coordinates;
  while (Array.isArray(c) && Array.isArray(c[0])) c = c[0];
  return Array.isArray(c) ? c : [0, 0];
}

export function validarCRS(fc) {
  const malos = [];
  for (const f of fc.features.slice(0, 200)) {
    const [x, y] = primerVertice(f.geometry);
    if (!(x >= -180 && x <= 180 && y >= -90 && y <= 90)) { malos.push([x, y]); break; }
  }
  if (malos.length) return "Las coordenadas no están en grados (WGS 84, EPSG:4326). Reproyecta la capa en QGIS antes de cargarla.";
  const [x, y] = primerVertice(fc.features[0]?.geometry);
  if (!(x > -116 && x < -108 && y > 26 && y < 33)) return "Advertencia: la capa no parece estar en Sonora. Revisa la proyección.";
  return null;
}

export function prepararColonias(fc, o) {
  if (fc?.type !== "FeatureCollection" || !Array.isArray(fc.features)) throw new Error("El archivo no es un FeatureCollection GeoJSON");
  const feats = fc.features.filter(f => f.geometry && /Polygon/.test(f.geometry.type) && f.properties?.[o.campoNombre]);
  const omitidas = fc.features.length - feats.length;
  const filasTmp = feats.map(f => {
    const nombre = String(f.properties[o.campoNombre]).trim();
    const [x, y] = primerVertice(f.geometry);
    return { f, nombre, clave: claveColonia(nombre), x: Math.round(x * 1e5), y: Math.round(y * 1e5) };
  }).sort((a, b) => (a.clave < b.clave ? -1 : a.clave > b.clave ? 1 : a.x - b.x || a.y - b.y));
  const cuenta = {};
  const val = (f, k) => (k && f.properties[k] !== "" && f.properties[k] != null && !isNaN(+f.properties[k]) ? +f.properties[k] : null);
  const filas = [], salida = [];
  for (const t of filasTmp) {
    let id;
    if (o.campoId && t.f.properties[o.campoId] != null) id = "COL-" + String(t.f.properties[o.campoId]);
    else {
      const base = "COL-" + hashCorto(t.clave, 8);
      cuenta[base] = (cuenta[base] || 0) + 1;
      id = cuenta[base] === 1 ? base : `${base}-${cuenta[base]}`;
    }
    filas.push({ colonia_id: id, nombre_oficial: t.nombre, fuente: o.fuente || null, version_cartografica: o.version || null,
      poblacion: val(t.f, o.campoPob), vuln_socio: val(t.f, o.campoVuln), deficit_infra: val(t.f, o.campoDef) });
    salida.push({ type: "Feature", geometry: t.f.geometry, properties: { colonia_id: id, nombre: t.nombre } });
  }
  return { geojson: { type: "FeatureCollection", features: salida }, filas, omitidas };
}
