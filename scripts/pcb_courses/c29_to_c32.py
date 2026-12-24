"""Courses 29 to 32: vibration, shock, solder fatigue and warpage."""

from .common import course

VIBRATION = course(
    "pcb-mech-vibration", 29, "Modal Analysis and Random Vibration", "Expert", 55,
    "Predict whether a board survives a vibrating machine. You will find its first natural frequency, estimate the random "
    "response with Miles' equation, compare deflection with Steinberg's limit, and sweep the equivalent circuit in the studio.",
    ["Calculate natural frequency and transmissibility for a damped mass on a spring and for a simply supported board.",
     "Estimate random response with Miles' equation and state when it is valid.",
     "Compare three-sigma deflection with an empirical component limit and plan a test that checks the model."],
    ["pcb-mech-stiffness"],
    "Complete 22. Board Stiffness, Deflection and Supports first. You need plate stiffness, square roots and decibels.",
    [
        ("resonance", "One mass, one spring", [
            "Every board on supports behaves, near its first resonance, like one mass on one spring. The natural frequency is "
            "f = √(k/m)/(2π), and because static sag is mg/k, a part that sags 0.1 mm under gravity resonates near 49.8 Hz. "
            "Stiffer or lighter means higher. This shortcut is worth remembering: if you can see a structure sag, it has a low "
            "frequency and will move a lot.",
            "Transmissibility is the ratio of the response to the input at the base. At resonance with 5% damping it is 10.0; at the "
            "square root of two times resonance it is exactly one; above that the mass is isolated, and at three times resonance only 0.13 of "
            "the motion passes. Damping lowers the peak but slightly worsens high-frequency isolation. Engineers often quote "
            "Q, the peak value, which is close to 1/(2ζ) for light damping.",
        ],
            "f = √(9.81/0.0001)/(2π) = 49.8 Hz\nζ = 5%: transmissibility 10.0 at resonance, 1 at 1.41 f, 0.13 at 3 f",
            "Adding damping to cure a problem far above resonance. There, stiffness and mass set the response and extra damping passes more motion.",
            ("Above which multiple of the natural frequency does a base-excited mass start to be isolated?",
             ["About 1.41 times", "Exactly 1 time", "About 10 times"], "Transmissibility falls below one at √2 times the natural frequency for any damping.")),
        ("plates", "The first mode of a board", [
            "A rectangular board supported on all four edges has its first mode at f = (π/2)√(D/ρ)(1/a² + 1/b²), where D = "
            "Et³/(12(1 − ν²)) is plate rigidity and ρ is mass per area including components. For a 160 mm × 100 mm × 1.6 mm board "
            "that weighs 120 g populated, D is 7.68 N·m, ρ is 7.5 kg/m² and the first mode is 221 Hz. The centre moves most and "
            "the edges move least.",
            "Supports decide whether that number is real. Corner screws alone are far softer than four supported edges, while card "
            "guides sit in between. Thickness helps strongly: 2.4 mm at the same total mass gives 406 Hz, although a real "
            "thicker board also gets heavier. A central standoff forces the board into a higher mode and is usually the cheapest "
            "improvement. Treat every hand value as a first estimate, then measure the board with a tap test.",
        ],
            "D = 22 × 10⁹ × 0.0016³ / (12 × 0.9775) = 7.68 N·m\nf₁ = (π/2) √(7.68/7.5) (39.1 + 100) = 221 Hz",
            "Using bare-board mass. Components often add as much mass as the laminate, and frequency falls with the square root of mass.",
            ("Which change raises the first board mode the most for the least mass?",
             ["A standoff near the centre", "A heavier heatsink at the centre", "Wider copper traces"],
             "A central support blocks the first mode shape, so the board must vibrate in a stiffer, higher mode.")),
        ("random", "Random vibration and Miles' equation", [
            "Vehicles and rockets shake at all frequencies together, so the input is given as acceleration spectral density in g²/Hz. "
            "A lightly damped board picks out the energy near its own resonance. For a flat input, Miles' equation gives the response: "
            "g_rms = √(π/2 · f · Q · PSD). With 221 Hz, Q = 15 and 0.04 g²/Hz the board centre sees 14.4 g rms.",
            "Random response has no fixed peak, so designers use three sigma, here 43.3 g, which a normal response exceeds only 0.27% "
            "of the time. Dividing by (2πf)² turns acceleration into a deflection of 0.22 mm. Miles assumes one dominant mode, light "
            "damping and an input that is flat around resonance. It is a sizing tool; several close modes or a shaped "
            "spectrum need a full random analysis.",
        ],
            "g_rms = √(1.571 × 221 × 15 × 0.04) = 14.4 g\n3σ = 43.3 g\nz = 43.3 × 9.81/(2π × 221)² = 0.22 mm",
            "Putting the overall g rms of the test specification into Miles' equation. It needs the spectral density at the board's own frequency.",
            ("Doubling Q while everything else stays fixed changes the Miles response by a factor of:",
             ["1.41", "2", "4"], "Q sits under the square root, so the response grows by √2.")),
        ("limits", "Component limits, fatigue and testing", [
            "Steinberg's empirical rule limits three-sigma board deflection so that component joints survive about 20 million stress "
            "reversals. It depends on board edge length, thickness, component length, package type and position. For a 25 mm "
            "ball grid array at the centre of the example board it allows 0.32 mm, 1.46 times the predicted 0.22 mm. At the "
            "quarter point the allowance doubles to 0.64 mm, which is why large packages move away from the centre.",
            "The original formula uses inches, so convert at the boundary and keep the constant untouched. It is a screening rule from "
            "older packages, not a warranty. Confirm it with a test: a low-level sine sweep finds the resonance and Q, the random test "
            "applies the specified spectrum, and a second sweep looks for a frequency shift. A drop of a few percent often means a "
            "loosened screw or a cracked joint.",
        ],
            "Limit at centre: 0.32 mm for a 25 mm BGA on this board\nPredicted 3σ deflection: 0.22 mm\nRatio: 1.46",
            "Entering millimetres into the published formula. The constant 0.00022 only works with every length in inches.",
            ("After a random vibration test, the first mode has dropped by 6%. The best interpretation is:",
             ["Stiffness was lost, so inspect joints and screws", "The board became lighter", "The test level was too low"],
             "With unchanged mass, a lower frequency means lower stiffness, usually from damage or loosening.")),
    ],
    ["Run the calculator and record the first mode, the Miles response, the three-sigma deflection and the lab component values.",
     "In the studio, build the equivalent circuit: a voltage source from BASE to GND, L1 = 0.1 H from BASE to BOARD, R1 = 9.26 Ω from BOARD to X and C1 = 5.18 µF from X to GND.",
     "Run an AC sweep from 50 Hz to 1 kHz with 200 points per decade and find the peak of the BOARD net on the chart.",
     "Read the frequency above resonance where the curve crosses 0 dB, then double L1 to model a heavier board and predict the new peak before you rerun."],
    "The BOARD net peaks at about 23.5 dB, a factor of 14.9, near 220 Hz and crosses 0 dB near 312 Hz, which is 1.41 times resonance. Doubling L1 lowers the resonance to about 156 Hz. The sweep models one mode; higher board modes are not in this circuit.",
    "Qualify a 160 mm × 100 mm controller board by analysis for 0.04 g²/Hz from 20 Hz to 2 kHz, then write its test plan.",
    ["The first mode is calculated with populated mass, and the support assumption is stated.",
     "Three-sigma deflection is compared with the limit for the largest package at its real position.",
     "The test plan contains a sweep before and after, sensor positions and a pass limit for frequency shift."],
    [
        ("resonance", "A structure sags 0.1 mm under its own weight. Its natural frequency is about:",
         ["50 Hz", "5 Hz", "500 Hz"], "√(g/δ)/(2π) = 49.8 Hz."),
        ("plates", "A board gains components that double its mass per area. Its first mode changes by a factor of:",
         ["0.71", "0.50", "2.0"], "Frequency follows 1/√mass, and 1/√2 = 0.71."),
        ("random", "Miles' equation is not suitable when:",
         ["Two modes sit close together", "Damping is light", "The input is flat near resonance"],
         "The formula represents one dominant, lightly damped mode under a flat input."),
        ("limits", "Moving a large BGA from the centre to the quarter point of a supported board:",
         ["Raises its allowed board deflection", "Raises the board's mass", "Removes the need for a vibration test"],
         "Curvature is lower away from the centre, so the empirical limit doubles in this model."),
        ("random", "A response of 14.4 g rms has a three-sigma level of about:",
         ["43 g", "14 g", "130 g"], "Three times 14.4 g is 43.3 g."),
    ],
    [("NASA: Random Vibration of Printed Wiring Assemblies", "https://ntrs.nasa.gov/citations/19880009569"),
     ("Vibrationdata: electronics, random vibration and Steinberg's method", "https://www.vibrationdata.com/tutorials2/electronic_rd_n.pdf"),
     ("NASA GEVS (GSFC-STD-7000): environmental verification", "https://standards.nasa.gov/standard/GSFC/GSFC-STD-7000")],
    "circuit",
)

