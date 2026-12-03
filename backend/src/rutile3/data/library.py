"""Source inventory and managed reference uploads for the Data screen."""
from base64 import b64decode, b64encode
import csv
from io import StringIO
import json
from math import isfinite
from pathlib import Path, PureWindowsPath
import re

from rutile3.data.catalog import checksum
from rutile3.data.processing import FAMILY_SOURCES, declared_elements, find_companion, physical_source_path
from rutile3.data.relationships import register_diagram
from rutile3.data.workflow import SUFFIXES
from rutile3.domain.microstructure import Microstructure
from rutile3.jobs.storage import read_json, write_json


REFERENCE_SUFFIXES = {".json", ".csv", ".tsv"}
CONTENT_ID = re.compile(r"[a-f0-9]{64}")


def reference_metadata(name, raw):
    suffix = Path(name).suffix.lower()
    if suffix not in REFERENCE_SUFFIXES or not raw or len(raw) > 10 * 1024 * 1024:
        raise ValueError("Choose a nonempty JSON, CSV, or TSV file of at most 10 MiB.")
    content = raw.decode("utf-8-sig")
    if suffix == ".json":
        record = json.loads(content)
        if not isinstance(record, dict):
            raise ValueError("Choose a Rutile phase-diagram export or a microstructure record.")
        if record.get("kind") == "microstructure":
            if len(raw) > 128 * 1024:
                raise ValueError("Choose a microstructure record of at most 128 KiB.")
            microstructure = Microstructure.model_validate(record)
            return {"kind": "microstructure", "detail": microstructure.matrix_phase}
        settings = record.get("settings")
        components = settings.get("components") if isinstance(settings, dict) else None
        if (isinstance(components, list) and len(components) == 2 and
                all(isinstance(element, str) and re.fullmatch(r"[A-Z]{1,2}", element) for element in components) and
                all(isinstance(record.get(field), list) and record[field] for field in ("x", "temperatures", "cells")) and
                isinstance(record.get("boundaries"), dict) and isinstance(record.get("provenance"), dict)):
            return {"kind": "phase_diagram", "elements": components, "detail": "Rutile binary result"}
        raise ValueError("Choose a Rutile phase-diagram export or a microstructure record.")
    rows = csv.reader(StringIO(content), delimiter="\t" if suffix == ".tsv" else ",")
    header = next(rows, [])
    if len(header) < 2 or not next(rows, None):
        raise ValueError("Choose a table with at least two columns and a data row.")
    return {"kind": "reference_table", "detail": f"{len(header)} columns"}


def index_reference_diagram(catalog, key, name, value):
    settings = value["settings"]
    components = settings["components"]
    conditions = [settings.get(field) for field in ("temperature_min", "temperature_max", "pressure")]
    if (len(set(components)) == 2 and all(isinstance(item, (int, float)) and isfinite(item) for item in conditions)
            and 0 < conditions[0] < conditions[1] and conditions[2] > 0
            and all(isinstance(settings.get(field), int) and settings[field] > 0
                    for field in ("composition_points", "temperature_points"))
            and all(isinstance(cell, dict) and isinstance(cell.get("phases"), list) for cell in value["cells"])):
        register_diagram(catalog, key, name, value, reference=True)


def index_reference_diagrams(catalog):
    with catalog.connect() as db:
        indexed = {row["id"] for row in db.execute("SELECT id FROM binary_diagrams")}
    for path in (catalog.workspace / "imports" / "references").glob("*.json"):
        if path.stem in indexed or not CONTENT_ID.fullmatch(path.stem):
            continue
        try:
            record = read_json(path)
            if isinstance(record, dict) and record.get("kind") == "phase_diagram":
                raw = b64decode(record["base64"], validate=True)
                if checksum(raw) == path.stem and reference_metadata(record["name"], raw)["kind"] == "phase_diagram":
                    index_reference_diagram(catalog, path.stem, record["name"], json.loads(raw.decode("utf-8-sig")))
        except (ValueError, KeyError, OSError):
            continue  # Leave unreadable and older reference files untouched.


def import_reference(catalog, filename, raw):
    name = PureWindowsPath(filename).name
    metadata = reference_metadata(name, raw)
    key = checksum(raw)
    folder = catalog.workspace / "imports" / "references"
    folder.mkdir(parents=True, exist_ok=True)
    entry = {"id": key, "name": name, **metadata}
    write_json(folder / f"{key}.json", {**entry, "base64": b64encode(raw).decode("ascii")})
    if metadata["kind"] == "phase_diagram":
        index_reference_diagram(catalog, key, name, json.loads(raw.decode("utf-8-sig")))
    return entry


