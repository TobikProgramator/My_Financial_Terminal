"""The 14 Czech regions (kraje, NUTS 3): names, seats and a schematic tile-map position.

Reference facts only, no statistics. ``map_x``/``map_y`` place each region on a 6 x 3 tile grid, roughly
by geography. Both the ČSÚ adapter and the demo dataset use these ids.
"""

from __future__ import annotations

from app.providers.base import RegionRecord

# id, name, local name, NUTS 3, seat, grid col, grid row
REGIONS = [
    ("PHA", "Prague", "Hlavní město Praha", "CZ010", "Prague", 2, 1),
    ("STC", "Central Bohemia", "Středočeský kraj", "CZ020", "Prague (seat)", 1, 1),
    ("JHC", "South Bohemia", "Jihočeský kraj", "CZ031", "České Budějovice", 1, 2),
    ("PLK", "Plzeň", "Plzeňský kraj", "CZ032", "Plzeň", 0, 2),
    ("KVK", "Karlovy Vary", "Karlovarský kraj", "CZ041", "Karlovy Vary", 0, 1),
    ("ULK", "Ústí nad Labem", "Ústecký kraj", "CZ042", "Ústí nad Labem", 1, 0),
    ("LBK", "Liberec", "Liberecký kraj", "CZ051", "Liberec", 2, 0),
    ("HKK", "Hradec Králové", "Královéhradecký kraj", "CZ052", "Hradec Králové", 3, 0),
    ("PAK", "Pardubice", "Pardubický kraj", "CZ053", "Pardubice", 3, 1),
    ("VYS", "Vysočina", "Kraj Vysočina", "CZ063", "Jihlava", 2, 2),
    ("JMK", "South Moravia", "Jihomoravský kraj", "CZ064", "Brno", 3, 2),
    ("OLK", "Olomouc", "Olomoucký kraj", "CZ071", "Olomouc", 4, 1),
    ("ZLK", "Zlín", "Zlínský kraj", "CZ072", "Zlín", 4, 2),
    ("MSK", "Moravia-Silesia", "Moravskoslezský kraj", "CZ080", "Ostrava", 5, 1),
]

#: NUTS code -> region id; "CZ" (the whole country) maps to itself
BY_NUTS = {r[3]: r[0] for r in REGIONS} | {"CZ": "CZ"}


def region_records(population: dict[str, int] | None = None) -> list[RegionRecord]:
    population = population or {}
    return [RegionRecord(id=r[0], name=r[1], name_local=r[2], nuts_code=r[3], capital_city=r[4],
                         population=population.get(r[0]), map_x=r[5], map_y=r[6]) for r in REGIONS]
