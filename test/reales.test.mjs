// Regresión con fragmentos de boletines REALES de Agua de Hermosillo (enero 2019), públicos.
// Cada caso fija un error encontrado en el primer lote real y su corrección.
import test from "node:test";
import assert from "node:assert/strict";
import { extraerDocumento, frases, componerTexto } from "../src/extraccion.js";

const doc = (id, fecha, titulo, cuerpo) => ({ boletin_id: id, url: `https://aguadehermosillo.gob.mx/aguah/${id}/`, fecha_publicacion: fecha,
  titulo, texto: componerTexto(titulo, cuerpo) });

test("abreviaturas no cortan frases (pozo no. 3, Blvd., Ave.)", () => {
  const f = frases("Falla en el motor del pozo no. 3 ubicado en Blvd. Emiliano Zapata y Ave. Flores Magón. Otra frase.");
  assert.equal(f.length, 2);
});

test("AH-848: pozo no. 3, inicio en diciembre del año previo, causa con decimales, restablecimiento", () => {
  const r = extraerDocumento(doc("AH-848", "2019-01-09T10:57:33",
    "Boletín 42 – Agua de Hermosillo informa  reparación del pozo no 3 ubicado en Blvd. Emiliano Zapata y Ave. Flores Magón del Poblado Miguel Alemán",
    "Hermosillo, Sonora a 09 de enero de 2019.- Agua de Hermosillo informa el día 7 de diciembre del 2018, se tuvo fallas en el motor del pozo no. 3 debido a la ruptura de la flecha en la parte interior de los tazones de la columna principal que va en parte profunda del pozo (1.30metros de profundidad).\n\nLa afectación a la población fue de baja presión en algunas zonas y falta de agua en otras, por lo que a partir del 8 de diciembre se empezó a distribuir agua mediante pipas en los sectores afectados.\n\nLos trabajos realizados de rectificación y soldadura concluyeron el día 5 de enero, mismo día en el que se normalizó el servicio quedando el pozo al 100% de su capacidad."));
  const ev = r.incidencias[0];
  assert.ok(ev.tipo.includes("averia") && ev.tipo.includes("baja_presion") && ev.tipo.includes("corte_imprevisto"), ev.tipo);
  assert.equal(ev.inicio, "2018-12-07");
  assert.equal(ev.fin, "2019-01-05");
  assert.equal(ev.fecha_derivada, 0);
  assert.equal(ev.estado, "restablecimiento_comunicado");
  assert.ok(ev.causa.includes("(1.30metros de profundidad)"), ev.causa);
  assert.ok(r.infraestructura.some(i => i.tipo === "pozo" && /no\.? 3/i.test(i.nombre)), JSON.stringify(r.infraestructura));
});

test("AH-855: derrame del vital líquido es pérdida de agua (fuga)", () => {
  const r = extraerDocumento(doc("AH-855", "2019-01-11T11:00:35", "Boletín 43 – Agua de Hermosillo informa se controló derrame en tanque del cerro colorado",
    "Hermosillo, Sonora a 11 de enero de 2019.- Agua de Hermosillo informa el día 10 de enero del presente, se presentó aumento de presión ocasionado por las bajas temperaturas, lluvias y disminución en el consumo habitual, lo que provocó derrame del vital líquido."));
  assert.ok(r.incidencias[0]?.tipo.includes("fuga"));
  assert.equal(r.incidencias[0].inicio, "2019-01-10");
  assert.equal(r.incidencias[0].causa, "las bajas temperaturas, lluvias y disminución en el consumo habitual, lo que provocó derrame del vital líquido");
});

test("AH-858: colonias listadas antes de 'son las colonias', duración estimada en hrs., sin duplicados", () => {
  const r = extraerDocumento(doc("AH-858", "2019-01-11T11:05:21", "Boletín 44 – Agua de Hermosillo informa reparación de fuga de agua potable de 15” en Blvd. Agustín Zamora",
    "Agua de Hermosillo informa reparación de fuga de agua potable de 15” en Blvd. Agustín Zamora.\n\nHermosillo, Sonora a 11 de enero de 2019.- Agua de Hermosillo informa el día de hoy se presentó fuga de agua potable en Blvd. Agustín Zamora Nte. Frente a Fraccionamiento Torre de Plata.\n\nPersonal Operativo de la Gerencia de Distribución y Redes, del Organismo Operador, informan que la presión y aire en tubería ocasionaron la ruptura, pero ya están controlando el derrame para su reparación, que consistirá en sustitución de dos tramos de tubería y juntas gibault, en un tiempo aproximado de 6 hrs. si no se presenta algún imprevisto.\n\nPueblitos, Tierra, Privada del Bosque, Torre de Plata y Romanza, son las colonias que pueden verse afectadas durante el transcurso de la mañana."));
  const ev = r.incidencias[0];
  assert.ok(ev.tipo.includes("fuga"));
  assert.equal(ev.duracion_horas, 6);
  const afect = r.evento_colonia.filter(c => c.tipo_afectacion === "afectada").map(c => c.mencion);
  for (const c of ["Pueblitos", "Tierra", "Privada del Bosque", "Torre de Plata", "Romanza"]) assert.ok(afect.includes(c), c + " en " + afect);
  assert.equal(new Set(afect).size, afect.length, "sin menciones duplicadas");
});

