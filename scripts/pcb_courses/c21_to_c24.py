"""Courses 21 to 24: materials, stiffness, tolerances and enclosures."""

from .common import course

MATERIALS = course(
    "pcb-mech-materials", 21, "Board Materials and Mechanical Properties", "Advanced", 45,
    "Treat the board as an engineering material. You will calculate stress and strain, average the stiffness and "
    "expansion of copper and glass-epoxy, follow a board through its glass transition, and find why via barrels yield.",
    ["Calculate stress, strain and free thermal expansion for a loaded or heated board.",
     "Average laminate stiffness and expansion from the copper and dielectric layers.",
     "Estimate the elastic stress in a plated barrel and explain when that estimate stops being valid."],
    ["pcb-multilayer", "pcb-manufacturing"],
    "Complete 12. Multilayer PCB Design and 16. PCB Manufacturing and Assembly first. You need stackup vocabulary, "
    "algebra and SI prefixes; no earlier mechanics course is assumed.",
    [
        ("stress", "Stress, strain and stiffness", [
            "Stress is force divided by the area that carries it, σ = F/A, and strain is the change in length divided by the "
            "original length. In the elastic range they are proportional, σ = Eε, where E is Young's modulus. A 100 N pull on a "
            "strip 10 mm wide and 1.6 mm thick gives 6.25 MPa. With E = 22 GPa the strain is 284 µε, or 0.0284%. That is a small "
            "movement, yet it is already a meaningful fraction of what a brittle solder joint or ceramic capacitor tolerates.",
            "Working in newtons, millimetres and megapascals keeps the arithmetic consistent, because 1 MPa equals 1 N/mm². "
            "Typical room-temperature moduli are about 22 GPa for woven glass-epoxy in its plane, 110 GPa for copper, 69 GPa for "
            "aluminium and 200 GPa for steel. Treat these as starting values. The laminate supplier's data sheet, the glass style "
            "and the resin content decide the number you should put in a released calculation.",
        ],
            "σ = 100 N / (10 mm × 1.6 mm) = 6.25 MPa\nε = 6.25 MPa / 22,000 MPa = 284 µε",
            "Mixing metres with megapascals. Choose N, mm and MPa, or N, m and Pa, and stay with that set for the whole calculation.",
            ("A 10 mm × 1.6 mm FR-4 strip carries 100 N. Its tensile stress is:",
             ["6.25 MPa", "62.5 MPa", "0.625 MPa"],
             "100 N divided by 16 mm² is 6.25 N/mm², which is 6.25 MPa.")),
        ("laminate", "The board as a composite", [
            "A finished board is a stack of copper and glass-epoxy, so its in-plane stiffness is a thickness-weighted average. For "
            "layers that stretch together, E_avg = ΣE·t / Σt. A 1.6 mm board with two solid 35 µm copper layers has 0.070 mm of "
            "copper and 1.530 mm of dielectric, which averages to 25.9 GPa. Patterned copper contributes less, so designers often "
            "multiply its thickness by the coverage of that layer before averaging.",
            "Expansion averages differently, because a stiffer layer pulls harder on its neighbours: α_avg = ΣE·t·α / ΣE·t. With "
            "14 ppm/K for the laminate and 17 ppm/K for copper the board expands at 14.6 ppm/K. The laminate is also orthotropic: the "
            "warp and fill directions differ slightly, and the through-thickness direction, with no glass running along it, is far "
            "softer and expands several times as much as the plane does.",
        ],
            "E_avg = (0.070 × 110 + 1.530 × 22) / 1.600 = 25.9 GPa\nα_avg = 14.6 ppm/K, weighted by E·t rather than by thickness alone",
            "Averaging expansion by thickness only. Copper is thin but five times stiffer than the laminate, so it counts for more than its thickness suggests.",
            ("Why is laminate expansion averaged with E·t weights?",
             ["Stiffer layers pull harder on their neighbours", "Thicker layers always have a higher modulus", "Copper does not expand when heated"],
             "Each layer's internal force scales with its modulus and thickness, so both set its influence on the shared strain.")),
        ("expansion", "Thermal expansion and the glass transition", [
            "Free expansion is ΔL = αLΔT, and trouble starts when two parts want different lengths. A 100 mm board screwed to an "
            "aluminium plate at 23 ppm/K must absorb 51 µm of difference over a 60 K rise. Round holes at every corner force the board "
            "to bow or the screws to slip. One round hole as the datum, one slot and clearance elsewhere let the parts move without "
            "loading the solder joints.",
            "Through the thickness the behaviour changes at the glass transition temperature, Tg. A common laminate expands at about "
            "50 ppm/K below Tg and 250 ppm/K above it. Heating a 1.6 mm board with Tg = 150 °C from 25 °C to 260 °C makes it 54 µm "
            "thicker, while free copper would grow only 6.4 µm. That gap is why lead-free reflow is the hardest event in the life of "
            "many plated holes, and why thick boards use high-Tg, low-expansion material.",
        ],
            "Below Tg: 50 ppm/K × 125 K = 0.63%\nAbove Tg: 250 ppm/K × 110 K = 2.75%\nTotal 3.38% of 1.6 mm = 54 µm, against 6.4 µm for copper",
            "Using the in-plane expansion for the thickness direction. The z value is several times larger and jumps again above Tg.",
            ("Above Tg, the through-thickness expansion of FR-4:",
             ["Rises to several times its value below Tg", "Falls to nearly zero", "Becomes equal to that of copper"],
             "The resin softens at Tg and its expansion rises sharply; the glass restrains only the plane directions.")),
        ("barrel", "Load sharing in a plated barrel", [
            "Below Tg, a 100 K rise asks the laminate around a hole to grow 5.28 µm more than the copper barrel through 1.6 mm. Neither "
            "gets its way: the barrel stretches and the nearby laminate is held back. Model each as a spring with compliance "
            "L/(AE). For a 0.3 mm drill with 25 µm plating the barrel gives 0.673 µm/N. A widely used estimate takes the loaded "
            "laminate as a ring whose outside diameter is the drill plus one board thickness, which gives 0.165 µm/N.",
            "The shared force is the mismatch divided by the total compliance, 6.29 N, and dividing by the copper ring area gives "
            "291 MPa. Plated copper commonly yields near 170 to 180 MPa, so the elastic answer says the barrel does not stay elastic. "
            "It deforms plastically each cycle and accumulates damage. The elastic model is still useful: it ranks designs and shows "
            "that thicker plating, a thinner board or lower z expansion all help.",
        ],
            "F = 5.28 µm / (0.673 + 0.165) µm/N = 6.29 N\nσ = F / A_barrel = 291 MPa, above the yield strength of plated copper",
            "Reporting the elastic 291 MPa as the real stress. Past yield, strain and cycle count decide life, not elastic stress.",
            ("An elastic barrel stress above the copper yield strength means:",
             ["The barrel deforms plastically, so life must be judged from strain and cycles",
              "The barrel always breaks on the first heating",
              "The calculation must contain an arithmetic error"],
             "Yielding limits the stress but leaves plastic strain in every cycle, which is what drives low-cycle fatigue.")),
    ],
    ["Download the calculator, run it with python3, and confirm the barrel compliance of 0.673 µm/N and the laminate compliance of 0.165 µm/N.",
     "In the studio, build the equivalent circuit: a 5.28 V DC source for the mismatch, then R1 = 0.673 Ω and R2 = 0.165 Ω in series to ground. Here 1 V stands for 1 µm and 1 A for 1 N.",
     "Run the DC operating point, read the current through R1, and divide it by the barrel area of 0.0216 mm² to get the stress.",
     "Change the plating to 20 µm in the calculator, copy the new compliance into R1, and rerun. Record which way the force and the stress moved."],
    "The studio shows 6.3 A, matching the 6.29 N barrel force and 291 MPa. With 20 µm plating the force falls to about 5.3 N, because the barrel is softer, but the stress rises to about 303 MPa because less copper carries it. The circuit is an elastic model; it does not simulate yielding.",
    "Choose a laminate and plating specification for a 2.4 mm board with 0.3 mm vias that must survive six lead-free reflow passes.",
    ["Thickness growth from 25 °C to 260 °C is calculated for two laminates from their published Tg and z expansion.",
     "The elastic barrel stress is compared for 20 µm and 25 µm plating with every input value listed.",
     "The report states that the elastic model ranks options and names the coupon test that would prove the choice."],
    [
        ("stress", "A strain of 284 µε in a material with E = 22 GPa corresponds to a stress of about:",
         ["6.2 MPa", "62 MPa", "77 MPa"], "σ = Eε = 22,000 MPa × 0.000284 = 6.2 MPa."),
        ("laminate", "Two solid copper layers raise the in-plane modulus of a 1.6 mm board from 22 GPa to about:",
         ["25.9 GPa", "66 GPa", "110 GPa"], "The thickness-weighted average of 0.070 mm copper and 1.530 mm laminate is 25.9 GPa."),
        ("expansion", "A 1.6 mm board is heated from 25 °C to 260 °C with Tg = 150 °C. Most of its thickness growth happens:",
         ["Above Tg", "Below Tg", "Evenly across the whole range"], "110 K at 250 ppm/K contributes 2.75%, against 0.63% from the 125 K below Tg."),
        ("barrel", "Which change lowers the elastic stress in a via barrel?",
         ["Thicker copper plating", "A thicker board", "A laminate with higher z expansion"],
         "More copper area shares the force; the other two increase the mismatch the barrel must absorb."),
        ("expansion", "One round datum hole and one slot between a board and an aluminium plate:",
         ["Lets the two parts expand by different amounts", "Raises the clamp force on the board", "Removes the need for clearance holes"],
         "The slot frees one direction, so the expansion mismatch becomes sliding instead of bending."),
    ],
    [("MIT OpenCourseWare 3.11: Mechanics of Materials", "https://ocw.mit.edu/courses/3-11-mechanics-of-materials-fall-1999/"),
     ("Engineering ToolBox: linear expansion coefficients", "https://www.engineeringtoolbox.com/linear-expansion-coefficients-d_95.html"),
     ("IPC standards", "https://www.electronics.org/ipc-standards")],
    "circuit",
)

