"""Collect public geographic evidence only, outside the application repository."""

import concurrent.futures
import datetime
import gzip
import hashlib
import json
from pathlib import Path
import sys
import urllib.parse
import urllib.request


ZONES = {
    "metropole": (40, -6, 52, 10),
    "antilles": (12, -64, 19, -59),
    "guyane": (2, -55, 7, -50),
    "reunion_mayotte": (-23, 43, -11, 57),
    "pacifique_ouest": (-30, 155, 1, 180),
    "polynesie": (-28, -158, 0, -130),
    "saint_pierre": (45, -58, 48, -54),
}
SOURCES = {
    "regions-100m-2026.geojson.gz": "https://contours-administratifs-files.data.gouv.fr/2026/geojson/regions-100m.geojson.gz",
    "departements-officiels.json": "https://geo.api.gouv.fr/departements?fields=nom,code,codeRegion",
    "affiliations-2026.pdf": "https://ffessm.fr/uploads/media/docs/0001/16/853a8fde9a394facb79df922ae8d696ee1a0cfa3.pdf",
}
AFFILIATION_PDF_SHA = "20c8ab2a0037f6c8fdcba0feb1ba63237dd438943a2bbd2e07da7a9edb7db82a"


def get(url):
    request = urllib.request.Request(url, headers={
        "Accept": "application/json, */*",
        "User-Agent": "Mozilla/5.0",
        "X-Requested-With": "XMLHttpRequest",
    })
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read(), response.headers.get("Last-Modified")


def collect_zone(item):
    name, (south, west, north, east) = item
    bounds = {"ne": {"lat": north, "lng": east}, "sw": {"lat": south, "lng": west}}
    geometry = urllib.parse.quote(json.dumps(bounds, separators=(",", ":")), safe="")
    url = f"https://rechercheclub.ffessm.fr/clubs-de-plongee/polygon/{geometry}/json?structure=club"
    raw, _ = get(url)
    rows = json.loads(raw)
    records = []
    for row in rows:
        parts = row["name"].split(" - ", 1)
        if len(parts) != 2 or row.get("isSca"):
            continue
        # Keep the displayed number exactly. No names, contact fields or raw responses are stored.
        records.append({"number_raw": parts[0], "public_id": row["id"],
                        "latitude": row["latitude"], "longitude": row["longitude"], "zone": name})
    return {"zone": name, "source_url": url, "source_sha256": hashlib.sha256(raw).hexdigest(),
            "source_row_count": len(rows), "records": records}


def main():
    if len(sys.argv) != 2:
        raise SystemExit("Dossier local de préparation requis")
    target = Path(sys.argv[1]).resolve()
    if target.is_relative_to(Path(__file__).resolve().parents[2]):
        raise SystemExit("Dossier local hors dépôt requis")
    target.mkdir(parents=True, exist_ok=True)
    expected = [target / name for name in ["annuaire-territoire.json", *SOURCES]]
    if any(path.exists() for path in expected):
        raise SystemExit("Les preuves existent déjà ; utiliser un nouveau dossier pour un relevé actualisé.")

    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        zones = list(pool.map(collect_zone, ZONES.items()))
    directory = {"retrieved_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(), "zones": zones}
    downloads = {}
    for filename, url in SOURCES.items():
        content, modified = get(url)
        digest = hashlib.sha256(content).hexdigest()
        if filename == "affiliations-2026.pdf" and (not content.startswith(b"%PDF") or digest != AFFILIATION_PDF_SHA):
            raise RuntimeError("Official affiliation codes PDF changed")
        if filename.endswith(".geojson.gz"):
            assert json.loads(gzip.decompress(content))["type"] == "FeatureCollection"
        elif filename.endswith(".json"):
            assert isinstance(json.loads(content), list)
        downloads[filename] = content
        print(filename, len(content), digest, modified)
    (target / "annuaire-territoire.json").write_text(json.dumps(directory, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    for filename, content in downloads.items():
        (target / filename).write_bytes(content)
    print("zones", [(zone["zone"], zone["source_row_count"], len(zone["records"])) for zone in zones])


if __name__ == "__main__":
    main()
