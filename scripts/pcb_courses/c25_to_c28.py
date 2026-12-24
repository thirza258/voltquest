"""Courses 25 to 28: fasteners, heat transfer, cooling and connectors."""

from .common import course

FASTENERS = course(
    "pcb-mech-fasteners", 25, "Fasteners, Joints and Standoffs", "Advanced", 45,
    "Make screwed joints that stay tight on a soft, creeping board. You will convert torque to preload, model the screw and "
    "clamped parts as springs, estimate how much preload embedding removes, and check thread strip in plastic.",
    ["Convert tightening torque to preload and state the uncertainty of the nut factor.",
     "Use joint stiffness to split an external load between the screw and the clamped parts.",
     "Choose washers, locking features and thread engagement for boards and plastic bosses."],
    ["pcb-mech-stiffness", "pcb-mech-tolerances"],
    "Complete 22. Board Stiffness, Deflection and Supports and 23. Mechanical Drawings, GD&T and Tolerance Stack-Ups first.",
    [
        ("preload", "Torque and preload", [
            "A screw holds parts together because tightening stretches it. That stretch is the preload, and a joint without enough "
            "preload slips, works loose and fatigues. The usual estimate is T = KFd, with K the nut factor and d the nominal "
            "diameter. An M3 class 8.8 screw has a proof load of 2917 N. Tightening to 75% of proof means 2188 N, which needs about "
            "1.31 N·m when K is 0.20.",
            "Board joints rarely use that much, because the board, the brass standoff or the plastic boss fails first. At a more "
            "typical 0.5 N·m the preload is 833 N. The weak point of the method is K: the same torque with a lubricated thread and "
            "K = 0.15 gives 1111 N. Preload scatter of 25% or more is normal with a torque driver, so test joints that "
            "matter with the real screw, finish, washer and locking compound.",
        ],
            "F = T/(Kd) = 0.5 N·m / (0.20 × 0.003 m) = 833 N\nWith K = 0.15 the same torque gives 1111 N",
            "Copying a torque from a steel-to-steel table. Those values assume strong threads and hard members, not FR-4, brass or plastic.",
            ("The same torque is applied to a lubricated screw instead of a dry one. The preload:",
             ["Rises, because less torque is lost to friction", "Falls, because the joint slips", "Stays the same, because torque is unchanged"],
             "Lower friction means a lower nut factor, and F = T/(Kd) grows.")),
        ("stiffness", "The joint as two springs", [
            "Once tight, the screw and the clamped parts share any load that tries to separate them. They act as parallel springs: "
            "the screw is stretched further while the clamped parts relax. The screw takes k_b/(k_b + k_m) of the external load. For "
            "the example M3 screw k_b is 324.5 N/µm. The FR-4 ring under its head is only 32.1 N/µm, because the laminate is soft "
            "through its thickness, while the same ring in aluminium is 642 N/µm.",
            "A 100 N separating load therefore puts 91.0 N into the screw over FR-4 and relieves the clamp by just 9.0 N, with a "
            "movement of 0.280 µm. Over aluminium the screw sees 33.6 N, the clamp gives up 66.4 N, and the joint moves 0.103 µm. Soft "
            "members make the screw carry most of an alternating load, so vibrating FR-4 joints depend on enough preload, large "
            "washers and short load paths.",
        ],
            "Screw share over FR-4: 324.5/(324.5 + 32.1) = 91.0 N of 100 N\nScrew share over aluminium: 324.5/(324.5 + 642) = 33.6 N of 100 N",
            "Adding the external load straight onto the preload. Only the screw's share of the load reaches the screw until the joint separates.",
            ("Which joint puts the largest share of an external separating load into the screw?",
             ["A stiff screw clamping a soft board", "A thin screw clamping thick steel", "Any joint with a high preload"],
             "The share is k_b/(k_b + k_m), so soft clamped parts push the load into the screw. Preload does not change the share.")),
        ("relaxation", "Embedding, creep and locking", [
            "Preload falls after assembly even if nothing rotates. Surface roughness flattens, solder mask and resin creep, and "
            "temperature cycles repeat the process. At 833 N the pressure under a small M3 head is 56.8 MPa. If the surfaces settle by "
            "2 µm, the FR-4 joint loses 58 N, while the stiff aluminium joint loses 431 N, more than half. Stiff, short joints "
            "are the ones that suffer most from a few micrometres of settling.",
            "FR-4 has the opposite problem: it forgives embedding but keeps creeping, especially when warm. A larger washer lowers "
            "the pressure, copper and mask removed under the head give a harder seat, and a spring washer or longer screw stores "
            "movement. Locking features stop rotation, not relaxation. A thread-locking compound or prevailing-torque nut keeps "
            "a loose screw from falling out, but it cannot restore clamp force that has already gone.",
        ],
            "Loss = 2 µm × k_b k_m/(k_b + k_m)\nFR-4: 58 N of 833 N\nAluminium: 431 N of 833 N",
            "Expecting a split lock washer or thread locker to maintain preload. They resist rotation; they do not compensate for creep.",
            ("Why does a short, stiff metal joint lose so much preload when its surfaces settle by 2 µm?",
             ["A small movement is a large part of its elastic stretch", "Metal creeps faster than FR-4", "The nut factor increases with time"],
             "Preload is stiffness times stretch; with little stretch stored, a few micrometres remove much of it.")),
        ("threads", "Thread engagement, inserts and plastic", [
            "Threads should be strong enough that the screw fails before the thread strips, because a stripped boss is hard to notice "
            "and hard to repair. One diameter of engagement is usually enough in steel, and one and a half to two diameters in aluminium. "
            "In plastic, use the shear area of the thread and the plastic's shear strength. An M3 thread 6 mm deep in a 25 MPa "
            "plastic strips at about 630 N.",
            "That is less than the 833 N preload produced by 0.5 N·m, so the metal standoff torque would destroy the plastic boss. Use a "
            "heat-set or moulded-in brass insert, a thread-forming screw with its own torque limit, or a through-bolt with a "
            "compression limiter. For repeated service choose the insert, since every reassembly of a thread-forming screw removes a "
            "little more material. Specify torque per joint type on the drawing, never one value for the product.",
        ],
            "Strip area = 0.5 × π × 2.675 mm × 6 mm = 25.2 mm²\nStrip load = 25.2 mm² × 25 MPa = 630 N, below the 833 N preload",
            "Using one torque setting for every screw in the product. The value that suits a brass standoff strips a plastic boss.",
            ("A joint will be opened many times for service in a plastic housing. The best choice is:",
             ["A brass threaded insert", "A deeper thread-forming screw each time", "Double the tightening torque"],
             "An insert gives metal threads that survive repeated assembly.")),
    ],
    ["Run the calculator and record the preload at 0.5 N·m for K = 0.20 and K = 0.15.",
     "In the studio, model the FR-4 joint: a 100 A DC current source with + on GND and − on net JOINT, then R1 = 3.08 mΩ for the screw and R2 = 31.1 mΩ for the board, both from JOINT to GND. Here 1 A stands for 1 N and 1 V for 1 µm.",
     "Run the DC operating point and compare the resistor currents with the calculator's screw and clamp shares.",
     "Change R2 to 1.56 mΩ for aluminium, rerun, and explain why the joint movement and the screw share both fall."],
    "Over FR-4 the studio shows about 280 mV with 91 A in the screw and 9 A in the board. Over aluminium it shows about 104 mV with 33.6 A and 66.4 A. These match the 91.0 N and 33.6 N screw shares in the calculator; the last digit differs because the resistances are rounded.",
    "Specify the mounting joints for a 160 mm × 100 mm board on aluminium standoffs inside a plastic lid with four M3 screws.",
    ["Preload is calculated for the lowest and highest credible nut factor at the chosen torque.",
     "The screw share of the external load and the preload lost to embedding are both reported.",
     "Separate torque values are given for the metal standoffs and the plastic bosses, with the strip load for the plastic."],
    [
        ("preload", "A torque of 0.5 N·m on an M3 screw with K = 0.20 produces a preload near:",
         ["833 N", "83 N", "3333 N"], "F = 0.5/(0.20 × 0.003) = 833 N."),
        ("stiffness", "Replacing an FR-4 clamp ring with aluminium changes the screw's share of a 100 N load from 91.0 N to:",
         ["33.6 N", "100 N", "66.4 N"], "The stiffer member keeps 66.4 N and the screw carries 33.6 N."),
        ("relaxation", "A thread-locking compound mainly prevents:",
         ["Rotation of the screw", "Creep of the laminate", "Embedding of rough surfaces"], "It bonds the threads; clamp force can still relax."),
        ("threads", "A 6 mm deep M3 thread in 25 MPa plastic strips near 630 N. A joint tightened to 833 N will:",
         ["Strip the plastic thread", "Hold with a small margin", "Break the steel screw first"], "The demanded preload is above the strip load."),
        ("relaxation", "Which change lowers the pressure that drives creep under a screw head?",
         ["A larger flat washer", "A higher tightening torque", "A smaller screw head"], "Pressure is force over area, so more bearing area lowers it."),
    ],
    [("NASA RP-1228: Fastener Design Manual", "https://ntrs.nasa.gov/citations/19900009424"),
     ("NASA-STD-5020: Threaded Fastening Systems", "https://standards.nasa.gov/standard/NASA/NASA-STD-5020"),
     ("Engineering ToolBox: metric bolt proof loads", "https://www.engineeringtoolbox.com/metric-bolts-minimum-ultimate-tensile-proof-loads-d_2026.html")],
    "circuit",
)

