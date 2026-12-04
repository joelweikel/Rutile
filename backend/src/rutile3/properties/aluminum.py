"""Conditional flow, indentation and fracture calculations for a calibrated FCC matrix."""

from math import exp, expm1, log, pi, sqrt

from scipy.optimize import brentq

from rutile3.properties.strengthening import dislocation_crss, grain_boundary_increment, solid_solution_crss


def unavailable(reason):
    return {"state": "unavailable", "reason": reason}


def particle_bypass(obstacle, population, flow, solutes, condition=None):
    shear = flow.shear_modulus_gpa * 1000
    burgers = flow.burgers_vector_m
    if obstacle.model == "calibrated_spacing":
        return obstacle.bypass_coefficient * shear * burgers / obstacle.effective_spacing_m
    radius = population.mean_radius_m
    aspect = population.aspect_ratio
    fraction = population.volume_fraction
    poisson = flow.young_modulus_gpa / (2 * flow.shear_modulus_gpa) - 1
    if obstacle.model == "spherical_orowan":
        scope = obstacle.spherical_orowan_scope
        if (population.shape != "sphere" or aspect not in (None, 1) or radius is None
                or fraction is None or not -1 < poisson < .5):
            raise ValueError(f"Spherical Orowan bypass for {obstacle.phase} requires a spherical population, "
                             "mean radius, volume fraction and consistent matrix elastic constants.")
        if not (scope.radius_m[0] <= radius <= scope.radius_m[1]
                and scope.volume_fraction[0] <= fraction <= scope.volume_fraction[1]):
            raise ValueError(f"Particle radius or volume fraction for {obstacle.phase} is outside "
                             "the demonstrated spherical Orowan range.")
        if (condition is None or condition.orientation != scope.orientation
                or not scope.temperature_k[0] <= condition.temperature_k <= scope.temperature_k[1]
                or not scope.strain_rate_per_s[0] <= condition.strain_rate_per_s <= scope.strain_rate_per_s[1]):
            raise ValueError(f"The tensile condition for {obstacle.phase} is outside the spherical Orowan scope.")
        # Seidman et al. (2002), Eqs. 5–6. The sectioning correction is in the spacing;
        # the logarithm uses the 3D mean radius. Taylor conversion is applied by the caller.
        diameter = 2 * radius
        spacing = (sqrt(3 * pi / (4 * fraction)) - 1.64) * radius
        if diameter <= burgers or spacing <= 0:
            raise ValueError(f"Spherical Orowan geometry for {obstacle.phase} is outside the line-tension model.")
        return .4 * shear * burgers * log(diameter / burgers) / (pi * sqrt(1 - poisson) * spacing)
    if (solutes.keys() != {"CU"} or population.shape != "plate" or radius is None or aspect is None
            or not 0 < fraction <= .03 or not -1 < poisson < .5):
        raise ValueError("Theta-prime plate bypass requires a binary Al–Cu matrix, dilute plate volume fraction, "
                         "sphere-equivalent radius, aspect ratio and consistent elastic constants.")
    diameter = radius * (16 * aspect / 3) ** (1 / 3)
    thickness = diameter / aspect
    spacing = .931 * sqrt(.306 * pi * diameter * thickness / fraction) - pi * diameter / 8 - 1.061 * thickness
    if spacing <= 0 or 1.225 * thickness <= burgers:
        raise ValueError("The theta-prime plate geometry falls outside the bypass model.")
    # Equation 9 of Rodríguez-Veiga et al., https://arxiv.org/abs/1804.09634
    return shear * burgers * log(1.225 * thickness / burgers) / (2 * pi * sqrt(1 - poisson) * spacing)