STIFFNESS = course(
    "pcb-mech-stiffness", 22, "Board Stiffness, Deflection and Supports", "Advanced", 45,
    "Predict how far a board bends and how hard that bends its components. You will use beam formulas for deflection and "
    "surface strain, place supports with the span-cubed rule, and check how a press fixture shares load.",
    ["Calculate second moment of area, deflection, bending stress and surface strain for a supported board.",
     "Use the span and thickness exponents to choose between more supports and a thicker board.",
     "Find how parallel supports share a load, including after one support is lost."],
    ["pcb-mech-materials"],
    "Complete 21. Board Materials and Mechanical Properties first. You need stress, strain and Young's modulus.",
    [
        ("inertia", "Second moment of area", [
            "Bending stiffness depends on material and on shape. For a rectangular section the second moment of area is I = bt³/12, "
            "with b the width and t the thickness in the bending direction. A board 100 mm wide and 1.6 mm thick has I = 34.1 mm⁴. "
            "The cube matters most: halving the thickness to 0.8 mm divides stiffness by 8, and going from 1.6 mm to 2.4 mm "
            "multiplies it by 3.37.",
            "Doubling the width only doubles I, so a wide thin board is still floppy. Components, connectors and shields add local "
            "stiffness, but they do it by carrying load through their solder joints, which is rarely what you want. When a board "
            "must be stiffer, the cheap options are a shorter span, a formed metal stiffener along an edge, or more thickness, in "
            "roughly that order of weight and cost.",
        ],
            "I = 100 × 1.6³ / 12 = 34.1 mm⁴\n1.6 mm against 0.8 mm: 2³ = 8 times stiffer\n2.4 mm against 1.6 mm: 1.5³ = 3.37 times stiffer",
            "Swapping b and t. The thickness that is cubed is the dimension perpendicular to the board surface when the board bends flatwise.",
            ("Halving board thickness changes flatwise bending stiffness by a factor of:",
             ["1/8", "1/2", "1/4"], "Stiffness follows t³, and (1/2)³ is 1/8.")),
        ("deflection", "Deflection, stress and strain", [
            "A board resting on two edges with a force at mid-span behaves like a simply supported beam: δ = FL³/(48EI). With 20 N on "
            "a 100 mm span and the section above, the deflection is 0.55 mm. The peak moment is FL/4, and the surface stress is "
            "Mc/I with c half the thickness, which gives 11.7 MPa. The laminate itself is far from failure at that stress.",
            "The components are the weak point, because they are forced to follow the surface. Surface strain is σ/E, here 533 µε. "
            "Ceramic capacitors, large ball grid arrays and stiff connectors dislike strain more than stress, and the damage also "
            "depends on how fast the strain is applied. Many teams use a value near 500 µε as a trigger for closer review, then "
            "measure with strain gauges during assembly, in-circuit test and depaneling.",
        ],
            "δ = 20 × 100³ / (48 × 22,000 × 34.13) = 0.55 mm\nσ = 500 N·mm × 0.8 mm / 34.13 mm⁴ = 11.7 MPa\nε = 11.7 / 22,000 = 533 µε",
            "Approving a board because the FR-4 stress is low. The capacitor or BGA soldered to the surface fails long before the laminate does.",
            ("During board bending, which quantity best predicts risk to a ceramic capacitor?",
             ["Surface strain at the part", "Total board mass", "Tensile strength of FR-4"],
             "The part is bonded to the surface and must follow its strain, so strain and strain rate decide the risk.")),
        ("supports", "Spans, standoffs and stiffeners", [
            "Because deflection follows L³, supports are the strongest lever. Adding a middle standoff that cuts the 100 mm span to "
            "50 mm reduces mid-span deflection from 0.55 mm to 0.069 mm, one eighth. Strain follows the span directly for the same "
            "force, so it falls by half, to 266 µε. Put supports next to connectors, heavy parts and test points, where the "
            "force enters, instead of only at the corners.",
            "Support location also decides which way strain points. A capacitor whose length lies along the bending direction sees "
            "the full strain; turned 90° it sees much less. Keep sensitive parts away from standoffs, breakaway tabs and board "
            "edges, because clamped regions and score lines concentrate curvature. Record the assumed supports on the assembly "
            "drawing, since a missing screw changes every number in this lesson.",
        ],
            "Span 100 mm: δ = 0.55 mm, ε = 533 µε\nSpan 50 mm: δ = 0.069 mm, ε = 266 µε\nDeflection falls 8 times, strain falls 2 times",
            "Putting a standoff directly beside a large ceramic capacitor. The clamp stops deflection but creates a sharp change of curvature at the part.",
            ("Halving the span under the same centre force changes deflection and strain by:",
             ["1/8 and 1/2", "1/2 and 1/2", "1/8 and 1/8"], "Deflection follows L³ while the moment, and therefore strain, follows L.")),
        ("sharing", "Load sharing between supports", [
            "When a rigid press plate pushes on several supports, all of them deflect together and each carries force in proportion "
            "to its stiffness. Three supports of 200, 200 and 100 N/mm under 60 N move 0.12 mm and carry 24 N, 24 N and 12 N. The "
            "board alone, at 36 N/mm for the 100 mm span, is much softer than any of them, which is why press fixtures need pins "
            "directly under the connector.",
            "Losing a support does more than remove its share. With one stiff support missing the plate moves 0.20 mm, and the "
            "remaining stiff support carries 40 N, 67% more than before. The same logic applies to a missing screw or a worn "
            "fixture pin. Electrical engineers already know this problem: compliances behave like parallel resistors, force like "
            "current and movement like voltage, so the studio's DC solver can answer it.",
        ],
            "Stiffness 200 + 200 + 100 = 500 N/mm: 60 N gives 0.12 mm and 24, 24, 12 N\nOne 200 N/mm support missing: 0.20 mm and 40, 20 N",
            "Dividing the load equally between supports. Force follows stiffness, so the stiffest path is loaded first and hardest.",
            ("Two parallel supports have stiffness 200 and 100 N/mm. Under a rigid plate the stiffer one carries:",
             ["Two thirds of the load", "Half of the load", "One third of the load"],
             "Both move the same distance, so force divides in proportion to stiffness: 200/300 of the total.")),
    ],
    ["Run the calculator and note the deflection and strain for the 100 mm and 50 mm spans.",
     "In the studio, model the fixture: a DC current source of 60 A with its + pin on GND and its − pin on net PLATE, then R1 = 5 mΩ, R2 = 5 mΩ and R3 = 10 mΩ from PLATE to GND. Here 1 A stands for 1 N and 1 V for 1 mm.",
     "Run the DC operating point and read the PLATE voltage and the three resistor currents.",
     "Open Fault injection, add a component failure on R1, rerun, and compare the new deflection and forces with the calculator."],
    "The healthy fixture reads 120 mV, which is 0.12 mm, with 24 A, 24 A and 12 A. With R1 failed it reads 200 mV and 40 A and 20 A. Both runs match the calculator, and each set of forces adds up to 60 N.",
    "Specify the supports for a 160 mm × 100 mm board that takes 80 N of connector insertion force at the middle of one long edge.",
    ["Deflection and surface strain are calculated for at least two support layouts.",
     "The chosen layout keeps calculated strain below 500 µε at the connector and at the nearest ceramic part.",
     "The assembly drawing shows support positions, and a one-support-missing case is reported."],
    [
        ("inertia", "Compared with 1.6 mm, a 2.4 mm board of the same width is stiffer by a factor of:",
         ["3.37", "1.5", "2.25"], "(2.4/1.6)³ = 1.5³ = 3.37."),
        ("deflection", "A 20 N load at the middle of a 100 mm span bends the example board by about:",
         ["0.55 mm", "0.055 mm", "5.5 mm"], "FL³/(48EI) with I = 34.1 mm⁴ and E = 22 GPa gives 0.55 mm."),
        ("supports", "Which change reduces mid-span deflection the most?",
         ["Halving the span", "Doubling the board width", "Raising the modulus by 20%"],
         "Halving the span divides deflection by 8; doubling the width only halves it."),
        ("sharing", "One of two 200 N/mm supports fails beside a remaining 100 N/mm support under 60 N. The remaining stiff support carries:",
         ["40 N", "30 N", "24 N"], "The load now divides between 200 and 100 N/mm, so 60 × 200/300 = 40 N."),
        ("deflection", "Surface strain in bending equals:",
         ["Surface stress divided by modulus", "Deflection divided by thickness", "Force divided by board area"],
         "Hooke's law at the surface: ε = σ/E, with σ = Mc/I."),
    ],
    [("MIT OpenCourseWare 2.001: Mechanics and Materials I", "https://ocw.mit.edu/courses/2-001-mechanics-materials-i-fall-2006/"),
     ("Engineering ToolBox: beam stress and deflection", "https://www.engineeringtoolbox.com/beam-stress-deflection-d_1312.html"),
     ("Engineering ToolBox: area moment of inertia", "https://www.engineeringtoolbox.com/area-moment-inertia-d_1328.html")],
    "circuit",
)

