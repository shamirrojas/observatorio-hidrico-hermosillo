# Observatorio de Gestión Hídrica de Hermosillo

Aplicación en Cloudflare (Worker + D1 + R2) que implementa la Especificación v1.0 del observatorio. Hace lo siguiente:

- Revisa cada día el portal de [Agua de Hermosillo](https://aguadehermosillo.gob.mx/aguah/) por medio de la API de WordPress y lo contrasta con el sitemap.
- Guarda el HTML original de cada boletín en R2, con su hash SHA-256. Las versiones modificadas se conservan.
- Extrae eventos, causas, fechas, población, montos, infraestructura y colonias mencionadas. Cada dato lleva su cita literal.
- Une los boletines que describen el mismo evento.
- Publica un sitio con mapa por colonia, tendencias, buscador con citas, fichas de evento y descargas en CSV.
- Incluye un panel privado para revisar extracciones, cargar la capa de colonias y medir la precisión con una muestra anotada.

## Arquitectura

```
Cron cada 15 min ─► inventario diario (API WP + sitemap) ─► D1: boletines (pendiente)
                 └► lote de N boletines: HTML → R2 · texto (HTMLRewriter) → D1 + FTS5
                                        → extracción por reglas → georreferenciación → deduplicación
Navegador ─► /            sitio público (Leaflet, Chart.js, Moran/LISA calculados en el navegador)
          ─► /evento.html ficha con evidencias
          ─► /admin.html  panel (sesión firmada con ADMIN_PASSWORD)
          ─► /api/*       JSON y CSV  ·  /original/<id>  copia archivada en modo aislado (sandbox)
```

| Archivo | Función |
|---|---|
| `src/index.js` | Rutas, sesión, API pública, panel, tarea programada |
| `src/adquisicion.js` | robots.txt, inventario, descarga por lotes, R2, texto limpio |
| `src/extraccion.js` | Reglas de extracción (mismo comportamiento que la versión Python) |
| `src/geo.js` | Asignación de menciones a colonias (exacta, alias o sugerencia difusa) |
| `src/consolidar.js` | Deduplicación de eventos |
| `src/indicadores.js` | Frecuencia, recurrencia, tasa, respuesta documentada e IVHT |
| `public/js/colonias.js` | Preparación de la capa de colonias en el navegador |
| `public/js/espacial.js` | Contigüidad Queen, Moran global, LISA con FDR |
| `migrations/0001_inicial.sql` | Esquema de D1 |

## Recursos ya creados en Cloudflare

- D1 `observatorio-hidrico-db` (id en `wrangler.toml`), con el esquema aplicado.
- R2 `observatorio-hidrico`.

## Despliegue desde GitHub (una sola vez)

1. En Cloudflare entra a **Workers & Pages → Create → Import a repository** y elige este repositorio.
2. El nombre del proyecto debe ser `observatorio-hidrico-hermosillo`, igual que en `wrangler.toml`. Deja vacío el *build command*. El *deploy command* es `npx wrangler deploy`. El paso `[build]` de `wrangler.toml` copia Leaflet y Chart.js desde `node_modules`.
3. Cuando termine el primer despliegue, entra a **Settings → Variables and Secrets** y agrega un secreto `ADMIN_PASSWORD` con una contraseña larga.
4. Abre `https://observatorio-hidrico-hermosillo.<tu-subdominio>.workers.dev/admin.html`, entra y pulsa **Revisar portal ahora**. Después pulsa **Procesar un lote**, o espera a la tarea programada.

Cada `git push` a `main` vuelve a desplegar. Si cambias el esquema, agrega una migración nueva y ejecuta `npm run migrar`.

## Carga inicial y límites del plan

- Cada ejecución procesa `LOTE` boletines (8 por defecto) cada 15 minutos. Con unos 460 boletines, la carga inicial tarda alrededor de 15 horas.
- El plan gratuito de Workers da 10 ms de CPU por ejecución. Si en los registros aparece *Exceeded CPU*, baja `LOTE` a 4. Con Workers Paid puedes subirlo a 25 o más.
- Las descargas CSV de tablas grandes (como `evidencias`) pueden rebasar ese límite en el plan gratuito.

## Capa de colonias

1. Consigue la capa oficial (IMPLAN Hermosillo o el Visor SIM Sonora) y revisa su licencia.
2. En QGIS: clic derecho → Exportar → GeoJSON, con CRS **EPSG:4326**. Si quieres tasas e IVHT, agrega antes los campos de población, vulnerabilidad socioeconómica (0 a 1) y déficit de infraestructura (0 a 1). Se calculan por interpolación de área desde AGEB del INEGI. El pipeline de Python lo hace con `ohh sig`.
3. En el panel, en la pestaña **Capa de colonias**, elige el archivo y los campos, y pulsa **Subir y reextraer**. El navegador procesa el archivo. El Worker solo guarda el resultado y reaplica las reglas al texto ya guardado.

## Desarrollo local

```bash
npm install
node test/mock-wp.mjs 8799 &                                 # sitio WordPress simulado (datos sintéticos)
printf 'ADMIN_PASSWORD=prueba-local-123\nBASE_URL=http://127.0.0.1:8799/aguah\nLOTE=20\n' > .dev.vars
npx wrangler d1 migrations apply observatorio-hidrico-db --local
npm run dev                                                  # http://127.0.0.1:8787
npm test                                                     # pruebas de extracción
W=http://127.0.0.1:8787 node test/e2e-local.mjs              # prueba de extremo a extremo
```

## Garantías y limitaciones

- Toda entidad extraída enlaza a una evidencia con cita literal, posición en el texto y URL.
- NULL significa "no publicado"; 0 significa "observado cero". El IVHT es NULL si falta una dimensión. Los pesos (30/25/20/15/10) son preliminares y no están validados.
- La coincidencia difusa de colonias solo sugiere; nunca asigna.
- Los montos ligados a varias colonias no se reparten entre ellas.
- Los boletines registran lo comunicado, no todo lo ocurrido. El sitio actual comienza en 2019.
- La precisión de la extracción no se conoce hasta anotar la muestra en el panel (pestaña Validación).
- El análisis cartográfico avanzado (interpolación AGEB→colonia, Getis-Ord, mapas de impresión en QGIS) vive en el pipeline de Python que acompaña al proyecto.
