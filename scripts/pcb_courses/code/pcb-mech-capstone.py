"""Capstone budget: heat, vibration, clearance and solder life of one sealed controller.

Course 36, Expert Electromechanical Product Capstone. Python standard library only. SI units
inside; edit REQUIREMENTS and DESIGN, then read which lines fail.
"""
from math import exp, pi, sqrt

G0, INCH = 9.80665, 0.0254

REQUIREMENTS = {
    "ambient_c": 50.0, "rest_c": 25.0, "junction_limit_c": 125.0, "junction_margin_k": 15.0,
    "psd_g2_hz": 0.04, "safety_factor": 1.25, "machine_hz": 100.0,
    "service_cycles": 10 * 365, "minimum_gap_mm": 0.30,
}
DESIGN = {
    "heat_w": 12.0, "hot_part_w": 3.0, "box_m": (0.200, 0.140, 0.060), "h_outside": 10.0,
    "board_to_case": 1.5, "junction_to_board": 8.0,
    "board_m": (0.160, 0.100, 1.6e-3), "board_mass": 0.120, "modulus": 22e9, "q": 15.0,
    "bga_m": 0.025, "stack_mm": [(17.0, 0.25, 1), (6.0, 0.13, -1), (1.6, 0.16, -1), (8.5, 0.20, -1)],
    "test_cycles": 1000,
}


def show(label, value, spec, unit=""):
    print(f"{label} = {value:{spec}} {unit}".rstrip())


def heat(d, r):
    a, b, c = d["box_m"]
    outside = 1 / (d["h_outside"] * 2 * (a * b + a * c + b * c))
    case = r["ambient_c"] + d["heat_w"] * outside
    board = case + d["heat_w"] * d["board_to_case"]
    return outside, case, board, board + d["hot_part_w"] * d["junction_to_board"]


def vibration(d, r):
    a, b, t = d["board_m"]
    rigidity = d["modulus"] * t**3 / (12 * (1 - 0.15**2))
    fn = pi / 2 * sqrt(rigidity * a * b / d["board_mass"]) * (1 / a**2 + 1 / b**2)
    peak = 3 * sqrt(pi / 2 * fn * d["q"] * r["psd_g2_hz"]) * G0 / (2 * pi * fn) ** 2
    limit = 0.00022 * (a / INCH) / (1.75 * (t / INCH) * sqrt(d["bga_m"] / INCH)) * INCH
    return fn, peak, limit


def solder(d, r):
    """Field cycles covered by the 0/100 °C chamber test (SAC Norris-Landzberg constants).

    The daily cycle runs from the rest temperature to the board temperature of the thermal line, so
    a hotter board shortens solder life as well as junction margin.
    """
    board = heat(d, r)[2]
    swing = (100 / (board - r["rest_c"])) ** 2.65
    return swing * (1 / 24) ** 0.136 * exp(2185 * (1 / (board + 273.15) - 1 / 373.15)) * d["test_cycles"]


def report(d, r, quiet=False):
    outside, case, board, junction = heat(d, r)
    fn, peak, limit = vibration(d, r)
    margin = limit / (r["safety_factor"] * peak) - 1
    gap = sum(sign * nominal for nominal, _, sign in d["stack_mm"]) - sum(t for _, t, _ in d["stack_mm"])
    rss_gap = sum(s * n for n, _, s in d["stack_mm"]) - sqrt(sum(t * t for _, t, _ in d["stack_mm"]))
    cycles = solder(d, r)
    if not quiet:
        show("case-to-air resistance", outside, ".2f", "K/W")
        show("case temperature", case, ".1f", "°C")
        show("board temperature", board, ".1f", "°C")
        show("junction temperature", junction, ".1f", "°C")
        show("junction margin", r["junction_limit_c"] - junction, ".1f", "K")
        show("daily board swing", board - r["rest_c"], ".1f", "K")
        show("board mode", fn, ".0f", "Hz")
        show("frequency ratio to the machine", fn / r["machine_hz"], ".1f")
        show("vibration margin of safety", margin, ".2f")
        show("worst-case gap", gap, ".2f", "mm")
        show("RSS gap", rss_gap, ".2f", "mm")
        show("equivalent field cycles", cycles, ".0f", "cycles")
        show("required service cycles", r["service_cycles"], "d", "cycles")
        show("solder life ratio", cycles / r["service_cycles"], ".1f")
    return {
        "junction margin": r["junction_limit_c"] - junction >= r["junction_margin_k"],
        "vibration margin": margin > 0,
        "octave rule": fn >= 2 * r["machine_hz"],
        "RSS gap": rss_gap >= r["minimum_gap_mm"],
        "solder life": cycles >= r["service_cycles"],
    }


verdict = report(DESIGN, REQUIREMENTS)
for name, passed in verdict.items():
    print(f"requirement {name}: {'pass' if passed else 'FAIL'}")

# A thinner board fails the vibration lines: the budget must be able to say no.
thin = dict(DESIGN, board_m=(0.160, 0.100, 1.0e-3))
thin_verdict = report(thin, REQUIREMENTS, quiet=True)
show("board mode at 1.0 mm", vibration(thin, REQUIREMENTS)[0], ".0f", "Hz")
colder = dict(REQUIREMENTS, rest_c=20.0)
show("solder life ratio with a 20 °C rest temperature", solder(DESIGN, colder) / REQUIREMENTS["service_cycles"], ".2f")
checks = [
    all(verdict.values()),
    not thin_verdict["octave rule"] and not thin_verdict["vibration margin"],
    not report(DESIGN, colder, quiet=True)["solder life"],
]
print("Checks passed:", all(checks))
