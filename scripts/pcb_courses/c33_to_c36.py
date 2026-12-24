"""Courses 33 to 36: flex mechanics, finite elements, reliability testing and the expert capstone."""

from .common import course

FLEX = course(
    "pcb-mech-flex", 33, "Flex and Rigid-Flex Mechanics", "Expert", 50,
    "Bend circuits without breaking copper. You will locate the neutral axis, calculate copper strain for single-sided and "
    "double-sided flex, turn bend ratios into radii, and dimension folds, stiffeners and rigid-flex transitions.",
    ["Find the neutral axis of a layered flex and calculate copper strain at a bend radius.",
     "Choose a bend radius for static and dynamic use and explain why published ratios differ.",
     "Dimension developed length, stiffeners and rigid-flex transition zones."],
    ["pcb-mech-materials", "pcb-mech-stiffness"],
    "Complete 21. Board Materials and Mechanical Properties and 22. Board Stiffness, Deflection and Supports first.",
    [
        ("bending", "Bending strain", [
            "When a sheet bends, its outer face stretches, its inner face shortens, and one layer in between keeps its length. That layer is the "
            "neutral axis. Strain at any point is its distance from the neutral axis divided by the radius of that axis. A plain 0.2 mm "
            "sheet folded to an inside radius of 2 mm sees 4.8% at its outer face; at 20 mm it sees only 0.5%.",
            "Two facts follow. Strain is proportional to thickness, so thin flex tolerates tighter bends. Strain is set by geometry and not by "
            "force, so a softer material does not reduce it. Rolled-annealed copper stretches more before cracking and has a grain "
            "structure that suits repeated bending, while standard electrodeposited copper is usually reserved for flex that is bent only at "
            "assembly. State the copper type on the fabrication drawing.",
        ],
            "ε = c/R with c measured from the neutral axis\n0.2 mm sheet, 2 mm inside radius: 0.1/2.1 = 4.8%\n20 mm radius: 0.5%",
            "Choosing a softer cover material to reduce copper strain without checking where it moves the neutral axis.",
            ("Halving total flex thickness at the same bend radius changes outer strain to about:",
             ["One half", "One quarter", "The same value"], "Strain is proportional to distance from the neutral axis, which halves with thickness.")),
        ("neutral", "Where the copper sits", [
            "In a layered flex the neutral axis is the stiffness-weighted centre, ΣE·t·z/ΣE·t. Copper is more than twenty times stiffer than polyimide, "
            "so it pulls the axis toward itself. In a single-sided stack of 80.5 µm the axis lies 34.3 µm from the inner face, inside the "
            "copper layer, and at a 1 mm inside radius the copper sees just 0.9%.",
            "A double-sided stack has copper on both sides of the axis. The 161 µm example puts 4.0% into the outer copper at the "
            "same 1 mm radius, more than four times as much. That is the main reason dynamic bends use a single conductor layer in the "
            "bend zone. Cover layers matter too: balanced film above and below the copper keeps it near the axis, while a "
            "cover on one side only moves it away.",
        ],
            "Single-sided, 80.5 µm: axis at 34.3 µm, copper strain 0.9% at 1 mm\nDouble-sided, 161 µm: copper strain 4.0% at 1 mm",
            "Running both signal layers through a hinge because the board is thin. The second copper layer moves copper far from the neutral axis.",
            ("Why does a single-sided flex survive tighter bends than a double-sided one?",
             ["Its copper can sit near the neutral axis", "Its copper is always wider", "Polyimide becomes stiffer than copper"],
             "Copper close to the neutral axis sees little strain; two layers cannot both be there.")),
        ("ratios", "Static and dynamic bend ratios", [
            "Designers often quote the ratio of bend radius to flex thickness. A ratio of 10 on the 161 µm stack means a 1.6 mm radius and "
            "2.54% copper strain, which suits a fold made once at assembly. A ratio of 100 means 16.1 mm and 0.27%, which is the "
            "kind of value used for hinges and printer heads that move many thousands of times.",
            "Published ratios disagree, because they assume different copper, layer counts, cycle counts and acceptance rules. Some sources give "
            "6 to 10 for static single-sided flex and 100 or more for dynamic use. Treat these as starting points. The governing document is "
            "IPC-2223 with the fabricator's data, and a dynamic design should be proven on a bend tester at the real radius, "
            "speed and temperature, while its resistance is monitored.",
        ],
            "Ratio 10: R = 1.6 mm, copper strain 2.54%, bent once\nRatio 100: R = 16.1 mm, copper strain 0.27%, repeated bending",
            "Applying a static ratio to a part that a technician opens every week. Decide how many cycles the bend really sees before choosing.",
            ("A flex cable moves 50,000 times in a hinge. The best starting design is:",
             ["One copper layer and a radius near 100 times thickness", "Two copper layers and a radius of 10 times thickness", "Thicker copper with a tighter radius"],
             "Low copper strain comes from one layer near the neutral axis and a large radius.")),
        ("layout", "Folds, stiffeners and transitions", [
            "Dimension folds along the neutral axis. A 0.2 mm flex turned 90° around a 2 mm inside radius uses 3.30 mm of length, and a 180° fold "
            "uses 6.60 mm. When several flex layers fold together, the outer ones need more length. With a 0.3 mm spacing, a 180° "
            "fold needs 0.94 mm extra for each layer outward. Rigid-flex builders call this a bookbinder construction; without it the inner "
            "layers buckle.",
            "Keep vias, pads and component edges out of the bend and away from the rigid-to-flex transition. Route traces perpendicular to the bend "
            "line, stagger traces on opposite layers, and curve corners. Stiffeners support connectors and set insertion thickness: a "
            "0.10 mm tail that must be 0.30 mm for a ZIF socket needs 0.20 mm of stiffener and adhesive. End the stiffener and the cover layer at "
            "different positions so that no single line concentrates the bend.",
        ],
            "90° at 2 mm inside radius, 0.2 mm flex: π/2 × 2.1 = 3.30 mm\n180° fold, layers 0.3 mm apart: π × 0.3 = 0.94 mm extra",
            "Ending the stiffener, cover layer and trace taper on the same line. All the bending collects at that edge and the copper cracks there.",
            ("Traces crossing a bend should run:",
             ["Perpendicular to the bend line", "Along the bend line", "Diagonally with sharp corners"],
             "Perpendicular traces share strain evenly along their length and avoid twisting.")),
    ],
    ["Run the calculator and record the neutral axis and copper strain for both stacks at a 1 mm radius.",
     "Remove the coverlay and its adhesive from SINGLE, rerun, and explain which way the neutral axis moved and what happened to the copper strain.",
     "Change the 0.018 mm copper in DOUBLE to 0.009 mm and find the bend ratio that keeps copper strain below 0.3%.",
     "Sketch a fold for a product you know with its inside radius, developed length, stiffener thickness and a keep-out on both sides of the bend."],
    "The unedited program reports 0.9% copper strain for the single-sided stack and 4.0% for the double-sided one at 1 mm. Without a cover, the neutral axis moves toward the base film, the outer face of the copper sits further from it, and the strain rises slightly. The studio draws rigid boards only, so this lab runs in the program and on paper.",
    "Design the flex section that joins two rigid boards in a clamshell device opened 20 times a day for five years.",
    ["The cycle count is stated, and the copper type, layer count and radius follow from it.",
     "Copper strain is calculated from the real layer stack instead of a plain sheet.",
     "The drawing shows developed length, transition keep-outs, stiffeners and a monitored bend test."],
    [
        ("bending", "A plain 0.2 mm sheet bent to a 20 mm inside radius has an outer strain near:",
         ["0.5%", "5%", "0.05%"], "0.1 mm divided by 20.1 mm is 0.5%."),
        ("neutral", "The neutral axis of a layered flex lies at the:",
         ["Stiffness-weighted centre of the stack", "Middle of the thickest layer", "Outer face of the bend"],
         "Force balance gives ΣE·t·z/ΣE·t."),
        ("ratios", "Two reliable sources give different minimum bend ratios. The best action is to:",
         ["Check the assumptions, follow IPC-2223 and the fabricator, then test", "Use the smaller number", "Average the two numbers"],
         "Ratios depend on copper, layers, cycles and acceptance rules, so assumptions come first."),
        ("layout", "The developed length of a 90° fold with a 2 mm inside radius in 0.2 mm flex is:",
         ["3.30 mm", "2.00 mm", "6.60 mm"], "π/2 × (2 + 0.1) = 3.30 mm along the neutral axis."),
        ("neutral", "At the same 1 mm radius, the example double-sided flex compared with the single-sided one has copper strain that is:",
         ["More than four times higher", "About the same", "Half as high"], "4.0% against 0.9%."),
    ],
    [("IPC standards (IPC-2223 for flexible printed boards)", "https://www.electronics.org/ipc-standards"),
     ("Altium: flexible printed circuit design practices", "https://resources.altium.com/p/flexible-printed-circuit-design-best-practices"),
     ("MIT OpenCourseWare 2.001: Mechanics and Materials I", "https://ocw.mit.edu/courses/2-001-mechanics-materials-i-fall-2006/")],
    "calculator",
)