SHOCK = course(
    "pcb-mech-shock", 30, "Shock, Drop and Isolation", "Expert", 50,
    "Handle single violent events instead of steady vibration. You will convert shock pulses into velocity, predict how a board "
    "amplifies them, choose an isolator that has room to move, and see why stopping distance decides a drop.",
    ["Convert a shock pulse to velocity change and equivalent drop height.",
     "Use dynamic amplification and the shock response spectrum to compare pulses.",
     "Size isolator frequency and travel together and estimate deceleration from stopping distance."],
    ["pcb-mech-vibration"],
    "Complete 29. Modal Analysis and Random Vibration first. You need natural frequency, damping and the equivalent circuit.",
    [
        ("pulses", "Pulses, velocity and drops", [
            "A shock specification gives a shape, a peak and a duration, such as a half sine of 50 g for 11 ms. Peak alone says little. "
            "The area under the pulse is the velocity change, Δv = 2AT/π for a half sine, which is 3.43 m/s here and equals the "
            "impact speed of a 0.60 m drop. A 1500 g pulse of only 0.5 ms carries 4.68 m/s, close to the 4.43 m/s of a 1 m fall.",
            "Peaks thirty times apart do not mean effects thirty times apart. A soft structure, such as a chassis on 15 Hz mounts, responds to "
            "the velocity change, so the 1500 g pulse gives it about 45.0 g against 33.0 g for the longer one. A stiff board follows the peak "
            "more closely, so there the short pulse is far harsher, which is why handheld products are tested that way. Read the duration "
            "before comparing peaks, and ask whether the pulse is defined at the table, the enclosure or the board.",
        ],
            "50 g, 11 ms: Δv = 2 × 490 × 0.011/π = 3.43 m/s, like a 0.60 m drop\n1500 g, 0.5 ms: Δv = 4.68 m/s, like a drop of just over 1 m",
            "Ranking shock tests by peak g alone. On 15 Hz mounts a 1500 g, 0.5 ms pulse gives only about 1.4 times the acceleration of a 50 g, 11 ms pulse, not 30 times.",
            ("The velocity change of a half-sine pulse is proportional to:",
             ["Peak multiplied by duration", "Peak divided by duration", "Peak squared"], "Δv = 2AT/π, the area under the pulse.")),
        ("amplification", "Dynamic amplification", [
            "A structure does not simply follow the pulse. If the load appears suddenly and stays, a spring-mass system overshoots to "
            "nearly twice the static value; with 3.3% damping the factor is 1.90. A half-sine pulse can amplify by at most about 1.77, when its "
            "duration is a little under one natural period. A 221 Hz board under the 11 ms pulse is stiff compared with the event, so it "
            "peaks at only 54 g, a factor of 1.08.",
            "Plotting the peak response of many oscillators against their natural frequency gives the shock response spectrum. Low-"
            "frequency systems see the velocity change, mid-range systems see amplification, and very stiff systems follow the input "
            "peak. Two different pulses with similar spectra do similar damage, so laboratories use the spectrum to compare a real "
            "drop with a machine-made pulse.",
        ],
            "221 Hz board, 50 g 11 ms half sine: 54 g, factor 1.08\nSame board, sudden 50 g step: factor 1.90",
            "Multiplying every shock by two for safety. A soft-mounted item may see far less than the input, and the margin hides the real load path.",
            ("A very stiff board under a long half-sine pulse responds with a peak that is:",
             ["Close to the input peak", "Always twice the input peak", "Close to zero"],
             "When the natural period is much shorter than the pulse, the structure follows the input almost statically.")),
        ("isolation", "Isolators need room", [
            "Soft mounts lower acceleration by letting the equipment move. For a short shock the peak acceleration is about 2πfΔv and the "
            "travel is Δv/(2πf). Mounts at 15 Hz reduce the 50 g pulse to 33.0 g but need 36 mm of free travel. At 8 Hz the "
            "acceleration falls to 17.6 g and the travel grows to 68 mm. There is no isolator that gives low acceleration and small "
            "movement together.",
            "If the space runs out, the equipment hits a hard stop and sees a new, sharper shock that may be worse than no isolation. Leave "
            "clearance in every direction, include cable loops that can follow the motion, and check the isolator's own resonance against "
            "steady vibration from the machine. Rubber stiffens in the cold and with age, so calculate the worst temperature as "
            "well as the nominal one.",
        ],
            "15 Hz: 33.0 g and 36 mm of travel\n8 Hz: 17.6 g and 68 mm of travel",
            "Fitting soft mounts in a tight cabinet. The first real shock bottoms them out and the hard stop becomes the shock source.",
            ("Lowering isolator frequency for the same shock:",
             ["Reduces acceleration and increases travel", "Reduces both acceleration and travel", "Increases acceleration and reduces travel"],
             "a ≈ 2πfΔv while travel ≈ Δv/(2πf), so the two move in opposite directions.")),
        ("drops", "Stopping distance", [
            "In a drop, gravity adds energy over the fall height h and the structure removes it over the stopping distance d. With "
            "constant deceleration the result is simply h/d in g. A 1 m drop stopped in 5 mm is 200 g, and in 0.5 mm it is "
            "2000 g. Hard plastic on concrete stops quickly, so a corner bumper or a crushable rib that adds a few millimetres can "
            "do more than a stronger board.",
            "Real decelerations are not constant, so peaks are higher than this average. Inside the product, the board bends, and board "
            "strain breaks the corner joints of large packages. Support the board near them, keep heavy parts such as batteries from striking "
            "it, and use underfill or corner bonding when analysis and tests show the need. Test all faces, edges and corners; the "
            "worst orientation is rarely the obvious one.",
        ],
            "1 m drop, 5 mm stop: 1000/5 = 200 g\n1 m drop, 0.5 mm stop: 2000 g",
            "Making the enclosure stiffer to survive drops. Less crush distance raises the deceleration passed to the board.",
            ("A product falls 1 m and stops in 2 mm. The average deceleration is about:",
             ["500 g", "50 g", "2000 g"], "Height over stopping distance: 1000 mm / 2 mm = 500.")),
    ],
    ["Run the calculator and record the velocity change, the two amplification factors and the lab component values.",
     "In the studio, connect a voltage source from BASE to GND, L1 = 0.519 H from BASE to X, R1 = 48 Ω from X to BOARD and C1 = 1 µF from BOARD to GND. Here 1 V stands for 1 g.",
     "Set the source to a sine of 45.45 Hz with amplitude 50 V and DC offset 1n. Run a transient with a 5 µs timestep and an 11 ms stop time so that only the first half cycle is applied, then read the BOARD maximum.",
     "Change the waveform to a 50 V step, extend the stop time to 50 ms, rerun, and compare the two peaks with the calculator."],
    "The half sine gives a BOARD maximum near 53.7 V, or 54 g and a factor of 1.07 to 1.08. The step reaches about 94.5 V, a factor of 1.89, against 1.90 in the calculator. Read the maximum and not the overshoot percentage, because the response is still ringing when the 50 ms run ends.",
    "Design the shock protection for a 1.5 kg instrument that must survive a 1 m drop and 50 g, 11 ms handling shocks.",
    ["Velocity change and equivalent drop height are calculated for both events.",
     "The isolator or bumper choice reports acceleration and required travel, with space shown on the layout.",
     "The board peak is checked with the equivalent circuit, and the drop test lists orientations and inspection steps."],
    [
        ("pulses", "A 50 g half sine lasting 11 ms has a velocity change close to:",
         ["3.4 m/s", "5.4 m/s", "0.34 m/s"], "2 × 50 × 9.81 × 0.011/π = 3.43 m/s."),
        ("amplification", "The largest amplification a half-sine pulse can cause in an undamped oscillator is about:",
         ["1.8", "10", "1.0"], "The shock spectrum of a half sine peaks near 1.77."),
        ("isolation", "An isolator needs 36 mm of travel but the cabinet allows 20 mm. The likely result is:",
         ["A hard impact at the end of travel", "Lower acceleration than calculated", "A higher natural frequency with no other effect"],
         "The mount bottoms out, and the sudden stop creates a sharp second shock."),
        ("drops", "Adding 4 mm of crush to a product that stopped in 1 mm changes average deceleration to:",
         ["One fifth", "One quarter", "One half"], "The stopping distance grows from 1 mm to 5 mm, and deceleration is h/d."),
        ("amplification", "A shock response spectrum shows:",
         ["Peak response against natural frequency", "Input acceleration against time", "Board strain against temperature"],
         "Each point is the peak response of one oscillator to the same pulse."),
    ],
    [("NASA GEVS (GSFC-STD-7000): environmental verification", "https://standards.nasa.gov/standard/GSFC/GSFC-STD-7000"),
     ("Shock response spectrum (overview)", "https://en.wikipedia.org/wiki/Shock_response_spectrum"),
     ("MIT OpenCourseWare 2.003SC: Engineering Dynamics", "https://ocw.mit.edu/courses/2-003sc-engineering-dynamics-fall-2011/")],
    "circuit",
)

