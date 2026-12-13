# Cartografía de entrada

Aquí van las capas originales tal como se descargan de la fuente (por ejemplo, el .zip del INEGI).
Esta carpeta **no se publica** en el sitio: el Worker solo sirve `public/`.

Lo que se sube aquí se procesa fuera del Worker (reproyección a EPSG:4326, filtro del municipio 030,
reparación de geometrías) y el resultado se carga en el panel, pestaña **Capa de colonias**.

Para cada archivo anota abajo la fuente, la versión y la fecha de descarga.

| Archivo | Fuente | Versión | Descargado |
|---|---|---|---|
| `26_sonora_dcah_2025.zip` | INEGI, Delimitación de colonias y otros asentamientos humanos 2025, Sonora (capa AS). Hermosillo: Dirección de Catastro | Corte cartográfico dic. 2024; Hermosillo actualizado 11/2025 | 13/12/2026 |
| `colonias_hermosillo_inegi_2025.geojson` | Derivado del anterior con `scripts/preparar_colonias_inegi.py` (municipio 030, EPSG:4326) | 775 colonias de 783 polígonos | 13/12/2026 |

Para cargar la capa: panel → **Capa de colonias** → archivo `colonias_hermosillo_inegi_2025.geojson`;
campo de nombre `NOMBRE`, clave oficial `CVEGEO`; fuente "INEGI, Delimitación de colonias 2025"; versión "11/2025".

Uso de la información del INEGI sujeto a sus Términos de libre uso; citar la fuente.

Límites de GitHub: 25 MB por archivo si lo subes desde el navegador y 100 MB como máximo absoluto.