TOLERANCES = course(
    "pcb-mech-tolerances", 23, "Mechanical Drawings, GD&T and Tolerance Stack-Ups", "Advanced", 50,
    "Turn a board into a part that fits every time. You will read position tolerances, add up a stack by worst case and by "
    "root-sum-square, size clearance holes with the fastener formulas, and run a Monte Carlo tolerance study.",
    ["Read datums and position tolerances and convert measured offsets into a true position value.",
     "Calculate worst-case and statistical gaps for a one-dimensional stack.",
     "Choose hole tolerances for floating and fixed fasteners and interpret Cpk."],
    ["pcb-footprints", "pcb-manufacturing"],
    "Complete 10. Footprints and Component Libraries and 16. PCB Manufacturing and Assembly first. You need board outlines, drill data and fabrication limits.",
    [
        ("position", "Datums and position tolerance", [
            "A drawing must say what to measure from. Datums do that: usually the board surface that seats on the standoffs, then one "
            "locating hole, then a second hole or slot that stops rotation. Geometric dimensioning and tolerancing, defined in ASME "
            "Y14.5 and the ISO GPS standards, then controls features relative to those datums. For holes, the most useful control is "
            "position, which gives a round tolerance zone around the exact location.",
            "The zone is a diameter, so a measured offset has to be doubled. A hole that lands 0.08 mm off in X and 0.06 mm off in Y "
            "is 0.10 mm from its true centre, and its position value is 0.20 mm. A plus-or-minus pair of dimensions gives a square "
            "zone instead, which accepts corner errors that a round zone rejects and hides which feature is the reference.",
        ],
            "Position = 2 × √(0.08² + 0.06²) = 2 × 0.10 = 0.20 mm\nA position tolerance of ⌀0.20 mm accepts this hole with nothing to spare",
            "Comparing the radial offset with the tolerance. The number in the feature control frame is a diameter, so 0.10 mm off centre uses 0.20 mm of it.",
            ("A hole is 0.08 mm off in X and 0.06 mm off in Y. Its position value is:",
             ["0.20 mm", "0.10 mm", "0.14 mm"], "The offset is 0.10 mm and position is reported as a diameter, 0.20 mm.")),
        ("stack", "Worst-case and RSS stacks", [
            "A stack-up walks from one side of a gap to the other and gives every dimension a sign. Inside an enclosure 17.0 ± 0.25 mm "
            "high, a 6.0 ± 0.13 mm standoff, a 1.6 ± 0.16 mm board and an 8.5 ± 0.20 mm connector leave a nominal gap of 0.90 mm. Worst "
            "case adds the tolerances directly to 0.74 mm, so the smallest possible gap is 0.16 mm.",
            "Worst case is certain but expensive, because all parts almost never sit at their limits together. Root-sum-square "
            "combines independent tolerances as √ΣT², here 0.38 mm, for a minimum gap of 0.52 mm. That result assumes centred, "
            "independent processes of similar capability. Use worst case for safety, sealing and low volumes; use RSS when you have "
            "process data and can accept a small, stated fraction of misfits.",
        ],
            "Gap = 17.0 − 6.0 − 1.6 − 8.5 = 0.90 mm\nWorst case: 0.90 − 0.74 = 0.16 mm\nRSS: 0.90 − 0.38 = 0.52 mm",
            "Using RSS on parts from one mould cavity or one shifted process. Their errors are not independent or centred, so the statistical credit is not real.",
            ("RSS stacking is justified when the contributing dimensions are:",
             ["Independent and centred on nominal", "All at their upper limits", "Measured from the same worn tool"],
             "Independent errors partly cancel; a shared bias adds directly and removes that benefit.")),
        ("fasteners", "Holes for screws", [
            "Two formulas cover most board mounting. When a screw passes through clearance holes in both parts and a nut clamps them, "
            "the fastener floats: each part may have position tolerance T = H − F, hole minus fastener. An M3 screw in 3.4 mm holes "
            "allows 0.4 mm. When the screw threads into one part, that part fixes the axis and the clearance is shared, so each "
            "part gets T = (H − F)/2, or 0.2 mm.",
            "Holes come out at different sizes, and a larger hole leaves more room. The maximum material condition modifier, a circled "
            "M, turns that into usable tolerance: a hole 0.05 mm larger than its smallest limit gains 0.05 mm of position, giving "
            "0.25 mm in the fixed case. Put the smallest hole and the largest screw in the formula. Also check that the screw "
            "head still covers the hole and clears nearby copper.",
        ],
            "Floating: T = 3.4 − 3.0 = 0.4 mm on each part\nFixed: T = (3.4 − 3.0)/2 = 0.2 mm on each part\nWith a 0.05 mm bonus: 0.25 mm",
            "Using the floating formula for a screw that threads into a standoff. The threaded part fixes the axis, so half of the clearance is already spoken for.",
            ("An M3 screw passes through a 3.4 mm board hole into a threaded standoff. Each part may have a position tolerance of:",
             ["0.2 mm", "0.4 mm", "0.8 mm"], "This is the fixed-fastener case: (3.4 − 3.0)/2 = 0.2 mm.")),
        ("statistics", "Monte Carlo and process capability", [
            "Monte Carlo analysis builds thousands of virtual assemblies from assumed distributions and counts the outcome. For the "
            "three stacked parts, the height is 16.1 mm with a worst-case band of 0.49 mm. If each dimension is spread evenly "
            "across its tolerance, the standard deviation of the total is 0.166 mm. The studio's Monte Carlo analysis does exactly "
            "this for resistors, so a series string of resistors becomes a stack of parts.",
            "Capability connects those distributions to a supplier. Cpk is the distance from the mean to the nearer limit divided by "
            "three standard deviations. A position process averaging 0.08 mm with σ = 0.03 mm against a 0.20 mm limit has Cpk = 1.33, "
            "about 32 ppm out of tolerance if the data are normal. Ask for the number of samples behind any Cpk, because a value "
            "from five parts says very little.",
        ],
            "σ_total = √(0.13² + 0.16² + 0.20²)/√3 = 0.166 mm\nCpk = (0.20 − 0.08)/(3 × 0.03) = 1.33, about 32 ppm",
            "Quoting a Monte Carlo result without its input distributions. The output is only as true as the assumed spread and centring of every part.",
            ("A process has its mean 0.12 mm from the only limit and σ = 0.03 mm. Its Cpk is:",
             ["1.33", "4.00", "0.75"], "Cpk = 0.12/(3 × 0.03) = 1.33.")),
    ],
    ["Run the calculator and record the worst-case and RSS gaps for the enclosure stack.",
     "In the studio, build the part stack as resistors in series: a 1 A DC current source with + on GND and − on net TOP, then 8.5 Ω at 2.35%, 1.6 Ω at 10% and 6 Ω at 2.17% down to GND. Here 1 Ω stands for 1 mm.",
     "Run Monte Carlo with 200 runs, seed 42 and the DC operating point as the base analysis, then read mean, minimum, maximum and standard deviation for TOP.",
     "Rerun with 16 runs and compare the two spreads with the worst-case band of 15.61 to 16.59 mm."],
    "With 200 runs the TOP net averages 16.103 V, ranges from 15.684 V to 16.569 V and has a standard deviation near 164 mV, against 0.166 mm in theory. Sixteen runs report a narrower range and a poorer estimate of the spread. No run leaves the worst-case band.",
    "Produce the mounting and height tolerance package for a board that carries a panel-mounted USB connector.",
    ["The drawing names three datums and gives position tolerances for the mounting holes and the connector.",
     "Worst-case and RSS results are both shown, with a stated reason for the one used to accept the design.",
     "The Monte Carlo study lists its distributions, seed, run count and predicted misfit rate."],
    [
        ("position", "A position tolerance of ⌀0.20 mm allows a hole centre to be off by at most:",
         ["0.10 mm in any direction", "0.20 mm in any direction", "0.20 mm in X and 0.20 mm in Y"],
         "The zone is a circle of 0.20 mm diameter, so the radial error may be 0.10 mm."),
        ("stack", "Four tolerances of 0.25, 0.13, 0.16 and 0.20 mm combine by RSS to about:",
         ["0.38 mm", "0.74 mm", "0.19 mm"], "√(0.0625 + 0.0169 + 0.0256 + 0.0400) = 0.38 mm."),
        ("stack", "A gasketed safety enclosure is built in a batch of ten. The safer stack method is:",
         ["Worst case", "RSS with assumed Cpk", "Nominal dimensions only"],
         "Low volume and a safety function leave no process data to support statistical credit."),
        ("fasteners", "A circled M after a hole's position tolerance means the tolerance:",
         ["Grows as the hole gets larger than its smallest size", "Applies only to metric screws", "Must be measured at maximum temperature"],
         "At maximum material condition the hole is smallest; extra size becomes bonus tolerance."),
        ("statistics", "The most important thing to record beside a Monte Carlo tolerance result is:",
         ["The assumed distributions and run count", "The plotting colours", "The computer's processor speed"],
         "The assumptions determine the result, and the run count determines its precision."),
    ],
    [("ASME Y14.5: Dimensioning and Tolerancing", "https://www.asme.org/codes-standards/find-codes-standards/y14-5-dimensioning-tolerancing"),
     ("NIST/SEMATECH e-Handbook: propagation of error", "https://www.itl.nist.gov/div898/handbook/mpc/section5/mpc55.htm"),
     ("Geometric dimensioning and tolerancing (overview)", "https://en.wikipedia.org/wiki/Geometric_dimensioning_and_tolerancing")],
    "circuit",
)

