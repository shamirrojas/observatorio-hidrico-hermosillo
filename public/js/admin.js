import { prepararColonias, validarCRS } from "./colonias.js";

const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
async function api(ruta, opt = {}) {
  const r = await fetch("/admin/api/" + ruta, { ...opt, headers: { "x-ohh": "1", "content-type": "application/json", ...(opt.headers || {}) } });
  if (r.status === 401) { mostrarLogin(); throw new Error("sesión vencida"); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || r.status);
  return d;
}
const post = (ruta, cuerpo = {}) => api(ruta, { method: "POST", body: JSON.stringify(cuerpo) });
const TIPOS = ["corte_programado", "corte_imprevisto", "baja_presion", "fuga", "falla_electrica", "averia", "sequia", "calidad_agua", "drenaje_colectores"];
const ROLES = ["afectada", "beneficiada_obra", "referencia_no_afectacion", "sin_determinar"];

function mostrarLogin() { $("#login").classList.remove("oculto"); $("#app").classList.add("oculto"); }
$("#entrar").onclick = async () => {
  const r = await fetch("/admin/login", { method: "POST", headers: { "x-ohh": "1", "content-type": "application/json" }, body: JSON.stringify({ password: $("#pw").value }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { $("#login-msg").textContent = d.error || "Error"; return; }
  $("#login").classList.add("oculto"); $("#app").classList.remove("oculto"); estado();
};
$("#pw").onkeydown = e => { if (e.key === "Enter") $("#entrar").click(); };
$("#salir").onclick = async () => { await fetch("/admin/logout", { method: "POST", headers: { "x-ohh": "1" } }); mostrarLogin(); };

document.querySelectorAll("#tabs button[data-p]").forEach(b => b.onclick = () => {
  document.querySelectorAll("#tabs button[data-p]").forEach(x => x.classList.toggle("activo", x === b));
  document.querySelectorAll(".panel").forEach(p => p.classList.toggle("activo", p.id === "p-" + b.dataset.p));
  ({ estado, menciones, dedup, revision, validacion })[b.dataset.p]?.();
});

// ---------- Estado ----------
async function estado() {
  const d = await api("estado");
  const b = d.resumen.boletines;
  const k = [[b.total, "boletines en inventario"], [b.extraidos || 0, "procesados"], [b.pendientes || 0, "pendientes"], [b.errores || 0, "con error"],
    [b.duplicados || 0, "duplicados exactos"], [d.resumen.eventos_unicos, "eventos únicos"], [d.resumen.colonias_cargadas, "colonias en catálogo"],
    [d.menciones.pendientes || 0, "menciones por revisar"], [d.dedup_pendientes, "pares de duplicado dudosos"], [d.revision_pendiente, "boletines a revisar"]];
  $("#k").innerHTML = k.map(([v, t]) => `<div class="kpi"><b>${esc(v ?? 0)}</b><span>${esc(t)}</span></div>`).join("");
  $("#ej").innerHTML = d.ejecuciones.map(e => `<tr><td class="mini">${esc(e.inicio)}</td><td>${esc(e.tipo)}</td><td class="mini">${esc(e.resumen)}</td></tr>`).join("") || "<tr><td>Sin ejecuciones todavía.</td></tr>";
  $("#errs").innerHTML = d.errores.map(e => `<tr><td><a href="${esc(e.url)}" target="_blank">${esc(e.boletin_id)}</a></td><td>${esc(e.error)}</td><td>${e.intentos}</td></tr>`).join("") || "<tr><td>Sin errores.</td></tr>";
  $("#sol").innerHTML = d.solicitudes.map(s => `<tr><td class="mini">${esc(s.fecha)}</td><td>${esc(s.estado)}</td><td class="mini">${esc(s.origen)}</td><td class="mini">${esc(s.url)}</td></tr>`).join("");
}
document.querySelectorAll("[data-acc]").forEach(b => b.onclick = async () => {
  if (b.dataset.acc === "reextraer" && !confirm("¿Reextraer todos los boletines con las reglas y colonias actuales? Las menciones validadas se conservan.")) return;
  b.disabled = true;
  try { const r = await post(b.dataset.acc); $("#salida").classList.remove("oculto"); $("#salida").textContent = JSON.stringify(r, null, 2); }
  catch (e) { alert(e.message); }
  b.disabled = false; estado();
});

// Procesar todo: repite lotes hasta que no queden pendientes ni reextracciones
let detener = false;
$("#detener").onclick = () => { detener = true; $("#detener").textContent = "Deteniendo…"; };
$("#todo").onclick = async () => {
  detener = false;
  $("#todo").disabled = true; $("#detener").classList.remove("oculto"); $("#detener").textContent = "Detener"; $("#avance").classList.remove("oculto");
  const inicial = (await api("estado")).resumen.boletines;
  const total = (inicial.pendientes || 0) || 1;
  let lotes = 0, procesados = 0, errores = 0, sinAvance = 0;
  while (!detener) {
    let r;
    try { r = await post("lote"); } catch (e) { $("#avance-txt").textContent = "Error: " + e.message + ". Reintento en 20 s…"; await new Promise(z => setTimeout(z, 20000)); continue; }
    lotes++;
    procesados += (r.procesados || 0) + (r.reextraidos || 0);
    errores += r.errores || 0;
    const b = (await api("estado")).resumen.boletines;
    const pend = b.pendientes || 0;
    $("#avance-barra").style.width = Math.min(100, 100 * (1 - pend / total)) + "%";
    $("#avance-txt").textContent = `Lote ${lotes}: ${procesados} procesados en esta sesión, ${errores} con error; quedan ${pend} pendientes (procesados en total: ${b.extraidos || 0}).`;
    if (!(r.procesados || r.reextraidos)) sinAvance++; else sinAvance = 0;
    if (pend === 0 && !(r.reextraidos)) { $("#avance-txt").textContent = `Terminado: ${b.extraidos || 0} boletines procesados, ${b.errores || 0} con error.`; break; }
    if (sinAvance >= 3) { $("#avance-txt").textContent += " Sin avance en 3 lotes seguidos; se detiene. Revisa los errores."; break; }
  }
  if (detener) $("#avance-txt").textContent += " Detenido.";
  $("#todo").disabled = false; $("#detener").classList.add("oculto"); estado();
};

// ---------- Colonias ----------
let fc = null;
$("#c-arch").onchange = async e => {
  const f = e.target.files[0];
  if (!f) return;
  $("#c-msg").textContent = "Leyendo…";
  try { fc = JSON.parse(await f.text()); } catch { $("#c-msg").textContent = "El archivo no es JSON válido."; return; }
  const aviso = validarCRS(fc);
  const props = Object.keys(fc.features?.[0]?.properties || {});
  const sel = (id, txt, opcional = true) => `<label>${txt} <select id="${id}">${opcional ? '<option value="">(ninguno)</option>' : ""}${props.map(p => `<option>${esc(p)}</option>`).join("")}</select></label>`;
  $("#c-campos").innerHTML = sel("c-nombre", "Campo de nombre", false) + sel("c-id", "Clave oficial") + sel("c-pob", "Población") + sel("c-vuln", "Vulnerabilidad socioeconómica (0-1)") + sel("c-def", "Déficit de infraestructura (0-1)");
  const guess = (id, rx) => { const p = props.find(x => rx.test(x)); if (p) $(id).value = p; };
  guess("#c-nombre", /^nom|nombre|colonia/i); guess("#c-pob", /pob/i);
  $("#c-msg").textContent = `${fc.features?.length || 0} elementos. ${aviso || "Coordenadas en grados: correcto."}`;
  $("#c-subir").disabled = !!(aviso && aviso.startsWith("Las coordenadas"));
};
$("#c-subir").onclick = async () => {
  if (!confirm("Esto reemplaza el catálogo de colonias y reextrae todos los boletines. ¿Continuar?")) return;
  $("#c-subir").disabled = true;
  try {
    const prep = prepararColonias(fc, { campoNombre: $("#c-nombre").value, campoId: $("#c-id").value, campoPob: $("#c-pob").value,
      campoVuln: $("#c-vuln").value, campoDef: $("#c-def").value, fuente: $("#c-fuente").value, version: $("#c-version").value });
    $("#c-msg").textContent = `Subiendo geometría (${prep.filas.length} colonias; ${prep.omitidas} sin nombre o sin polígono omitidas)…`;
    await api("colonias/geojson", { method: "PUT", body: JSON.stringify(prep.geojson), headers: { "content-type": "application/geo+json" } });
    for (let i = 0; i < prep.filas.length; i += 300) {
      await post("colonias/filas", { reemplazar: i === 0, filas: prep.filas.slice(i, i + 300) });
      $("#c-msg").textContent = `Catálogo: ${Math.min(i + 300, prep.filas.length)} de ${prep.filas.length}…`;
    }
    const r = await post("reextraer");
    $("#c-msg").textContent = `Listo: ${prep.filas.length} colonias. ${r.marcados} boletines marcados para reextraer (se procesan en lotes).`;
  } catch (e) { $("#c-msg").textContent = "Error: " + e.message; }
  $("#c-subir").disabled = false;
};

// ---------- Menciones ----------
async function menciones() {
  const filas = await api("menciones?filtro=" + $("#m-filtro").value);
  $("#m-lista").innerHTML = filas.map(m => `<div class="tarjeta" data-id="${m.id}">
    <b>${esc(m.mencion)}</b> → ${m.colonia_id ? `<span class="chip verde">${esc(m.nombre_oficial)} (${esc(m.colonia_id)})</span>` : '<span class="chip rojo">sin colonia</span>'}
    <span class="chip gris">${esc(m.metodo_geocodificacion)}</span> <span class="chip gris">conf. ${esc(m.confianza)}</span>
    ${m.sugerencia_colonia_id ? `<span class="chip">sugerencia: ${esc(m.sugerencia_colonia_id)} (${esc(m.similitud ?? "")})</span>` : ""}
    <p class="cita">${esc(m.cita_textual)}</p>
    <p class="mini">${esc(m.fecha_publicacion?.slice(0, 10))} · <a href="${esc(m.url)}" target="_blank">${esc(m.titulo || m.boletin_id)}</a> · evento ${esc(m.evento_id)}</p>
    <div class="fila">
      <label>Rol <select class="rol">${ROLES.map(r => `<option ${r === m.tipo_afectacion ? "selected" : ""}>${r}</option>`).join("")}</select></label>
      <label>Colonia <input class="col" value="${esc(m.colonia_id || (m.sugerencia_colonia_id || "").split("|")[0])}" placeholder="COL-… o busca"></label>
      <label>Buscar <input class="buscar" placeholder="nombre"></label>
      <label><span><input type="checkbox" class="alias"> guardar como alias</span></label>
      <button class="btn validar">Validar</button><button class="btn peligro rechazar">Rechazar</button>
    </div><div class="mini resultados"></div></div>`).join("") || "<p>No hay menciones en esta categoría.</p>";
  document.querySelectorAll("#m-lista .tarjeta").forEach(t => {
    const id = t.dataset.id;
    t.querySelector(".buscar").oninput = async e => {
      if (e.target.value.length < 3) return;
      const r = await api("colonias/buscar?q=" + encodeURIComponent(e.target.value));
      t.querySelector(".resultados").innerHTML = r.map(c => `<a href="#" data-c="${esc(c.colonia_id)}">${esc(c.nombre_oficial)}</a>`).join(" · ");
      t.querySelectorAll("[data-c]").forEach(a => a.onclick = ev => { ev.preventDefault(); t.querySelector(".col").value = a.dataset.c; });
    };
    const enviar = async accion => {
      await post("mencion/" + id, { accion, tipo_afectacion: t.querySelector(".rol").value, colonia_id: t.querySelector(".col").value.trim(), crear_alias: t.querySelector(".alias").checked });
      t.remove();
    };
    t.querySelector(".validar").onclick = () => enviar("validar");
    t.querySelector(".rechazar").onclick = () => enviar("rechazar");
  });
}
$("#m-filtro").onchange = menciones;
$("#m-recargar").onclick = menciones;

// ---------- Duplicados y revisión ----------
async function dedup() {
  const filas = await api("dedup");
  $("#d-lista").innerHTML = filas.map(d => `<div class="tarjeta"><b>${esc(d.evento_a)}</b> (${esc(d.fecha_a?.slice(0, 10))}) y <b>${esc(d.evento_b)}</b> (${esc(d.fecha_b?.slice(0, 10))})
    <span class="chip gris">tipos: ${esc(d.tipos_comunes)}</span><span class="chip gris">misma colonia: ${d.lugar_comun ? "sí" : "no"}</span><span class="chip gris">similitud ${esc(d.similitud)}</span>
    <p class="cita">${esc(d.desc_a)}</p><p class="cita">${esc(d.desc_b)}</p>
    <button class="btn" data-a="${esc(d.evento_a)}" data-b="${esc(d.evento_b)}" data-x="fusionar">Es el mismo evento</button>
    <button class="btn sec" data-a="${esc(d.evento_a)}" data-b="${esc(d.evento_b)}" data-x="separar">Son distintos</button></div>`).join("") || "<p>Sin pares pendientes.</p>";
  document.querySelectorAll("#d-lista [data-x]").forEach(b => b.onclick = async () => { await post("dedup", { a: b.dataset.a, b: b.dataset.b, accion: b.dataset.x }); dedup(); });
}
async function revision() {
  const filas = await api("revision");
  $("#r-lista").innerHTML = filas.map(r => `<div class="tarjeta"><a href="${esc(r.url)}" target="_blank">${esc(r.titulo || r.boletin_id)}</a> <span class="chip rojo">${esc(r.motivo)}</span>
    <button class="btn sec" data-b="${esc(r.boletin_id)}">Marcar revisado</button></div>`).join("") || "<p>Nada pendiente.</p>";
  document.querySelectorAll("#r-lista [data-b]").forEach(b => b.onclick = async () => { await post("revision", { boletin_id: b.dataset.b }); revision(); });
}

// ---------- Validación ----------
async function validacion() {
  const filas = await api("validacion");
  $("#v-lista").innerHTML = filas.map(v => `<div class="tarjeta" data-b="${esc(v.boletin_id)}">
    <b>${esc(v.titulo)}</b> <span class="chip gris">${esc(v.estrato)}</span> ${v.anotado_en ? '<span class="chip verde">anotado</span>' : ""}
    <p class="mini"><a href="${esc(v.url)}" target="_blank">${esc(v.url)}</a></p>
    <details><summary>Texto del boletín</summary><pre>${esc(v.texto)}</pre></details>
    <details><summary class="mini">Ver predicción del sistema (ábrela solo después de anotar)</summary><p class="mini">Tipos [${esc(v.pred_tipos)}] · colonias [${esc(v.pred_colonias)}]</p></details>
    <div class="fila">${TIPOS.map(t => `<label><span><input type="checkbox" value="${t}" ${(v.oro_tipos || "").split("|").includes(t) ? "checked" : ""}> ${t}</span></label>`).join("")}</div>
    <div class="fila"><label style="flex:1">Colonias afectadas correctas (IDs separados por |) <input class="oc" value="${esc(v.oro_colonias || "")}"></label>
      <label style="flex:1">Notas <input class="nt" value="${esc(v.notas || "")}"></label><button class="btn guardar">Guardar anotación</button></div></div>`).join("") || "<p>Agrega una muestra para empezar.</p>";
  document.querySelectorAll("#v-lista .tarjeta").forEach(t => t.querySelector(".guardar").onclick = async () => {
    await post("validacion/" + encodeURIComponent(t.dataset.b), { oro_tipos: [...t.querySelectorAll("input[type=checkbox]:checked")].map(c => c.value).join("|"),
      oro_colonias: t.querySelector(".oc").value.trim(), notas: t.querySelector(".nt").value });
    t.querySelector(".guardar").textContent = "Guardado";
  });
}
$("#v-muestra").onclick = async () => { const r = await post("validacion/muestra", { n: +$("#v-n").value }); alert(`${r.agregados} boletines agregados`); validacion(); };
$("#v-met").onclick = async () => { $("#v-res").classList.remove("oculto"); $("#v-res").textContent = JSON.stringify(await api("validacion_metricas"), null, 2); };

api("estado").then(() => { $("#login").classList.add("oculto"); $("#app").classList.remove("oculto"); estado(); }).catch(() => {});
