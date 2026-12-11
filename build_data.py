import json
import os
import geopandas as gpd
from shapely.ops import unary_union

os.makedirs("data", exist_ok=True)

gdf = gpd.read_file("zip://IA_counties.zip").to_crs(epsg=26915)

minx, miny, maxx, maxy = gdf.total_bounds
width, height, pad = 800, 520, 24
scale = min((width - 2 * pad) / (maxx - minx), (height - 2 * pad) / (maxy - miny))

def project(x, y):
    px = pad + (x - minx) * scale
    py = height - pad - (y - miny) * scale
    return [round(px, 1), round(py, 1)]

def geom_to_rings(geom):
    polys = [geom] if geom.geom_type == "Polygon" else list(geom.geoms)
    return [[project(x, y) for x, y in p.exterior.coords] for p in polys]

def extract_lines(geom):
    if geom.is_empty:
        return []
    if geom.geom_type == "LineString":
        return [geom]
    if geom.geom_type in ("MultiLineString", "GeometryCollection"):
        out = []
        for g in geom.geoms:
            out.extend(extract_lines(g))
        return out
    return []

neighbors = {i: [] for i in range(len(gdf))}
borders = []

for i in range(len(gdf)):
    geom_i = gdf.geometry.iloc[i]
    for j in range(i + 1, len(gdf)):
        geom_j = gdf.geometry.iloc[j]
        if geom_i.touches(geom_j):
            neighbors[i].append(j)
            neighbors[j].append(i)
            shared = geom_i.intersection(geom_j)
            lines = extract_lines(shared.simplify(350))
            if lines:
                borders.append({
                    "a": i,
                    "b": j,
                    "len": round(sum(l.length for l in lines) / 1000.0, 3),
                    "lines": [[project(x, y) for x, y in l.coords] for l in lines]
                })

for i in range(len(gdf)):
    geom_i = gdf.geometry.iloc[i]
    nbr_union = unary_union([gdf.geometry.iloc[j] for j in neighbors[i]])
    outer = geom_i.boundary.difference(nbr_union)
    lines = extract_lines(outer.simplify(350))
    if lines:
        borders.append({
            "a": i,
            "b": -1,
            "len": round(sum(l.length for l in lines) / 1000.0, 3),
            "lines": [[project(x, y) for x, y in l.coords] for l in lines]
        })

units = []
enacted = []
for idx, row in gdf.iterrows():
    geom_simp = row.geometry.simplify(tolerance=350, preserve_topology=True)
    c = row.geometry.centroid
    units.append({
        "id": int(idx),
        "code": str(row["GEOID10"]),
        "name": f"{row['NAME10']} County",
        "pop": int(row["TOTPOP"]),
        "blue": int(row["PRES16D"]),
        "red": int(row["PRES16R"]),
        "area": round(float(row.geometry.area) / 1e6, 2),
        "rings": geom_to_rings(geom_simp),
        "centroid": project(c.x, c.y),
        "neighbors": neighbors[idx]
    })
    enacted.append(int(row["CD"]))

dataset = {
    "meta": {
        "name": "Iowa Congressional Redistricting (MGGG / MEDSL)",
        "districts": 4,
        "viewBox": [0, 0, width, height]
    },
    "presets": {
        "enacted": {
            "label": "Enacted Map",
            "assignments": enacted
        }
    },
    "units": units,
    "borders": borders
}

with open("data/precincts.json", "w", encoding="utf-8") as f:
    json.dump(dataset, f)

print(f"Wrote data/precincts.json ({len(units)} counties, {len(borders)} borders)")