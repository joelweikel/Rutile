"""Shared elemental relationship index and saved binary calculation records."""
from collections import defaultdict
import json
from pathlib import Path
import re

from rutile3.data.catalog import checksum, seed_relationship_preference, system_key
from rutile3.jobs.storage import retry_io, write_json

ASSESSMENTS = """
    SELECT assessment.id, assessment.file_id, MIN(locations.path) AS path,
           json_extract(versions.metadata, '$.elements') AS elements
    FROM thermodynamic_assessments AS assessment
    JOIN versions ON versions.id=assessment.file_id JOIN locations ON locations.id=versions.id
    WHERE locations.available=1 AND json_extract(metadata, '$.has_gibbs_energy')=1
    GROUP BY assessment.id ORDER BY path
"""
LINKS = """
    SELECT link.id, link.system, link.coverage FROM assessment_relationships AS link
    JOIN thermodynamic_assessments AS assessment ON assessment.id=link.id
    WHERE EXISTS (SELECT 1 FROM locations WHERE locations.id=assessment.file_id AND available=1)
"""
CONTENT_ID = re.compile(r"[a-f0-9]{64}")
# MatCalc Al 2.037 is an Al-alloy assessment. Its binary sections also
# include model parameters outside that focus, such as Cu–Ni.
MATCALC_AL_SHA256 = "87ec595f2caae189227ed11d5598c899b436b866ccfefea91304ca57188817c4"


def index(catalog):
    with catalog.connect() as db:
        db.execute("BEGIN")
        assessments = [{"id": row["id"], "file_id": row["file_id"], "name": Path(row["path"]).name,
                        "elements": json.loads(row["elements"])} for row in db.execute(ASSESSMENTS)]
        by_id = {row["id"]: row for row in assessments}
        systems = defaultdict(lambda: {"assessments": [], "diagrams": []})
        for row in db.execute(f"{LINKS} ORDER BY link.rowid"):
            if row["id"] in by_id:
                systems[row["system"]]["assessments"].append({"id": row["id"], "coverage": row["coverage"]})
        for row in db.execute("SELECT * FROM binary_diagrams ORDER BY rowid"):
            systems[row["system"]]["diagrams"].append({"id": f"diagram:{row['id']}", **json.loads(row["metadata"])})
        preferences = {(row["system"], row["scope"]): row["id"] for row in db.execute("""
            SELECT * FROM preferences WHERE capability='thermodynamic'
            AND scope IN ('library', 'relationship-assessment-default', 'relationship-default', 'relationship-diagram')
        """)}

    relationships = []
    for system, options in sorted(systems.items()):
        sources = [row["id"] for row in options["assessments"]]
        options["assessments"].sort(key=lambda row: (by_id[row["id"]]["name"].casefold(), row["id"]))
        diagrams = [row["id"] for row in options["diagrams"]]
        source_ids = set(sources)
        ids = source_ids.union(diagrams)
        explicit = preferences.get((system, "library"))
        default = preferences.get((system, "relationship-default"))
        source_default = preferences.get((system, "relationship-assessment-default"))
        diagram_choice = preferences.get((system, "relationship-diagram"))
        alternatives = [key for key in sources if by_id[key]["file_id"] != MATCALC_AL_SHA256]
        if alternatives:
            if default in source_ids and default not in alternatives:
                default = None
            if source_default not in alternatives:
                source_default = alternatives[0]
        preferred_source = next((key for key in (explicit, source_default, *sources) if key in source_ids), None)
        preferred = next((key for key in (diagram_choice, explicit, default, preferred_source, *diagrams)
                          if key in ids), None)
        relationships.append({"id": system, "components": system.split("-"), **options,
                              "preferred_id": preferred, "preferred_assessment_id": preferred_source})
    return {"assessments": assessments, "relationships": relationships}


def choose(catalog, components, option):
    system = system_key(components)
    with catalog.connect() as db:
        db.execute("BEGIN IMMEDIATE")
        if option.startswith("diagram:"):
            row = db.execute("SELECT 1 FROM binary_diagrams WHERE system=? AND id=?", (system, option[8:])).fetchone()
            scope = "relationship-diagram"
        else:
            row = db.execute(f"{LINKS} AND link.id=? AND link.system=?", (option, system)).fetchone()
            scope = "library"
        if not row:
            raise ValueError("Choose an available assessment or diagram for this relationship.")
        if scope == "library":
            db.execute("DELETE FROM preferences WHERE scope='relationship-diagram' AND system=? AND capability='thermodynamic'",
                       (system,))
        db.execute("INSERT OR REPLACE INTO preferences VALUES (?, ?, 'thermodynamic', ?)", (scope, system, option))
    return {"id": system, "preferred_id": option}


def diagram_path(workspace, key):
    return workspace / "imports" / "diagrams" / f"{key}.json"


def register_diagram(catalog, key, name, result, *, reference=False):
    settings = result["settings"]
    system = system_key(settings["components"])
    metadata = {"name": name, "reference": reference, "database_id": result["provenance"].get("sha256"),
                "source_name": result["provenance"].get("database"),
                "pressure": settings.get("pressure"), "temperature_min": settings.get("temperature_min"),
                "temperature_max": settings.get("temperature_max"), "mapping_status": result.get("mapping_status"),
                "samples": len(result["cells"])}
    with catalog.connect() as db:
        db.execute("INSERT OR IGNORE INTO binary_diagrams VALUES (?, ?, ?)", (key, system, json.dumps(metadata)))
        seed_relationship_preference(db, system, f"diagram:{key}")


def save_diagram(catalog, result):
    # Store the calculation independently of the job folder. Include its pinned
    # source in provenance without copying the source TDB into the library again.
    key = checksum(json.dumps(result, allow_nan=False).encode("utf-8"))
    path = diagram_path(catalog.workspace, key)
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.is_file():
        write_json(path, result)
    name = f"{system_key(result['settings']['components'])} · Alloy Studio"
    register_diagram(catalog, key, name, result)
    return key


def saved_diagram(catalog, key):
    if not CONTENT_ID.fullmatch(key):
        raise ValueError("Saved diagram not found.")
    with catalog.connect() as db:
        row = db.execute("SELECT metadata FROM binary_diagrams WHERE id=?", (key,)).fetchone()
    if not row:
        raise ValueError("Saved diagram not found.")
    if json.loads(row["metadata"])["reference"]:
        from rutile3.data.library import reference

        return reference(catalog.workspace, key)[1]
    raw = retry_io(diagram_path(catalog.workspace, key).read_bytes)
    if checksum(raw) != key:
        raise ValueError("The saved diagram changed on disk.")
    return raw