def reference(workspace, key):
    path = workspace / "imports" / "references" / f"{key}.json"
    if not CONTENT_ID.fullmatch(key) or not path.is_file():
        raise ValueError("Reference file not found.")
    record = read_json(path)
    raw = b64decode(record["base64"], validate=True)
    if checksum(raw) != key:
        raise ValueError("The reference file changed after import.")
    return record["name"], raw


def managed_files(folder):
    for path in sorted(folder.glob("*.json")):
        if CONTENT_ID.fullmatch(path.stem):
            record = read_json(path)
            yield {key: value for key, value in record.items() if key != "base64"}


def configured_files(root):
    presets = [(role, family, name) for family, names in FAMILY_SOURCES.items()
               for role, name in zip(("thermodynamic", "mobility"), names)]
    for role, preset, filename in [*presets, ("physical", "configured", None)]:
        try:
            path = find_companion(root, filename) if filename else physical_source_path(root)
            if path and path.is_file():
                yield role, preset, path.resolve(), path.read_bytes()
        except (OSError, ValueError):
            continue


def inventory(catalog):
    sources = []
    configured = list(configured_files(catalog.source_root))
    assessments = {checksum(raw): (preset, path, declared_elements(raw)) for role, preset, path, raw in configured
                   if role == "thermodynamic"}
    for row in catalog.records():
        kind = ("thermodynamic" if row["has_gibbs_energy"] else "mobility" if "mobility" in row["capabilities"]
                else "physical" if "volume" in row["capabilities"] else "unclassified")
        available = any(location["available"] for location in row["locations"])
        entry = {key: row[key] for key in ("id", "name", "elements", "capabilities", "locations")} | {
            "kind": kind, "available": available, "parse_error": row.get("parse_error"),
            "node_type": "assessmentFile" if kind == "thermodynamic" and available else None,
        }
        assessment = assessments.pop(row["id"], None)
        if assessment:
            preset, path, elements = assessment
            entry.update(preset=preset, detail="MatCalc preset for Alloy Studio")
            if row.get("parse_error"):
                entry.update(kind="thermodynamic", available=True, name=path.name, elements=elements,
                             node_type="assessmentFile")
        sources.append(entry)
    for key, (preset, path, elements) in assessments.items():
        sources.append({"id": key, "name": path.name, "elements": elements, "kind": "thermodynamic", "available": True,
                        "locations": [{"path": str(path), "available": True}], "preset": preset,
                        "node_type": "assessmentFile", "detail": "MatCalc preset for Alloy Studio"})

    supporting = {}
    for row in catalog.supporting_files():
        path, role, key = Path(row["path"]), row["role"], row["sha256"]
        entry = supporting.setdefault((role, key), {"id": key, "kind": role, "name": path.name,
                                                     "locations": [], "available": True})
        entry["locations"].append({"path": str(path), "available": True})
    for role, preset, path, raw in configured:
        if role == "thermodynamic":
            continue
        key = checksum(raw)
        entry = supporting.setdefault((role, key), {"id": key, "kind": role, "name": path.name,
                                                     "locations": [], "available": True})
        entry.update(node_type=f"{role}File", preset=preset)
        location = {"path": str(path.resolve()), "available": True}
        if location not in entry["locations"]:
            entry["locations"].append(location)

    imports = catalog.workspace / "imports"
    for role in SUFFIXES:
        for path in sorted((imports / "workflow" / role).glob("*.json")):
            if not CONTENT_ID.fullmatch(path.stem):
                continue
            record = read_json(path)
            key = path.stem
            entry = supporting.setdefault((role, key), {"id": key, "kind": role, "locations": [], "available": True})
            entry.update(name=record["name"], node_type=f"{role}File", preset=None, managed=True)
    sources.extend(supporting.values())
    for entry in managed_files(imports / "references"):
        sources.append({**entry, "available": True, "managed": True, "reference": True,
                        "node_type": "microstructureInput" if entry["kind"] == "microstructure" else None})
    return {"sources": sources, "roots": [str(root) for root in catalog.roots()], "findings": catalog.findings()}
