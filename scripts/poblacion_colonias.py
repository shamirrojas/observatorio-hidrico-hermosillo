"""Población y variables socioeconómicas por colonia (Censo 2020 → manzanas del Marco Geoestadístico → colonias INEGI).

Uso: python3 scripts/poblacion_colonias.py <colonias.geojson> <26m.shp> <RESAGEBURB_26CSV20.csv> <salida.geojson> [mun=030]

Método
- Población: por manzana (dato censal exacto). Cada manzana se reparte entre las colonias que toca, en proporción
  al área de intersección (casi todas caen completas en una sola colonia).
- Variables socioeconómicas: se toman por AGEB urbana (menos valores reservados '*' que por manzana). Cada manzana
  hereda los valores de su AGEB y la colonia es el promedio ponderado por la población de sus manzanas.
  Los valores reservados '*' y 'N/D' son NULL; nunca se imputan. COB_SOCIO = fracción de población con dato.
- Indicadores:
    PCT_SIN_SS   = 1 - PDER_SS / POBTOT                    (población sin afiliación a servicios de salud)
    GRAPROES     = grado promedio de escolaridad
    PCT_SIN_AGUA = 1 - VPH_AGUADV / VIVPAR_HAB             (viviendas sin agua entubada dentro de la vivienda)
    PCT_TINACO   = VPH_TINACO / VIVPAR_HAB                 (almacenamiento: adaptación a intermitencia; descriptivo)
    VULN_SOCIO   = promedio de min-max(PCT_SIN_SS) y min-max(max(GRAPROES) - GRAPROES) entre colonias con población
    DEFICIT_INFRA= PCT_SIN_AGUA
- Colonias sin población residente (parques industriales, etc.) quedan con POB2020 = 0 y variables sociales NULL.
"""
import json
import sys

import geopandas as gpd
import numpy as np
import pandas as pd


def num(s):
    return pd.to_numeric(s.replace({"*": None, "N/D": None}), errors="coerce")