FATIGUE = course(
    "pcb-mech-solder-fatigue", 31, "Solder Joint Fatigue and Thermal Cycling", "Expert", 55,
    "Estimate how long solder joints last and how a chamber test relates to the field. You will calculate joint shear strain, "
    "use a published life model within its limits, compute acceleration factors, and check that the test board really gets hot.",
    ["Calculate cyclic shear strain from package size, joint height and expansion mismatch.",
     "Apply the Engelmaier and Norris-Landzberg models with constants that match the alloy.",
     "Combine damage from several environments and verify chamber dwell against thermal lag."],
    ["pcb-mech-materials", "pcb-mech-heat-transfer"],
    "Complete 21. Board Materials and Mechanical Properties and 26. Heat Transfer for Electronics first. You need expansion mismatch and thermal time constants.",
    [
        ("strain", "Shear strain in a joint", [
            "A ceramic part and its board expand by different amounts, and the solder between them shears. The strain range is Δγ = "
            "L·Δα·ΔT/h: distance from the package centre to the joint, expansion mismatch and temperature swing, divided by joint height. "
            "For a 10 mm square ceramic part the corner is 7.07 mm from the centre. With 8 ppm/K, 100 K and a 0.15 mm joint the "
            "strain is 3.77%.",
            "That is far beyond the elastic range, and at room temperature solder is already above half its melting temperature in kelvin, so it "
            "creeps. The corner joints are furthest from the centre and crack first. The formula shows every useful design "
            "lever: smaller packages, taller joints, closer expansion match and smaller temperature swings. A 0.30 mm "
            "joint halves the strain to 1.89%.",
        ],
            "Δγ = 7.07 × 8 × 10⁻⁶ × 100/0.15 = 3.77%\nJoint height 0.30 mm: 1.89%",
            "Measuring from the package edge instead of its centre. The neutral point is the centre, and the corner joint is the furthest from it.",
            ("Which joint of a large square ceramic package usually cracks first?",
             ["The corner joint", "The centre joint", "The joint with the most solder"],
             "Shear displacement grows with distance from the package centre, so the corners see the largest strain.")),
        ("life", "From strain to cycles", [
            "Low-cycle fatigue follows a power law: more strain means disproportionately fewer cycles. Engelmaier's 1983 model for "
            "tin-lead leadless joints adds temperature and cycling frequency through its exponent. For 3.77% strain, a 50 °C "
            "mean and 24 cycles per day the exponent is -0.416 and the median life is 469 cycles. Doubling joint height multiplies life by "
            "5.3, far more than the factor of two in strain.",
            "Know what the number means. It is a median, so half of the parts have failed by then, and early failures happen much sooner. The "
            "constants belong to one alloy and one joint type. Lead-free alloys, leaded packages and underfilled parts need "
            "their own data. Use the model to compare options, and use test data on the real assembly to promise a life.",
        ],
            "N = ½(Δγ/0.65)^(1/c) with c = -0.416: 469 cycles median\nTwice the joint height: life × 5.3",
            "Quoting a median life as a guaranteed life. A product needs the time at which only a small percentage has failed.",
            ("Halving shear strain in low-cycle solder fatigue usually makes life:",
             ["More than twice as long", "Exactly twice as long", "Half as long"], "Life follows strain to a power near −2.4 here, so half the strain gives about 5.3 times the cycles.")),
        ("acceleration", "Acceleration and damage", [
            "Chamber tests use larger swings than the field to save time. The Norris-Landzberg equation converts between them using "
            "temperature swing, cycles per day and maximum temperature. From a 0 °C to 100 °C chamber at 24 cycles per day to a 25 °C to 65 °C "
            "product cycled daily, the factor is 13.5 with published SAC constants and 2.9 with tin-lead constants. The alloy "
            "changes the answer almost fivefold.",
            "With the SAC factor, 1000 chamber cycles stand for about 37 years of daily cycles, which should make you suspicious of "
            "extrapolation rather than proud of the design. When a product sees several environments, add the fractions of life used. Miner's "
            "sum of 3650 field cycles out of 13,500 and 200 shipping cycles out of 1000 is 0.47, so a little under half the "
            "median life is consumed.",
        ],
            "Swing (100/40), rate (1/24) and peak temperature terms multiply\nSAC: 13.5, tin-lead: 2.9\nMiner: 3650/13,500 + 200/1000 = 0.47",
            "Mixing constants from different papers or alloys. Exponent, frequency term and activation term were fitted together and must stay together.",
            ("Miner's sum for a product is 0.47. This means:",
             ["About 47% of the median life is used", "47% of joints have failed", "The product lasts 0.47 years"],
             "The sum adds the fractions of life consumed; failure is expected near a sum of one.")),
        ("testing", "Is the board really cycling?", [
            "Chamber air changes quickly, but the assembly follows with its own time constant. From a fully soaked start, a light board with "
            "τ = 300 s completes 95.0% of the step in a 900 s dwell, and one with a heavy heatsink and τ = 900 s only 63.2%. Repeated "
            "cycling is worse, because the board never soaks at either end. With equal dwells its steady swing is tanh(dwell/2τ) of the "
            "air swing: 90.5% for the light board and just 46.2% for the heavy one.",
            "A test labelled 100 K then applies about 46 K, and with the SAC swing exponent the claimed life would be overstated 7.7 times. "
            "Put a thermocouple on the slowest large package and set dwell from its reading, not from the chamber display. Dwell also "
            "gives solder time to creep, so shortening it changes damage as well as temperature. Monitor daisy-chain resistance "
            "continuously, because cracked joints often close again at room temperature. Section a few failed joints to confirm that "
            "they failed in the solder and not in the pad or laminate.",
        ],
            "First 900 s dwell from a soaked start: 95.0% for τ = 300 s, 63.2% for τ = 900 s\nRepeated cycles: tanh(900/2τ) = 90.5% and 46.2%\nLife overstated by (1/0.462)^2.65 = 7.7 times",
            "Checking joints only at room temperature after the test. An open crack can touch again and measure as a good connection.",
            ("A fully soaked board with τ = 900 s meets a sudden step in air temperature. After one 900 s dwell it has completed about:",
             ["63% of the step", "95% of the step", "100% of the step"],
             "One time constant completes about 63% of a single step. In repeated cycles the swing is smaller still.")),
    ],
    ["Run the calculator and record the corner strain, the median life, both acceleration factors, the Miner sum and the steady swing for each time constant.",
     "In the studio, model chamber lag: a voltage source from AIR to GND with waveform step, DC offset 1n and amplitude 100 V, then R1 = 1 Ω from AIR to JOINT and C1 = 300 F from JOINT to GND. Here 1 V stands for 1 K.",
     "Run a transient with a 1 s timestep and a 900 s stop time and read the final JOINT value. This is the first dwell from a fully soaked start.",
     "Change C1 to 900 F for the heavy assembly and rerun. Then use its steady swing from the calculator, not the first dwell, to correct the claimed acceleration factor."],
    "The light board ends its first dwell at 95.0 V and the heavy one at 63.2 V. In repeated cycles the heavy assembly settles to a 46.2 K swing, so the 13.5 SAC factor falls to about 1.7. Only the swing term is corrected here; the lower peak temperature reduces the factor further.",
    "Plan the thermal cycling qualification for a controller with one 10 mm ceramic part, a 23 mm BGA and a ten-year daily cycle.",
    ["Corner strain is calculated for both packages with stated joint heights and expansion values.",
     "The acceleration factor uses one published constant set that matches the alloy, with its source named.",
     "The test plan sets dwell from a thermocouple on the slowest part and monitors resistance during cycling."],
    [
        ("strain", "Joint height is doubled with everything else fixed. The shear strain range:",
         ["Halves", "Doubles", "Falls to one quarter"], "Strain is displacement divided by joint height."),
        ("life", "The 469-cycle result of the life model is a median. It means that at 469 cycles:",
         ["Half of the parts are expected to have failed", "No part has failed", "All parts have failed"],
         "The median divides the population into equal halves."),
        ("acceleration", "Why do the SAC and tin-lead acceleration factors differ so much?",
         ["Their fitted exponents and activation terms differ", "Their chambers run at different heights", "Tin-lead does not creep"],
         "The constants describe how each alloy responds to swing, rate and temperature."),
        ("testing", "The correct place for the thermocouple that sets chamber dwell is:",
         ["On the slowest, heaviest package", "In the chamber air stream", "On the lightest edge of the board"],
         "Dwell must be long enough for the part that lags most."),
        ("strain", "Which design change reduces solder strain directly?",
         ["A smaller package footprint", "A stiffer enclosure lid", "A higher clock frequency"],
         "The distance from the neutral point falls with package size."),
    ],
    [("Fan et al., ECTC 2008: Norris-Landzberg constants for lead-free solder", "https://www.lamar.edu/engineering/_files/documents/mechanical/dr.-fan-publications/2008/Fan%202008_13%20ECTC_3.pdf"),
     ("Solder fatigue (overview)", "https://en.wikipedia.org/wiki/Solder_fatigue"),
     ("NIST/SEMATECH e-Handbook: Coffin-Manson and other acceleration models", "https://www.itl.nist.gov/div898/handbook/apr/section1/apr153.htm")],
    "circuit",
)

