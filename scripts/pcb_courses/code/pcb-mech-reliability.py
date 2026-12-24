"""Environment and reliability: sealed-box pressure, dew point, Arrhenius, Peck, Weibull, sample size.

Course 35, Environmental Protection and Reliability Testing. Python standard library only.
"""
from math import ceil, exp, log


def show(label, value, spec, unit=""):
    print(f"{label} = {value:{spec}} {unit}".rstrip())


BOLTZMANN = 8.617e-5        # eV/K
KELVIN = 273.15

# 1. A sealed box at 70 °C is rained on and cools to 20 °C; then the dew point of the air inside.
vacuum = 101.3 * (1 - (20 + KELVIN) / (70 + KELVIN))
show("partial vacuum after quenching", vacuum, ".1f", "kPa")
show("force on a 200 x 150 mm lid", vacuum * 1000 * 0.200 * 0.150, ".0f", "N")


def saturation(celsius):
    """Magnus approximation, hPa."""
    return 6.112 * exp(17.62 * celsius / (243.12 + celsius))


def dew_point(celsius, humidity):
    gamma = log(humidity / 100) + 17.62 * celsius / (243.12 + celsius)
    return 243.12 * gamma / (17.62 - gamma)


dew = dew_point(30, 80)
show("dew point at 30 °C and 80% RH", dew, ".1f", "°C")


# 2. Acceleration factors.
def arrhenius(energy, use, test):
    return exp(energy / BOLTZMANN * (1 / (use + KELVIN) - 1 / (test + KELVIN)))


def peck(energy, exponent, use, test):
    return (test[1] / use[1]) ** exponent * arrhenius(energy, use[0], test[0])


dry = arrhenius(0.7, 55, 125)
damp = peck(0.79, 2.66, (40, 60), (85, 85))
show("Arrhenius factor, 55 to 125 °C at 0.7 eV", dry, ".0f")
show("Peck factor, 40 °C 60% to 85 °C 85%", damp, ".0f")
show("field years in 1000 h of 85/85", 1000 * damp / 8760, ".1f", "years")
show("Peck factor with 0.70 eV and exponent 2.5", peck(0.70, 2.5, (40, 60), (85, 85)), ".0f")


# 3. Weibull life.
def survive(time, scale, shape):
    return exp(-((time / scale) ** shape))


def life_at(fraction_failed, scale, shape):
    return scale * (-log(1 - fraction_failed)) ** (1 / shape)


show("reliability at 5 years, scale 20, shape 2", survive(5, 20, 2) * 100, ".1f", "%")
show("B10 life", life_at(0.10, 20, 2), ".1f", "years")
show("four such parts in series", survive(5, 20, 2) ** 4 * 100, ".1f", "%")


# 4. Success-run sample size, then the trade between test length and sample count.
def samples(reliability, confidence):
    return ceil(log(1 - confidence) / log(reliability))


show("samples for 90% reliability at 90% confidence", samples(0.90, 0.90), "d")
show("samples for 95% reliability at 90% confidence", samples(0.95, 0.90), "d")
exact = log(1 - 0.90) / log(0.90)
show("samples when each runs two lives, shape 2", ceil(exact / 2**2), "d")

checks = [
    abs(saturation(dew) / saturation(30) - 0.80) < 1e-9,
    abs(survive(life_at(0.10, 20, 2), 20, 2) - 0.90) < 1e-12,
    1 - 0.90 ** samples(0.90, 0.90) >= 0.90 > 1 - 0.90 ** (samples(0.90, 0.90) - 1),
    abs(arrhenius(0.7, 55, 125) * arrhenius(0.7, 125, 55) - 1) < 1e-12,
]
print("Checks passed:", all(checks))