ENCLOSURES = course(
    "pcb-mech-enclosures", 24, "Enclosure Design and ECAD-MCAD Integration", "Advanced", 50,
    "Design the board and its box as one product. You will budget height from real component data, exchange geometry between "
    "electrical and mechanical CAD without datum errors, size snap-fits and gaskets, and limit openings that leak noise.",
    ["Build a height and keep-out budget from component heights, clearances and wall thickness.",
     "Define an exchange process between board and enclosure tools with one origin and one revision.",
     "Size a snap-fit arm, gasket groove and ventilation slot and state the limits of each formula."],
    ["pcb-placement-routing", "pcb-mech-tolerances"],
    "Complete 11. PCB Placement and Routing and 23. Mechanical Drawings, GD&T and Tolerance Stack-Ups first.",
    [
        ("envelope", "Height budget and keep-outs", [
            "Start the enclosure from the tallest part, not from a catalogue box. With 6 mm standoffs, a 1.6 mm board, a 10 mm vertical "
            "TO-220 regulator and 1.5 mm of clearance, the inner height is 19.1 mm. Two 2.5 mm walls make the outside 24.1 mm. "
            "Laying the regulator flat makes the 9 mm terminal block the tallest part and saves exactly 1 mm, to 18.1 mm, so the "
            "next part always limits the gain.",
            "Keep-outs carry the same information in the plane. Reserve space for screw heads and washers, the swing of a mating plug, "
            "cable bend radius, tool access, antenna clearance and any rib or boss that reaches down from the lid. Give each "
            "keep-out an owner and a reason. An unexplained rectangle gets deleted in the next revision, and the collision returns "
            "when the first enclosure arrives.",
        ],
            "6.0 + 1.6 + 10.0 + 1.5 = 19.1 mm inside\n19.1 + 2 × 2.5 = 24.1 mm outside\nRegulator laid flat: 6.0 + 1.6 + 9.0 + 1.5 = 18.1 mm",
            "Using the component body height without the solder standoff, the mated plug or the tallest permitted tolerance.",
            ("Laying down the tallest part lowers the enclosure only as far as:",
             ["The next tallest part allows", "The board thickness allows", "The wall thickness allows"],
             "Once the tallest part is lower, another part sets the limit.")),
        ("exchange", "Exchanging geometry between tools", [
            "Electrical and mechanical CAD describe the same board in different ways, so agree on the exchange before layout starts. "
            "STEP files carry solid geometry of the board and its parts. IDF is an older text format with an outline and component "
            "heights. IDX, maintained through the ProSTEP iViP association, sends proposed changes back and forth so each side can "
            "accept or reject a moved hole instead of importing a whole new board.",
            "Most exchange failures are bookkeeping. If the mechanical model places a connector 72 mm from the enclosure wall and "
            "the board starts 4 mm inside that wall, the connector belongs 68.0 mm from the board corner. Choose one origin, usually "
            "a mounting hole, and write it on both drawings. Export with a revision number, check one asymmetric feature after every "
            "import, and never edit the outline in both tools at once.",
        ],
            "Enclosure datum: connector at X = 72.0 mm, board edge at X = 4.0 mm\nBoard datum: connector at X = 72.0 − 4.0 = 68.0 mm",
            "Trusting that an import looks right. A mirrored or offset board can look normal until a non-symmetrical connector is checked.",
            ("The best origin for ECAD-MCAD exchange is:",
             ["One mounting hole defined on both drawings", "The centre of the tallest component", "Whatever each tool uses by default"],
             "A physical feature shared by both parts makes the coordinates checkable on real hardware.")),
        ("plastics", "Walls, bosses and snap-fits", [
            "Moulded plastic rewards even wall thickness. Thick sections cool slowly and leave sink marks, so ribs are usually kept near "
            "60% of the wall they join, and corners get radii. Faces parallel to the mould opening need draft: 1° over 20 mm moves "
            "the face 0.35 mm, which can consume the clearance beside a connector. Screw bosses need a wall around them and a "
            "hole matched to the chosen thread-forming screw.",
            "A snap hook is a cantilever that must bend and recover. Its root strain is ε = 1.5ty/L², with t the thickness, y the "
            "undercut and L the arm length. A hook 1.5 mm thick and 12 mm long with a 1.2 mm undercut reaches 1.88% and needs 8.1 N if it "
            "is 6 mm wide in a 2.3 GPa plastic. Lengthening it to 16 mm cuts the strain to 1.05%. Compare the result with the "
            "supplier's allowable strain for repeated use, at the coldest assembly temperature.",
        ],
            "ε = 1.5 × 1.5 × 1.2 / 12² = 1.88%\nWith L = 16 mm: 1.05%\nF = w t² E ε / (6L) = 8.1 N",
            "Fixing a breaking hook by making it thicker. Strain rises with thickness, so the arm should be longer or the undercut smaller.",
            ("A snap hook breaks during assembly. Which change lowers its strain?",
             ["A longer arm", "A thicker arm", "A deeper undercut"], "ε = 1.5ty/L², so strain falls with the square of arm length.")),
        ("openings", "Gaskets, vents and shielding", [
            "A gasket seals only while it is squeezed. A 2.0 mm cord in a 1.5 mm groove is compressed 25% at nominal, but a groove "
            "tolerance of 0.10 mm makes that 20% to 30%. Too little leaks; too much bows the lid between screws or sets the rubber "
            "permanently. The groove also needs spare volume, because rubber is nearly incompressible, and the lid must be stiff "
            "enough to keep pressure between fasteners.",
            "Openings leak electrical noise by their longest dimension, not their area. A common starting rule keeps slots below a "
            "twentieth of a wavelength at the highest frequency of concern, which is 15 mm at 1 GHz. One 60 mm seam is worse than "
            "many small round holes with the same open area. Painted joints count as slots too, so plan bare, conductive contact "
            "points around a metal lid and specify them on the drawing.",
        ],
            "Squeeze = (2.0 − 1.5)/2.0 = 25%, from 20% to 30% over groove tolerance\nSlot limit = 300 mm / 20 = 15 mm at 1 GHz",
            "Checking gasket squeeze only at nominal size. The seal fails at the corner of the tolerance range, usually midway between two screws.",
            ("For shielding, the dimension of an opening that matters most is its:",
             ["Longest length", "Total area", "Depth of colour coating"], "A slot radiates according to its length compared with a wavelength.")),
    ],
    ["Run the calculator and record the inner height, the snap-fit strain and the gasket squeeze range.",
     "In the studio, place a linear regulator, a 2-way terminal block and a 4-pin header. In Manufacture, set the board to 80 × 50 × 1.6 mm.",
     "Generate the package, open the JSON 3D model, and read componentHeightM for each part. Compare the values with the calculator's 10.0, 9.0 and 8.5 mm.",
     "Open the 3D preview, identify the part that sets the lid height, and write the inner height and one keep-out for each connector."],
    "The 3D model lists 0.010 m for the TO-220 regulator, 0.009 m for the terminal block and 0.0085 m for the header, so the regulator sets the 19.1 mm inner height. The studio exports component boxes, not STEP geometry; confirm the final fit in mechanical CAD.",
    "Create the mechanical interface package for a small sensor product with a USB connector, one cable gland and a snap-on lid.",
    ["The height budget names the limiting part and includes worst-case tolerances.",
     "Both drawings use the same origin and revision, and one asymmetric feature is checked after import.",
     "Snap-fit strain, gasket squeeze range and maximum slot length are calculated from stated material data."],
    [
        ("envelope", "Standoff 6.0 mm, board 1.6 mm, tallest part 10.0 mm and clearance 1.5 mm need an inner height of:",
         ["19.1 mm", "17.6 mm", "24.1 mm"], "The four dimensions add to 19.1 mm; 24.1 mm is the outside with two 2.5 mm walls."),
        ("exchange", "Compared with resending a STEP file, an IDX exchange mainly adds:",
         ["Individual changes that can be accepted or rejected", "Higher surface detail on components", "Automatic electrical simulation"],
         "IDX communicates incremental proposals and responses between the two design teams."),
        ("plastics", "Doubling the length of a snap-fit arm changes its strain to:",
         ["One quarter", "One half", "Double"], "Strain is proportional to 1/L²."),
        ("openings", "A 2.0 mm cord sits in a groove 1.5 ± 0.10 mm deep. Its squeeze range is:",
         ["20% to 30%", "25% to 35%", "5% to 10%"], "Depths of 1.6 and 1.4 mm squeeze the cord by 0.4 and 0.6 mm."),
        ("openings", "Which opening leaks the most at 1 GHz for the same total area?",
         ["One 60 mm seam", "Twenty small round holes", "Four 10 mm slots"], "Leakage follows the longest dimension, and 60 mm is well above the 15 mm guideline."),
    ],
    [("KiCad PCB editor documentation", "https://docs.kicad.org/9.0/en/pcbnew/pcbnew.html"),
     ("ProSTEP iViP association", "https://www.prostep.org/"),
     ("MIT OpenCourseWare 2.72: Elements of Mechanical Design", "https://ocw.mit.edu/courses/2-72-elements-of-mechanical-design-spring-2009/")],
    "board",
)

COURSES = [MATERIALS, STIFFNESS, TOLERANCES, ENCLOSURES]