def calculate_fcc_mechanical(microstructure, parameters):
    sample = microstructure.samples[-1]
    composition = sample.matrix_composition_mole_fraction
    flow = parameters.flow
    deformation = parameters.deformation
    obstacles = {item.phase: item for item in deformation.particle_obstacles}
    populations = {item.phase: item for item in sample.precipitates if item.volume_fraction != 0}
    gaps = []
    solvent = parameters.matrix_element
    if not composition or composition.get(solvent, 0) <= .5:
        gaps.append(f"The final sample needs a majority-{solvent} matrix composition on a mole basis.")
    if parameters.matrix_phase is not None and microstructure.matrix_phase != parameters.matrix_phase:
        gaps.append("The final sample does not have the calibrated FCC matrix phase.")
    if any(item.volume_fraction is None for item in sample.precipitates):
        gaps.append("Supply the final volume fraction of each particle population.")
    elif sum(item.volume_fraction for item in sample.precipitates) >= 1:
        gaps.append("Particle volume fractions must leave a continuous FCC matrix for the flow model.")
    if microstructure.matrix_phase in populations:
        gaps.append("The matrix phase cannot also be a particle obstacle.")
    if populations.keys() != obstacles.keys():
        gaps.append("Supply an applicable bypass model for each present particle population.")
    solutes = {element: amount for element, amount in (composition or {}).items() if element != solvent and amount > 0}
    missing = sorted(solutes.keys() - flow.solute_crss_mpa.keys())
    if missing:
        gaps.append("Missing solid-solution coefficients for " + ", ".join(missing) + ".")
    validity = flow.validity
    out_of_range = sorted(e for e, x in solutes.items() if x > validity.solute_mole_fraction.get(e, 0))
    if out_of_range:
        gaps.append("Matrix solutes exceed the stated calibration limits for " + ", ".join(out_of_range) + ".")
    joint_coverage = None
    if len(solutes) >= 2:
        joint_coverage = next((coverage for coverage in validity.joint_solute_coverage if coverage.covers(solutes)), None)
        if joint_coverage is None:
            elements = ", ".join(sorted(solutes))
            gaps.append(f"Supply sourced joint flow calibration coverage for the matrix composition with {elements}.")
    condition = parameters.condition
    if not validity.temperature_k[0] <= condition.temperature_k <= validity.temperature_k[1]:
        gaps.append("The test temperature is outside the calibration range.")
    if not validity.strain_rate_per_s[0] <= condition.strain_rate_per_s <= validity.strain_rate_per_s[1]:
        gaps.append("The test strain rate is outside the calibration range.")
    if gaps:
        return missing_flow(gaps)

    modulus = flow.young_modulus_gpa * 1000
    try:
        bypass = {phase: particle_bypass(obstacles[phase], population, flow, solutes, condition)
                  for phase, population in populations.items()}
    except ValueError as error:
        return missing_flow([str(error)])
    crss = {
        "matrix_friction": flow.base_crss_mpa,
        "solid_solution": solid_solution_crss(solutes, flow.solute_crss_mpa),
        "dislocations": dislocation_crss(flow.taylor_dislocation_coefficient, flow.shear_modulus_gpa,
                                         flow.burgers_vector_m, deformation.dislocation_density_m2),
        "particle_bypass": sqrt(sum(value**2 for value in bypass.values())),
    }
    transformation = {phase: obstacles[phase].transformation_crss_mpa for phase in populations
                      if obstacles[phase].transformation_crss_mpa is not None}
    if transformation:
        crss["particle_transformation"] = sum(transformation.values())
    grain = grain_boundary_increment(flow.hall_petch_mpa_sqrt_m, deformation.grain_size_m)
    initial = flow.taylor_factor * sum(crss.values()) + grain
    scale = flow.characteristic_plastic_strain
    increment = flow.saturation_increment_mpa
    linear = flow.linear_hardening_mpa
    limit = flow.maximum_plastic_strain

    def true_stress(strain):
        return initial - increment * expm1(-strain / scale) + linear * strain

    if true_stress(limit) >= modulus:
        return missing_flow(["The flow stress is incompatible with the supplied elastic modulus."])

    def engineering(plastic):
        stress = true_stress(plastic)
        total = plastic + stress / modulus
        return {"engineering_strain": expm1(total), "engineering_stress_mpa": stress * exp(-total),
                "true_plastic_strain": plastic, "true_stress_mpa": stress}

    def hardening_balance(plastic):
        stress = true_stress(plastic)
        slope = increment * exp(-plastic / scale) / scale + linear
        return slope * (1 - stress / modulus) - stress

    initially_stable = hardening_balance(0) > 0
    peak_strain = None
    if initially_stable and hardening_balance(limit) <= 0:
        peak_strain = brentq(hardening_balance, 0, limit)
    peak = engineering(peak_strain) if peak_strain is not None else None
    tensile = ({"state": "estimated", "value_mpa": peak["engineering_stress_mpa"],
                "uniform_elongation_fraction": peak["engineering_strain"], "mode": "diffuse necking"}
               if peak else unavailable("The flow curve is still rising at the calibration limit."
                                        if initially_stable else "Uniform tensile flow is unstable at plastic onset."))
    if not peak and initially_stable:
        tensile["rising_curve_endpoint"] = engineering(limit)
    hardness = unavailable("Supply a condition-matched Vickers calibration and load.")
    vickers = parameters.vickers
    if vickers and vickers.representative_plastic_strain <= limit:
        hardness = {"state": "estimated", "value_hv": vickers.constraint_factor
                    * true_stress(vickers.representative_plastic_strain) / 9.80665, "force_kgf": vickers.force_kgf}
    elif vickers:
        hardness = unavailable("The representative indentation strain exceeds the calibrated flow range.")

    elongation = unavailable("Supply a condition- and specimen-matched rupture calibration.")
    rupture = parameters.uniform_fracture
    uniform_limit = peak_strain if peak_strain is not None else limit if initially_stable else 0
    if rupture:
        strain = rupture.critical_true_plastic_strain
        if strain <= uniform_limit:
            fractured = engineering(strain)
            elongation = {"state": "estimated", "value_fraction": fractured["engineering_strain"],
                          "method": "Uniform engineering gauge strain immediately before calibrated rupture"}
            if peak_strain is None or strain < peak_strain:
                tensile = {"state": "estimated", "value_mpa": fractured["engineering_stress_mpa"],
                           "mode": "calibrated pre-necking rupture"}
            uniform_limit = strain
        else:
            elongation = unavailable("Rupture falls after the loss of uniform tensile flow. A post-necking specimen model is required."
                                     if peak or not initially_stable else
                                     "Rupture falls beyond the calibrated tensile strain range.")
            if peak:
                tensile["mode"] = "necking-controlled peak before modeled post-necking rupture"

    # The offset line is defined in engineering coordinates.
    def proof_offset(plastic):
        point = engineering(plastic)
        return point["engineering_strain"] - point["engineering_stress_mpa"] / modulus - .002

    if proof_offset(0) > 0:
        proof_result = unavailable("The 0.2% offset crosses before the calibrated plastic branch.")
    elif uniform_limit == 0 or proof_offset(uniform_limit) < 0:
        proof_result = unavailable("The 0.2% offset intersection is outside the uniform calibrated flow range.")
    else:
        proof = engineering(brentq(proof_offset, 0, uniform_limit))
        proof_result = {"state": "estimated", "value_mpa": proof["engineering_stress_mpa"], **proof}

    crack = unavailable("Supply condition-matched mode-I K_IC and flaw geometry.")
    if parameters.crack:
        flaw = parameters.crack
        critical = flaw.toughness_kic_mpa_sqrt_m / (flaw.geometry_factor * sqrt(pi * flaw.crack_size_m))
        size_limit = 2.5 * (flaw.toughness_kic_mpa_sqrt_m / initial) ** 2
        if (min(flaw.crack_size_m, flaw.remaining_ligament_m, flaw.thickness_m) >= size_limit
                and critical < initial):
            crack = {"state": "estimated", "critical_remote_stress_mpa": critical,
                     "input_kic_mpa_sqrt_m": flaw.toughness_kic_mpa_sqrt_m,
                     "minimum_dimension_screen_m": size_limit, "method": "Mode-I LEFM initiation screen"}
        else:
            crack = unavailable("The flaw or predicted stress fails the conservative linear-elastic size and yielding screen.")
    return {"state": "estimated", "sample_time_s": sample.time_s, "crss_contributions_mpa": crss,
            **({"joint_solute_coverage": joint_coverage.model_dump(mode="json")} if joint_coverage else {}),
            "particle_bypass_by_phase_mpa": bypass,
            **({"particle_transformation_by_phase_mpa": transformation} if transformation else {}),
            "grain_boundary_increment_mpa": grain, "initial_flow_stress_mpa": initial,
            "curve": [engineering(uniform_limit * index / 100) for index in range(101)] if uniform_limit else [],
            "calibrated_plastic_strain_range": [0, limit],
            "properties": {"proof_stress": proof_result, "tensile_strength": tensile, "hardness": hardness,
                           "crack_initiation": crack, "elongation_at_break": elongation},
            "assumptions": ["Isotropic FCC flow with additive matrix terms and a condition-calibrated Voce law.",
                            *(["The solute strengthening term superposes the supplied coefficients without explicit solute interactions."]
                              if joint_coverage else []),
                            "Particle bypass uses the specified spacing, theta-prime plate or dilute spherical looping model for each population.",
                            "Stress predictions are conditional on the supplied state, calibration, geometry and test conditions."]}


def missing_flow(gaps):
    return {"state": "unavailable", "gaps": gaps,
            "properties": {key: unavailable("The processed state or flow calibration is incomplete.") for key in
                           ("proof_stress", "tensile_strength", "hardness", "crack_initiation", "elongation_at_break")}}


def calculate_aluminum_mechanical(microstructure, parameters):
    # Historical records established the FCC structure without binding a model label.
    return calculate_fcc_mechanical(microstructure, parameters.model_copy(update={"matrix_phase": microstructure.matrix_phase}))
