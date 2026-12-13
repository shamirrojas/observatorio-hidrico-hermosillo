import { vecinosQueen, moranLISA } from "./espacial.js";

const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const fmt = (v, d = 0) => (v == null ? "sin información" : Number(v).toLocaleString("es-MX", { maximumFractionDigits: d, minimumFractionDigits: d }));
const get = async u => { const r = await fetch(u); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.status); return r.json(); };
const TIPOS = { corte_programado: "Corte programado", corte_imprevisto: "Corte imprevisto", baja_presion: "Baja presión", fuga: "Fuga",
  falla_electrica: "Falla eléctrica", averia: "Avería", sequia: "Sequía", calidad_agua: "Calidad del agua", drenaje_colectores: "Drenaje y colectores" };
const ESTADOS = { restablecimiento_comunicado: ["Restablecimiento comunicado", "verde"], concluido: ["Concluido", "verde"], en_ejecucion: ["En ejecución", "gris"],
  anunciado: ["Anunciado", "gris"], sin_seguimiento_documentado: ["Sin seguimiento documentado", "rojo"] };
const COLORES = ["#fdf0ea", "#fcbba1", "#fb6a4a", "#de2d26", "#a50f15"];
const LISA = { "alto-alto": "#b2182b", "bajo-bajo": "#2166ac", "alto-bajo": "#ef8a62", "bajo-alto": "#67a9cf", no_significativo: "#e0e0e0" };

// ---------- Pestañas ----------
document.querySelectorAll("#tabs button").forEach(b => b.onclick = () => {
  document.querySelectorAll("#tabs button").forEach(x => x.classList.toggle("activo", x === b));
  document.querySelectorAll(".panel").forEach(p => p.classList.toggle("activo", p.id === "p-" + b.dataset.p));
  if (b.dataset.p === "mapa" && mapa) { mapa.invalidateSize(); dibujarHist(); }
  if (b.dataset.p === "tendencia") tendencia();
  if (b.dataset.p === "eventos" && !$("#e-tabla").children.length) eventos(0);
});

// Primera visita: abrir "Para qué sirve"; enlaces internos entre pestañas
const irA = p => document.querySelector(`#tabs [data-p="${p}"]`)?.click();
document.querySelectorAll("[data-ir]").forEach(a => a.onclick = e => { e.preventDefault(); irA(a.dataset.ir); window.scrollTo(0, 0); });
try { if (!localStorage.getItem("ohh_visto")) { localStorage.setItem("ohh_visto", "1"); setTimeout(() => irA("proposito"), 0); } } catch { /* sin almacenamiento */ }
const cita = document.getElementById("cita-sitio");
if (cita) cita.insertAdjacentText("beforeend", ` ${location.origin}/ (consultado el ${new Date().toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" })}).`);

