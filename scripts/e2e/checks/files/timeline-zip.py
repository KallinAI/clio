"""Packs what timeline.mts wrote into zip files, the way Google sent them: python3 timeline-zip.py <folder>"""
import json, sys, zipfile
out = sys.argv[1]
MONTHS = ["JANUARY","FEBRUARY","MARCH","APRIL","MAY","JUNE","JULY","AUGUST","SEPTEMBER","OCTOBER","NOVEMBER","DECEMBER"]
months = json.load(open(f"{out}/months.json"))
folder = "Takeout/Location History (Timeline)"
def write(name, which):
    with zipfile.ZipFile(f"{out}/{name}", "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr(f"{folder}/Records.json", json.dumps({"locations": [{"latitudeE7": 1, "longitudeE7": 2}]}))
        z.writestr(f"{folder}/Settings.json", "{}")
        for month, its in which:
            year, number = month.split("-")
            z.writestr(f"{folder}/Semantic Location History/{year}/{year}_{MONTHS[int(number)-1]}.json", json.dumps(its))
write("takeout-001.zip", [m for m in months if m[0] < "2019"])
write("takeout-002.zip", [m for m in months if m[0] >= "2019"])
with zipfile.ZipFile(f"{out}/no-timeline.zip", "w") as z:
    z.writestr("Takeout/Keep/note.json", "{}")
json.dump({"locations": [{"latitudeE7": 419484000, "longitudeE7": -876553000, "timestampMs": "1714789500000"}]}, open(f"{out}/Records.json", "w"))