FEA = course(
    "pcb-mech-fea", 34, "Finite Element Analysis and Verification", "Expert", 55,
    "Learn what a finite element program does so that you can trust or reject its pictures. You will assemble a small model by "
    "hand, check reactions and convergence, test boundary conditions, and correlate a prediction with a measurement.",
    ["Assemble and solve a small stiffness model and check it with a reaction force.",
     "Run a mesh convergence study and estimate the error that remains.",
     "Judge boundary conditions and correlate modes with test data."],
    ["pcb-mech-stiffness", "pcb-mech-vibration"],
    "Complete 22. Board Stiffness, Deflection and Supports and 29. Modal Analysis and Random Vibration first.",
    [
        ("assembly", "Elements, nodes and stiffness", [
            "A finite element program divides a part into elements joined at nodes. Each element has a stiffness that links nodal forces to nodal "
            "displacements, and adding them all gives K·u = f. A stepped aluminium bar with areas of 40, 20 and 10 mm² and 40 mm per step, "
            "pulled with 100 N, needs three spring-like elements. The nodes move 1.43 µm, 4.29 µm and 10.00 µm.",
            "This is the same mathematics as a resistor network, which is how the studio's circuit solver can repeat the calculation: "
            "conductance is stiffness, voltage is displacement and current is force. The first check on any model costs nothing. "
            "The reaction at the support must equal the applied load, here 100 N. If it does not, the load, units or constraints "
            "are wrong, and no contour plot can rescue the result.",
        ],
            "Element compliance L/(EA): 14.29, 28.57 and 57.14 nm/N\nAt 100 N: 1.43 µm, 4.29 µm, 10.00 µm\nReaction: 100 N",
            "Opening the stress plot first. Check total mass, reaction forces and the deformed shape before you look at any colour scale.",
            ("The first numerical check on a static model should be that:",
             ["Reactions balance the applied loads", "The colour scale looks smooth", "The peak stress is below yield"],
             "Equilibrium must hold for the whole model before any local result means something.")),
        ("convergence", "Mesh convergence", [
            "An approximate mesh gives an approximate answer. For a tapered bar with an exact tip movement of 7.922 µm, one element with "
            "average area gives 6.857 µm, an error of -13.4%. Two elements give -4.9%, four give -1.5% and eight give -0.4%. "
            "As the mesh is refined, each halving of element size approaches a fourfold drop in error, so the observed order is close to 2.",
            "Real parts have no exact answer to compare with, but the pattern still helps. Solve three meshes, confirm that the change shrinks in a "
            "regular way, then extrapolate; here the result is 7.921 µm. Displacement converges before stress does. At a "
            "perfectly sharp inner corner the stress never converges, because the ideal answer is infinite. Model the real "
            "fillet, or judge that spot with a different method.",
        ],
            "Elements 1, 2, 4, 8: 6.857, 7.535, 7.807, 7.891 µm\nErrors: -13.4%, -4.9%, -1.5%, -0.4%\nObserved order 1.9, extrapolated value 7.921 µm",
            "Refining the mesh at a sharp corner until the stress looks acceptable. That number depends on element size and never settles.",
            ("Stress at a perfectly sharp re-entrant corner keeps rising with refinement because:",
             ["The ideal solution is infinite there", "The solver has rounding errors", "The material has yielded"],
             "It is a mathematical singularity; a real fillet radius gives a finite, convergent stress.")),
        ("boundaries", "Boundary conditions decide the answer", [
            "The mesh is rarely the largest error. Take the 100 mm board strip from course 22: with edges that are free to rotate, 20 N bends it "
            "0.555 mm; with edges clamped rigidly it moves 0.139 mm, four times less. A real screwed joint sits between the two. "
            "Run both limits, and if the design passes both, the uncertainty does not matter.",
            "Choose the element type for the shape. Thin boards suit shell elements, chunky connectors suit solids, and screws are often best "
            "as beams or springs with a stiffness from course 25. A single layer of linear solid elements through a thin board can be far too "
            "stiff in bending. Smear small components into a local mass and stiffness, and add detail only where the "
            "question you were asked depends on it.",
        ],
            "Pinned edges: 0.555 mm\nClamped edges: 0.139 mm\nThe same mesh gives answers a factor of 4 apart",
            "Fixing every node on a screw hole edge. That clamps rotation, raises stiffness and creates false stress around the hole.",
            ("You do not know how stiff a screwed edge is. The best first step is to:",
             ["Run pinned and clamped cases as bounds", "Use the clamped case only", "Refine the mesh at the edge"],
             "Bounding cases show whether the uncertainty changes the decision.")),
        ("correlation", "Verification, validation and correlation", [
            "Verification asks whether the equations were solved correctly; validation asks whether they were the right equations. Convergence and "
            "reactions belong to the first, and tests belong to the second. If the model predicts a first mode at 221 Hz and a tap test measures "
            "205 Hz, the model is 7.8% high. Matching it by stiffness alone would need a factor of 0.86.",
            "Do not change the modulus just to hit the number. Ask which assumption is least certain, usually edge rotation or mass, "
            "then change that and check a second mode. The modal assurance criterion compares shapes: the three-point example scores 0.99, so the "
            "model has the right shape and slightly wrong stiffness. Write the acceptance rule before the test, and report "
            "the model version, inputs and differences together.",
        ],
            "Frequency error: 221/205 - 1 = 7.8%\nStiffness factor: (205/221)² = 0.86\nShape agreement (MAC): 0.99",
            "Tuning several inputs until one frequency agrees. The model then matches a single test and predicts nothing else.",
            ("A convergence study is part of:",
             ["Verification", "Validation", "Certification"], "It checks that the chosen equations are solved accurately, not that they describe reality.")),
    ],
    ["Run the calculator and record the three node displacements, the error at each mesh size and both edge cases.",
     "In the studio, repeat the stepped bar: a 100 A DC current source with + on GND and − on net N3, then 57.14 mΩ from N3 to N2, 28.57 mΩ from N2 to N1 and 14.29 mΩ from N1 to GND. Here 1 V stands for 1 µm.",
     "Run the DC operating point and compare N1, N2 and N3 with the program. Confirm that the source current returns fully through the last resistor.",
     "In the program, change the end area of the taper from 40 → 10 mm² to 40 → 5 mm² in both the exact formula and the mesh, and find how many elements bring the error below 1%."],
    "The studio reads 1.43 V, 4.29 V and 10.0 V, the same as the program, and every resistor carries 100 A, which is the reaction check. A steeper taper needs more elements for the same accuracy. This lab teaches the method; the studio itself has no finite element solver.",
    "Build and verify a model of a board on four standoffs in a finite element tool of your choice, such as CalculiX, and correlate it with a tap test.",
    ["The report shows balanced reactions, total mass and a three-mesh convergence table.",
     "Pinned and clamped support cases are both reported with the reason for the chosen model.",
     "The first two modes are compared with measurements, and any model change is justified physically."],
    [
        ("assembly", "In the circuit version of a finite element bar, voltage represents:",
         ["Displacement", "Force", "Stiffness"], "Force maps to current and stiffness to conductance, so voltage is displacement."),
        ("convergence", "Halving element size reduced the error from 4.9% to 1.5% and then 0.4%. The method converges with order near:",
         ["2", "1", "0"], "Errors fall by about a factor of four per halving, which is second order."),
        ("boundaries", "Changing edges from pinned to clamped made the example strip:",
         ["Four times stiffer", "Twice as stiff", "No different"], "0.555 mm against 0.139 mm."),
        ("correlation", "The model predicts 221 Hz and the test gives 205 Hz with a MAC of 0.99. The best conclusion is:",
         ["The shape is right and stiffness or mass is slightly off", "The mode shape is wrong", "The test must be repeated until it reads 221 Hz"],
         "A high MAC confirms the shape; the frequency shift points to stiffness or mass."),
        ("convergence", "Which result normally converges first as the mesh is refined?",
         ["Displacement", "Peak stress at a notch", "Stress at a sharp corner"], "Stress is a derivative of displacement and converges more slowly, or not at all at a singularity."),
    ],
    [("MIT OpenCourseWare 2.092: Finite Element Analysis of Solids and Fluids", "https://ocw.mit.edu/courses/2-092-finite-element-analysis-of-solids-and-fluids-i-fall-2009/"),
     ("CalculiX: free finite element program", "https://www.calculix.de/"),
     ("NAFEMS: engineering simulation community", "https://www.nafems.org/")],
    "circuit",
)