// ---------- Resumen ----------
let R;
async function resumen() {
  R = await get("/api/resumen");
  const b = R.boletines;
  const k = [[b.extraidos || 0, `boletines procesados de ${b.total}`], [R.eventos_unicos, "eventos únicos detectados"],
    [R.colonias_cargadas, "colonias en el catálogo"], [b.desde ? `${b.desde.slice(0, 7)} a ${b.hasta.slice(0, 7)}` : "–", "periodo cubierto"]];
  $("#kpis").innerHTML = k.map(([v, t]) => `<div class="kpi"><b>${esc(typeof v === "number" ? fmt(v) : v)}</b><span>${esc(t)}</span></div>`).join("");
  const anios = R.por_anio.map(a => a.anio);
  for (const s of ["#m-anio", "#e-anio"]) $(s).insertAdjacentHTML("beforeend", anios.map(a => `<option>${esc(a)}</option>`).join(""));
  document.querySelectorAll(".sel-tipo").forEach(s => s.insertAdjacentHTML("beforeend", Object.entries(TIPOS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")));
  $("#d-cob").innerHTML = R.por_anio.map(a => `<tr><td>${esc(a.anio)}</td><td>${fmt(a.boletines)}</td><td>${fmt(a.extraidos)}</td></tr>`).join("");
  $("#d-act").textContent = R.ultimo_inventario ? `Última revisión del portal: ${new Date(R.ultimo_inventario).toLocaleString("es-MX")}` : "El portal aún no se ha revisado.";
  $("#d-descargas").innerHTML = ["boletines", "incidencias", "evento_colonia", "colonias", "acciones", "inversiones", "infraestructura", "evidencias", "relaciones"]
    .map(t => `<a class="chip" href="/api/descargas/${t}.csv">${t}.csv</a>`).join(" ");
}

// ---------- Pestaña Indicadores: subpestañas ----------
const MAPA_A_SUB = { frecuencia: "frecuencia", tasa_x1000: "tasa", recurrencia: "recurrencia", respuesta_documentada_pct: "respuesta", ivht: "ivht", lisa: "lisa" };
function abrirSub(k) {
  document.querySelectorAll("#subtabs button").forEach(b => b.classList.toggle("activo", b.dataset.sub === k));
  document.querySelectorAll(".subpanel").forEach(p => p.classList.toggle("activo", p.id === "sub-" + k));
}
document.querySelectorAll("#subtabs button").forEach(b => b.onclick = () => abrirSub(b.dataset.sub));
document.querySelectorAll(".ver-mapa").forEach(a => a.onclick = e => {
  e.preventDefault();
  document.querySelector('#tabs [data-p="mapa"]').click();
  $("#m-ind").value = a.dataset.ind; $("#m-ind").dispatchEvent(new Event("change"));
  window.scrollTo(0, 0);
});

// ---------- Explicación de indicadores ----------
const EXPLICA = {
  frecuencia: {
    titulo: "Eventos comunicados",
    que: "Cuántos eventos distintos (cortes, fugas, baja presión, fallas, etc.) afectaron a la colonia según los boletines del periodo elegido.",
    calculo: "Se cuentan eventos únicos: si el aviso de un corte y el de su restablecimiento hablan del mismo evento, cuentan como uno.",
    lectura: "Más intenso = más eventos comunicados. 0 = no hubo boletines sobre esa colonia; no significa que no hubo problemas.",
    uso: "Identificar las colonias que aparecen con más frecuencia en los avisos y elegir dónde profundizar.",
    cuidado: "Favorece a las colonias grandes, que tienen más calles y redes que pueden fallar. Para comparar colonias de distinto tamaño usa la tasa por 1,000 habitantes.",
  },
  tasa_x1000: {
    titulo: "Eventos por 1,000 habitantes",
    que: "Los eventos comunicados ajustados por el tamaño de la población de la colonia.",
    calculo: "<span class='formula'>eventos ÷ población × 1,000</span>. La población es la del Censo 2020, estimada por colonia a partir de las manzanas.",
    lectura: "Permite comparar colonias grandes y pequeñas en igualdad de condiciones: un valor de 2 significa 2 eventos por cada 1,000 residentes.",
    uso: "Comparar la exposición relativa entre colonias y detectar zonas pequeñas muy afectadas que el conteo simple oculta.",
    cuidado: "En colonias con menos de 50 habitantes un solo evento produce tasas muy altas. Las colonias sin población residente (parques industriales) aparecen sin información.",
  },
  recurrencia: {
    titulo: "Recurrencia",
    que: "Qué tan seguido se repiten los problemas: la proporción de meses en que hubo al menos un evento en la colonia.",
    calculo: "<span class='formula'>meses con eventos ÷ meses con boletines publicados</span>. Va de 0 a 1.",
    lectura: "0.10 significa que hubo eventos en uno de cada diez meses observados. Un valor alto indica un problema persistente, no un incidente aislado.",
    uso: "Distinguir colonias con un evento grande y puntual de colonias con fallas crónicas, que suelen apuntar a problemas de infraestructura o de presión en la red.",
    cuidado: "Depende de cuántos meses tienen boletines. En años con poca comunicación (2022 a 2024) la recurrencia puede subestimarse.",
  },
  respuesta_documentada_pct: {
    titulo: "Respuesta documentada",
    que: "El porcentaje de eventos de la colonia para los que el organismo publicó después un boletín de restablecimiento o conclusión.",
    calculo: "<span class='formula'>eventos con restablecimiento o conclusión comunicados ÷ eventos × 100</span>.",
    lectura: "100 % = todos los eventos tuvieron un cierre comunicado. Un valor bajo indica eventos anunciados sin seguimiento público.",
    uso: "Evaluar la transparencia y el seguimiento de la comunicación institucional por zona de la ciudad.",
    cuidado: "Mide la comunicación, no la solución: un evento puede haberse resuelto sin que se publicara. Las colonias sin eventos aparecen sin información porque no hay nada que medir.",
  },
  ivht: {
    titulo: "Índice preliminar de Vulnerabilidad Hídrica Territorial (IVHT)",
    que: "Un índice de 0 a 100 que combina la exposición a eventos con las condiciones sociales de la colonia.",
    calculo: "Cada dimensión se reescala de 0 a 1 entre las colonias y se suma con su peso: frecuencia de eventos (30 %), horas de afectación documentadas (25 %) y recurrencia (15 %), tomadas de los boletines; vulnerabilidad socioeconómica (20 %: población sin afiliación a servicios de salud y rezago escolar) y déficit de infraestructura (10 %: viviendas sin agua entubada dentro), tomadas del Censo 2020. El resultado se multiplica por 100.",
    origen: "Los pesos provienen de la especificación del proyecto (Observatorio de Gestión Hídrica de Hermosillo, Especificación v1.0, 2026), donde se presentan como una propuesta inicial no validada. No se derivan de la literatura ni de un ejercicio con especialistas. Su validación (Delphi o AHP), la comparación con pesos iguales y el análisis de sensibilidad están pendientes.",
    lectura: "Más alto = la colonia combina más eventos comunicados con mayor vulnerabilidad social. Es una medida relativa: compara colonias de Hermosillo entre sí.",
    uso: "Priorizar zonas para atención, inversión o investigación de campo, donde coinciden la exposición y la sensibilidad de la población.",
    cuidado: "Cambiar los pesos cambia el orden de las colonias. Frecuencia y recurrencia miden cosas parecidas y juntas pesan 45 %, por lo que la exposición domina el índice. El déficit de infraestructura casi no varía en Hermosillo. Solo se calcula si la colonia tiene las cinco dimensiones. Úsalo para explorar, no como diagnóstico definitivo.",
  },
  lisa: {
    titulo: "Conglomerados LISA",
    que: "Zonas donde colonias vecinas comparten valores altos o bajos del indicador, más de lo que cabría esperar por azar.",
    calculo: "Indicadores locales de asociación espacial (Anselin, 1995) con vecindad tipo reina, 999 permutaciones y corrección por comparaciones múltiples (FDR 5 %). Se calcula en tu navegador al elegir este indicador, sobre la variable de «Conglomerados de» y el año en pantalla.",
    lectura: "<b>Alto-alto</b>: colonia con muchos eventos rodeada de colonias con muchos eventos (foco). <b>Bajo-bajo</b>: zona con pocos eventos. <b>Alto-bajo</b> y <b>bajo-alto</b>: colonias atípicas respecto a sus vecinas. Gris: sin patrón significativo.",
    uso: "Ver si los problemas se agrupan en zonas de la ciudad (lo que sugiere causas comunes, como un pozo, un tanque o un sector de la red) o están dispersos.",
    cuidado: "Muestra agrupamientos, no causas. Con pocos eventos (al inicio de la carga, o al filtrar un solo año o tipo) lo normal es que no haya conglomerados significativos.",
  },
};
function explicarIndicador() {
  const e = EXPLICA[$("#m-ind").value];
  if (!e) return;
  $("#m-explica").innerHTML = `<h4>${e.titulo}</h4><dl>
    <dt>Qué mide</dt><dd>${e.que}</dd>
    <dt>Cómo se calcula</dt><dd>${e.calculo}</dd>
    <dt>Cómo leerlo</dt><dd>${e.lectura}</dd>
    ${e.origen ? `<dt>Origen de los pesos</dt><dd>${e.origen}</dd>` : ""}
    <dt>Para qué sirve</dt><dd>${e.uso}</dd>
    <dt>Precauciones</dt><dd>${e.cuidado}</dd></dl>
    <p><a href="#" id="ver-explicacion">Explicación completa con ejemplos →</a></p>`;
  $("#ver-explicacion").onclick = ev => { ev.preventDefault(); document.querySelector('#tabs [data-p="indicadores"]').click(); abrirSub(MAPA_A_SUB[$("#m-ind").value]); window.scrollTo(0, 0); };
}
explicarIndicador();

// ---------- Mapa ----------
let mapa, capa, geo, ind, vecinos, lisa = null, leyenda;
async function iniciarMapa() {
  mapa = L.map("mapa", { preferCanvas: true }).setView([29.08, -110.96], 12);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "© OpenStreetMap" }).addTo(mapa);
  leyenda = L.control({ position: "bottomright" });
  leyenda.onAdd = () => L.DomUtil.create("div", "leyenda");
  leyenda.addTo(mapa);
  try { geo = await get("/api/colonias.geojson"); }
  catch { $("#m-nota").textContent = "Aún no se ha cargado la capa de colonias. El mapa se activará cuando el administrador la suba."; return; }
  vecinos = vecinosQueen(geo.features);
  await cargarAnual();
  await actualizarMapa();
}

function clases(vals) {
  const pos = vals.filter(v => v != null && v > 0).sort((a, b) => a - b);
  const hayCero = vals.some(v => v === 0);
  if (!pos.length) return { cortes: [], hayCero };
  const q = [0.25, 0.5, 0.75, 1].map(p => pos[Math.min(pos.length - 1, Math.floor(p * (pos.length - 1)))]);
  return { cortes: [...new Set(q)], hayCero, min: pos[0] };
}

async function actualizarMapa() {
  if (!geo) return;
  const campo = $("#m-ind").value;
  const anioSel = $("#m-anio").value, tipoSel = $("#m-tipo").value;
  ind = (A && A.tipo === tipoSel && anioSel && A.datos.get(anioSel)) || await get(`/api/indicadores?anio=${anioSel}&tipo=${tipoSel}`);
  const porId = new Map(ind.colonias.map(c => [c.colonia_id, c]));
  $("#m-lisa-lbl").hidden = campo !== "lisa";
  if (campo === "lisa") asegurarLisa(porId, anioSel, tipoSel);
  const valor = f => { const c = porId.get(f.properties.colonia_id); return c ? c[CAMPO_REAL(campo)] : null; };
  const vals = geo.features.map(valor);
  const comun = escalaComun();
  const cl = clases(comun ? [...A.datos.values()].flatMap(d => d.colonias.map(c => c[CAMPO_REAL(campo)])) : vals);
  const color = v => {
    if (v == null) return null;
    if (v === 0) return COLORES[0];
    const i = cl.cortes.findIndex(c => v <= c);
    return COLORES[1 + Math.min(3, i < 0 ? 3 : Math.round(i * 3 / Math.max(1, cl.cortes.length - 1)))];
  };
  if (capa) capa.remove();
  capa = L.geoJSON(geo, {
    style: f => {
      const i = geo.features.indexOf(f);
      if (campo === "lisa") {
        const c = lisa?.cluster?.[i];
        return c ? { fillColor: LISA[c], fillOpacity: .75, color: "#fff", weight: .6 } : { fillColor: "#fff", fillOpacity: .3, color: "#999", weight: .5, dashArray: "3" };
      }
      const col = color(vals[i]);
      return col ? { fillColor: col, fillOpacity: .78, color: "#fff", weight: .6 } : { fillColor: "#fff", fillOpacity: .35, color: "#999", weight: .5, dashArray: "3" };
    },
    onEachFeature: (f, l) => {
      l.bindTooltip(() => etiquetaCorta(f.properties, porId.get(f.properties.colonia_id), campo), { sticky: true, direction: "top", opacity: .95 });
      l.on("click", e => {
        const c = porId.get(f.properties.colonia_id);
        L.popup({ maxWidth: 300, autoPanPadding: [20, 20] }).setLatLng(e.latlng).setContent(etiquetaPopup(f.properties, c, campo)).openOn(mapa);
        detalle(f.properties, c);
      });
    },
  }).addTo(mapa);
  if (capa.getBounds().isValid() && !actualizarMapa.encuadrado) { mapa.fitBounds(capa.getBounds()); actualizarMapa.encuadrado = true; }
  const d = campo === "frecuencia" ? 0 : campo === "respuesta_documentada_pct" || campo === "ivht" ? 1 : 2;
  let html = `<b>${esc($("#m-ind").selectedOptions[0].text)}</b><br>`;
  if (campo === "lisa") {
    if (lisa?.error) html += `<span class="mini">${esc(lisa.error)}</span><br>`;
    else if (lisa) {
      const cuenta = lisa.cluster.reduce((a, c) => (c ? ((a[c] = (a[c] || 0) + 1), a) : a), {});
      html += `<span class="mini">de ${esc($("#m-lisa-var").selectedOptions[0].text)} · I de Moran ${lisa.I.toFixed(2)} (p ${lisa.pGlobal < 0.001 ? "< 0.001" : "= " + lisa.pGlobal.toFixed(3)})</span><br>`;
      html += Object.entries(LISA).map(([k, c]) => `<i style="background:${c}"></i>${k.replace("_", " ")} (${cuenta[k] || 0})`).join("<br>") + "<br>";
    }
  }
  else {
    if (cl.hayCero) html += `<i style="background:${COLORES[0]}"></i>0 (sin eventos comunicados)<br>`;
    let ant = cl.min;
    cl.cortes.forEach((c, k) => { html += `<i style="background:${color(c)}"></i>${k ? "> " : ""}${fmt(ant, d)}${c !== ant ? " – " + fmt(c, d) : ""}<br>`; ant = c; });
  }
  html += `<i class="rayado"></i>sin información`;
  if (anioSel) html = html.replace("</b><br>", ` · ${esc(anioSel)}</b><br>`);
  if (comun) html += `<br><span class="mini">Escala común ${esc(A.anios[0])}–${esc(A.anios[A.anios.length - 1])}</span>`;
  leyenda.getContainer().innerHTML = html;
  sincronizarBarra();
  $("#m-nota").textContent = `Periodo: ${ind.periodo.filter(Boolean).join(" a ") || "–"} · ${ind.meses_observados} meses con boletines · ${ind.colonias.filter(c => c.frecuencia > 0).length} colonias con eventos comunicados.`;
}

// Etiquetas sobre el mapa: nombre al pasar el cursor; resumen al hacer clic
function valorCampo(c, campo, i) {
  if (campo === "lisa") return lisa && !lisa.error ? (lisa.cluster[i] || "sin valor o sin vecinos").replace("_", " ") : "sin calcular";
  const v = c?.[campo];
  if (v == null) return "sin información";
  return campo === "frecuencia" ? fmt(v) : campo === "respuesta_documentada_pct" ? fmt(v, 1) + " %" : campo === "ivht" ? fmt(v, 1) : fmt(v, 2);
}
function etiquetaCorta(p, c, campo) {
  const i = geo.features.findIndex(f => f.properties.colonia_id === p.colonia_id);
  return `<b>${esc(c?.nombre || p.nombre)}</b><br>${esc($("#m-ind").selectedOptions[0].text)}: ${esc(valorCampo(c, campo, i))}`;
}
function etiquetaPopup(p, c, campo) {
  if (!c) return `<b>${esc(p.nombre)}</b><br><span class="mini">Sin datos.</span>`;
  const i = geo.features.findIndex(f => f.properties.colonia_id === p.colonia_id);
  const anio = $("#m-anio").value || "todos los años", tipo = $("#m-tipo").value ? TIPOS[$("#m-tipo").value] : "todos los tipos";
  return `<div class="pop"><b>${esc(c.nombre)}</b><br><span class="mini">${esc(anio)} · ${esc(tipo)}</span>
    <table><tbody>
      <tr><td>${esc($("#m-ind").selectedOptions[0].text)}</td><td><b>${esc(valorCampo(c, campo, i))}</b></td></tr>
      <tr><td>Eventos comunicados</td><td>${fmt(c.frecuencia)}</td></tr>
      <tr><td>Horas documentadas</td><td>${fmt(c.horas_documentadas, 1)}</td></tr>
      <tr><td>Recurrencia</td><td>${fmt(c.recurrencia, 3)}</td></tr>
      <tr><td>Vulnerabilidad socioeconómica</td><td>${c.vuln_socio == null ? "sin información" : fmt(c.vuln_socio, 2)}</td></tr>
      <tr><td>Sin agua entubada dentro</td><td>${c.deficit_infra == null ? "sin información" : fmt(100 * c.deficit_infra, 1) + " %"}</td></tr>
      ${campo === "ivht" ? "" : `<tr><td>IVHT preliminar</td><td>${c.ivht == null ? "sin información" : fmt(c.ivht, 1)}</td></tr>`}
      <tr><td>Población 2020</td><td>${fmt(c.poblacion)}</td></tr>
    </tbody></table>
    <a href="#m-detalle" class="ir-ficha">Ficha completa →</a></div>`;
}
document.addEventListener("click", e => {
  const a = e.target.closest(".ir-ficha"); if (!a) return;
  e.preventDefault(); $("#m-detalle").scrollIntoView({ behavior: "smooth", block: "start" });
});

async function detalle(p, c) {
  if (!c) { $("#m-detalle").innerHTML = `<b>${esc(p.nombre)}</b><p class="mini">Sin datos.</p>`; return; }
  $("#m-detalle").innerHTML = `<b>${esc(c.nombre)}</b> <span class="mini">${esc(c.colonia_id)}</span>
    <table><tbody>
      <tr><td>Eventos comunicados</td><td>${fmt(c.frecuencia)}</td></tr>
      <tr><td>Por 1,000 hab.</td><td>${fmt(c.tasa_x1000, 2)}</td></tr>
      <tr><td>Recurrencia</td><td>${fmt(c.recurrencia, 3)}</td></tr>
      <tr><td>Horas documentadas</td><td>${fmt(c.horas_documentadas, 1)} <span class="mini">(cobertura ${c.cobertura_duracion == null ? "–" : fmt(100 * c.cobertura_duracion) + " %"})</span></td></tr>
      <tr><td>Respuesta documentada</td><td>${c.respuesta_documentada_pct == null ? "sin eventos" : fmt(c.respuesta_documentada_pct, 1) + " %"}</td></tr>
      <tr><td>Vulnerabilidad socioeconómica</td><td>${c.vuln_socio == null ? "sin información" : fmt(c.vuln_socio, 2) + ' <span class="mini">(0 = menor, 1 = mayor en la ciudad)</span>'}</td></tr>
      <tr><td>Viviendas sin agua entubada dentro</td><td>${c.deficit_infra == null ? "sin información" : fmt(100 * c.deficit_infra, 1) + " %"}</td></tr>
      <tr><td>IVHT preliminar</td><td>${c.ivht == null ? `sin información <span class="mini">(falta: ${esc(c.ivht_dims_faltantes)})</span>` : fmt(c.ivht, 1)}</td></tr>
      <tr><td>Población (capa)</td><td>${fmt(c.poblacion)}</td></tr>
    </tbody></table>
    ${c.frecuencia ? `<p><a href="#" id="ver-ev">Ver sus eventos</a></p>` : ""}`;
  const v = $("#ver-ev");
  if (v) v.onclick = e => { e.preventDefault(); $("#e-col").value = c.colonia_id; document.querySelector('#tabs [data-p="eventos"]').click(); eventos(0); };
}

// LISA: se calcula solo cuando el indicador elegido es "Conglomerados LISA", para el año, tipo y variable en pantalla
function asegurarLisa(porId, anio, tipo) {
  const v = $("#m-lisa-var").value, clave = `${anio}|${tipo}|${v}`;
  if (lisa && lisa.clave === clave) return;
  const vals = geo.features.map(f => porId.get(f.properties.colonia_id)?.[v] ?? null);
  const r = moranLISA(vals, vecinos);
  lisa = r.error ? { error: r.error, clave } : { ...r, clave };
  textoMoran();
}
function textoMoran() {
  if (!lisa) { $("#m-moran-res").textContent = ""; return; }
  if (lisa.error) { $("#m-moran-res").textContent = lisa.error; return; }
  const cuenta = lisa.cluster.reduce((a, c) => (c ? ((a[c] = (a[c] || 0) + 1), a) : a), {});
  $("#m-moran-res").innerHTML = `I de Moran = <b>${lisa.I.toFixed(3)}</b>, p = ${lisa.pGlobal.toFixed(3)} (${lisa.n} colonias; ${lisa.aislados} sin valor o sin vecinos).<br>
    Conglomerados: ${Object.entries(cuenta).map(([k, n]) => `${esc(k)} ${n}`).join(", ")}. Variable: ${esc($("#m-lisa-var").selectedOptions[0].text)}${$("#m-anio").value ? ", " + esc($("#m-anio").value) : ""}. Asociación observacional, no causal.`;
}
$("#m-moran").onclick = () => {
  if (!geo || !ind) return;
  const actual = $("#m-ind").value;
  if (actual !== "lisa" && [...$("#m-lisa-var").options].some(o => o.value === actual)) $("#m-lisa-var").value = actual;
  $("#m-ind").value = "lisa"; lisa = null;
  explicarIndicador(); actualizarMapa();
};
$("#m-lisa-var").onchange = () => actualizarMapa();
["#m-ind", "#m-anio", "#m-tipo"].forEach(s => $(s).onchange = async () => {
  if (s !== "#m-ind") lisa = null;
  pausar();
  explicarIndicador();
  if (s === "#m-tipo") await cargarAnual();
  await actualizarMapa();
});

// ---------- Recorrido por años y radiografía por colonia ----------
// A guarda los indicadores de cada año para el tipo elegido: permite una escala de colores común y descargar la radiografía.
let A = null, lapsoTimer = null;
const CAMPO_REAL = c => (c === "lisa" ? "frecuencia" : c);

async function cargarAnual() {
  if (!geo || !R) return;
  const tipo = $("#m-tipo").value;
  const anios = R.por_anio.map(a => String(a.anio)).filter(a => /^\d{4}$/.test(a)).sort();
  if (!anios.length) return;
  $("#l-mes").textContent = "Cargando años…";
  const [serie, ...datos] = await Promise.all([get(`/api/serie?tipo=${tipo}`), ...anios.map(a => get(`/api/indicadores?anio=${a}&tipo=${tipo}`))]);
  const ev = new Map();
  for (const m of serie) ev.set(m.mes.slice(0, 4), (ev.get(m.mes.slice(0, 4)) || 0) + m.eventos);
  A = { tipo, anios, datos: new Map(anios.map((a, i) => [a, datos[i]])), ev, bol: new Map(R.por_anio.map(a => [String(a.anio), a.extraidos ?? a.boletines])) };
  $("#lapso").hidden = false;
  $("#l-rango").max = anios.length - 1;
  sincronizarBarra();
}

const escalaComun = () => !!(A && $("#l-fija").checked && $("#m-anio").value && A.tipo === $("#m-tipo").value && $("#m-ind").value !== "lisa");

function sincronizarBarra() {
  if (!A) return;
  const anio = $("#m-anio").value, k = A.anios.indexOf(anio);
  if (k >= 0) $("#l-rango").value = k;
  $("#l-mes").textContent = anio || "Todos los años juntos";
  $("#l-todos").hidden = !anio;
  const campo = $("#m-ind").value;
  const pocos = A.anios.filter(a => (A.bol.get(a) || 0) < 30);
  let nota = "Cada posición de la barra es un año. Las barras muestran los eventos comunicados de cada año (con el tipo elegido arriba). ";
  nota += $("#l-fija").checked ? "Con «misma escala» un color significa el mismo valor en todos los años, así puedes compararlos. " : "Sin «misma escala» los cortes de color se recalculan cada año: sirve para ver el orden entre colonias dentro del año, no para comparar años. ";
  if (pocos.length) nota += `Años con menos de 30 boletines procesados (${pocos.join(", ")}) dan mapas más claros por menor comunicación, no necesariamente por menos problemas. `;
  if (campo === "ivht") nota += "El IVHT se normaliza con los datos de cada año: muestra la posición relativa de la colonia en ese año. Si sube de color entre años, subió frente a las demás colonias; su nivel absoluto puede no haber cambiado.";
  if (campo === "recurrencia") nota += "La recurrencia de un año divide los meses con eventos entre los meses de ese año que tuvieron boletines.";
  if (campo === "lisa") nota += "Los conglomerados se recalculan para cada año con la variable elegida en «Conglomerados de». Con pocos eventos en un año casi todas las colonias salen no significativas.";
  $("#l-nota").textContent = nota;
  dibujarHist();
}

function dibujarHist() {
  const c = $("#l-hist"); if (!A || !c.clientWidth) return;
  const dpr = window.devicePixelRatio || 1, W = c.clientWidth, H = 58;
  c.width = W * dpr; c.height = H * dpr;
  const x = c.getContext("2d"); x.scale(dpr, dpr); x.clearRect(0, 0, W, H);
  const n = A.anios.length, bw = W / n, max = Math.max(1, ...A.anios.map(a => A.ev.get(a) || 0)), sel = $("#m-anio").value;
  x.font = "11px system-ui"; x.textAlign = "center";
  A.anios.forEach((a, k) => {
    const v = A.ev.get(a) || 0, h = Math.max(2, 30 * v / max), cx = k * bw + bw / 2;
    x.fillStyle = a === sel ? "#a50f15" : sel ? "#c6dbef" : "#6baed6";
    x.fillRect(k * bw + bw * .15, 44 - h, bw * .7, h);
    x.fillStyle = "#333"; x.textBaseline = "bottom"; x.fillText(fmt(v), cx, 44 - h - 1);
    x.textBaseline = "top"; x.font = a === sel ? "bold 11px system-ui" : "11px system-ui"; x.fillText(a, cx, 46); x.font = "11px system-ui";
  });
}

function irAnio(k) {
  if (!A) return;
  $("#m-anio").value = A.anios[k]; lisa = null;
  explicarIndicador(); actualizarMapa();
}
function pausar() { clearInterval(lapsoTimer); lapsoTimer = null; $("#l-play").textContent = "▶"; }
$("#l-rango").oninput = () => { pausar(); irAnio(+$("#l-rango").value); };
$("#l-fija").onchange = () => actualizarMapa();
$("#l-vel").onchange = () => { if (lapsoTimer) { pausar(); $("#l-play").click(); } };
$("#l-todos").onclick = () => { pausar(); $("#m-anio").value = ""; lisa = null; actualizarMapa(); };
$("#l-play").onclick = () => {
  if (lapsoTimer) return pausar();
  if (!A) return;
  let k = A.anios.indexOf($("#m-anio").value);
  k = k < 0 || k >= A.anios.length - 1 ? 0 : k;
  irAnio(k);
  $("#l-play").textContent = "❚❚";
  lapsoTimer = setInterval(() => { k++; if (k >= A.anios.length) return pausar(); irAnio(k); }, +$("#l-vel").value);
};
$("#l-hist").onclick = e => {
  if (!A) return;
  const b = e.currentTarget.getBoundingClientRect();
  pausar(); irAnio(Math.min(A.anios.length - 1, Math.floor((e.clientX - b.left) / b.width * A.anios.length)));
};
window.addEventListener("resize", dibujarHist);

// Radiografía: una fila por colonia con todos los parámetros del periodo
const r4 = v => (v == null || v === "" ? v : typeof v === "number" ? Math.round(v * 1e4) / 1e4 : v);
function filasRadiografia(anio, d, campo, conLisa) {
  const pesos = Object.entries(d.pesos || {}).map(([k, v]) => `${k} ${v}`).join("; ");
  return d.colonias.map((c, i) => {
    const f = {
      anio: anio || "todos", tipo_evento: d.filtros?.tipo || "todos", indicador: campo, valor_indicador: campo === "lisa" ? (conLisa?.[i] ?? "") : c[campo],
      meses_con_boletines: d.meses_observados, periodo_desde: d.periodo?.[0], periodo_hasta: d.periodo?.[1],
      colonia_id: c.colonia_id, colonia: c.nombre, poblacion_2020: c.poblacion,
      eventos_comunicados: c.frecuencia, meses_con_eventos: c.meses_con_eventos, recurrencia: c.recurrencia, eventos_por_1000_hab: c.tasa_x1000,
      horas_documentadas: c.horas_documentadas, eventos_con_duracion: c.eventos_con_duracion, cobertura_duracion: c.cobertura_duracion,
      eventos_con_respuesta: c.eventos_con_respuesta, respuesta_documentada_pct: c.respuesta_documentada_pct,
      vulnerabilidad_socioeconomica: c.vuln_socio, deficit_infraestructura: c.deficit_infra,
      norm_frecuencia: c.norm_frecuencia, norm_horas: c.norm_duracion, norm_vulnerabilidad: c.norm_vulnerabilidad, norm_recurrencia: c.norm_recurrencia, norm_deficit: c.norm_deficit,
      ivht: c.ivht, ivht_dimensiones_faltantes: c.ivht_dims_faltantes, pesos_ivht: pesos,
    };
    if (conLisa) { f.lisa_conglomerado = conLisa[i] ?? ""; f.lisa_variable = $("#m-lisa-var").value; }
    for (const k in f) f[k] = r4(f[k]);
    return f;
  });
}
function bajarCSV(filas, nombre) {
  const cols = Object.keys(filas[0] || {});
  const e = v => (v == null ? "" : /[",\n\r]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const txt = "﻿" + [cols.join(","), ...filas.map(f => cols.map(c => e(f[c])).join(","))].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([txt], { type: "text/csv;charset=utf-8" }));
  a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function lisaPorColonia(d) {
  if (!lisa || lisa.error || !geo) return null;
  const pos = new Map(geo.features.map((f, i) => [f.properties.colonia_id, lisa.cluster[i]]));
  return d.colonias.map(c => pos.get(c.colonia_id) ?? "");
}
$("#l-csv").onclick = () => {
  if (!ind) return;
  const campo = $("#m-ind").value, anio = $("#m-anio").value, tipo = $("#m-tipo").value;
  bajarCSV(filasRadiografia(anio, ind, campo, lisaPorColonia(ind)), `radiografia_${campo}_${anio || "todos-los-anios"}_${tipo || "todos-los-tipos"}.csv`);
};
$("#l-csv-todos").onclick = () => {
  if (!A) return;
  const campo = $("#m-ind").value === "lisa" ? "frecuencia" : $("#m-ind").value;
  bajarCSV(A.anios.flatMap(a => filasRadiografia(a, A.datos.get(a), campo, null)), `radiografia_${campo}_por_anio_${A.tipo || "todos-los-tipos"}.csv`);
};

// ---------- Tendencia ----------
let g1, g2;
async function tendencia() {
  const s = await get(`/api/serie?tipo=${$("#t-tipo").value}`);
  const rel = s.map(r => (r.boletines ? r.eventos / r.boletines : null));
  g1?.destroy();
  g1 = new Chart($("#g-serie"), { data: { labels: s.map(r => r.mes), datasets: [
    { type: "bar", label: "Eventos", data: s.map(r => r.eventos), backgroundColor: "#0b6e8a", yAxisID: "y" },
    { type: "line", label: "Eventos por boletín", data: rel, borderColor: "#b4472f", pointRadius: 0, tension: .2, yAxisID: "y2" }] },
    options: { animation: false, scales: { y: { beginAtZero: true, title: { display: true, text: "eventos" } }, y2: { position: "right", beginAtZero: true, grid: { drawOnChartArea: false } } } } });
  const porMes = Array.from({ length: 12 }, () => [0, 0]);
  s.forEach(r => { const m = +r.mes.slice(5, 7) - 1; porMes[m][0] += r.eventos; porMes[m][1] += r.boletines; });
  g2?.destroy();
  g2 = new Chart($("#g-estac"), { type: "bar", data: { labels: ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"],
    datasets: [{ label: "Eventos por boletín", data: porMes.map(([e, b]) => (b ? e / b : null)), backgroundColor: "#0b6e8a" }] },
    options: { animation: false, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true } } } });
}
$("#t-tipo").onchange = tendencia;

// ---------- Eventos ----------
let pagina = 0;
async function eventos(p) {
  pagina = Math.max(0, p);
  const q = new URLSearchParams({ anio: $("#e-anio").value, tipo: $("#e-tipo").value, colonia: $("#e-col").value.trim(), sin_seguimiento: $("#e-sin").checked ? "1" : "", pagina });
  const filas = await get("/api/eventos?" + q);
  $("#e-tabla").innerHTML = filas.map(e => {
    const [et, ec] = ESTADOS[e.estado] || [e.estado, "gris"];
    return `<tr><td><a href="/evento.html?id=${encodeURIComponent(e.evento_id)}">${esc(e.fecha?.slice(0, 10))}</a></td>
      <td>${e.tipos.split("|").map(t => `<span class="chip">${esc(TIPOS[t] || t)}</span>`).join("")}</td>
      <td>${esc(e.colonias || "–")}</td><td><span class="chip ${ec}">${esc(et)}</span></td><td>${e.duracion_horas ?? "–"}</td><td>${e.n_boletines}</td></tr>`;
  }).join("") || `<tr><td colspan="6">Sin eventos con estos filtros.</td></tr>`;
  $("#e-pag").textContent = `Página ${pagina + 1}`;
}
$("#e-ir").onclick = () => eventos(0);
$("#e-ant").onclick = () => eventos(pagina - 1);
$("#e-sig").onclick = () => eventos(pagina + 1);

// ---------- Búsqueda ----------
async function buscar() {
  const q = $("#b-q").value.trim();
  if (!q) return;
  const r = await get("/api/buscar?q=" + encodeURIComponent(q));
  $("#b-res").innerHTML = r.map(x => `<div class="tarjeta"><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.titulo || x.boletin_id)}</a>
    <span class="mini">${esc(x.fecha_publicacion?.slice(0, 10))} · ${esc(x.boletin_id)} · <a href="/original/${esc(x.boletin_id)}" target="_blank">copia archivada</a></span>
    <p class="cita">${esc(x.fragmento).replace(/\[\[/g, "<mark>").replace(/\]\]/g, "</mark>")}</p></div>`).join("") || "<p>Sin resultados.</p>";
}
$("#b-ir").onclick = buscar;
$("#b-q").onkeydown = e => { if (e.key === "Enter") buscar(); };

resumen().then(iniciarMapa).catch(e => { $("#kpis").innerHTML = `<div class="aviso">No se pudo cargar el resumen: ${esc(e.message)}</div>`; });