HEAT = course(
    "pcb-mech-heat-transfer", 26, "Heat Transfer for Electronics", "Advanced", 50,
    "Follow heat from the junction to the room with real geometry. You will calculate conduction, convection, radiation and "
    "interface resistance, then add heat capacity and predict how temperature changes with time in the studio.",
    ["Calculate thermal resistance for slabs, copper strips, via arrays and interface materials.",
     "Combine convection and radiation into one surface coefficient and explain its limits.",
     "Build a thermal resistance-capacitance network and predict steady and transient temperatures."],
    ["pcb-power-integrity"],
    "Complete 15. Power Integrity and Thermal Design first. This course replaces data-sheet resistances with ones you calculate.",
    [
        ("conduction", "Conduction through boards and copper", [
            "Heat conducts through a slab with resistance R = L/(kA). FR-4 conducts poorly, near 0.3 W/mK through its thickness, so the "
            "1.6 mm of board under a 10 mm × 10 mm pad has 53.3 K/W. Copper is over a thousand times better at 385 W/mK, but a 35 µm "
            "layer is so thin that a strip 20 mm wide and 30 mm long still has 111 K/W. Cross-section, not conductivity alone, "
            "decides whether copper spreads heat.",
            "Vias replace laminate with copper. One 0.3 mm via with 25 µm plating has 192 K/W through a 1.6 mm board, and nine in parallel have "
            "21.4 K/W, better than the bare FR-4 under the same pad. The gain only appears if copper on the far side can spread the "
            "heat further. Parallel paths combine like parallel resistors, so include the laminate path as well as the vias.",
        ],
            "FR-4 slab: 0.0016/(0.3 × 0.0001) = 53.3 K/W\nOne via: 0.0016/(385 × 2.16 × 10⁻⁸) = 192 K/W\nNine vias: 21.4 K/W",
            "Assuming a copper pour is a perfect heat spreader. A 35 µm layer has high in-plane resistance over a distance of a few centimetres.",
            ("Nine identical vias of 192 K/W in parallel have a resistance of:",
             ["21.4 K/W", "1728 K/W", "64 K/W"], "Equal parallel resistances divide by their number: 192/9 = 21.4 K/W.")),
        ("surface", "Convection and radiation", [
            "Heat leaves a surface with resistance R = 1/(hA). In still air h for a small upright board is typically about 5 W/m²K, "
            "so both faces of a 100 mm × 80 mm board give 12.5 K/W. Radiation acts in parallel, and it is not small: a surface "
            "with emissivity 0.9 at 60 °C in a 25 °C room has an equivalent coefficient of 6.4 W/m²K. Together they bring the board to "
            "5.5 K/W.",
            "At a 35 K rise that board removes 6.4 W, more than half of it by radiation. Solder mask and paint radiate well, "
            "while bare aluminium does not, which is why anodised heatsinks help in still air. The coefficient is not a constant. "
            "It changes with temperature, orientation, height and nearby hot surfaces, so calculate it again at the final temperature and "
            "treat the result as an estimate within perhaps 20 to 30%.",
        ],
            "Convection only: 1/(5 × 0.016) = 12.5 K/W\nWith radiation: 1/((5 + 6.4) × 0.016) = 5.5 K/W\nHeat at 35 K rise: 35/5.5 = 6.4 W",
            "Ignoring radiation in still air, or counting it for a board that only faces other boards at the same temperature.",
            ("In still air, a matt surface near 60 °C loses heat by radiation at a rate that is:",
             ["Comparable to natural convection", "Negligible beside natural convection", "Independent of its emissivity"],
             "Here h_rad is 6.4 W/m²K against about 5 W/m²K for natural convection.")),
        ("interfaces", "Interface materials", [
            "Two flat metal faces touch at a few points, and the air between them insulates. An interface material fills that gap. "
            "Under a 15 mm × 15 mm package a 1 mm gap pad at 3 W/mK has 1.48 K/W, while a 50 µm layer of ordinary grease at 1 W/mK has "
            "only 0.22 K/W. Thickness beats conductivity: the thin, modest material wins by almost seven times.",
            "Gap pads earn their place when tolerances are large, because they fill a millimetre of variation and insulate "
            "electrically. They need pressure to reach their published value, and that pressure bends the board, so check the "
            "strain from course 22 at the same time. Grease can pump out under temperature cycling, and phase-change materials need one "
            "hot cycle to wet the surface. Write bond-line thickness and pressure on the drawing, not just a product name.",
        ],
            "Pad: 0.001/(3 × 0.000225) = 1.48 K/W\nGrease: 0.00005/(1 × 0.000225) = 0.22 K/W",
            "Comparing materials by W/mK alone. The installed thickness and the pressure usually matter more.",
            ("Which layer has the lowest resistance over the same area?",
             ["50 µm at 1 W/mK", "1 mm at 3 W/mK", "2 mm at 6 W/mK"], "R is proportional to L/k: 0.05 for the thin layer, against 0.33 for both pads (mm divided by W/mK).")),
        ("transient", "Heat capacity and time", [
            "Resistance gives the final temperature; heat capacity decides how long it takes. A 50 g aluminium sink stores 45 J/K, "
            "and with 10 K/W to air its time constant is 450 s. Voltage, current, resistance and capacitance obey the same equations "
            "as temperature rise, heat flow, thermal resistance and heat capacity, so a circuit simulator is also a thermal simulator "
            "for lumped networks.",
            "Take 2 W through 6 K/W from junction to sink and 10 K/W from sink to air. The steady junction rise is 32 K. After 450 s "
            "the sink has reached 12.5 K and the junction 24.5 K, so a five-minute bench test would badly underestimate the "
            "final value. Wait at least four or five time constants, or fit the curve. For short pulses the reverse holds: the small "
            "package capacity protects the junction, and the steady resistance is far too pessimistic.",
        ],
            "τ = 10 K/W × 45 J/K = 450 s\nSink after one τ: 12.5 K of a final 20 K\nJunction after one τ: 24.5 K of a final 32 K",
            "Declaring a thermal test finished when the reading looks steady. With a 450 s time constant, slow drift hides the last third of the rise.",
            ("A sink of 45 J/K loses heat through 10 K/W. After 450 s it has completed about:",
             ["63% of its rise", "95% of its rise", "50% of its rise"], "One time constant completes 1 − e⁻¹, about 63%.")),
    ],
    ["Run the calculator and record the sink time constant, the steady junction rise and both temperatures at 450 s.",
     "In the studio, build the network: a current source with + on GND and − on net TJ, waveform step, DC offset 1n and amplitude 2 A. Add R1 = 6 Ω from TJ to TS, R2 = 10 Ω from TS to GND, C1 = 0.5 F from TJ to GND and C2 = 45 F from TS to GND.",
     "Run a transient with a 1 s timestep and a 450 s stop time. Read the final TJ and TS values as kelvin above ambient.",
     "Extend the stop time to 2500 s, compare with the steady values, then add the ambient temperature to report the junction in °C."],
    "At 450 s the studio reads about 24.5 V on TJ and 12.5 V on TS. At 2500 s they reach 31.9 V and 19.9 V, close to the steady 32 K and 20 K, so the junction settles near 57 °C in a 25 °C room. The DC offset must be a tiny positive value because the field does not accept zero.",
    "Predict the junction temperature of a 3 W part on a 100 mm × 80 mm board with nine thermal vias, no fan and a 40 °C ambient.",
    ["Every resistance in the path is calculated from geometry and listed with its source values.",
     "The surface coefficient includes radiation and is recalculated once at the resulting board temperature.",
     "The transient network predicts the time to 95% of the final rise, and the report says how a test would confirm it."],
    [
        ("conduction", "The resistance of a 1.6 mm FR-4 slab under a 10 mm × 10 mm pad at 0.3 W/mK is:",
         ["53.3 K/W", "5.3 K/W", "533 K/W"], "0.0016/(0.3 × 0.0001) = 53.3 K/W."),
        ("surface", "Adding a radiation coefficient of 6.4 W/m²K to 5 W/m²K of convection changes surface resistance by a factor of about:",
         ["0.44", "0.90", "2.3"], "Resistance scales with 1/h: 5/(5 + 6.4) = 0.44."),
        ("interfaces", "The best reason to choose a 1 mm gap pad over grease is that it:",
         ["Fills large tolerance gaps and insulates", "Always has lower thermal resistance", "Needs no contact pressure"],
         "Its resistance is higher, but it absorbs height variation and gives electrical isolation."),
        ("transient", "In the studio's thermal circuit, a capacitor in farads represents:",
         ["Heat capacity in J/K", "Thermal resistance in K/W", "Heat flow in W"], "Capacitance stores charge as heat capacity stores energy per kelvin."),
        ("transient", "A 450 s time constant means a test should run at least about:",
         ["30 to 40 minutes", "450 seconds", "2 minutes"], "Four to five time constants is 1800 to 2250 s."),
    ],
    [("A Heat Transfer Textbook (Lienhard, free edition)", "https://ahtt.mit.edu/"),
     ("Texas Instruments SPRA953: Semiconductor and IC Package Thermal Metrics", "https://www.ti.com/lit/an/spra953d/spra953d.pdf"),
     ("Engineering ToolBox: convective heat transfer", "https://www.engineeringtoolbox.com/convective-heat-transfer-d_430.html")],
    "circuit",
)

