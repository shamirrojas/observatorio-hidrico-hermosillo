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
| `colonias_hermosillo_inegi_2025_poblacion.geojson` | Anterior + Censo 2020 (RESAGEBURB_26CSV20) + manzanas del Marco Geoestadístico 2025 (26m), con `scripts/poblacion_colonias.py` | POB2020, VULN_SOCIO, DEFICIT_INFRA y componentes | 13/12/2026 |

Los archivos de origen del censo (40 MB) y del Marco Geoestadístico (73 MB) no se guardan aquí por tamaño:
se descargan del INEGI (SCITEL, botón CSV de Sonora; Marco Geoestadístico, descargas por entidad).

### Resultados de la estimación (13/12/2026)
- Manzanas del censo con polígono en el Marco 2025: 16,752 de 16,820 (población cubierta 903,933 de 904,857; 99.9 %).
- Población asignada a colonias: 867,095 (95.8 % del municipio); ciudad de Hermosillo: 831,478 de 855,563 (97.2 %).
  El resto vive en manzanas fuera de los polígonos de colonia o en localidades sin delimitación.
- 40 colonias sin población residente (parques industriales y similares): POB2020 = 0 y variables sociales NULL.
- 71 colonias con menos de 50 habitantes: sus tasas por 1,000 habitantes son inestables.
- DEFICIT_INFRA (viviendas sin agua entubada dentro) casi no varía en Hermosillo: mediana 0 y solo una colonia
  supera 5 %. La dimensión se conserva por especificación, pero su aporte al IVHT es prácticamente nulo.
  PCT_TINACO no sirve como sustituto: es mayor en colonias menos vulnerables (Spearman −0.49).

Para cargar la capa: panel → **Capa de colonias** → archivo `colonias_hermosillo_inegi_2025_poblacion.geojson`;
nombre `NOMBRE`, clave oficial `CVEGEO`, población `POB2020`, vulnerabilidad `VULN_SOCIO`, déficit `DEFICIT_INFRA`;
fuente "INEGI, Delimitación de colonias 2025 + Censo 2020"; versión "11/2025".

Uso de la información del INEGI sujeto a sus Términos de libre uso; citar la fuente.

Límites de GitHub: 25 MB por archivo si lo subes desde el navegador y 100 MB como máximo absoluto.