WARPAGE = course(
    "pcb-mech-warpage", 32, "Warpage, Residual Stress and Laminate Mechanics", "Expert", 50,
    "Find out why flat boards leave the oven curved. You will measure bow and twist, apply laminate theory to balanced and "
    "unbalanced copper, judge open-joint risk at reflow, and set stackup rules that keep assemblies flat.",
    ["Measure bow and twist and compare them with a percentage limit.",
     "Use laminate theory to predict the direction and size of warpage from copper imbalance.",
     "Set stackup, panel and process rules that reduce warpage at reflow temperature."],
    ["pcb-mech-materials", "pcb-mech-stiffness"],
    "Complete 21. Board Materials and Mechanical Properties and 22. Board Stiffness, Deflection and Supports first.",
    [
        ("measure", "Bow, twist and limits", [
            "Bow is a cylindrical curve: all four corners touch the table and the middle lifts. Twist lifts one corner while three touch. "
            "Both are given as percentages. Bow is the gap divided by the length of that side, so a 0.9 mm gap over 150 mm is 0.60%. The "
            "usual limit for boards with surface-mount parts is 0.75%, which allows 1.125 mm over 150 mm. Other boards are often "
            "allowed 1.5%.",
            "Twist is measured along the diagonal. The test method holds one corner down, so the gap at the lifted corner is divided by twice the "
            "diagonal. A 150 mm × 100 mm board has a 180 mm diagonal and may lift 2.70 mm at 0.75%. Fine-pitch and large packages often need "
            "tighter values than the general limit, and the room-temperature reading does not show the shape at reflow, which matters "
            "most for soldering.",
        ],
            "Bow = 0.9/150 = 0.60%, inside a 0.75% limit of 1.125 mm\nTwist limit = 2 × 180 mm × 0.75% = 2.70 mm",
            "Dividing the lifted corner by the diagonal alone. The factor of two belongs to the restrained-corner method.",
            ("A 150 mm side shows a 0.9 mm bow gap. The bow is:",
             ["0.60%", "0.90%", "1.35%"], "0.9 mm divided by 150 mm is 0.60%.")),
        ("laminates", "Laminate theory in one dimension", [
            "Each layer wants its own length as temperature changes, but lamination forces a common strain and curvature. Balancing force and "
            "moment over the stack gives three stiffness sums, written A, B and D. A is stretching stiffness, D is bending stiffness and "
            "B couples the two. If the stack mirrors itself about its middle plane, B is zero and uniform heating only "
            "makes the board larger, never curved.",
            "Take an extreme case: 70 µm of copper on one side of a 0.8 mm board, cooled from solder solidification at 220 °C to room "
            "temperature. Copper shrinks 3 ppm/K more than the laminate, and the model predicts a 1.96 mm bow over 150 mm, or 1.31%. "
            "Timoshenko's two-strip formula from 1925 gives the same answer, which is a good check on the matrix "
            "arithmetic. Resin relaxation makes real boards flatter than this elastic result.",
        ],
            "One-sided copper, 0.8 mm board, 195 K cooling: 1.96 mm over 150 mm = 1.31%\nMirrored stack: B = 0, bow = 0.00 mm",
            "Expecting the calculated bow to match a measured board exactly. The elastic model ranks stackups; relaxation and handling shift the value.",
            ("A stackup that is symmetric about its middle plane, heated evenly, will:",
             ["Expand without curving", "Bow toward the component side", "Twist along its diagonal"],
             "Symmetry makes the stretch-bend coupling zero, so uniform temperature creates no curvature.")),
        ("balance", "Copper balance in real stackups", [
            "Symmetry includes copper coverage. A four-layer board with mirrored thickness but 80% copper on the top and 30% on the bottom is not "
            "symmetric. With coverage of 80%, 90%, 30% and 30% from top to bottom, the model gives a 0.36 mm bow over 150 mm, or 0.24%, while a "
            "mirrored 60% and 90% pattern gives zero. The same imbalance on half the dielectric thickness more than doubles to "
            "0.56%.",
            "The practical rules follow directly. Pair layers so that a plane faces a plane, keep opposite layers within roughly ten to "
            "fifteen percentage points of coverage, and fill large empty areas with a copper pattern that suits the circuit. Balance "
            "each region, because a dense half beside an empty half causes twist even if totals match. Ask the "
            "fabricator before adding copper near controlled-impedance or high-voltage areas.",
        ],
            "Coverage 80/90/30/30%: 0.36 mm, 0.24%\nMirrored 60/90/90/60%: 0.00 mm\nHalf the dielectric: 0.56%",
            "Comparing total copper area on the two sides of the board only. Position in the stack and local distribution matter as well.",
            ("Which four-layer coverage pattern should warp the least?",
             ["60%, 90%, 90%, 60%", "80%, 90%, 30%, 30%", "90%, 60%, 30%, 60%"], "Only the first pattern mirrors about the middle plane.")),
        ("reflow", "Warpage at temperature", [
            "Package and board both change shape through the reflow profile, and joints form near the peak. If a package corner lifts 0.08 mm while "
            "the board dips 0.06 mm, the gap is 0.14 mm. A printed deposit about 0.12 mm thick may lose contact, "
            "its surface oxidises, and the ball does not merge with the paste. This head-on-pillow defect can pass electrical test and "
            "fail in the field.",
            "Ask package suppliers for warpage against temperature, and measure the board the same way with shadow moiré when the risk is "
            "high. Process levers include support pallets, slower cooling, more paste at the corners and balanced panel rails. Design levers "
            "include symmetry, thickness, high-Tg material and moving large packages away from cut-outs and breakaway slots. Never "
            "flatten a finished board by force, because that loads every joint.",
        ],
            "Package corner lift 0.08 mm + board dip 0.06 mm = 0.14 mm gap\nPaste deposit of about 0.12 mm cannot bridge it reliably",
            "Accepting a board because it is flat at room temperature. The joint forms above 217 °C, where the shape can be opposite.",
            ("Head-on-pillow defects are most closely linked to:",
             ["A gap that opens at reflow temperature", "Too many thermal vias", "Low humidity in storage"],
             "Ball and paste separate while hot, oxidise and then touch without merging.")),
    ],
    ["Run the calculator and record the allowed bow, the one-sided bow and the bow of the balanced and unbalanced stacks.",
     "Edit the coverage values in four_layer to match a board you know, using estimates of copper area for each layer, and rerun.",
     "Change one layer at a time until the predicted bow falls below 0.1%, and note which layer had the most influence.",
     "In the studio, open Manufacture and compare the board thickness and layer count of a project with your model, then write a coverage target for each layer."],
    "The unedited program reports 1.125 mm allowed bow, 1.96 mm for one-sided copper, 0.00 mm for the balanced stack and 0.36 mm for the unbalanced one. The outer layers have the most influence because they sit furthest from the middle plane. The studio does not predict warpage; this lab runs in the program.",
    "Write the flatness specification and stackup rules for a 0.8 mm, six-layer board that carries a 35 mm BGA.",
    ["Bow and twist limits are given in percent and in millimetres for the actual board size.",
     "Predicted bow is compared for the first copper distribution and for a corrected, balanced one.",
     "The plan names a hot measurement or supplier warpage data and states the largest acceptable gap at reflow."],
    [
        ("measure", "A 0.75% limit on a 150 mm side allows a bow of:",
         ["1.125 mm", "0.75 mm", "11.25 mm"], "0.0075 × 150 mm = 1.125 mm."),
        ("laminates", "The coupling term B in laminate theory is zero when the stack is:",
         ["Mirrored about its middle plane", "Made only of copper on one side", "Thicker than 1.6 mm"],
         "Mirrored layers cancel in the first moment that defines B."),
        ("balance", "Changing which layers usually has the largest effect on warpage?",
         ["The outer layers", "The layers nearest the middle", "The solder mask colour"],
         "Moment grows with distance from the middle plane, so outer copper has the most leverage."),
        ("reflow", "Why is room-temperature flatness not enough for a large BGA?",
         ["Joints form when the parts have a different, hot shape", "Copper has no expansion when cold", "Paste is applied after reflow"],
         "The relevant gap is the one near peak temperature."),
        ("balance", "The same copper imbalance on a thinner board produces:",
         ["More warpage", "Less warpage", "The same warpage"], "Bending stiffness falls faster than the thermal moment, so curvature grows."),
    ],
    [("IPC-TM-650 2.4.22: Bow and Twist", "https://www.ipc.org/sites/default/files/test_methods_docs/2.4.22c.pdf"),
     ("Eurocircuits: bow and twist in printed circuits", "https://www.eurocircuits.com/warp-twist/"),
     ("MIT OpenCourseWare 16.20: Structural Mechanics", "https://ocw.mit.edu/courses/16-20-structural-mechanics-fall-2002/")],
    "calculator",
)

COURSES = [VIBRATION, SHOCK, FATIGUE, WARPAGE]
