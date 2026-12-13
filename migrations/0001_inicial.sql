-- Observatorio de Gestión Hídrica de Hermosillo: esquema D1 (SQLite)
-- Fechas en ISO 8601. NULL = no publicado / sin información; 0 = observado cero.

CREATE TABLE IF NOT EXISTS boletines (
  boletin_id TEXT PRIMARY KEY,          -- 'AH-' + id WordPress, o 'AH-U' + hash de URL
  wp_id INTEGER,
  url TEXT NOT NULL UNIQUE,
  titulo TEXT, autor TEXT,
  fecha_publicacion TEXT, fecha_modificacion TEXT, fecha_consulta TEXT,
  texto TEXT,                           -- cuerpo extraído del HTML original guardado en R2
  hash TEXT,                            -- SHA-256 del texto normalizado
  hash_html TEXT,                       -- SHA-256 del HTML original
  categoria TEXT, duplicado_de TEXT, alerta_fecha TEXT,
  r2_html TEXT, version INTEGER DEFAULT 1,
  en_api INTEGER DEFAULT 0, en_sitemap INTEGER DEFAULT 0, origen TEXT,
  estado_proceso TEXT DEFAULT 'pendiente', -- pendiente | extraido | error
  error TEXT, intentos INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ix_bol_estado ON boletines(estado_proceso);
CREATE INDEX IF NOT EXISTS ix_bol_fecha ON boletines(fecha_publicacion);

CREATE VIRTUAL TABLE IF NOT EXISTS boletines_fts USING fts5(
  boletin_id UNINDEXED, titulo, texto, tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TABLE IF NOT EXISTS incidencias (
  evento_id TEXT PRIMARY KEY, tipo TEXT, causa TEXT, inicio TEXT, fin TEXT,
  fecha_derivada INTEGER DEFAULT 0, duracion_horas REAL, estado TEXT,
  poblacion_afectada INTEGER, unidad_poblacion TEXT, descripcion TEXT,
  boletines TEXT, fecha_publicacion TEXT, revision TEXT DEFAULT 'pendiente',
  fusionado_en TEXT                     -- no nulo = duplicado absorbido por otro evento
);
CREATE INDEX IF NOT EXISTS ix_inc_fecha ON incidencias(fecha_publicacion);

CREATE TABLE IF NOT EXISTS colonias (
  colonia_id TEXT PRIMARY KEY, nombre_oficial TEXT, clave TEXT, alias TEXT,
  fuente TEXT, version_cartografica TEXT,
  poblacion REAL, vuln_socio REAL, deficit_infra REAL   -- opcionales, vienen del GeoJSON cargado
);
CREATE INDEX IF NOT EXISTS ix_col_clave ON colonias(clave);

CREATE TABLE IF NOT EXISTS alias_colonias (alias TEXT PRIMARY KEY, colonia_id TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS evento_colonia (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  evento_id TEXT, colonia_id TEXT, mencion TEXT, tipo_afectacion TEXT, confianza REAL,
  metodo_geocodificacion TEXT, nivel_geo TEXT, evidencia_id TEXT, boletin_id TEXT,
  sugerencia_colonia_id TEXT, similitud REAL, revision TEXT DEFAULT 'pendiente'
);
CREATE INDEX IF NOT EXISTS ix_ec_evento ON evento_colonia(evento_id);
CREATE INDEX IF NOT EXISTS ix_ec_col ON evento_colonia(colonia_id);
CREATE INDEX IF NOT EXISTS ix_ec_bol ON evento_colonia(boletin_id);

CREATE TABLE IF NOT EXISTS infraestructura (
  infra_id TEXT PRIMARY KEY, tipo TEXT, nombre TEXT, estado TEXT,
  ubicacion TEXT, precision TEXT DEFAULT 'no_localizado', fuente TEXT
);

CREATE TABLE IF NOT EXISTS acciones (
  accion_id TEXT PRIMARY KEY, evento_id TEXT, tipo TEXT, estado TEXT,
  fecha_anuncio TEXT, fecha_ejecucion TEXT, infra_id TEXT, boletin_id TEXT
);

CREATE TABLE IF NOT EXISTS inversiones (
  inversion_id TEXT PRIMARY KEY, accion_id TEXT, importe REAL, moneda TEXT DEFAULT 'MXN',
  alcance TEXT, n_colonias INTEGER, fecha TEXT, tipo_monto TEXT
);

CREATE TABLE IF NOT EXISTS evidencias (
  evidencia_id TEXT PRIMARY KEY, boletin_id TEXT, entidad_id TEXT, tipo_entidad TEXT,
  campo TEXT, valor TEXT, cita_textual TEXT, ubicacion_texto TEXT, url TEXT,
  metodo TEXT, justificacion TEXT, confianza REAL, estado_revision TEXT DEFAULT 'pendiente'
);
CREATE INDEX IF NOT EXISTS ix_ev_bol ON evidencias(boletin_id);
CREATE INDEX IF NOT EXISTS ix_ev_ent ON evidencias(entidad_id);

CREATE TABLE IF NOT EXISTS relaciones (
  entidad_origen TEXT, predicado TEXT, entidad_destino TEXT, evidencia_id TEXT, boletin_id TEXT
);
CREATE INDEX IF NOT EXISTS ix_rel_bol ON relaciones(boletin_id);

CREATE TABLE IF NOT EXISTS revision (boletin_id TEXT, motivo TEXT, resuelto INTEGER DEFAULT 0);

CREATE TABLE IF NOT EXISTS dedup_pendientes (
  evento_a TEXT, evento_b TEXT, tipos_comunes TEXT, lugar_comun INTEGER, similitud REAL, motivo TEXT,
  PRIMARY KEY (evento_a, evento_b)
);

CREATE TABLE IF NOT EXISTS ejecuciones (
  id INTEGER PRIMARY KEY AUTOINCREMENT, inicio TEXT, fin TEXT, tipo TEXT, resumen TEXT
);

CREATE TABLE IF NOT EXISTS solicitudes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, fecha TEXT, url TEXT, estado TEXT, origen TEXT
);

CREATE TABLE IF NOT EXISTS ajustes (k TEXT PRIMARY KEY, v TEXT);

-- Validación manual: anotación de referencia por boletín (muestra estratificada)
CREATE TABLE IF NOT EXISTS validacion (
  boletin_id TEXT PRIMARY KEY, estrato TEXT,
  pred_tipos TEXT, pred_colonias TEXT,        -- predicción al momento de muestrear
  oro_tipos TEXT, oro_colonias TEXT,          -- anotación manual ('|' separa valores; vacío = ninguno)
  anotado_en TEXT, notas TEXT
);
