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
  if (b.dataset.p === "mapa" && mapa) mapa.invalidateSize();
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
    actualizarMapa();
  }, 30);
};
["#m-ind", "#m-anio", "#m-tipo"].forEach(s => $(s).onchange = () => { if (s !== "#m-ind") lisa = null; actualizarMapa(); });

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
