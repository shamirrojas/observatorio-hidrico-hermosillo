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
    calculo: "Indicadores locales de asociación espacial (Anselin, 1995) con vecindad tipo reina, 999 permutaciones y corrección por comparaciones múltiples (FDR 5 %). Se calcula en tu navegador al pulsar «Calcular».",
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
  await actualizarMapa();
  await cargarLapso();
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
  ind = await get(`/api/indicadores?anio=${$("#m-anio").value}&tipo=${$("#m-tipo").value}`);
  const porId = new Map(ind.colonias.map(c => [c.colonia_id, c]));
  const valor = f => { const c = porId.get(f.properties.colonia_id); return c ? c[campo === "lisa" ? "frecuencia" : campo] : null; };
  const vals = geo.features.map(valor);
  const cl = clases(vals);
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
        const c = lisa?.cluster[i];
        return c ? { fillColor: LISA[c], fillOpacity: .75, color: "#fff", weight: .6 } : { fillColor: "#fff", fillOpacity: .3, color: "#999", weight: .5, dashArray: "3" };
      }
      const col = color(vals[i]);
      return col ? { fillColor: col, fillOpacity: .78, color: "#fff", weight: .6 } : { fillColor: "#fff", fillOpacity: .35, color: "#999", weight: .5, dashArray: "3" };
    },
    onEachFeature: (f, l) => l.on("click", () => detalle(f.properties, porId.get(f.properties.colonia_id))),
  }).addTo(mapa);
  if (capa.getBounds().isValid() && !actualizarMapa.encuadrado) { mapa.fitBounds(capa.getBounds()); actualizarMapa.encuadrado = true; }
  const d = campo === "frecuencia" ? 0 : campo === "respuesta_documentada_pct" || campo === "ivht" ? 1 : 2;
  let html = `<b>${esc($("#m-ind").selectedOptions[0].text)}</b><br>`;
  if (campo === "lisa") html += lisa ? Object.entries(LISA).map(([k, c]) => `<i style="background:${c}"></i>${k.replace("_", " ")}`).join("<br>") : "Pulsa «Calcular»";
  else {
    if (cl.hayCero) html += `<i style="background:${COLORES[0]}"></i>0 (sin eventos comunicados)<br>`;
    let ant = cl.min;
    cl.cortes.forEach((c, k) => { html += `<i style="background:${color(c)}"></i>${k ? "> " : ""}${fmt(ant, d)}${c !== ant ? " – " + fmt(c, d) : ""}<br>`; ant = c; });
  }
  html += `<i class="rayado"></i>sin información`;
  leyenda.getContainer().innerHTML = html;
  $("#m-nota").textContent = `Periodo: ${ind.periodo.filter(Boolean).join(" a ") || "–"} · ${ind.meses_observados} meses con boletines · ${ind.colonias.filter(c => c.frecuencia > 0).length} colonias con eventos comunicados.`;
}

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

$("#m-moran").onclick = () => {
  if (!geo || !ind) return;
  const campo = $("#m-ind").value === "lisa" ? "frecuencia" : $("#m-ind").value;
  const porId = new Map(ind.colonias.map(c => [c.colonia_id, c]));
  const vals = geo.features.map(f => porId.get(f.properties.colonia_id)?.[campo] ?? null);
  $("#m-moran-res").textContent = "Calculando…";
  setTimeout(() => {
    lisa = moranLISA(vals, vecinos);
    if (lisa.error) { $("#m-moran-res").textContent = lisa.error; lisa = null; return; }
    const cuenta = lisa.cluster.reduce((a, c) => (c ? ((a[c] = (a[c] || 0) + 1), a) : a), {});
    $("#m-moran-res").innerHTML = `I de Moran = <b>${lisa.I.toFixed(3)}</b>, p = ${lisa.pGlobal.toFixed(3)} (${lisa.n} colonias; ${lisa.aislados} sin valor o sin vecinos).<br>
      Conglomerados: ${Object.entries(cuenta).map(([k, n]) => `${esc(k)} ${n}`).join(", ")}. Indicador: ${esc(campo)}. Asociación observacional, no causal.`;
    $("#m-ind").value = "lisa";
    salirLapso();
    explicarIndicador();
    actualizarMapa();
  }, 30);
};
["#m-ind", "#m-anio", "#m-tipo"].forEach(s => $(s).onchange = async () => {
  if (s !== "#m-ind") lisa = null;
  explicarIndicador();
  if (s === "#m-ind") salirLapso();
  await actualizarMapa();
  await cargarLapso();
});

