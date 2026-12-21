import { ModuleId } from '../utils/metrics';

export type ModuleCategory = 'Action' | 'Kinetic' | 'Puzzle' | 'Strategy' | 'Racing';

export interface ModuleMeta {
  id: ModuleId;
  title: string;
  category: ModuleCategory;
  seats: string;
  avgSession: string;
  tagline: string;
  description: string;
  controlsSummary: string;
  image: string;
  accentHex: string;
  featured?: boolean;
}

export const HERO_STUDIO_IMAGE = '/src/assets/images/hero_studio_keyart_1797266861554.jpg';

export const MODULES_CATALOG: ModuleMeta[] = [
  {
    id: 'iron-orbit',
    title: 'Iron Orbit',
    category: 'Action',
    seats: 'Solo · Pair Room',
    avgSession: '3–6 min',
    tagline: 'Top-down orbital vector simulation with escalating drone patterns and Pair Rooms.',
    description:
      'Pilot an angular craft through an asteroid ring. Outmaneuver swarming drones, dodge orbiting casters, read railgun telegraphs, and compare runs in online Benchmark Pair rooms.',
    controlsSummary: 'WASD Move · Mouse Aim & Fire · Space Dash · P Pause',
    image: '/src/assets/images/module_iron_orbit_1797266865277.jpg',
    accentHex: '#F59E0B',
    featured: true,
  },
  {
    id: 'cinder-leap',
    title: 'Cinder Leap',
    category: 'Kinetic',
    seats: 'Solo · Pair Room',
    avgSession: '2–5 min',
    tagline: 'Twilight skyline traverse with air-dash resets, lantern chains, and Pair Rooms.',
    description:
      'Sprint and vault across dusk slate rooftops. Chain variable-height jumps, collect suspended amber embers to refresh your mid-air dash, and compare results in Pair rooms.',
    controlsSummary: 'Space / W Jump · Shift / K Air Dash · P Pause',
    image: '/src/assets/images/module_cinder_leap_1797266862290.jpg',
    accentHex: '#FB923C',
  },
  {
    id: 'tilesmith',
    title: '2048 Matrix',
    category: 'Puzzle',
    seats: 'Solo · Pair Room',
    avgSession: '4–8 min',
    tagline: '4×4 sliding numeric matrix — combine matching tiles up to 2048.',
    description:
      'Slide numbered tiles across a 4×4 grid. When two matching values touch, they merge into one — plan clean chains toward 2048 with optional undo and Benchmark Pair rooms.',
    controlsSummary: 'Arrows / WASD / Swipe Slide · Z Undo · R Reset',
    image: '/src/assets/images/module_tilesmith_1797266864399.jpg',
    accentHex: '#EDC22E',
  },
  {
    id: 'four-line',
    title: 'Four-Line',
    category: 'Strategy',
    seats: 'Online 2-Seat · Local · Auto AI',
    avgSession: '2–4 min',
    tagline: 'Walnut and obsidian 3D alignment grid with live rooms, local 2-seat, and AI tiers.',
    description:
      'Drop ivory and amber discs into a 7×6 walnut frame. Open or join live 2-seat rooms with shareable codes, run Local 2-Seat on one screen, or test Casual, Tactician, and Master AI.',
    controlsSummary: 'Click Column or Keys 1–7 Drop · R Reset',
    image: '/src/assets/images/module_four_line_1797266866425.jpg',
    accentHex: '#10B981',
  },
  {
    id: 'apex-circuit',
    title: 'Apex Circuit',
    category: 'Racing',
    seats: 'vs 5 Units · Pair',
    avgSession: '1–3 min',
    tagline: 'Three-lap high-speed circuit session against five units plus lap-time Pair rooms.',
    description:
      'Navigate sweeping curves and fast chicanes over three laps against five autonomous units. Hit boost strips, carve apex kerbs cleanly, and log fast lap times in Pair rooms.',
    controlsSummary: 'WASD / Arrows Drive · Space Boost · R Reset · P Pause',
    image: '/src/assets/images/module_apex_circuit_1797267884995.jpg',
    accentHex: '#F97316',
  },
  {
    id: 'prism-pop',
    title: 'Prism Pop',
    category: 'Kinetic',
    seats: 'Solo · Pair Room',
    avgSession: '2–5 min',
    tagline: 'Banked-wall prism cluster launcher with cascading drops and Pair Rooms.',
    description:
      'Aim the brass turret, bounce shots off alloy sidewalls, and link three or more faceted orbs to shatter clusters and drop suspended chains solo or in Benchmark Pair rooms.',
    controlsSummary: 'Mouse / Drag Aim & Fire · Space Swap · P Pause',
    image: '/src/assets/images/module_prism_pop_1797268692303.jpg',
    accentHex: '#38BDF8',
  },
  {
    id: 'serpent',
    title: 'Serpent Grid',
    category: 'Kinetic',
    seats: 'Solo · Pair Room',
    avgSession: '2–5 min',
    tagline: 'Emerald path-growth grid with wrap-wall toggle, stars, and Pair Rooms.',
    description:
      'Steer a growing line across a 20×20 obsidian grid. Gather ruby markers, chase timed gold stars, toggle boundary or portal walls, and compare runs via Pair room codes.',
    controlsSummary: 'WASD / Arrows / Swipe / D-Pad Steer · P Pause',
    image: '/src/assets/images/module_serpent_1797269020345.jpg',
    accentHex: '#10B981',
  },
  {
    id: 'word-vault',
    title: 'Word Vault',
    category: 'Puzzle',
    seats: 'Solo · Pair Room',
    avgSession: '2–4 min',
    tagline: 'Resolve the five-letter cipher vault in six deductions or Pair mode.',
    description:
      'Deduce hidden five-letter vault codes within six attempts using color-coded letter feedback. Chain consecutive clears for higher multipliers in solo or Pair rooms.',
    controlsSummary: 'Keyboard or On-Screen Keys Type · Enter Submit · Backspace Erase',
    image: '/src/assets/images/module_word_vault_1797269020170.jpg',
    accentHex: '#10B981',
  },
  {
    id: 'pulse-dash',
    title: 'Pulse Dash',
    category: 'Kinetic',
    seats: 'Solo · Pair Room',
    avgSession: '2–5 min',
    tagline: '3D rhythmic timing course with spikes, bounce pads, flight gates, and Pairs.',
    description:
      'Vault crystal obstacles, chain mid-air orb taps, and glide through flight gates across three rhythmic 3D courses synced to a driving synth pulse.',
    controlsSummary: 'Space / W / Up / Click Jump & Thrust · R Reset Course · P Pause',
    image: '/src/assets/images/module_pulse_dash_1797356621076.jpg',
    accentHex: '#06B6D4',
  },
  {
    id: 'grand-chess',
    title: 'Grand Board',
    category: 'Strategy',
    seats: 'Online 2-Seat · Local · Auto AI',
    avgSession: '5–15 min',
    tagline: '3D walnut & maple classic board with live rooms, invites, and tactical AI.',
    description:
      'Run full classic board rules on an orbitable 3D walnut and maple table with sculpted Staunton pieces. Open or join live rooms with invite links, run Local 2-Seat, or test the AI engine.',
    controlsSummary: 'Click Piece & Square to Move · Drag Board to Orbit · R Reset Local',
    image: '/src/assets/images/module_grand_chess_1797356621177.jpg',
    accentHex: '#D4A438',
  },
  {
    id: 'sky-ace',
    title: 'Sky Vector 3D',
    category: 'Action',
    seats: 'Solo · Pair Room',
    avgSession: '3–6 min',
    tagline: '3D ocean archipelago flight trainer with calibration rings and Pair Rooms.',
    description:
      'Bank a titanium-and-crimson biplane through volcanic sea stacks. Thread glowing sky rings to recharge boost, chain aerial runs, and compare benchmarks in live Pair rooms.',
    controlsSummary: 'W/S Pitch · A/D Bank & Yaw · Space / Click Fire · Shift Boost · P Pause',
    image: '/src/assets/images/module_sky_ace_1797497032320.jpg',
    accentHex: '#38BDF8',
    featured: true,
  },
  {
    id: 'dune-rally',
    title: 'Dune Circuit 3D',
    category: 'Racing',
    seats: 'vs 3 Units · Pair',
    avgSession: '2–4 min',
    tagline: 'Three-lap 3D sandstone canyon buggy run with drift dust and timed Pairs.',
    description:
      'Push a roll-cage desert buggy around sweeping red-rock bends across three laps. Hit cyan boost strips, manage gravel grip, and compare runs via timed Pair rooms.',
    controlsSummary: 'WASD / Arrows Drive · Space Boost · R Reset · P Pause',
    image: '/src/assets/images/module_dune_rally_1797497033230.jpg',
    accentHex: '#F97316',
  },
  {
    id: 'tunnel-rush-3d',
    title: 'Vortex Core 3D',
    category: 'Kinetic',
    seats: 'Solo · Pair Room',
    avgSession: '2–4 min',
    tagline: 'High-speed 360-degree 3D reactor bore traverse with rotating laser gates.',
    description:
      'Guide an ion hover-pod along the interior rim of an accelerating 3D tunnel. Roll 360 degrees around rotating barrier walls, hit speed strips, and track top runs.',
    controlsSummary: 'A/D or Drag Roll 360° · P Pause · R Reset',
    image: '/src/assets/images/module_vortex_core_1797503472163.jpg',
    accentHex: '#06B6D4',
  },
  {
    id: 'tank-bastion',
    title: 'Bastion Armor 3D',
    category: 'Action',
    seats: 'Solo · Pair Room',
    avgSession: '3–6 min',
    tagline: '3D armored chassis simulation with independent turret aim and Pair Rooms.',
    description:
      'Operate a heavy tracked hull across a fortified basalt courtyard at dusk. Navigate behind concrete bunkers, track targets with 360-degree turret aim, and compare Pair runs.',
    controlsSummary: 'WASD / Arrows Drive · Mouse Aim Turret · Click / Space Fire · P Pause',
    image: '/src/assets/images/module_tank_bastion_1797497032991.jpg',
    accentHex: '#F59E0B',
  },
  {
    id: 'voxel-tower',
    title: 'Citadel Array 3D',
    category: 'Strategy',
    seats: 'Solo · Pair Room',
    avgSession: '4–8 min',
    tagline: '3D orbitable perimeter array planner with Cannon, Frost, and Tesla nodes.',
    description:
      'Fortify a highland stone citadel along a winding cobblestone path. Deploy and upgrade Cannon Keeps, Frost Obelisks, and Tesla Spires across seven waves.',
    controlsSummary: 'Click Pad Build / Upgrade · Drag Orbit Camera · Scroll Zoom · P Pause',
    image: '/src/assets/images/module_citadel_siege_1797503472127.jpg',
    accentHex: '#A855F7',
  },
  {
    id: 'golf-links',
    title: 'Fairway Links 3D',
    category: 'Kinetic',
    seats: '1–2 Seat Local · Pair',
    avgSession: '3–6 min',
    tagline: 'Six coastal cliffside 3D putting courses with Local 2-Seat and Pair Rooms.',
    description:
      'Putt across sunlit emerald turf perched over ocean cliffs. Run solo, alternate in Local 2-Seat mode, or compare totals across all six courses in Pair rooms.',
    controlsSummary: 'Drag Back or A/D + Space Putt · HUD Controls Adjust & Stroke · P Pause',
    image: '/src/assets/images/module_golf_links_1797497033749.jpg',
    accentHex: '#10B981',
  },
  {
    id: 'billiards-club',
    title: 'Imperial Table 3D',
    category: 'Strategy',
    seats: '1–2 Seat Local · AI · Pair',
    avgSession: '3–7 min',
    tagline: 'Mahogany & emerald 3D table physics with Local 2-Seat, Auto AI, and Pairs.',
    description:
      'Line up bank angles and clean breaks on a regulation mahogany table with glossy numbered spheres, predictive guide line, Local 2-Seat, Auto AI, and Pair benchmarks.',
    controlsSummary: 'Drag or A/D + Space Strike Cue · HUD Controls Aim & Power · P Pause',
    image: '/src/assets/images/module_imperial_billiards_1797503474691.jpg',
    accentHex: '#10B981',
  },
  {
    id: 'bowling-alley',
    title: 'Midnight Lane 3D',
    category: 'Kinetic',
    seats: '1–2 Seat Local · Pair',
    avgSession: '2–5 min',
    tagline: 'Six-frame oiled maple 3D lane simulation with Local 2-Seat and Pair Rooms.',
    description:
      'Step up to a lit maple lane, dial in lateral offset and hook curve, and launch a heavyweight sphere down ten sculpted pins solo, in Local 2-Seat, or Pair rooms.',
    controlsSummary: 'A/D Position · Q/E Hook Spin · Hold Space or Click Release',
    image: '/src/assets/images/module_midnight_strike_1797503473805.jpg',
    accentHex: '#38BDF8',
  },
  {
    id: 'alpine-slalom',
    title: 'Glacier Descent 3D',
    category: 'Racing',
    seats: 'Timed Run · Pair',
    avgSession: '1–3 min',
    tagline: 'High-speed 3D alpine descent through 24 gates with timed Pair rooms.',
    description:
      'Carve steep glacier slopes lined with frosted pines, clear snow kickers for bonus velocity, thread twenty-four gates, and compare fastest times in Pair rooms.',
    controlsSummary: 'A/D Carve · W Tuck · Space Jump · P Pause',
    image: '/src/assets/images/module_alpine_slalom_1797497034865.jpg',
    accentHex: '#60A5FA',
  },
  {
    id: 'harbor-patrol',
    title: 'Crimson Wake 3D',
    category: 'Racing',
    seats: 'Timed Run · Pair',
    avgSession: '2–3 min',
    tagline: 'Two-lap 3D hydrofoil craft slalom with buoy gates and timed Pair rooms.',
    description:
      'Steer a crimson offshore craft around ten harbor buoy gates per lap. Thread glowing rings for hydro boost surges while clearing mines in timed Pair rooms.',
    controlsSummary: 'WASD / Arrows Steer & Throttle · Space Hydro Boost · P Pause',
    image: '/src/assets/images/module_crimson_wake_1797503474610.jpg',
    accentHex: '#EF4444',
  },
  {
    id: 'mech-arena',
    title: 'Titanium Vanguard 3D',
    category: 'Action',
    seats: 'Solo · Pair Room',
    avgSession: '3–6 min',
    tagline: '3D twin-stick industrial foundry walker rig with rotary emitters and Pairs.',
    description:
      'Pilot an articulated rig inside a molten steel foundry. Use industrial pillars for cover while firing twin emitters, salvo bursts, and logging Pair benchmarks.',
    controlsSummary: 'WASD Move · Mouse Aim Torso · Click / Space Fire · E / Shift Salvo',
    image: '/src/assets/images/module_mech_arena_1797497035780.jpg',
    accentHex: '#22D3EE',
  },
  {
    id: 'cube-cascade',
    title: 'HexaStack 3D',
    category: 'Puzzle',
    seats: 'Solo · Pair Room',
    avgSession: '3–7 min',
    tagline: '3D 4×4 spatial polycube packing matrix inside an orbitable glass shaft.',
    description:
      'Guide falling 3D gemstone blocks across a 4×4 containment shaft. Rotate pieces in two axes, orbit the chamber angle, clear completed layers, and compare runs.',
    controlsSummary: 'WASD / Arrows Shift · Z/X Rotate 3D · Space Drop · Q/E Orbit Cam',
    image: '/src/assets/images/hexastack_cover_1797796070008.jpg',
    accentHex: '#EC4899',
  },
  {
    id: 'marble-labyrinth',
    title: 'Chrono Sphere 3D',
    category: 'Puzzle',
    seats: 'Solo · Pair Room',
    avgSession: '2–5 min',
    tagline: 'Walnut & brass 3D gimbal tilt frame across three mechanical stages.',
    description:
      'Tilt a suspended walnut frame to guide a mirror-chrome sphere past brass openings, gather emerald nodes, reach the gold vault, and compare runs in Pair rooms.',
    controlsSummary: 'WASD / Arrows / Drag Tilt Board · P Pause · R Reset',
    image: '/src/assets/images/chrono_sphere_cover_1797796071356.jpg',
    accentHex: '#D4A438',
  },
  {
    id: 'star-trench',
    title: 'Nova Trench 3D',
    category: 'Action',
    seats: 'Solo · Pair Room',
    avgSession: '2–5 min',
    tagline: '3D orbital megastructure canyon run with barrel rolls and Pair Rooms.',
    description:
      'Skim through a steel orbital trench toward the reactor horizon. Clear surface nodes, gather shield cores, execute barrel rolls, and compare online Pair benchmarks.',
    controlsSummary: 'WASD / Arrows Steer · Space Beam · Shift / E Barrel Roll · P Pause',
    image: '/src/assets/images/module_nova_trench_1797503476807.jpg',
    accentHex: '#F97316',
  },
  {
    id: 'solaris-table',
    title: 'Solaris Table 3D',
    category: 'Kinetic',
    seats: 'Solo · Pair Room',
    avgSession: '3–7 min',
    tagline: 'Walnut-and-brass 3D electromechanical cabinet with drop banks and multiball.',
    description:
      'Launch mirror-chrome spheres across an obsidian-walnut deck with pivoting capsule flippers, pop bumpers, rubber slingshots, upper rollover orbits, a drop-target bank, and two-sphere multiball.',
    controlsSummary: 'A/← Left · D/→ Right · Hold Space Launch · W Nudge · P Pause',
    image: '/src/assets/images/module_solaris_table_1797676409435.jpg',
    accentHex: '#F59E0B',
    featured: true,
  },
  {
    id: 'strata-breaker',
    title: 'Strata Breaker 3D',
    category: 'Action',
    seats: 'Solo · Pair Room',
    avgSession: '3–6 min',
    tagline: 'Six-stage 3D crystalline prism breaker with chain detonators and six capsules.',
    description:
      'Shatter six handcrafted formations of glass, alloy, titanium, and volatile amber blocks using a curved deflector with multi-sphere, wide, plasma pierce, twin laser, slow, and barrier capsules.',
    controlsSummary: 'Pointer / A/D Move · Click / Space Launch & Laser · P Pause',
    image: '/src/assets/images/module_strata_breaker_1797676409981.jpg',
    accentHex: '#38BDF8',
  },
  {
    id: 'aether-relay',
    title: 'Aether Relay 3D',
    category: 'Puzzle',
    seats: 'Solo · Pair Room',
    avgSession: '4–10 min',
    tagline: 'Eight-stage 3D optical bench with splitters, color prisms, and portal rings.',
    description:
      'Rotate brass-framed mirrors and sapphire beam splitters on a dark-slate optical bench. Blend amber and cyan light into emerald spires, jump paired quantum portals, and beat par moves.',
    controlsSummary: 'Click Optic Rotate · Undo · Hint · Top / Iso View',
    image: '/src/assets/images/module_aether_relay_1797676410862.jpg',
    accentHex: '#34D399',
  },
  {
    id: 'drift-rink',
    title: 'Drift Rink 3D',
    category: 'Kinetic',
    seats: '1–2 Seat Local · Auto AI · Pair',
    avgSession: '2–5 min',
    tagline: 'Brushed-alloy 3D airflow table with magnetic puck physics, AI tiers, and live finishes.',
    description:
      'Bank precision shots across a frosted obsidian airflow rink fitted with glowing goal pockets, sculpted strikers, kinetic trails, Local 2-Seat play, three AI tiers, and live cabinet finishes.',
    controlsSummary: 'Pointer / WASD Move · Arrows (Seat 2) · R Reset · P Pause',
    image: '/src/assets/images/drift_rink_cover_1797796069474.jpg',
    accentHex: '#38BDF8',
    featured: true,
  },
  {
    id: 'dusk-archery',
    title: 'Dusk Archery 3D',
    category: 'Kinetic',
    seats: 'Solo · Pair Room',
    avgSession: '2–4 min',
    tagline: 'Sunset alpine cedar range with ballistic arrow drift, wind pennants, and brass bells.',
    description:
      'Draw a laminated recurve bow from a timber twilight pavilion overlooking pine-rimmed peaks. Compensate for gravity and live crosswind across static butts, sliding rail targets, and bonus brass bells.',
    controlsSummary: 'Pointer / WASD Aim · Hold Click / Space Draw & Loose · P Pause',
    image: '/src/assets/images/dusk_archery_cover_1797798567856.jpg',
    accentHex: '#F59E0B',
    featured: true,
  },
  {
    id: 'abyssal-trench',
    title: 'Abyssal Trench 3D',
    category: 'Action',
    seats: 'Solo · Pair Room',
    avgSession: '2–4 min',
    tagline: 'Deep-sea submarine navigator with sonar pings, bioluminescent reefs, and trench pressure.',
    description:
      'Pilot a twin-floodlit research submarine through dramatic basalt canyon trenches lined with glowing corals and amber hydrothermal vents. Fire sonar pings to reveal hidden salvage crates, manage crush-depth pressure, and unlock Abyss Midnight with patrolling angler drones.',
    controlsSummary: 'WASD / Arrows Steer · Space Sonar Ping · Shift Boost · P Pause',
    image: '/src/assets/images/abyssal_trench_cover_1797852270212.jpg',
    accentHex: '#22D3EE',
    featured: true,
  },
];

export const SHARED_ROOM_MODULE_IDS: ReadonlySet<ModuleId> = new Set<ModuleId>([
  'grand-chess',
  'four-line',
  'billiards-club',
  'bowling-alley',
  'golf-links',
  'drift-rink',
]);

export function getModuleById(id: string | null): ModuleMeta | undefined {
  return MODULES_CATALOG.find((m) => m.id === id);
}
