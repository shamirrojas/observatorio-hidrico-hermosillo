"""Prepara la capa de colonias del INEGI (Delimitación de colonias y otros asentamientos humanos) para el panel.

Uso:  python3 scripts/preparar_colonias_inegi.py <carpeta con 26as.shp> <salida.geojson> [cve_mun=030]

Decisiones (documentadas también en la salida, propiedad NOTA):
1. Filtra el municipio y repara geometrías inválidas (make_valid).
2. Tipo AMPLIACIÓN -> nombre "Ampliación <nombre>" (así aparecen en los boletines y en el catálogo son homónimos).
3. Si un nombre se repite y uno de los polígonos es PRIVADA, CONDOMINIO, NINGUNO o ZONA INDUSTRIAL,
   ese polígono lleva el tipo entre paréntesis: "Casa Blanca (privada)".
4. Nombres repetidos que comparten código postal o están a <= 150 m se unen en un solo polígono
   (son secciones de la misma colonia). El ID es la menor cvegeo del grupo.
5. Los homónimos restantes se conservan separados: el sistema los marca como ambiguos y van a revisión.
6. Reproyecta a EPSG:4326 y redondea a 6 decimales (~0.1 m) para que los vértices compartidos coincidan.
"""
import json
import sys
from pathlib import Path

import geopandas as gpd
import pandas as pd
from shapely.ops import unary_union
from shapely.validation import make_valid

SUFIJO = {"PRIVADA": "privada", "CONDOMINIO": "condominio", "NINGUNO": "sin tipo", "ZONA INDUSTRIAL": "zona industrial"}


def redondear(coords):
    if isinstance(coords[0], (int, float)):
        return [round(coords[0], 6), round(coords[1], 6)]
    return [redondear(c) for c in coords]


def main(carpeta, salida, mun="030"):
    g = gpd.read_file(Path(carpeta) / "26as.shp")
    h = g[g.cve_mun == mun].copy()
    reparadas = int((~h.geometry.is_valid).sum())
    h["geometry"] = h.geometry.apply(lambda x: x if x.is_valid else make_valid(x))
    h["nombre"] = h.nom_asen.str.strip()
    amp = h.tipo.str.upper().str.startswith("AMPLIACI")
    h.loc[amp, "nombre"] = "Ampliación " + h.loc[amp, "nombre"]
    rep = h.groupby(["cve_loc", "nombre"]).nombre.transform("size") > 1
    for t, suf in SUFIJO.items():
        m = rep & (h.tipo.str.upper() == t)
        h.loc[m, "nombre"] = h.loc[m, "nombre"] + f" ({suf})"

    filas, unidos = [], []
    for (loc, nombre), grp in h.groupby(["cve_loc", "nombre"], sort=True):
        if len(grp) == 1:
            r = grp.iloc[0]
            filas.append({"CVEGEO": r.cvegeo, "NOMBRE": nombre, "TIPO": r.tipo, "CP": r.cp, "LOC": loc, "SECCIONES": 1,
                          "ACTUALIZADO": r.fecha_act, "geometry": r.geometry})
            continue
        geoms = list(grp.geometry)
        dist = max(geoms[i].distance(geoms[j]) for i in range(len(geoms)) for j in range(i + 1, len(geoms)))
        if grp.cp.nunique() == 1 or dist <= 150:
            filas.append({"CVEGEO": sorted(grp.cvegeo)[0], "NOMBRE": nombre, "TIPO": "|".join(sorted(set(grp.tipo))),
                          "CP": "|".join(sorted(set(grp.cp))), "LOC": loc, "SECCIONES": len(grp),
                          "ACTUALIZADO": grp.fecha_act.max(), "geometry": unary_union(geoms)})
            unidos.append(f"{nombre} ({len(grp)} secciones, {dist:.0f} m)")
        else:
            for _, r in grp.iterrows():
                filas.append({"CVEGEO": r.cvegeo, "NOMBRE": nombre, "TIPO": r.tipo, "CP": r.cp, "LOC": loc, "SECCIONES": 1,
                              "ACTUALIZADO": r.fecha_act, "geometry": r.geometry})
    out = gpd.GeoDataFrame(filas, crs=h.crs).to_crs("EPSG:4326")
    fc = json.loads(out.to_json(drop_id=True))
    for f in fc["features"]:
        f["geometry"]["coordinates"] = redondear(f["geometry"]["coordinates"])
    Path(salida).write_text(json.dumps(fc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    homonimos = out[out.duplicated(["LOC", "NOMBRE"], keep=False)].NOMBRE.unique().tolist()
    resumen = {"poligonos_origen": len(h), "colonias_salida": len(out), "geometrias_reparadas": reparadas,
               "unidas": unidos, "homonimos_restantes": homonimos, "bytes": Path(salida).stat().st_size}
    print(json.dumps(resumen, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main(*sys.argv[1:])