COOLING = course(
    "pcb-mech-cooling", 27, "Heatsinks, Fans and Airflow", "Advanced", 50,
    "Choose a heatsink and fan from physics instead of catalogue headlines. You will calculate fin efficiency and airflow, find "
    "where a fan curve meets a system curve, and work out how long firmware has after a fan fails.",
    ["Calculate fin efficiency and sink-to-air resistance for a plate-fin heatsink.",
     "Find the airflow a heat load needs and the point where a fan really operates.",
     "Predict the temperature rise and the warning time after a fan failure."],
    ["pcb-mech-heat-transfer"],
    "Complete 26. Heat Transfer for Electronics first. You need convection coefficients and thermal time constants.",
    [
        ("fins", "Fin efficiency", [
            "A fin adds area, but it cools along its length, so the tip works less than the root. Fin efficiency η = tanh(mL)/(mL) "
            "measures the loss, with m = √(2h/kt). An aluminium fin 1 mm thick and 25 mm tall in moving air with h = 40 W/m²K has mL = "
            "0.5 and an efficiency of 0.924. Taller, thinner fins add area while efficiency falls, so the benefit of extra height "
            "fades.",
            "The sink resistance is 1/(hηA). Ten such fins, 50 mm deep and cooled on both sides, have 0.025 m² of area and 1.08 K/W with "
            "the fan. In still air, h drops to about 6 W/m²K and the same sink has 6.75 K/W. Closely spaced fins make this worse, "
            "because slow air cannot get between them. A heatsink bought for forced air is usually a poor natural-convection part.",
        ],
            "m = √(2 × 40/(200 × 0.001)) = 20 m⁻¹, mL = 0.5\nη = tanh(0.5)/0.5 = 0.924\nR = 1/(40 × 0.924 × 0.025) = 1.08 K/W",
            "Multiplying the still-air rating by the area ratio of a larger sink. Coefficient, spacing and efficiency all change together.",
            ("Making a fin thinner while keeping its height:",
             ["Lowers its efficiency", "Raises its efficiency", "Leaves its efficiency unchanged"],
             "A thinner fin raises m, so mL grows and tanh(mL)/(mL) falls.")),
        ("airflow", "How much air is needed", [
            "Air carries heat away by warming up: P = ρ·V̇·c_p·ΔT. Removing 60 W with a 10 K air temperature rise needs 4.98 L/s, "
            "which is 17.9 m³/h. This is a floor set by energy, not a guarantee of cooling. The air must also pass close to the hot "
            "parts, so baffles, vents and component placement decide how much of the flow does useful work.",
            "Altitude matters because fans move volume while heat needs mass. At 3000 m the air density is about 0.909 kg/m³ against "
            "1.225 kg/m³ at sea level, so the same heat needs 1.35 times the volume flow. Internal ambient matters too: a part "
            "at the exhaust sees inlet air plus the full rise, and its temperature limit should be checked at that local air "
            "temperature, not at the room temperature.",
        ],
            "V̇ = 60/(1.2 × 1005 × 10) = 0.00498 m³/s = 4.98 L/s = 17.9 m³/h\nAt 3000 m: 1.225/0.909 = 1.35 times the volume",
            "Checking downstream parts against room temperature. The air reaching them has already collected the heat of everything upstream.",
            ("Halving the allowed air temperature rise changes the required airflow to:",
             ["Twice as much", "Half as much", "Four times as much"], "V̇ = P/(ρ c_p ΔT), so flow is inversely proportional to ΔT.")),
        ("curves", "Fan curves and system curves", [
            "A fan's headline flow is measured with no obstruction, and its headline pressure with no flow. In a real box it works "
            "where its curve crosses the system curve, whose pressure loss grows with the square of flow. A fan with 40 Pa shut-off "
            "pressure and 12 L/s free delivery, against a box that needs 20 Pa at 6.0 L/s, settles at exactly 6.0 L/s, half the "
            "catalogue number.",
            "Resistance changes in service. If a clogged filter multiplies the loss by four, the flow falls to 3.6 L/s, a loss of 41%. "
            "Fan laws describe speed changes in a fixed system: flow follows speed, pressure follows speed squared and power follows speed "
            "cubed. Running at 80% speed therefore needs only 51% of the power, which makes temperature-controlled fans quieter "
            "and longer-lived.",
        ],
            "Fan: Δp = 40(1 − V̇/12), system: Δp = 20(V̇/6)²\nThey cross at 6.0 L/s and 20 Pa\nFour times the resistance: 3.6 L/s, 41% less",
            "Adding the free-delivery flows of two fans in series. Series fans add pressure; parallel fans add flow, and only against low resistance.",
            ("A fan slowed to 80% speed in the same enclosure needs about:",
             ["51% of the power", "80% of the power", "64% of the power"], "Fan power follows speed cubed: 0.8³ = 0.51.")),
        ("failure", "Fan failure and warning time", [
            "Fans are among the first parts of a product to wear out, so design for their failure. With 20 W into the example sink the rise "
            "is 21.6 K with the fan and 135 K without it, which would destroy most parts. The sink stores 150 J/K, so "
            "the still-air time constant is 1012 s. Starting from its normal temperature it reaches 60 K above ambient in 418 s after "
            "the fan stops.",
            "Seven minutes is plenty for firmware that watches the tachometer, reduces load and reports the fault, and no time at all "
            "for a design with no sensor. From a cold start with a dead fan the same limit arrives after 595 s. In "
            "the network model a fan is an extra 1.29 K/W path in parallel with still-air cooling, which makes the failure easy to "
            "simulate: remove that one resistor.",
        ],
            "Rise with fan: 20 × 1.08 = 21.6 K, without: 20 × 6.75 = 135 K\nτ = 6.75 × 150 = 1012 s\nFrom fan stop to 60 K: 418 s",
            "Relying on a thermostat at the inlet. After a fan failure the sink overheats while the inlet air stays at room temperature.",
            ("The first design response to a likely fan failure should be to:",
             ["Detect it and reduce the heat load", "Fit a larger fuse", "Raise the junction temperature limit"],
             "A tachometer or sink sensor gives minutes of warning in which firmware can cut power.")),
    ],
    ["Run the calculator and record both sink resistances, the operating point and the two failure times.",
     "In the studio, connect a current source with + on GND and − on net SINK, waveform step, DC offset 1n and amplitude 20 A. Add C1 = 150 F, R1 = 6.75 Ω for still air and R2 = 1.29 Ω for the fan, each from SINK to GND.",
     "Run a transient with a 1 s timestep and a 5000 s stop time and record the final SINK value.",
     "Add a component-failure fault on R2, set the stop time to 595 s, and compare the final value with the 60 K limit. Rerun to 5000 s for the unprotected end point."],
    "With the fan, SINK settles near 21.7 V. With R2 failed it reaches 60 V at 595 s and approaches 134 V by 5000 s. Each fault run starts cold, so it matches the calculator's cold-start time; a failure during normal running leaves only 418 s.",
    "Design forced-air cooling for a 60 W board that must survive a single fan failure for ten minutes.",
    ["Fin efficiency and sink resistance are calculated for forced and still air.",
     "The operating point uses a published fan curve and a system resistance with a stated margin for a dirty filter.",
     "The failure analysis gives the time to the limit, the sensor used, and the load reduction firmware applies."],
    [
        ("fins", "A fin with mL = 0.5 has an efficiency of about:",
         ["0.92", "0.50", "0.76"], "tanh(0.5)/0.5 = 0.924."),
        ("airflow", "Removing 60 W with a 10 K air rise near sea level takes about:",
         ["18 m³/h", "1.8 m³/h", "180 m³/h"], "60/(1.2 × 1005 × 10) = 0.00498 m³/s, which is 17.9 m³/h."),
        ("curves", "A fan rated at 12 L/s free delivery delivers 6 L/s in the enclosure. The most likely reason is:",
         ["System resistance moved it along its curve", "The fan is defective", "The air is warmer than 25 °C"],
         "Free delivery is measured without resistance; the box sets the real operating point."),
        ("failure", "A 20 W sink has 6.75 K/W in still air. Its steady rise after a fan failure is:",
         ["135 K", "21.6 K", "60 K"], "20 W × 6.75 K/W = 135 K."),
        ("curves", "Two identical fans in parallel give the greatest gain when the system has:",
         ["Low flow resistance", "High flow resistance", "No heat load"], "Parallel fans add flow, which only helps if the box lets it through."),
    ],
    [("A Heat Transfer Textbook (Lienhard, free edition)", "https://ahtt.mit.edu/"),
     ("Engineering ToolBox: affinity laws", "https://www.engineeringtoolbox.com/affinity-laws-d_408.html"),
     ("MIT OpenCourseWare 2.51: Intermediate Heat and Mass Transfer", "https://ocw.mit.edu/courses/2-51-intermediate-heat-and-mass-transfer-fall-2008/")],
    "circuit",
)