// ---------- Time lapse por tipo ----------
const COLOR_TIPO = { corte_programado: "#1f77b4", corte_imprevisto: "#d62728", baja_presion: "#ff7f0e", fuga: "#17becf", falla_electrica: "#9467bd",
  averia: "#8c564b", sequia: "#bcbd22", calidad_agua: "#2ca02c", drenaje_colectores: "#7f7f7f", sin_tipo: "#444" };
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const nombreMes = m => `${MESES[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
let L_ = null, lapsoActivo = false, lapsoTimer = null;

function rangoMeses(desde, hasta) {
  const out = []; let [a, m] = desde.split("-").map(Number); const [ha, hm] = hasta.split("-").map(Number);
  while (a < ha || (a === ha && m <= hm)) { out.push(`${a}-${String(m).padStart(2, "0")}`); if (++m > 12) { m = 1; a++; } }
  return out;
}

async function cargarLapso() {
  if (!geo) return;
  let d;
  try { d = await get(`/api/lapso?tipo=${$("#m-tipo").value}`); } catch { $("#lapso").hidden = true; return; }
  const bol = new Map(d.boletines_mes.map(r => [r.mes, r.boletines]));
  const todos = [...bol.keys(), ...d.eventos_mes.map(r => r.mes)].sort();
  if (!todos.length) { $("#lapso").hidden = true; return; }
  let meses = rangoMeses(todos[0], todos[todos.length - 1]);
  const anio = $("#m-anio").value;
  if (anio) meses = meses.filter(m => m.startsWith(anio));
  const porMes = new Map();
  for (const [mes, col, tipo, n] of d.filas) { if (!porMes.has(mes)) porMes.set(mes, []); porMes.get(mes).push([col, tipo, n]); }
  const prev = L_ ? L_.meses[+$("#l-rango").value] : null;
  L_ = { meses, bol, ev: new Map(d.eventos_mes.map(r => [r.mes, r.eventos])), porMes, tipo: d.tipo };
  $("#lapso").hidden = false;
  const r = $("#l-rango"); r.max = Math.max(0, meses.length - 1);
  const k = prev ? meses.indexOf(prev) : -1;
  r.value = k >= 0 ? k : meses.length - 1;
  dibujarHist();
  if (lapsoActivo) pintarLapso(); else $("#l-mes").textContent = nombreMes(meses[+r.value]);
}

function dibujarHist() {
  const c = $("#l-hist"); if (!L_ || !c.clientWidth) return;
  const dpr = window.devicePixelRatio || 1, W = c.clientWidth, H = 46;
  c.width = W * dpr; c.height = H * dpr;
  const x = c.getContext("2d"); x.scale(dpr, dpr); x.clearRect(0, 0, W, H);
  const n = L_.meses.length, bw = W / n, max = Math.max(1, ...L_.meses.map(m => L_.ev.get(m) || 0));
  const i = +$("#l-rango").value, v = +$("#l-ventana").value, ini = v ? i - v + 1 : 0;
  L_.meses.forEach((m, k) => {
    if (!L_.bol.get(m)) { x.fillStyle = "#e6e6e6"; x.fillRect(k * bw, H - 6, Math.max(1, bw - 0.5), 6); return; }
    const h = Math.max(2, (H - 8) * (L_.ev.get(m) || 0) / max);
    x.fillStyle = lapsoActivo && k <= i && k >= ini ? (k === i ? "#a50f15" : "#fb6a4a") : "#9ecae1";
    x.fillRect(k * bw, H - h, Math.max(1, bw - 0.5), h);
  });
  x.fillStyle = "#555"; x.font = "10px system-ui"; x.textBaseline = "top";
  let ult = "";
  L_.meses.forEach((m, k) => { const a = m.slice(0, 4); if (a !== ult && (m.endsWith("-01") || k === 0)) { x.fillText(a, k * bw + 2, 0); ult = a; } });
}

function pintarLapso() {
  if (!L_ || !capa) return;
  lapsoActivo = true; $("#l-salir").hidden = false;
  const i = +$("#l-rango").value, v = +$("#l-ventana").value, ini = v ? Math.max(0, i - v + 1) : 0;
  const ventana = L_.meses.slice(ini, i + 1);
  const agg = new Map();
  for (const m of ventana) for (const [col, tipo, n] of L_.porMes.get(m) || []) {
    const a = agg.get(col) || { n: 0, t: {} }; a.n += n; for (const t of tipo.split("|")) a.t[t] = (a.t[t] || 0) + n; agg.set(col, a);
  }
  const porTipo = !L_.tipo;
  const dom = a => Object.entries(a.t).sort((p, q) => q[1] - p[1])[0][0];
  const claseN = n => (n >= 5 ? 4 : n >= 3 ? 3 : n);
  capa.eachLayer(l => {
    const a = agg.get(l.feature.properties.colonia_id);
    l.setStyle(a ? { fillColor: porTipo ? COLOR_TIPO[dom(a)] || "#444" : COLORES[claseN(a.n)], fillOpacity: .85, color: "#fff", weight: .6, dashArray: null }
                 : { fillColor: "#f4f4f4", fillOpacity: .35, color: "#bbb", weight: .4, dashArray: null });
  });
  const sinBol = ventana.filter(m => !L_.bol.get(m)).length;
  const etiqueta = ventana.length > 1 ? `${nombreMes(ventana[0])} a ${nombreMes(ventana[ventana.length - 1])}` : nombreMes(ventana[0]);
  $("#l-mes").textContent = etiqueta;
  const eventos = ventana.reduce((s, m) => s + (L_.ev.get(m) || 0), 0);
  let html = `<b>${esc(L_.tipo ? TIPOS[L_.tipo] : "Tipo más frecuente")}</b><br><span class="mini">${esc(etiqueta)}</span><br>`;
  if (porTipo) {
    const presentes = new Set([...agg.values()].map(dom));
    html += Object.keys(COLOR_TIPO).filter(t => presentes.has(t)).map(t => `<i style="background:${COLOR_TIPO[t]}"></i>${esc(TIPOS[t] || "Sin tipo")}`).join("<br>") || "Sin eventos localizados";
  } else html += [[1, "1 evento"], [2, "2 eventos"], [3, "3 a 4"], [4, "5 o más"]].map(([k, t]) => `<i style="background:${COLORES[k]}"></i>${t}`).join("<br>");
  html += `<br><i style="background:#f4f4f4"></i>sin eventos comunicados`;
  leyenda.getContainer().innerHTML = html;
  $("#m-nota").textContent = `${fmt(eventos)} eventos comunicados en la ventana · ${fmt(agg.size)} colonias con eventos localizados` +
    (sinBol ? ` · ${sinBol} ${sinBol === 1 ? "mes" : "meses"} sin boletines en la ventana` : "") + ".";
  dibujarHist();
}

function pausar() { clearInterval(lapsoTimer); lapsoTimer = null; $("#l-play").textContent = "▶"; }
function salirLapso() {
  pausar();
  if (!lapsoActivo) return;
  lapsoActivo = false; $("#l-salir").hidden = true;
  if (L_) $("#l-mes").textContent = nombreMes(L_.meses[+$("#l-rango").value]);
  dibujarHist();
}
$("#l-rango").oninput = () => pintarLapso();
$("#l-ventana").onchange = () => { if (lapsoActivo) pintarLapso(); else dibujarHist(); };
$("#l-vel").onchange = () => { if (lapsoTimer) { pausar(); $("#l-play").click(); } };
$("#l-play").onclick = () => {
  if (lapsoTimer) return pausar();
  if (!L_) return;
  const r = $("#l-rango");
  if (+r.value >= +r.max) r.value = 0;
  pintarLapso();
  $("#l-play").textContent = "❚❚";
  lapsoTimer = setInterval(() => {
    if (+r.value >= +r.max) return pausar();
    r.value = +r.value + 1; pintarLapso();
  }, +$("#l-vel").value);
};
$("#l-salir").onclick = () => { salirLapso(); actualizarMapa(); };
$("#l-hist").onclick = e => {
  if (!L_) return;
  const b = e.currentTarget.getBoundingClientRect();
  $("#l-rango").value = Math.min(L_.meses.length - 1, Math.floor((e.clientX - b.left) / b.width * L_.meses.length));
  pintarLapso();
};
window.addEventListener("resize", dibujarHist);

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
