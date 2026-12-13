import test from "node:test";
import assert from "node:assert/strict";
import { extraerDocumento, frases, numMx } from "../src/extraccion.js";
import { claveColonia, similitud } from "../src/texto.js";
import { boletin } from "./fixtures.mjs";

test("frases no cortan en decimales", () => {
  assert.equal(frases("Con 2.5 millones de pesos. Otra frase.").length, 2);
  assert.equal(numMx("3,500"), 3500);
  assert.equal(numMx("2.5"), 2.5);
  assert.equal(numMx("1.250.000"), 1250000);
});

test("corte programado con horario y causa", () => {
  const r = extraerDocumento(boletin(101));
  const ev = r.incidencias[0];
  assert.equal(ev.evento_id, "EV-AH-101-1");
  assert.ok(ev.tipo.includes("corte_programado"));
  assert.equal(ev.inicio, "2025-01-14T08:00:00");
  assert.equal(ev.fin, "2025-01-14T18:00:00");
  assert.equal(ev.duracion_horas, 10);
  assert.equal(ev.fecha_derivada, 1);
  assert.equal(ev.causa, "trabajos de interconexión en el Pozo Victoria 5");
  assert.deepEqual(r.evento_colonia.map(c => c.mencion), ["Prueba 01", "Prueba 02", "Prueba 03"]);
  assert.ok(r.infraestructura.some(i => i.nombre === "Pozo Victoria 5" && i.tipo === "pozo"));
});

test("restablecimiento comunicado y lista cortada", () => {
  const r = extraerDocumento(boletin(102));
  assert.equal(r.incidencias[0].estado, "restablecimiento_comunicado");
  assert.deepEqual(r.evento_colonia.map(c => c.mencion), ["Prueba 01", "Prueba 02", "Prueba 03"]);
});

test("fuga, inversión anunciada y colonia beneficiada", () => {
  const r = extraerDocumento(boletin(103));
  assert.ok(r.incidencias[0].tipo.includes("fuga"));
  assert.equal(r.inversiones.length, 1);
  assert.equal(r.inversiones[0].importe, 2500000);
  assert.equal(r.inversiones[0].tipo_monto, "anunciado");
  const roles = Object.fromEntries(r.evento_colonia.map(c => [c.mencion, c.tipo_afectacion]));
  assert.equal(roles["Prueba 10"], "afectada");
  assert.equal(roles["Prueba 11"], "beneficiada_obra");
  assert.ok(r.infraestructura.some(i => i.nombre === "colector Bachoco"));
});

test("boletín comercial: sin incidencia, colonia como referencia", () => {
  const r = extraerDocumento(boletin(104));
  assert.equal(r.incidencias.length, 0);
  assert.equal(r.evento_colonia[0].tipo_afectacion, "referencia_no_afectacion");
  assert.equal(r.inversiones.length, 0);
});

test("baja presión por falla eléctrica; futuro no es restablecimiento", () => {
  const r = extraerDocumento(boletin(105));
  const ev = r.incidencias[0];
  assert.deepEqual(ev.tipo.split("|").sort(), ["baja_presion", "falla_electrica"]);
  assert.equal(ev.poblacion_afectada, 3500);
  assert.equal(ev.causa, "una falla eléctrica de CFE en el rebombeo Norte");
  assert.equal(ev.estado, "anunciado");
  assert.equal(r.evento_colonia[0].mencion, "Prueba 05");
});

test("toda evidencia es literal", () => {
  for (const id of [101, 102, 103, 104, 105]) {
    const b = boletin(id);
    for (const e of extraerDocumento(b).evidencias) {
      assert.ok(b.texto.includes(e.cita_textual), e.evidencia_id);
      if (e.ubicacion_texto) {
        const [a, z] = e.ubicacion_texto.split(":").map(Number);
        assert.ok(e.cita_textual.includes(b.texto.slice(a, z)) || b.texto.slice(a, z).length > 0);
      }
    }
  }
});

test("claves de colonia", () => {
  assert.equal(claveColonia("Col. Villa de Seris"), "villa de seris");
  assert.equal(claveColonia("Fracc. Las Quintas"), "las quintas");
  assert.ok(similitud("villa de seris", "villa seris") > 70);
});

test("claves base y familias de secciones", async () => {
  const { claveBase } = await import("../public/js/texto.js");
  assert.equal(claveBase("Puerta Real Residencial III"), "puerta real");
  assert.equal(claveBase("Romanza Residencial"), "romanza");
  assert.equal(claveBase("Privadas del Bosque"), "del bosque");
  assert.equal(claveBase("Privada del Bosque"), "del bosque");
  assert.equal(claveBase("Villa de Seris"), "villa de seris");
  const { asignar } = await import("../src/geo.js");
  const cols = [["A", "Romanza Residencial"], ["B", "Puerta Real Residencial"], ["C", "Puerta Real Residencial III"], ["D", "Ley 57"]];
  const porClave = new Map(cols.map(([id, n]) => [claveColonia(n), [id]]));
  const porBase = new Map();
  for (const [id, n] of cols) { const b = claveBase(n); porBase.set(b, [...(porBase.get(b) || []), id]); }
  const ix = { porClave, porAlias: new Map(), porBase, claves: [...porClave.keys()], nombres: [], vacio: false };
  assert.equal(asignar("Romanza", ix).colonia_id, "A");
  assert.equal(asignar("Puerta Real", ix).colonia_id, null);
  assert.equal(asignar("Puerta Real", ix).metodo, "familia_secciones");
  assert.equal(asignar("Ley 57", ix).colonia_id, "D");
});
