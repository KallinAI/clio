"""Makes apps/server/src/connect/towns.txt.gz from GeoNames (https://www.geonames.org, CC BY 4.0).

    python3 scripts/towns.py <folder with cities500.txt, admin1CodesASCII.txt and countryInfo.txt>

Every town with 500 people or more, by the square of the map it is in, one
degree a side. It is the same source Immich names photos from, so a town has
one name wherever it comes from. In the file:

    United States|Utah|America/Denver     each region with its timezone, numbered from 0
                                          an empty line
    #37 -113                              a square, by its lower left corner
    Springdale|188|001|1x                 a town, thousandths of a degree from there, and its region in base 36
"""
import collections
import gzip
import math
import pathlib
import sys

# Parts of a town, and what is no town any more.
NO_TOWN = {"PPLX", "PPLH", "PPLQ", "PPLW", "PPLCH"}
CALLED = {"New York City": "New York"}

folder = pathlib.Path(sys.argv[1])
read = lambda name: [line.split("\t") for line in (folder / name).read_text(encoding="utf-8").splitlines() if not line.startswith("#")]
regions = {code: name for code, name, *_ in read("admin1CodesASCII.txt")}
countries = {row[0]: row[4] for row in read("countryInfo.txt")}


def base36(number):
    digits = "0123456789abcdefghijklmnopqrstuvwxyz"
    return digits[number] if number < 36 else base36(number // 36) + digits[number % 36]


squares, where = collections.defaultdict(list), {}
for row in read("cities500.txt"):
    name, latitude, longitude, kind, code, timezone = CALLED.get(row[1], row[1]), float(row[4]), float(row[5]), row[7], row[8], row[17]
    if kind in NO_TOWN or code not in countries or not timezone:
        continue
    region = where.setdefault((countries[code], regions.get(f"{code}.{row[10]}", ""), timezone), len(where))
    up, across = math.floor(latitude), math.floor(longitude)
    part = lambda degrees, corner: f"{min(999, int((degrees - corner) * 1000)):03d}"
    squares[(up, across)].append(f"{name}|{part(latitude, up)}|{part(longitude, across)}|{base36(region)}")

lines = ["|".join(region) for region in where] + [""]
for (up, across), towns in sorted(squares.items()):
    lines += [f"#{up} {across}", *sorted(towns)]
assert not any(line.count("|") not in (0, 2, 3) for line in lines)
out = pathlib.Path(__file__).parent.parent / "apps/server/src/connect/towns.txt.gz"
# No time in it, so that the same source gives the same file.
out.write_bytes(gzip.compress("\n".join(lines).encode(), 9, mtime=0))
print(f"{sum(map(len, squares.values())):,} towns in {len(squares):,} squares and {len(where):,} regions, {out.stat().st_size // 1024:,} KB")
