"""Makes apps/server/src/connect/towns.txt.gz from GeoNames (https://www.geonames.org, CC BY 4.0).

    python3 scripts/towns.py <folder with cities500.txt, US.txt, admin1CodesASCII.txt and countryInfo.txt>

Every town with 500 people or more, by the square of the map it is in, one
degree a side. It is the same source Immich names photos from, so a town has
one name wherever it comes from. In the file:

    United States|Utah|America/Denver|1   each region with its timezone, numbered from 0. The 1 is for those that people name
                                          an empty line
    #37 -113                              a square, by its lower left corner
    Springdale|188|001|1x                 a town, thousandths of a degree from there, and its region in base 36
    Springdale|704|495|1x|                the same for a part of a town that is called like another one

Those parts are there for what people write: whoever lives in Chicago and has
"tacos in Pilsen" was not in Czechia. US.txt has many more of them.
"""
import collections
import gzip
import math
import pathlib
import sys
import unicodedata

PART = "PPLX"
# Parts of a town, and what is no town any more.
NO_TOWN = {PART, "PPLH", "PPLQ", "PPLW", "PPLCH"}
CALLED = {"New York City": "New York"}
# Next to the town of its name, a part says nothing new.
NEXT_TO_KM = 30
# "A week in Utah", or in Tuscany. Portland is a region too, in Jamaica, and Savannah one in Ghana.
STATES, MANY_TOWNS = {"US", "CA", "AU"}, 100

folder = pathlib.Path(sys.argv[1])
read = lambda name: (line.rstrip("\n").split("\t") for line in (folder / name).open(encoding="utf-8") if not line.startswith("#"))
regions = {code: name for code, name, *_ in read("admin1CodesASCII.txt")}
countries = {row[0]: row[4] for row in read("countryInfo.txt")}


def base36(number):
    digits = "0123456789abcdefghijklmnopqrstuvwxyz"
    return digits[number] if number < 36 else base36(number // 36) + digits[number % 36]


def distance(a, b):
    """Kilometres."""
    rad = math.radians
    h = math.sin(rad(b[0] - a[0]) / 2) ** 2 + math.cos(rad(a[0])) * math.cos(rad(b[0])) * math.sin(rad(b[1] - a[1]) / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))


def letters(name):
    """Lake View is Lakeview."""
    return "".join(letter for letter in unicodedata.normalize("NFD", name) if not unicodedata.combining(letter) and letter not in ". ").lower()


squares, where, size = collections.defaultdict(list), {}, collections.Counter()
region_of = lambda row: (countries[row[8]], regions.get(f"{row[8]}.{row[10]}", ""), row[17])


def put(row, name, mark=""):
    latitude, longitude, region = float(row[4]), float(row[5]), where[region_of(row)]
    up, across = math.floor(latitude), math.floor(longitude)
    part = lambda degrees, corner: f"{min(999, int((degrees - corner) * 1000)):03d}"
    squares[(up, across)].append(f"{name}|{part(latitude, up)}|{part(longitude, across)}|{base36(region)}{mark}")


towns, parts = collections.defaultdict(list), {}
for row in read("cities500.txt"):
    if row[8] not in countries or not row[17]:
        continue
    if row[7] == PART:
        parts[row[0]] = row
    if row[7] in NO_TOWN:
        continue
    name = CALLED.get(row[1], row[1])
    where.setdefault(region_of(row), len(where))
    size[region_of(row)[:2]] += MANY_TOWNS if row[8] in STATES else 1
    put(row, name)
    towns[letters(name)].append((name, (float(row[4]), float(row[5]))))
parts |= {row[0]: row for row in read("US.txt") if row[7] == PART}
for row in parts.values():
    if row[8] not in countries or region_of(row) not in where:
        continue
    others = towns.get(letters(row[1]), [])
    if all(distance((float(row[4]), float(row[5])), spot) > NEXT_TO_KM for _, spot in others):
        for name in {name for name, _ in others}:
            put(row, name, "|")

lines = ["|".join(region) + ("|1" if size[region[:2]] >= MANY_TOWNS else "") for region in where] + [""]
for (up, across), its in sorted(squares.items()):
    lines += [f"#{up} {across}", *sorted(its)]
assert not any(line.count("|") not in (0, 2, 3, 4) for line in lines)
out = pathlib.Path(__file__).parent.parent / "apps/server/src/connect/towns.txt.gz"
# No time in it, so that the same source gives the same file.
out.write_bytes(gzip.compress("\n".join(lines).encode(), 9, mtime=0))
marked = sum(line.count("|") == 4 for line in lines)
print(f"{sum(map(len, squares.values())) - marked:,} towns and {marked:,} parts of towns in {len(squares):,} squares and {len(where):,} regions, {out.stat().st_size // 1024:,} KB")