def main(ruta_col, ruta_mz, ruta_censo, salida, mun="030"):
    col = gpd.read_file(ruta_col)
    mz = gpd.read_file(ruta_mz, where=f"CVE_MUN='{mun}'")
    crs = mz.crs
    col = col.to_crs(crs)
    c = pd.read_csv(ruta_censo, dtype=str, encoding="utf-8-sig")
    c = c[c.MUN == mun]
    cm = c[c.MZA != "000"].copy()
    cm["CVEGEO"] = cm.ENTIDAD + cm.MUN + cm.LOC + cm.AGEB + cm.MZA
    cm["POB"] = num(cm.POBTOT)
    ca = c[(c.MZA == "000") & (c.AGEB != "0000")].copy()
    ca["CVE_AGEB_FULL"] = ca.ENTIDAD + ca.MUN + ca.LOC + ca.AGEB
    for v in ["POBTOT", "PDER_SS", "GRAPROES", "VIVPAR_HAB", "VPH_AGUADV", "VPH_TINACO"]:
        ca[v] = num(ca[v])
    ca["PCT_SIN_SS"] = (1 - ca.PDER_SS / ca.POBTOT).where(ca.POBTOT > 0)
    ca["PCT_SIN_AGUA"] = (1 - ca.VPH_AGUADV / ca.VIVPAR_HAB).where(ca.VIVPAR_HAB > 0).clip(0, 1)
    ca["PCT_TINACO"] = (ca.VPH_TINACO / ca.VIVPAR_HAB).where(ca.VIVPAR_HAB > 0).clip(0, 1)

    mz = mz.merge(cm[["CVEGEO", "POB"]], on="CVEGEO", how="left")
    mz["CVE_AGEB_FULL"] = mz.CVEGEO.str[:13]
    mz = mz.merge(ca[["CVE_AGEB_FULL", "PCT_SIN_SS", "GRAPROES", "PCT_SIN_AGUA", "PCT_TINACO"]], on="CVE_AGEB_FULL", how="left")
    mz = mz[mz.POB.notna()].copy()
    mz["area_mz"] = mz.area
    inter = gpd.overlay(mz, col[["CVEGEO", "geometry"]].rename(columns={"CVEGEO": "COL"}), how="intersection", keep_geom_type=True)
    inter["w"] = (inter.area / inter.area_mz).clip(0, 1)
    inter["p"] = inter.POB * inter.w

    filas = []
    for cid, g in inter.groupby("COL"):
        fila = {"CVEGEO": cid, "POB2020": round(g.p.sum(), 1)}
        for v in ["PCT_SIN_SS", "GRAPROES", "PCT_SIN_AGUA", "PCT_TINACO"]:
            ok = g[v].notna() & (g.p > 0)
            fila[v] = float(np.average(g.loc[ok, v], weights=g.loc[ok, "p"])) if g.loc[ok, "p"].sum() > 0 else None
            fila[f"COB_{v}"] = float(g.loc[ok, "p"].sum() / g.p.sum()) if g.p.sum() > 0 else None
        filas.append(fila)
    est = pd.DataFrame(filas)
    out = col.merge(est, on="CVEGEO", how="left")
    out["POB2020"] = out.POB2020.fillna(0)
    sin_pob = out.POB2020 <= 0
    for v in ["PCT_SIN_SS", "GRAPROES", "PCT_SIN_AGUA", "PCT_TINACO"]:
        out.loc[sin_pob, v] = None

    def mm(s):
        return (s - s.min()) / (s.max() - s.min())
    out["VULN_SOCIO"] = pd.concat([mm(out.PCT_SIN_SS), mm(out.GRAPROES.max() - out.GRAPROES)], axis=1).mean(axis=1, skipna=False)
    out["DEFICIT_INFRA"] = out.PCT_SIN_AGUA
    out["COB_SOCIO"] = out[["COB_PCT_SIN_SS", "COB_GRAPROES"]].min(axis=1)
    keep = ["CVEGEO", "NOMBRE", "TIPO", "CP", "LOC", "SECCIONES", "ACTUALIZADO", "POB2020", "VULN_SOCIO", "DEFICIT_INFRA",
            "PCT_SIN_SS", "GRAPROES", "PCT_SIN_AGUA", "PCT_TINACO", "COB_SOCIO", "geometry"]
    out = out[keep].to_crs("EPSG:4326")
    for v in ["VULN_SOCIO", "DEFICIT_INFRA", "PCT_SIN_SS", "GRAPROES", "PCT_SIN_AGUA", "PCT_TINACO", "COB_SOCIO"]:
        out[v] = out[v].round(4)
    fc = json.loads(out.to_json(drop_id=True, na="null"))

    def red(c):
        return [round(c[0], 6), round(c[1], 6)] if isinstance(c[0], (int, float)) else [red(x) for x in c]
    for f in fc["features"]:
        f["geometry"]["coordinates"] = red(f["geometry"]["coordinates"])
    open(salida, "w", encoding="utf-8").write(json.dumps(fc, ensure_ascii=False, separators=(",", ":")))

    pob_mun_mz = cm.POB.sum()
    pob_geo = mz.POB.sum()
    res = {
        "manzanas_censo_con_poblacion": int((cm.POB > 0).sum()),
        "manzanas_con_poligono": int(len(mz)),
        "poblacion_censo_manzanas": float(pob_mun_mz),
        "poblacion_con_poligono": float(pob_geo),
        "poblacion_asignada_a_colonias": float(out.POB2020.sum()),
        "pct_poblacion_en_colonias": round(100 * out.POB2020.sum() / pob_mun_mz, 2),
        "colonias": int(len(out)), "colonias_sin_poblacion": int(sin_pob.sum()),
        "colonias_con_vuln": int(out.VULN_SOCIO.notna().sum()), "colonias_con_deficit": int(out.DEFICIT_INFRA.notna().sum()),
        "ciudad_loc0001_asignada": float(out[out.LOC == "0001"].POB2020.sum()),
    }
    print(json.dumps(res, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main(*sys.argv[1:])