RELIABILITY = course(
    "pcb-mech-reliability", 35, "Environmental Protection and Reliability Testing", "Expert", 55,
    "Decide how to protect a product and how to prove it lasts. You will handle sealing and condensation, use Arrhenius and Peck "
    "acceleration, read Weibull life data, and choose sample sizes that support a real reliability claim.",
    ["Explain what an IP code proves and control pressure and condensation in sealed boxes.",
     "Calculate temperature and humidity acceleration factors and show their sensitivity.",
     "Use Weibull and success-run formulas to plan and interpret life tests."],
    ["pcb-mech-solder-fatigue", "pcb-mech-enclosures"],
    "Complete 31. Solder Joint Fatigue and Thermal Cycling and 24. Enclosure Design and ECAD-MCAD Integration first.",
    [
        ("sealing", "Sealing, breathing and condensation", [
            "An IP code describes specific tests: the first digit covers solids and dust, the second covers water. IP65 means dust-tight and "
            "protected against water jets. It does not cover immersion, chemicals, ageing or condensation. A sealed box at 70 °C that "
            "rain cools to 20 °C develops a 14.8 kPa partial vacuum, which pulls a 200 mm × 150 mm lid with 443 N and sucks water past any "
            "weak point in the seal.",
            "Water also arrives as vapour. Air at 30 °C and 80% relative humidity has a dew point of 26.2 °C, so any surface a few "
            "degrees cooler gets wet even in a perfect box. Breather membranes equalise pressure while blocking liquid. Desiccant buys limited "
            "time. Conformal coating protects the board but needs masking on connectors and clean, ionically tested surfaces, "
            "because it traps contamination as effectively as it blocks moisture.",
        ],
            "Vacuum after cooling: 101.3 × (1 - 293/343) = 14.8 kPa, 443 N on the lid\nDew point at 30 °C and 80% RH: 26.2 °C",
            "Treating IP67 as protection against condensation. The test uses liquid water outside; vapour inside is a separate problem.",
            ("A sealed, warm enclosure is suddenly cooled by rain. The main sealing risk is:",
             ["Internal vacuum that draws water in", "Rising internal pressure", "Loss of the IP label"],
             "Cooling lowers the gas pressure, and the difference pushes water through small leaks.")),
        ("acceleration", "Arrhenius and Peck", [
            "Many chemical failure mechanisms speed up with temperature according to Arrhenius: AF = exp[(Ea/k)(1/T_use − 1/T_test)], with "
            "temperatures in kelvin. For Ea = 0.7 eV, testing at 125 °C instead of 55 °C gives a factor of 78. Peck's model adds "
            "humidity as a power law. From 40 °C and 60% to 85 °C and 85% it gives 100 with an exponent of 2.66 and 0.79 eV.",
            "So 1000 hours at 85/85 stands for about 11.4 years, under those constants. With 0.70 eV and an exponent of 2.5, both also "
            "found in the literature, the factor drops to 62. Always report the result as a range and name the mechanism, because each "
            "mechanism has its own constants. If the test creates a failure that the field never shows, such as softened plastic, the "
            "acceleration is not valid at all.",
        ],
            "Arrhenius, 0.7 eV, 55 to 125 °C: 78\nPeck, 40 °C/60% to 85 °C/85%: 100, or 62 with other published constants\n1000 h ≈ 11.4 years at a factor of 100",
            "Using one activation energy for a whole product. It belongs to one failure mechanism, and others may barely accelerate.",
            ("An acceleration factor is only meaningful when:",
             ["The test causes the same failure mechanism as the field", "The test is as hot as possible", "The product passes the test"],
             "Extrapolation assumes one mechanism running faster, not a new one.")),
        ("weibull", "Reading life data", [
            "Weibull analysis describes when parts fail using a scale η, the time by which 63.2% have failed, and a shape β. "
            "A shape below one means early failures, one means a constant rate and above one means wear-out. With η = 20 years and β = 2, "
            "reliability at five years is 93.9% and ten percent have failed, the B10 life, at 6.5 years.",
            "Systems are less forgiving than parts. Four such parts that must all work give 77.9% at five years. Mean time between failures "
            "hides this, because it says nothing about shape and is often read as a guaranteed life. Report B10 or reliability at the "
            "service life, with confidence bounds. Plot the data as well: a bend in the Weibull plot often reveals two mechanisms mixed "
            "in one set.",
        ],
            "R(5) = exp[-(5/20)²] = 93.9%\nB10 = 20 × 0.10536^0.5 = 6.5 years\nFour in series: 0.939⁴ = 77.9%",
            "Quoting MTBF as expected life. A 500,000 h MTBF describes a failure rate, not a product that lasts 57 years.",
            ("A Weibull shape parameter well above 1 indicates:",
             ["Wear-out", "Early-life failures", "A constant failure rate"], "The failure rate rises with time when β exceeds one.")),
        ("planning", "Sample size and test order", [
            "Passing a test proves little if few samples were used. The success-run formula n = ln(1 − C)/ln(R) gives the number that must pass one "
            "life with no failures. Demonstrating 90% reliability at 90% confidence takes 22 samples, and 95% takes 45. Testing "
            "longer helps when the wear-out shape is known: with β = 2, running each sample for two lives cuts the 22 to 6.",
            "Order matters too. Run functional checks first, then the environments in the sequence the product will see, and put sealing "
            "tests after vibration and thermal cycling, since those loosen the seals. Highly accelerated life testing is different: it "
            "steps stress up to find weak points and does not predict life. Keep one untested unit as a reference, and analyse every "
            "failure to its root cause before changing the design.",
        ],
            "90% reliability, 90% confidence: 22 samples\n95% reliability, 90% confidence: 45 samples\nTwo lives with β = 2: 6 samples",
            "Reporting that three units passed as proof of reliability. Three passes support only about 46% reliability at 90% confidence.",
            ("Zero failures in 22 samples over one life demonstrates about:",
             ["90% reliability at 90% confidence", "99% reliability at 99% confidence", "100% reliability"],
             "ln(0.10)/ln(0.90) = 21.9, rounded up to 22.")),
    ],
    ["Run the calculator and record the vacuum, dew point, both Peck factors, B10 life and the three sample sizes.",
     "Change the use condition to 30 °C and 70% humidity and record the new Peck factor. Decide which constant set gives the safer claim.",
     "Change the Weibull shape to 1 and then to 4 at the same scale, and compare reliability at five years and the B10 life.",
     "Write a test sequence for a product you know with sample counts, order, monitored signals and a definition of failure."],
    "The unedited program reports 14.8 kPa, 26.2 °C, factors of 100 and 62, a 6.5-year B10 life and 22, 45 and 6 samples. The smaller acceleration factor is the safer claim. At the same scale, a shape of 1 gives a much shorter B10 life than a shape of 4. The studio has no reliability simulator, so this lab runs in the program.",
    "Write the environmental qualification plan for an outdoor controller with a five-year warranty and a B10 target of ten years.",
    ["The plan separates sealing, condensation, thermal cycling, damp heat and vibration, each with its failure mechanism.",
     "Acceleration factors are reported as a range with the source of the constants.",
     "Sample size, confidence, reliability target and the rule for handling a failure are stated before testing starts."],
    [
        ("sealing", "Air at 30 °C and 80% relative humidity first condenses on surfaces cooler than about:",
         ["26 °C", "10 °C", "30 °C"], "The dew point of that air is 26.2 °C."),
        ("acceleration", "The Peck factor changed from 100 to 62 when other published constants were used. You should:",
         ["Report a range and name the constants", "Quote only the larger factor", "Add the two factors"],
         "The spread is real uncertainty and belongs in the claim."),
        ("weibull", "With η = 20 years and β = 2, reliability at five years is about:",
         ["94%", "75%", "50%"], "exp[-(5/20)²] = 0.939."),
        ("planning", "To demonstrate 95% reliability at 90% confidence with no failures in one life, you need:",
         ["45 samples", "22 samples", "10 samples"], "ln(0.10)/ln(0.95) = 44.9, rounded up to 45."),
        ("planning", "Why should a water-ingress test follow vibration and thermal cycling?",
         ["Those tests can loosen seals", "Water improves vibration results", "The IP code requires a warm product"],
         "Sealing must still work after the mechanical and thermal stresses of service."),
    ],
    [("NIST/SEMATECH e-Handbook: Arrhenius model", "https://www.itl.nist.gov/div898/handbook/apr/section1/apr151.htm"),
     ("NIST/SEMATECH e-Handbook: Weibull distribution", "https://www.itl.nist.gov/div898/handbook/apr/section1/apr162.htm"),
     ("IP code (overview)", "https://en.wikipedia.org/wiki/IP_code")],
    "calculator",
)

