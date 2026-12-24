"""Board material mechanics: stress, laminate averages, expansion and via-barrel stress.

Course 21, Board Materials and Mechanical Properties. Python standard library only.
Moduli are in MPa (N/mm2) and lengths in mm, so forces come out in newtons.
"""
from math import pi


def show(label, value, spec, unit=""):
    print(f"{label} = {value:{spec}} {unit}".rstrip())


E_FR4 = 22_000.0      # in-plane modulus of a woven glass-epoxy laminate, MPa
E_FR4_Z = 3_500.0     # through-thickness modulus, dominated by resin, MPa
E_CU = 110_000.0      # copper foil and plating, MPa
A_FR4, A_CU = 14e-6, 17e-6            # in-plane expansion, 1/K
A_Z_BELOW, A_Z_ABOVE = 50e-6, 250e-6  # through-thickness expansion below/above Tg, 1/K
TG = 150.0

# 1. A 10 mm x 1.6 mm strip pulled with 100 N.
stress = 100.0 / (10.0 * 1.6)
strain = stress / E_FR4
show("strip stress", stress, ".2f", "MPa")
show("strip strain", strain * 1e6, ".0f", "µε")

# 2. Rule of mixtures for a 1.6 mm board with two solid 35 µm copper layers.
layers = [(0.070, E_CU, A_CU), (1.530, E_FR4, A_FR4)]
thickness = sum(t for t, _, _ in layers)
stiffness = sum(t * e for t, e, _ in layers)
modulus = stiffness / thickness
alpha = sum(t * e * a for t, e, a in layers) / stiffness
show("average in-plane modulus", modulus / 1000, ".1f", "GPa")
show("average in-plane expansion", alpha * 1e6, ".1f", "ppm/K")

# 3. Free expansion: a 100 mm board on an aluminium plate, then a 1.6 mm hole in reflow.
mismatch = (23e-6 - alpha) * 100.0 * 60.0
show("board-to-aluminium mismatch over 100 mm and 60 K", mismatch * 1000, ".0f", "µm")
z_strain = A_Z_BELOW * (TG - 25) + A_Z_ABOVE * (260 - TG)
show("board thickness growth, 25 to 260 °C", z_strain * 1.6 * 1000, ".0f", "µm")
show("free copper growth over the same range", A_CU * (260 - 25) * 1.6 * 1000, ".1f", "µm")

# 4. Elastic barrel stress: copper barrel and surrounding laminate share the z mismatch.
height, drill, plating = 1.6, 0.3, 0.025
area_cu = pi / 4 * (drill**2 - (drill - 2 * plating) ** 2)
area_lam = pi / 4 * ((height + drill) ** 2 - drill**2)
gap = (A_Z_BELOW - A_CU) * 100.0 * height          # mismatch for a 100 K rise below Tg, mm
c_cu, c_lam = height / (area_cu * E_CU), height / (area_lam * E_FR4_Z)
force = gap / (c_cu + c_lam)
barrel = force / area_cu
show("mismatch to absorb", gap * 1000, ".2f", "µm")
show("barrel compliance", c_cu * 1000, ".3f", "µm/N")
show("laminate compliance", c_lam * 1000, ".3f", "µm/N")
show("barrel force", force, ".2f", "N")
show("elastic barrel stress", barrel, ".0f", "MPa")

# Independent check: both parts must end at the same length.
cu_length = A_CU * 100.0 * height + force * c_cu
lam_length = A_Z_BELOW * 100.0 * height - force * c_lam
checks = [
    abs(cu_length - lam_length) < 1e-12,
    E_FR4 < modulus < E_CU,
    A_FR4 < alpha < A_CU,
    barrel > 172.0,     # above a typical plated-copper yield strength: the barrel yields
]
print("Checks passed:", all(checks))