test("AH-861: 'cualquier eventualidad (como descompostura…)' es hipotético, no incidencia", () => {
  const r = extraerDocumento(doc("AH-861", "2019-01-14T11:08:10", "Boletín 46 – Agua de Hermosillo informa el funcionamiento y operación de los tanques",
    "2 tanques se controlan de manera automática con un mecanismo que envía señal a la central y se puede detectar de manera inmediata cualquier eventualidad (como descompostura del flotador, frenado de válvulas, etc.) agilizando las maniobras necesarias para su nivelación.\n\nCabe señalar que la situación actual de los tanques es la siguiente: 9 de ellos están en buen estado y 22 en estado regular, ya que tienen en promedio 35 años de operación, para lo cual se programará mantenimiento y rehabilitación de manera gradual, según el presupuesto asignado."));
  assert.equal(r.incidencias.length, 0);
  assert.ok(r.acciones[0]?.tipo.includes("mantenimiento"));
});

test("AH-840 y AH-793: el título aporta la incidencia; nombres de infraestructura en mayúsculas sin medidas", () => {
  const r = extraerDocumento(doc("AH-840", "2019-01-08T10:48:34",
    "Boletín 39 – Agua de Hermosillo Informa 90% de avance de obra de rehabilitación del colector Bachoco de 16” de diámetro en colonia Sierra Vista, ubicada en Blvd. Jose Maria Morelos y Blvd. López Portillo, consecuencia de colapso",
    "COLECTOR BACHOCO DE 16” DE DIAMETRO EN CERRADA SIERRA VISTA UBICADA EN BLVD. MORELOS Y BLVD. LOPEZ PORTILLO\n\nCausa\n\nTubería se colapsa debido a tubería en mal estado."));
  assert.ok(r.incidencias[0]?.tipo.includes("drenaje_colectores"));
  const nombres = r.infraestructura.map(i => i.nombre);
  assert.ok(nombres.every(n => !/16”|DIAMETRO/i.test(n)), nombres.join(" | "));
  assert.equal(new Set(r.infraestructura.map(i => i.infra_id)).size, 1, "colector Bachoco y COLECTOR BACHOCO son la misma infraestructura");
  assert.ok(r.evento_colonia.some(c => c.mencion === "Sierra Vista"));
  const t = componerTexto("Boletín 38 – ﻿Agua de Hermosillo informa concluye obra", "Cuerpo.");
  assert.ok(!t.includes("﻿") && t.startsWith("Boletín 38 – Agua"));
});

test("Segundo lote real: rol con 'ubicada', menciones repetidas, cantidades, genéricos, causa con 'Ave.'", () => {
  const r = extraerDocumento(doc("AH-840b", "2019-01-08T10:48:34",
    "Boletín 39 – Agua de Hermosillo Informa 90% de avance de obra de rehabilitación del colector Bachoco de 16” de diámetro en colonia Sierra Vista, ubicada en Blvd. Jose Maria Morelos y Blvd. López Portillo, consecuencia de colapso",
    "El colapso se presentó en la colonia GOMEZ FARIAS y en la colonia Gómez Farías. Se instaló el colector de Drenaje nuevo. Contamos con 10 tanques de 26,400 litros.\n\nLa fuga se presentó debido a presión de aire y se ubica en Calle de Ansa y Ave. Reforma."));
  const sv = r.evento_colonia.find(c => c.mencion === "Sierra Vista");
  assert.notEqual(sv.tipo_afectacion, "referencia_no_afectacion");
  assert.equal(r.evento_colonia.filter(c => /g[oó]mez far[ií]as/i.test(c.mencion)).length, 1);
  const nombres = r.infraestructura.map(i => i.nombre);
  assert.ok(!nombres.some(n => /tanques de 26|colector de Drenaje/i.test(n)), nombres.join(" | "));
  assert.ok(r.incidencias[0].causa === null || !r.incidencias[0].causa.endsWith("Ave"), r.incidencias[0].causa);
});