CONNECTORS = course(
    "pcb-mech-connectors", 28, "Connectors, Cables and Press-Fit Mechanics", "Advanced", 45,
    "Look at the connector as a spring, a lever and a heater. You will calculate contact force and stress, mating force, the "
    "moment a cable puts on solder joints, and the heat that a worn contact makes at full current.",
    ["Calculate contact normal force and stress from beam geometry.",
     "Trace cable and mating loads into the board and choose hold-downs and strain relief.",
     "Relate contact resistance to voltage drop and heat, and recognise fretting."],
    ["pcb-mech-stiffness"],
    "Complete 22. Board Stiffness, Deflection and Supports first. You need cantilever bending and Ohm's law.",
    [
        ("contacts", "Contact springs", [
            "A connector contact is a small cantilever that presses on the mating pin. Its normal force is F = 3EIδ/L³. A phosphor-bronze "
            "beam 0.6 mm wide, 0.25 mm thick and 5 mm long, deflected 0.20 mm, presses with 0.41 N and carries 330 MPa at its root. "
            "Enough force breaks through surface films and keeps resistance low; too much wears the plating and makes the connector "
            "hard to mate.",
            "Force depends on thickness cubed, so a beam only 0.20 mm thick presses with 0.21 N, about half. If the contact is overbent "
            "or relaxes at high temperature and loses 0.05 mm of its deflection, the force falls to 0.31 N. That loss is "
            "permanent. Designers therefore keep root stress well below yield, choose alloys that resist stress relaxation, and "
            "limit how far a probe or an oversized pin can push the spring.",
        ],
            "F = 3EIδ/L³ = 0.41 N at 0.20 mm deflection\nσ = 330 MPa at the root\nAfter 0.05 mm of permanent set: 0.31 N",
            "Probing a socket with a thick meter lead. One overbent contact keeps its reduced force for the rest of the product's life.",
            ("Reducing contact thickness from 0.25 mm to 0.20 mm cuts normal force to about:",
             ["Half", "80%", "One quarter"], "Force follows thickness cubed: (0.20/0.25)³ = 0.51.")),
        ("mating", "Mating force and keying", [
            "Every contact pair rubs as it mates, so the total force is roughly the number of beams times friction times normal force. "
            "For 40 pins with two beams each and a friction coefficient of 0.3, that is 9.9 N once the contacts slide. The peak is "
            "higher, because the beams must first be spread by the pin tip. Hundreds of contacts can need more force than a person can "
            "apply straight, which is why large connectors use levers or jackscrews.",
            "That force goes through the board. Support it directly under the connector or it bends the board as in course 22. "
            "Alignment features must engage before the contacts do, and keying should make wrong mating impossible rather than unlikely. "
            "Stagger pin lengths so ground mates first and separates last when a cable can be connected while powered.",
        ],
            "F = 40 pins × 2 beams × 0.3 × 0.41 N = 9.9 N while sliding",
            "Using the published withdrawal force as the mating force. Mating includes spreading the contacts and is normally higher.",
            ("Ground pins are often made longer than signal pins so that they:",
             ["Connect first and disconnect last", "Carry less current", "Lower the total mating force"],
             "A reference established before signals and power prevents current from flowing through signal pins.")),
        ("cables", "Cable loads and strain relief", [
            "A cable turns a connector into a lever. A 30 N pull applied 8 mm above the board makes a 240 N·mm moment. If the pads "
            "resisting it are 4 mm apart, each side sees 60 N, one side in tension, and surface-mount pads peel from the laminate at loads "
            "of that order. Moving the resisting points 12 mm apart with through-board hold-downs lowers the couple to 20 N.",
            "The better answer is to keep the load out of the connector. Clamp the cable to the enclosure so the wires inside stay "
            "slack, and give it a bend radius that suits its duty: a few diameters for a fixed route, and about ten for one that "
            "flexes, which is 60 mm for a 6 mm cable. Fine strands help, because a 0.16 mm strand bent at 20 mm radius sees only "
            "0.4% strain.",
        ],
            "Moment = 30 N × 8 mm = 240 N·mm\nPads 4 mm apart: 60 N couple\nHold-downs 12 mm apart: 20 N couple",
            "Treating the connector's solder joints as the strain relief. They are there to conduct current, not to anchor a cable.",
            ("A side pull on a tall surface-mount connector is dangerous mainly because:",
             ["The height creates a moment that peels the pads", "The contacts lose their plating", "The board becomes thinner"],
             "The lever arm multiplies the pull into tension on a few small pads.")),
        ("resistance", "Contact heating and press-fit joints", [
            "Contact resistance is small until it is not. A new power contact of 10 mΩ carrying 3 A drops 30 mV and makes 0.09 W. If "
            "vibration or thermal movement rubs the interface by a few micrometres, wear debris oxidises and resistance climbs. This is "
            "fretting. At 100 mΩ the same contact drops 300 mV and makes 0.90 W inside a plastic housing, and the load "
            "receives only 4.70 V from a 5 V supply.",
            "Heat relaxes the spring, which raises resistance further, so failures accelerate. Prevent relative motion with latches and "
            "strain relief, use compatible platings, and derate current per pin. Press-fit pins avoid solder by forcing a compliant "
            "section into a plated hole; the hole's finished diameter and copper thickness are critical there, and the board must be supported "
            "around the hole while the pins are pressed.",
        ],
            "New: 3 A × 10 mΩ = 30 mV, 3² × 0.010 = 0.09 W\nFretted: 3 A × 100 mΩ = 300 mV, 0.90 W, 4.70 V at the load",
            "Testing a contact with a multimeter at a few milliamperes and calling it good. Measure voltage drop at the rated current.",
            ("Contact resistance grows from 10 mΩ to 100 mΩ at a constant 3 A. The heat in the contact:",
             ["Grows ten times", "Grows one hundred times", "Stays the same"], "P = I²R, so at constant current heat is proportional to resistance.")),
    ],
    ["Run the calculator and record normal force, mating force, the pad couple and both contact heat values.",
     "In the studio, connect a 5 V DC source from net SUPPLY to GND, R1 = 10 mΩ from SUPPLY to LOAD, and a 3 A DC current source with + on LOAD and − on GND.",
     "Run the DC operating point and read the LOAD voltage and the power in R1.",
     "Change R1 to 100 mΩ to represent fretting, rerun, and decide which measurement would reveal the fault in a sealed product."],
    "The new contact leaves 4.97 V at the load and dissipates 90 mW. The fretted contact leaves 4.70 V and dissipates 900 mW. ERC reports the two sources that share GND as joined power outputs; that finding is expected in this test circuit.",
    "Specify the power and signal connector for a vibrating machine with a 1.5 m cable, 3 A supply current and 500 mating cycles.",
    ["Normal force, mating force and current per contact are calculated or quoted from a named data sheet.",
     "The load path from the cable to the enclosure avoids the solder joints, with hold-down spacing shown.",
     "The test plan measures contact voltage drop at rated current before and after vibration."],
    [
        ("contacts", "If contact deflection falls from 0.20 mm to 0.15 mm, normal force becomes:",
         ["75% of its first value", "50% of its first value", "42% of its first value"], "Force is proportional to deflection, 0.15/0.20."),
        ("mating", "Sliding force for 40 pins with two 0.41 N beams each and μ = 0.3 is about:",
         ["9.9 N", "4.9 N", "33 N"], "40 × 2 × 0.3 × 0.41 = 9.9 N."),
        ("cables", "A 30 N pull 8 mm above the board, resisted 12 mm apart, produces a couple of:",
         ["20 N", "60 N", "45 N"], "240 N·mm divided by 12 mm is 20 N."),
        ("resistance", "Fretting is caused by:",
         ["Repeated micrometre-scale motion at the contact", "A single overcurrent event", "Too much solder on the pins"],
         "Small oscillating movement wears the plating and builds up insulating oxide debris."),
        ("resistance", "Which measurement best reveals a failing power contact?",
         ["Voltage drop at rated current", "Resistance with a low-current multimeter", "Insulation resistance to ground"],
         "Rated current exposes the film and constriction resistance that matters in service."),
    ],
    [("MIT OpenCourseWare 2.72: Elements of Mechanical Design", "https://ocw.mit.edu/courses/2-72-elements-of-mechanical-design-spring-2009/"),
     ("NASA GEVS (GSFC-STD-7000): environmental verification", "https://standards.nasa.gov/standard/GSFC/GSFC-STD-7000"),
     ("Engineering ToolBox: beam stress and deflection", "https://www.engineeringtoolbox.com/beam-stress-deflection-d_1312.html")],
    "circuit",
)

COURSES = [FASTENERS, HEAT, COOLING, CONNECTORS]
