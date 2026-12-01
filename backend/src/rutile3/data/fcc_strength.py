"""Published comparison records for two specified FCC matrix states."""

from functools import lru_cache
from importlib.resources import files

from rutile3.domain.fcc_strength import FccStrengthRequest


COMPARISONS = {
    "nicocr": {
        "quantity": "Single-crystal critical resolved shear stress for slip",
        "model_field": "crss_mpa", "measured_mpa": 69, "reported_spread_mpa": 3,
        "condition": "Room-temperature oriented single crystals loaded in tension at 0.0005 s⁻¹.",
        "source": "https://doi.org/10.1080/21663831.2018.1478331",
    },
    "cocrfenipd": {
        "quantity": "Coarse-grained specimen yield strength",
        "model_field": "solid_solution_increment_mpa", "measured_mpa": 410,
        "condition": "293 K tension at 0.001 s⁻¹. The specimen had 135 µm grains and local composition fluctuations. The model gives the random-matrix contribution.",
        "source": "https://doi.org/10.1038/s41586-019-1617-1",
    },
}


@lru_cache(maxsize=2)
def reference_inputs(name):
    record = files("rutile3.data").joinpath(f"fcc_strength_{name}.json")
    return FccStrengthRequest.model_validate_json(record.read_bytes())


def reference_comparison(request, result):
    for name, reference in COMPARISONS.items():
        modeled = result[reference["model_field"]]
        if modeled is not None and request == reference_inputs(name):
            return {**reference, "calculated_mpa": modeled,
                    "calculated_minus_measured_mpa": modeled - reference["measured_mpa"]}
    return None
