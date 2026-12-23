"""Makes apps/server/src/connect/bigCities.ts from GeoNames (https://www.geonames.org, CC BY 4.0).

    python3 scripts/big-cities.py <folder with cities15000.txt, admin1CodesASCII.txt and countryInfo.txt>

A city reaches further the more people live in it. Towns in its reach are in
the list too when they are large enough to have a name of their own. Districts
are not, or central London would be "City of Westminster".
"""
import math
import pathlib
import sys

BIG, TOWN = 300_000, 100_000
# City limits are wide here, so the same number of people reaches further.
WIDE = {"US", "CA"}
# Called a town or a city, but nobody who was there says so.
PART_OF_ANOTHER = {
    ("US", "New York", name) for name in ("Manhattan", "Brooklyn", "Queens", "The Bronx", "Staten Island")
} | {("US", "Nevada", name) for name in ("Paradise", "Spring Valley", "Enterprise", "Sunrise Manor")}
# Small or close, and still never called after the city next to it.
OWN_NAME = {("US", "Florida", "Miami Beach"), ("US", "California", "Santa Monica"), ("US", "Massachusetts", "Cambridge")}
CALLED = {"New York City": "New York"}


def distance(a, b):
    """Kilometres."""
    rad = math.radians
    h = math.sin(rad(b["lat"] - a["lat"]) / 2) ** 2 + math.cos(rad(a["lat"])) * math.cos(rad(b["lat"])) * math.sin(rad(b["lng"] - a["lng"]) / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))


def reach(city):
    millions = city["people"] / 1_000_000
    return min(18, 6 + 6 * math.sqrt(millions) if city["code"] in WIDE else 5 + 4.2 * math.sqrt(millions))


def is_district(town, city):
    """Close to the middle of a city many times its size, or right on top of another one."""
    away = distance(town, city)
    return away < 3 or (away < reach(city) / 2 and city["people"] >= 5 * town["people"])


folder = pathlib.Path(sys.argv[1])
read = lambda name: [line.split("\t") for line in (folder / name).read_text(encoding="utf-8").splitlines() if not line.startswith("#")]
regions = {code: name for code, name, *_ in read("admin1CodesASCII.txt")}
countries = {row[0]: row[4] for row in read("countryInfo.txt")}

towns = []
for row in read("cities15000.txt"):
    code, kind, people, region = row[8], row[7], int(row[14] or 0), regions.get(f"{row[8]}.{row[10]}", "")
    key = (code, region, row[1])
    # The codes for a section of a place, a historical one, and the like.
    if kind in ("PPLX", "PPLH", "PPLL", "PPLQ", "PPLW") or key in PART_OF_ANOTHER or (people < TOWN and key not in OWN_NAME):
        continue
    towns.append({"name": CALLED.get(row[1], row[1]), "region": region, "code": code, "lat": float(row[4]), "lng": float(row[5]), "people": people, "own": key in OWN_NAME})

kept = []
for town in sorted(towns, key=lambda town: -town["people"]):
    near = [city for city in kept if city["code"] == town["code"] and abs(city["lat"] - town["lat"]) < 0.4 and distance(town, city) <= reach(city)]
    if not town["own"] and (any(is_district(town, city) for city in near) or (town["people"] < BIG and not near)):
        continue
    kept.append(town)

lines = [f"{c['name']}|{c['region']}|{countries[c['code']]}|{c['lat']:.3f}|{c['lng']:.3f}|{reach(c):.1f}" for c in sorted(kept, key=lambda c: (countries[c["code"]], c["region"], c["name"]))]
assert not any("`" in line or "$" in line or "\\" in line for line in lines)
out = pathlib.Path(__file__).parent.parent / "apps/server/src/connect/bigCities.ts"
out.write_text(
    f'''/**
 * {len(kept):,} cities, each with its region, its country, where its middle is and how many kilometres it reaches.
 * Made by scripts/big-cities.py from GeoNames (https://www.geonames.org), which is licensed under CC BY 4.0.
 */
export const BIG_CITIES = `
'''
    + "\n".join(lines)
    + "\n`;\n",
    encoding="utf-8",
)
print(len(kept), "cities,", out.stat().st_size // 1024, "KB")
