"""A finite element solver small enough to read: bars, beams, convergence and correlation.

Course 34, Finite Element Analysis and Verification. Python standard library only.
Units: N, mm, MPa.
"""
from math import log, log2


def show(label, value, spec, unit=""):
    print(f"{label} = {value:{spec}} {unit}".rstrip())


def solve(matrix, rhs):
    """Gaussian elimination with partial pivoting."""
    n = len(rhs)
    a = [row[:] + [value] for row, value in zip(matrix, rhs)]
    for col in range(n):
        pivot = max(range(col, n), key=lambda r: abs(a[r][col]))
        a[col], a[pivot] = a[pivot], a[col]
        for row in range(col + 1, n):
            factor = a[row][col] / a[col][col]
            for k in range(col, n + 1):
                a[row][k] -= factor * a[col][k]
    x = [0.0] * n
    for row in reversed(range(n)):
        x[row] = (a[row][n] - sum(a[row][k] * x[k] for k in range(row + 1, n))) / a[row][row]
    return x


def bar(stiffnesses, end_force):
    """Springs in a chain, node 0 fixed: assemble K, apply the load, solve K u = f."""
    n = len(stiffnesses)
    k = [[0.0] * (n + 1) for _ in range(n + 1)]
    for i, s in enumerate(stiffnesses):
        k[i][i] += s
        k[i + 1][i + 1] += s
        k[i][i + 1] -= s
        k[i + 1][i] -= s
    free = [row[1:] for row in k[1:]]
    return solve(free, [0.0] * (n - 1) + [end_force])


# 1. A stepped aluminium bar: three elements of 40 mm with areas 40, 20 and 10 mm2, 100 N at the tip.
E = 70_000.0
areas = [40.0, 20.0, 10.0]
stepped = bar([E * area / 40.0 for area in areas], 100.0)
for i, area in enumerate(areas, start=1):
    show(f"compliance of element {i}", 40.0 / (E * area) * 1e6, ".2f", "nm/N")
    show(f"displacement of node {i}", stepped[i - 1] * 1000, ".2f", "µm")
reaction = E * areas[0] / 40.0 * stepped[0]
show("reaction at the fixed end", reaction, ".0f", "N")

# 2. Convergence on a taper from 40 to 10 mm2 over 120 mm; each element uses its mid-point area.
exact = 100.0 * 120.0 / (E * 30.0) * log(4) * 1000
show("exact tip displacement", exact, ".3f", "µm")


def taper(elements):
    size = 120.0 / elements
    mid_areas = [40.0 - 30.0 * (i + 0.5) / elements for i in range(elements)]
    return bar([E * area / size for area in mid_areas], 100.0)[-1] * 1000


results = {n: taper(n) for n in (1, 2, 4, 8, 16)}
for n in (1, 2, 4, 8):
    show(f"tip displacement, {n} elements", results[n], ".3f", "µm")
    show(f"error, {n} elements", (results[n] / exact - 1) * 100, ".1f", "%")
order = log2((results[8] - results[4]) / (results[16] - results[8]))
richardson = results[16] + (results[16] - results[8]) / 3
show("observed order", order, ".1f")
show("extrapolated displacement", richardson, ".3f", "µm")


# 3. Boundary conditions: the same beam element model, pinned and then clamped.
def beam_centre(clamped, load=20.0, span=100.0, flexural=22_000.0 * 100 * 1.6**3 / 12):
    """Two Euler-Bernoulli elements; unknowns are the centre deflection and any free rotations."""
    size = span / 2
    c = flexural / size**3
    element = [[12, 6 * size, -12, 6 * size], [6 * size, 4 * size**2, -6 * size, 2 * size**2],
               [-12, -6 * size, 12, -6 * size], [6 * size, 2 * size**2, -6 * size, 4 * size**2]]
    k = [[0.0] * 6 for _ in range(6)]
    for start in (0, 2):
        for i in range(4):
            for j in range(4):
                k[start + i][start + j] += c * element[i][j]
    free = [2, 3] if clamped else [1, 2, 3, 5]
    forces = [load if dof == 2 else 0.0 for dof in free]
    return solve([[k[i][j] for j in free] for i in free], forces)[free.index(2)]


pinned, clamped = beam_centre(False), beam_centre(True)
show("pinned-edge deflection", pinned, ".3f", "mm")
show("clamped-edge deflection", clamped, ".3f", "mm")
show("stiffness ratio, clamped to pinned", pinned / clamped, ".0f")

# 4. Correlation with a test: frequency error, stiffness correction and mode-shape agreement.
model_hz, test_hz = 221.0, 205.0
show("frequency error", (model_hz / test_hz - 1) * 100, ".1f", "%")
show("stiffness factor that would match", (test_hz / model_hz) ** 2, ".2f")
model_shape, test_shape = [0.50, 1.00, 0.50], [0.56, 1.00, 0.41]
cross = sum(a * b for a, b in zip(model_shape, test_shape))
mac = cross**2 / (sum(a * a for a in model_shape) * sum(b * b for b in test_shape))
show("modal assurance criterion", mac, ".2f")

checks = [
    abs(reaction - 100.0) < 1e-9,
    abs(richardson / exact - 1) < 1e-4,
    1.8 < order < 2.1,
    abs(pinned - 20 * 100**3 / (48 * 22_000 * 100 * 1.6**3 / 12)) < 1e-9,
]
print("Checks passed:", all(checks))
