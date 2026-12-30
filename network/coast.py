"""Optional rebuild of the bundled coastline from QGIS Natural Earth data (GDAL)."""
from osgeo import ogr
import json,sys
from pathlib import Path
ogr.UseExceptions()
db=ogr.Open(sys.argv[1] if len(sys.argv)>1 else '/usr/share/qgis/resources/data/world_map.gpkg')
rect=ogr.CreateGeometryFromWkt('POLYGON ((15 -22,145 -22,145 65,15 65,15 -22))')
def parts(g):
    if g.GetGeometryName()=='POLYGON':
        if g.Area()>.001: yield g
    else:
        for p in g: yield from parts(p)
water=ogr.Geometry(ogr.wkbMultiPolygon)
l=db.GetLayerByName('countries')
l.SetSpatialFilter(rect)
for f in l:
    for p in parts(f.geometry().MakeValid().Intersection(rect)): water.AddGeometry(p)
land=water.UnionCascaded().SimplifyPreserveTopology(.023)
def ring(points):
    return [[round(x,3),round(y,3)] for x,y,*_ in points.GetPoints()]
result=[ring(g.GetGeometryRef(0)) for g in parts(land) if g.Area()>.008]
regions=[]
l=db.GetLayerByName('states_provinces')
l.SetSpatialFilterRect(55,4,110,44)
for f in l:
    for p in parts(f.geometry().MakeValid().SimplifyPreserveTopology(.038)):
        if p.Area()>.15:
            regions.append(ring(p.GetGeometryRef(0)))
dest=Path(__file__).resolve().parent.parent/'frontend/src/coast.json'
dest.write_text(json.dumps(dict(land=result,lines=regions),separators=(',',':')))
print(dest.stat().st_size)
