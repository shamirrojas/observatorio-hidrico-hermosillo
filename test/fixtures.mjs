// Boletines SINTÉTICOS para pruebas (colonias "Prueba NN"). No son datos del observatorio.
export const TEXTOS = {
  101: ["2025-01-13T10:00:00", "[PRUEBA] Suspensión programada",
    ["Agua de Hermosillo informa que el próximo martes 14 de enero, de las 8:00 a las 18:00 horas, se suspenderá el servicio en las colonias Prueba 01, Prueba 02 y Prueba 03 debido a trabajos de interconexión en el Pozo Victoria 5.",
     "Se recomienda a la población almacenar agua."]],
  102: ["2025-01-15T09:00:00", "[PRUEBA] Restablecen servicio",
    ["Agua de Hermosillo informa que quedó restablecido el servicio en las colonias Prueba 01, Prueba 02 y Prueba 03 tras concluir los trabajos de interconexión en el Pozo Victoria 5, luego de la suspensión del servicio."]],
  103: ["2025-07-02T12:00:00", "[PRUEBA] Fuga y rehabilitación de colector",
    ["Personal de Agua de Hermosillo atiende una fuga en la línea de 12 pulgadas que dejó sin agua a la colonia Prueba 10.",
     "Además, con una inversión de 2.5 millones de pesos se rehabilitará el colector Bachoco en la colonia Prueba 11."]],
  104: ["2025-08-20T08:00:00", "[PRUEBA] Descuento en recargos",
    ["Agua de Hermosillo ofrece 100% de descuento en recargos. Los usuarios pueden acudir a las oficinas ubicadas en la colonia Prueba 20."]],
  105: ["2025-08-21T08:00:00", "[PRUEBA] Baja presión",
    ["Debido a una falla eléctrica de CFE en el rebombeo Norte, 3,500 usuarios de la colonia Prueba 05 presentan baja presión.",
     "El servicio se normalizará en cuanto se restablezca la energía."]],
  106: ["2025-08-22T08:00:00", "[PRUEBA] Descuento en recargos (reenvío)",
    ["Agua de Hermosillo ofrece 100% de descuento en recargos. Los usuarios pueden acudir a las oficinas ubicadas en la colonia Prueba 20."]],
};

export function boletin(id) {
  const [fecha, titulo, ps] = TEXTOS[id];
  return { boletin_id: `AH-${id}`, url: `https://ejemplo.test/prueba-${id}/`, titulo, fecha_publicacion: fecha, texto: ps.join("\n\n") };
}