CAPSTONE = course(
    "pcb-mech-capstone", 36, "Expert Electromechanical Product Capstone", "Expert", 60,
    "Take one outdoor motor controller through every mechanical check in this track. You will build a requirement budget, close "
    "the thermal, vibration, tolerance and fatigue lines together, and defend the result in a design review.",
    ["Turn environmental requirements into numerical limits with owners and evidence.",
     "Close heat, vibration, clearance and solder-life budgets on one design without breaking another.",
     "Present analysis, test plan and manufacturing data as a reviewable package."],
    ["pcb-capstone", "pcb-mech-enclosures", "pcb-mech-cooling", "pcb-mech-shock", "pcb-mech-solder-fatigue", "pcb-mech-fea",
     "pcb-mech-reliability"],
    "Complete 20. Complete PCB Engineering Capstone and courses 24, 27, 30, 31, 34 and 35 first. This capstone uses results from all of them.",
    [
        ("requirements", "From environment to numbers", [
            "The product is a sealed motor controller mounted on a machine outdoors. Its environment becomes a table: 50 °C ambient in use, "
            "25 °C at rest, 12 W of heat, 0.04 g²/Hz random vibration, a 100 Hz machine tone, daily temperature cycles for ten years and a "
            "160 mm × 100 mm board inside a 17.0 mm high cavity. Every line gets a limit, a margin, an owner and the "
            "evidence that will prove it.",
            "Write margins before the analysis so they cannot shrink to fit the result. This design asks for 15 K below the 125 °C junction limit, a "
            "safety factor of 1.25 on vibration deflection, a board mode at least one octave above the machine tone, a 0.30 mm "
            "statistical gap and 3650 cycles of solder life. A requirement without a number becomes an argument in the final "
            "review.",
        ],
            "Requirement: junction ≤ 125 °C with 15 K margin at 50 °C ambient\nEvidence: network calculation, then thermocouple test at full load",
            "Starting with the enclosure drawing. Without agreed limits, each later change is judged by opinion.",
            ("A useful mechanical requirement must include:",
             ["A limit, a margin and the evidence that proves it", "The name of the analysis software", "The colour of the enclosure"],
             "Without a measurable limit and planned evidence, the requirement cannot be closed.")),
        ("thermal", "Closing the thermal line", [
            "The sealed box loses heat only through its outside surface. A 200 mm × 140 mm × 60 mm case at 10 W/m²K has 1.03 K/W, so 12 W warms it from "
            "50 °C to 62.4 °C. From board to case the path is 1.5 K/W, giving 80.4 °C, and the 3 W driver at 8 K/W to the board ends at "
            "104.4 °C. The margin to 125 °C is 20.6 K, so the 15 K requirement is met.",
            "Look at what the chain shows. The driver's own 8 K/W adds 24 K, the board path adds 18 K and the case adds only 12.4 K, so a "
            "larger case is the weakest lever. Solar load is missing from the table and could add several kelvin outdoors, "
            "so it belongs on the risk list with a planned test. A sealed design has no fan to fail, which is a real advantage "
            "despite the hotter board.",
        ],
            "50 + 12 × 1.03 = 62.4 °C case\n62.4 + 12 × 1.5 = 80.4 °C board\n80.4 + 3 × 8 = 104.4 °C junction, 20.6 K of margin",
            "Adding only the driver's 3 W to the board path. All 12 W crosses from board to case, whichever part creates it.",
            ("Which change lowers the driver junction temperature the most in this budget?",
             ["Halving the junction-to-board resistance", "Halving the case-to-air resistance", "Painting the inside of the case"],
             "It removes 12 K, against about 6.2 K for halving the case resistance.")),
        ("structure", "Closing the vibration and fit lines", [
            "The board's first mode is 221 Hz, 2.2 times the 100 Hz machine tone, which satisfies the octave rule. Random response bends it "
            "0.22 mm at three sigma against a 0.32 mm limit for the central BGA. With the 1.25 factor the margin of safety is 0.17. A "
            "positive margin passes, but 0.17 is thin, so the review should ask how sure you are of Q and of the edge supports.",
            "Then test the interactions. A 1.0 mm board would save weight, yet its mode falls to 109 Hz, nearly on top of the machine, and the "
            "margin turns negative. In the cavity the worst-case gap is 0.16 mm, below the 0.30 mm target, while the RSS gap is 0.52 mm. The team must "
            "either show process data that justify RSS or raise the lid. Recording that decision is part of the design.",
        ],
            "f₁ = 221 Hz, 2.2 × the machine tone\nMargin of safety = 0.32/(1.25 × 0.22) − 1 = 0.17\nGap: 0.16 mm worst case, 0.52 mm RSS",
            "Optimising one line alone. A thinner board helps weight and cost, then fails vibration and warpage together.",
            ("A margin of safety of 0.17 means the design:",
             ["Passes with 17% beyond the required factor", "Fails by 17%", "Uses 17% of its strength"],
             "Margin of safety is allowable over factored demand, minus one, so any positive value passes.")),
        ("evidence", "Test sequence and design review", [
            "Solder life depends on the thermal line. Each day the board goes from 25 °C at rest to 80.4 °C, a 55.4 K swing. With the SAC "
            "constants, 1000 chamber cycles then stand for 4296 field cycles, 1.2 times the 3650 needed. With a 20 °C rest temperature the "
            "ratio is 0.94 and the line fails, so a cooler board buys solder life too. The test order is function, a resonance sweep, "
            "random vibration, shock, a second sweep, thermal cycling, damp heat, sealing and a final functional test with sectioned joints.",
            "A design review package fits on a few pages: the requirement table with margins, the assumptions that matter most, the "
            "calculations with version and inputs, open risks with owners, the test plan and the manufacturing files. Lead with the "
            "thinnest margin and the least certain input. Reviewers help most when they can see where you are unsure, and an "
            "honest open item is cheaper than a surprise in the field.",
        ],
            "Solder life ratio: 4296/3650 = 1.2 at a 25 °C rest, 0.94 at 20 °C\nThinnest lines: solder life and vibration, each under 20% margin\nOpen items: solar load, night temperature, RSS evidence, measured Q",
            "Showing only passing results. Hiding the thin margin wastes the one meeting where someone could still fix it cheaply.",
            ("Which item should lead a design review?",
             ["The thinnest margin and its least certain input", "The largest margin", "The list of software used"],
             "The review adds value where a wrong assumption could change the decision.")),
    ],
    ["Run the calculator and confirm that all five requirement lines pass. Then set the board thickness to 1.0 mm in DESIGN and record which lines fail. Restore it, raise the heat to 14 W, and see which line fails first.",
     "In the studio, build the thermal network: a 50 V DC source from AMB to GND, 1.03 Ω from CASE to AMB, 1.5 Ω from BOARD to CASE and 8 Ω from TJ to BOARD. Add a 9 A DC current source with + on GND and − on BOARD and a 3 A one with + on GND and − on TJ. Run the DC operating point.",
     "Repeat the course 29 AC sweep for the 221 Hz board and confirm that the response at 100 Hz stays below 3 dB.",
     "Take your course 20 controller or a new board, set its size in Manufacture, and generate the package. Assemble a review folder with the budget, the two studio results, the package and a list of open risks."],
    "The network reads 62.4 V, 80.4 V and 104.4 V, which are the case, board and junction temperatures in °C. The sweep shows about 2 dB at 100 Hz. The 1.0 mm board fails the vibration margin and octave lines. At 14 W the solder life line fails while the junction line still passes. These are design estimates: only tests on real hardware can qualify the product.",
    "Deliver a complete mechanical design review package for your own sealed or fan-cooled controller, and have another person review it.",
    ["The requirement table has at least eight lines with limits, margins, owners and evidence.",
     "One design change is traced through the thermal, vibration, fit and fatigue lines.",
     "The test sequence, sample size and failure rule are fixed before testing, and open risks are listed first.",
     "The reviewer's questions and your answers are recorded with the revision they refer to."],
    [
        ("requirements", "Margins should be agreed:",
         ["Before the analysis is run", "After the first test fails", "Only when the customer asks"],
         "Setting them first prevents the limit from moving to fit the result."),
        ("thermal", "In the sealed controller, which heat flow crosses the board-to-case path?",
         ["All 12 W", "Only the driver's 3 W", "Only the remaining 9 W"], "Every watt made on the board leaves through that path."),
        ("structure", "Reducing board thickness to 1.0 mm moves the first mode to about:",
         ["109 Hz", "221 Hz", "406 Hz"], "At fixed mass, frequency follows thickness to the power 1.5: 221 × (1.0/1.6)^1.5 = 109 Hz."),
        ("evidence", "Why is a resonance sweep repeated after random vibration?",
         ["A shift reveals lost stiffness or damage", "It heats the board for cycling", "It replaces the shock test"],
         "Comparing the two sweeps shows changes that a visual check may miss."),
        ("structure", "The worst-case gap misses its target but the RSS gap meets it. The team should:",
         ["Show process data that justify RSS or change the design", "Report only the RSS gap", "Remove the requirement"],
         "Statistical credit needs evidence that the dimensions are centred and independent."),
    ],
    [("NASA GEVS (GSFC-STD-7000): environmental verification", "https://standards.nasa.gov/standard/GSFC/GSFC-STD-7000"),
     ("NASA-STD-5020: Threaded Fastening Systems", "https://standards.nasa.gov/standard/NASA/NASA-STD-5020"),
     ("NASA Goddard FEMCI: finite element resources", "https://etd.gsfc.nasa.gov/capabilities/capabilities-listing/femci/"),
     ("MIT OpenCourseWare 2.72: Elements of Mechanical Design", "https://ocw.mit.edu/courses/2-72-elements-of-mechanical-design-spring-2009/")],
    "circuit",
)

COURSES = [FLEX, FEA, RELIABILITY, CAPSTONE]
