"""Tolerance stack-ups: true position, worst case, RSS, fastener formulas, Monte Carlo and Cpk.

Course 23, Mechanical Drawings, GD&T and Tolerance Stack-Ups. Python standard library only.
All dimensions in mm.
"""
import random
from math import hypot, sqrt
from statistics import NormalDist, fmean, pstdev


def show(label, value, spec, unit=""):
    print(f"{label} = {value:{spec}} {unit}".rstrip())


# 1. True position from two measured offsets: the tolerance zone is a diameter.
position = 2 * hypot(0.08, 0.06)
show("true position", position, ".2f", "mm")

# 2. Vertical stack inside an enclosure. sign +1 opens the gap, -1 closes it.
stack = [
    ("enclosure inner height", 17.0, 0.25, +1),
    ("standoff", 6.0, 0.13, -1),
    ("board", 1.6, 0.16, -1),
    ("connector height", 8.5, 0.20, -1),
]
gap = sum(sign * nominal for _, nominal, _, sign in stack)
worst = sum(tol for _, _, tol, _ in stack)
rss = sqrt(sum(tol**2 for _, _, tol, _ in stack))
show("nominal gap", gap, ".2f", "mm")
show("worst-case tolerance", worst, ".2f", "mm")
show("worst-case minimum gap", gap - worst, ".2f", "mm")
show("RSS tolerance", rss, ".2f", "mm")
show("RSS minimum gap", gap - rss, ".2f", "mm")

# 3. Fastener formulas for an M3 screw through a 3.4 mm hole.
hole, screw = 3.4, 3.0
show("floating fastener position tolerance", hole - screw, ".1f", "mm")
show("fixed fastener position tolerance, each part", (hole - screw) / 2, ".1f", "mm")
show("position tolerance with 0.05 mm MMC bonus", (hole - screw) / 2 + 0.05, ".2f", "mm")

# 4. The three-part stack height as the studio sees it: uniform spread inside each tolerance.
parts = [(6.0, 0.13), (1.6, 0.16), (8.5, 0.20)]
height = sum(n for n, _ in parts)
uniform_sigma = sqrt(sum((t / sqrt(3)) ** 2 for _, t in parts))
show("stack height", height, ".1f", "mm")
show("worst-case stack tolerance", sum(t for _, t in parts), ".2f", "mm")
show("standard deviation for uniform parts", uniform_sigma, ".3f", "mm")

rng = random.Random(23)
samples = [sum(rng.uniform(n - t, n + t) for n, t in parts) for _ in range(40_000)]

# Process capability of a hole position process against a one-sided 0.20 mm limit.
mean, sigma, limit = 0.08, 0.03, 0.20
cpk = (limit - mean) / (3 * sigma)
show("Cpk", cpk, ".2f")
show("expected defects", (1 - NormalDist(mean, sigma).cdf(limit)) * 1e6, ".0f", "ppm")

checks = [
    abs(fmean(samples) - height) < 0.005,
    abs(pstdev(samples) / uniform_sigma - 1) < 0.02,
    max(abs(s - height) for s in samples) <= sum(t for _, t in parts),
    rss < worst,
]
print("Checks passed:", all(checks))
