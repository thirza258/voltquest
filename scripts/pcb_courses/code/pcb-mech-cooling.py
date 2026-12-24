"""Heatsinks and fans: fin efficiency, air heating, operating point, fan laws and fan failure.

Course 27, Heatsinks, Fans and Airflow. Python standard library only. SI units throughout.
"""
from math import exp, log, sqrt, tanh


def show(label, value, spec, unit=""):
    print(f"{label} = {value:{spec}} {unit}".rstrip())


FIN_K, FIN_T, FIN_L = 200.0, 0.001, 0.025          # aluminium fin: conductivity, thickness, height
FIN_AREA = 10 * 2 * 0.050 * FIN_L                  # ten fins, two sides, 50 mm deep


def sink(h):
    """Fin efficiency and sink-to-air resistance for a convection coefficient."""
    ml = sqrt(2 * h / (FIN_K * FIN_T)) * FIN_L
    efficiency = tanh(ml) / ml
    return efficiency, 1 / (h * efficiency * FIN_AREA)


eff_fan, r_fan = sink(40.0)
eff_still, r_still = sink(6.0)
show("fin efficiency at h = 40", eff_fan, ".3f")
show("sink resistance with the fan", r_fan, ".2f", "K/W")
show("sink resistance in still air", r_still, ".2f", "K/W")

# 2. Air needed to carry heat away at a chosen air temperature rise.
flow = 60 / (1.2 * 1005 * 10)
show("airflow for 60 W at 10 K", flow * 1000, ".2f", "L/s")
show("the same airflow", flow * 3600, ".1f", "m³/h")
show("airflow factor at 3000 m", 1.225 / 0.909, ".2f")

# 3. Operating point: a straight-line fan curve meets a square-law system curve.
P0, V0 = 40.0, 0.012                               # shut-off pressure (Pa), free delivery (m3/s)
SYSTEM = 20.0 / 0.006**2


def operating_point(k):
    """Bisection on fan pressure minus system pressure."""
    low, high = 0.0, V0
    for _ in range(80):
        mid = (low + high) / 2
        if P0 * (1 - mid / V0) > k * mid * mid:
            low = mid
        else:
            high = mid
    return low, k * low * low


clean, dirty = operating_point(SYSTEM), operating_point(4 * SYSTEM)
show("operating flow", clean[0] * 1000, ".1f", "L/s")
show("operating pressure", clean[1], ".0f", "Pa")
show("flow with four times the resistance", dirty[0] * 1000, ".1f", "L/s")
show("flow lost to the blocked filter", (1 - dirty[0] / clean[0]) * 100, ".0f", "%")
show("fan power at 80% speed", 0.8**3 * 100, ".0f", "%")

# 4. Fan failure with 20 W into a 150 J/K sink.
power, capacity, limit = 20.0, 150.0, 60.0
with_fan, without = power * r_fan, power * r_still
tau = r_still * capacity
show("sink rise with the fan", with_fan, ".1f", "K")
show("sink rise without the fan", without, ".0f", "K")
show("still-air time constant", tau, ".0f", "s")
show("time from fan failure to 60 K", tau * log((without - with_fan) / (without - limit)), ".0f", "s")
show("time from cold to 60 K without a fan", tau * log(without / (without - limit)), ".0f", "s")
show("parallel path the fan adds", 1 / (1 / r_fan - 1 / r_still), ".2f", "K/W")

# Independent check: step the energy balance instead of using the logarithm.
rise, seconds = with_fan, 0
while rise < limit:
    rise += (power - rise / r_still) / capacity
    seconds += 1
closed = tau * log((without - with_fan) / (without - limit))
checks = [
    abs(seconds - closed) < 2,
    abs(P0 * (1 - clean[0] / V0) - clean[1]) < 1e-6,
    0 < eff_fan < eff_still < 1,
    abs(without * (1 - exp(-1)) - without * 0.632) < 0.1,
]
print("Checks passed:", all(checks))
