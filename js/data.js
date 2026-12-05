// Game content: teams/cars, environments ("maps") and circuits.

export const TEAMS = [
  { id: 'aurora',  name: 'Aurora Racing',      short: 'AUR', primary: '#0b1f6b', secondary: '#ff2d55', accent: '#ffd400', number: 1,
    drivers: ['M. Varela', 'K. Lindqvist'], stats: { power: 0.96, aero: 0.98, handling: 0.97, braking: 0.95 },
    desc: 'Reigning champions. Supreme aerodynamic efficiency and a dominant power unit.' },
  { id: 'scarlet', name: 'Scarlet Corsa',      short: 'SCA', primary: '#d10a10', secondary: '#ffe100', accent: '#111111', number: 16,
    drivers: ['L. Moretti', 'C. Sainz-Ortega'], stats: { power: 0.98, aero: 0.92, handling: 0.94, braking: 0.96 },
    desc: 'Historic outfit with the strongest engine in the paddock.' },
  { id: 'silverline', name: 'Silverline Motorsport', short: 'SIL', primary: '#b8c2cc', secondary: '#00d2be', accent: '#0a0a0a', number: 44,
    drivers: ['R. Hamberg', 'G. Russo'], stats: { power: 0.97, aero: 0.95, handling: 0.95, braking: 0.97 },
    desc: 'Precision-engineered silver arrows. Excellent braking stability.' },
  { id: 'papaya', name: 'Orbit Racing',        short: 'ORB', primary: '#ff8000', secondary: '#1a7cff', accent: '#101820', number: 4,
    drivers: ['N. Lando', 'O. Pierce'], stats: { power: 0.95, aero: 0.97, handling: 0.98, braking: 0.94 },
    desc: 'Agile and nimble through the corners. Best low-speed handling.' },
  { id: 'emerald', name: 'Emerald Dynamics',   short: 'EME', primary: '#006f62', secondary: '#cedc00', accent: '#ffffff', number: 14,
    drivers: ['F. Alvaro', 'L. Strand'], stats: { power: 0.94, aero: 0.94, handling: 0.93, braking: 0.95 },
    desc: 'Ambitious midfield team with a well-balanced chassis.' },
  { id: 'azure', name: 'Azure Alpine',         short: 'AZA', primary: '#0090ff', secondary: '#ff87bc', accent: '#ffffff', number: 10,
    drivers: ['P. Gasquet', 'E. Okon'], stats: { power: 0.93, aero: 0.93, handling: 0.94, braking: 0.93 },
    desc: 'French flair. Strong straight-line speed with low drag.' },
  { id: 'phantom', name: 'Phantom GP',          short: 'PHA', primary: '#121212', secondary: '#e6e6e6', accent: '#e10600', number: 20,
    drivers: ['K. Magnus', 'N. Hulk'], stats: { power: 0.93, aero: 0.91, handling: 0.92, braking: 0.94 },
    desc: 'Stealthy black machines. Rugged and consistent.' },
  { id: 'violet', name: 'Volt Racing Bulls',    short: 'VRB', primary: '#2b4562', secondary: '#ffffff', accent: '#ff1e3c', number: 22,
    drivers: ['Y. Tsunoda', 'D. Ricard'], stats: { power: 0.95, aero: 0.92, handling: 0.93, braking: 0.92 },
    desc: 'Sister squad with a punchy power unit and aggressive setup.' },
  { id: 'saber', name: 'Saber Kinetics',        short: 'SAB', primary: '#52e252', secondary: '#111111', accent: '#ffffff', number: 77,
    drivers: ['V. Bottas', 'Z. Guanyu'], stats: { power: 0.92, aero: 0.92, handling: 0.92, braking: 0.92 },
    desc: 'Neon-green underdogs, light and lively.' },
  { id: 'atlas', name: 'Atlas Williams-Grant',  short: 'ATL', primary: '#00a0de', secondary: '#041e42', accent: '#ffffff', number: 23,
    drivers: ['A. Albon', 'L. Sargent'], stats: { power: 0.94, aero: 0.90, handling: 0.91, braking: 0.93 },
    desc: 'Low-downforce specialists. Rapid on the straights.' },
];

// Environments = "maps": the world each circuit lives in.
export const ENVIRONMENTS = {
  temperate: {
    name: 'Parkland', ground: '#4c7a2c', ground2: '#3d6a22', runoff: '#6b6b6b', gravel: '#c9b38a',
    sky: { turbidity: 6, rayleigh: 1.4, mie: 0.004, mieG: 0.8 }, fog: '#bfd3e6',
    trees: 'deciduous', treeDensity: 1.0, buildings: 'grandstands', hills: 30, barrier: 'tyres',
  },
  coastal: {
    name: 'Riviera Coast', ground: '#5d7d3a', ground2: '#7a8a50', runoff: '#777777', gravel: '#d8c49a',
    sky: { turbidity: 3, rayleigh: 1.2, mie: 0.003, mieG: 0.85 }, fog: '#cde3f5',
    trees: 'palm', treeDensity: 0.6, buildings: 'harbor', sea: '#1a6fa3', hills: 60, barrier: 'armco',
  },
  sakura: {
    name: 'Sakura Valley', ground: '#5a8a3a', ground2: '#46772c', runoff: '#6f6f6f', gravel: '#cdbb92',
    sky: { turbidity: 5, rayleigh: 1.8, mie: 0.005, mieG: 0.8 }, fog: '#e6d6e8',
    trees: 'sakura', treeDensity: 1.2, buildings: 'pagoda', hills: 90, barrier: 'tyres',
  },
  desert: {
    name: 'Desert Oasis', ground: '#c9a46a', ground2: '#b38c55', runoff: '#8a7458', gravel: '#e0c48f',
    sky: { turbidity: 10, rayleigh: 2.5, mie: 0.008, mieG: 0.9 }, fog: '#e8c9a0',
    trees: 'palm', treeDensity: 0.35, buildings: 'desert', hills: 70, barrier: 'concrete', dunes: true,
  },
  neon: {
    name: 'Neon Metropolis', ground: '#2a2f36', ground2: '#22262c', runoff: '#3a3d42', gravel: '#4a4a4a',
    sky: { turbidity: 2, rayleigh: 0.5, mie: 0.003, mieG: 0.7 }, fog: '#1a1c2e',
    trees: 'none', treeDensity: 0, buildings: 'skyscrapers', hills: 0, barrier: 'concrete', city: true,
  },
  alpine: {
    name: 'Alpine Forest', ground: '#3f6b2a', ground2: '#335a22', runoff: '#666666', gravel: '#bfae8a',
    sky: { turbidity: 2.5, rayleigh: 1.0, mie: 0.003, mieG: 0.8 }, fog: '#c5d6e0',
    trees: 'pine', treeDensity: 1.6, buildings: 'chalet', hills: 220, barrier: 'tyres', mountains: true,
  },
};

// Circuits. Points are [x, z] control points of a closed Catmull-Rom spline (metres).
// elevation: periodic list of heights sampled evenly around the lap.
export const TRACKS = [
  {
    id: 'velocity', name: 'Velocity Park', country: 'Northlands', env: 'temperate', time: 'day',
    desc: 'A blisteringly fast parkland circuit of long straights and sweeping bends. Low downforce heaven.',
    width: 14, walls: 30, scale: 0.85, startOffset: 260, laps: 5,
    points: [[0,-700],[0,0],[0,500],[30,620],[120,660],[300,640],[420,560],[470,420],[520,250],[640,180],[760,220],[820,360],[860,560],[920,700],[1050,740],[1180,680],[1220,520],[1200,200],[1180,-200],[1150,-500],[1080,-680],[940,-760],[760,-740],[600,-660],[500,-560],[380,-520],[260,-600],[160,-760],[60,-820]],
    elevation: [0, 0, 0, 2, 5, 6, 4, 2, 0, -2, -3, -2, 0, 2, 3, 2, 0, 0],
  },
  {
    id: 'azure', name: 'Monte Azure', country: 'Riviera', env: 'coastal', time: 'day',
    desc: 'Tight, twisting harbour streets lined with barriers. Precision is everything — there is no room for error.',
    width: 12, walls: 11, scale: 1.0, startOffset: 200, laps: 5, street: true,
    points: [[0,-300],[0,100],[10,180],[60,220],[160,230],[220,280],[240,380],[300,430],[400,420],[440,360],[430,260],[480,200],[580,190],[640,120],[640,0],[600,-80],[520,-100],[460,-160],[460,-260],[400,-330],[300,-340],[200,-300],[120,-360],[60,-400],[10,-380]],
    elevation: [0, 0, 2, 6, 12, 18, 22, 24, 22, 16, 10, 6, 3, 1, 0, 0, 0, 0],
  },
  {
    id: 'sakura', name: 'Sakura Hills', country: 'Hinomoto', env: 'sakura', time: 'day',
    desc: 'Flowing, technical esses snake through cherry blossom hills with dramatic elevation change.',
    width: 13, walls: 26, scale: 1.0, startOffset: 260, laps: 5,
    points: [[0,-400],[0,200],[30,320],[120,380],[220,360],[280,280],[360,240],[440,280],[480,380],[560,440],[680,420],[760,330],[760,200],[680,120],[580,80],[540,-20],[600,-120],[700,-160],[780,-260],[760,-400],[660,-480],[500,-500],[360,-460],[260,-520],[140,-560],[40,-520]],
    elevation: [0, 0, 4, 10, 16, 20, 18, 12, 8, 6, 9, 14, 18, 14, 8, 3, 0, -2, -3, -1],
  },
  {
    id: 'dune', name: 'Dune Valley', country: 'Al Rimal', env: 'desert', time: 'sunset',
    desc: 'A modern desert venue with heavy braking zones and long DRS straights. Spectacular at dusk.',
    width: 15, walls: 28, scale: 1.0, startOffset: 300, laps: 5,
    points: [[0,-500],[0,300],[40,420],[160,460],[300,420],[360,300],[340,140],[400,40],[540,20],[640,100],[700,260],[820,320],[940,260],[980,100],[940,-120],[820,-220],[680,-200],[560,-280],[520,-420],[420,-540],[260,-600],[100,-600]],
    elevation: [0, 0, 0, 1, 3, 5, 6, 5, 3, 1, 0, -1, -1, 0],
  },
  {
    id: 'neon', name: 'Neon Bay', country: 'Marina City', env: 'neon', time: 'night',
    desc: 'A floodlit night race through a glittering skyline. Ninety-degree corners and unforgiving walls.',
    width: 13, walls: 12, scale: 1.0, startOffset: 240, laps: 5, street: true,
    points: [[0,-350],[0,250],[20,320],[90,340],[250,340],[320,300],[330,200],[380,150],[520,150],[580,200],[600,320],[660,380],[780,380],[840,320],[840,-100],[800,-160],[700,-170],[640,-230],[640,-330],[580,-400],[420,-400],[360,-340],[300,-280],[200,-280],[120,-360],[60,-420],[15,-410]],
    elevation: [0, 0, 0, 0, 1, 2, 2, 1, 0, 0, 0, 0],
  },
  {
    id: 'alpine', name: 'Alpine Ring', country: 'Helvetia', env: 'alpine', time: 'day',
    desc: 'An old-school roller coaster through pine forests beneath snow-capped peaks. Brave drivers only.',
    width: 13, walls: 24, scale: 1.0, startOffset: 260, laps: 5,
    points: [[0,-450],[0,150],[-20,280],[-100,360],[-220,380],[-320,320],[-360,200],[-440,120],[-560,120],[-640,200],[-700,340],[-820,380],[-920,300],[-940,140],[-860,0],[-740,-60],[-700,-180],[-760,-300],[-740,-440],[-640,-520],[-480,-520],[-380,-440],[-280,-460],[-180,-560],[-60,-560]],
    elevation: [0, 0, 3, 8, 15, 24, 30, 32, 28, 20, 12, 8, 10, 16, 20, 14, 6, 0, -4, -6, -4, -1],
  },
];

export const TIMES_OF_DAY = { day: 'Midday', sunset: 'Sunset', night: 'Night' };
export const WEATHERS = { clear: 'Clear', cloudy: 'Overcast', rain: 'Rain' };

export const DIFFICULTY = {
  easy:   { label: 'Rookie',  pace: 0.86, aggression: 0.3 },
  medium: { label: 'Pro',     pace: 0.93, aggression: 0.6 },
  hard:   { label: 'Legend',  pace: 0.985, aggression: 0.9 },
};

export const TIPS = [
  'Brake in a straight line before turning in — trail-braking is for experts.',
  'Use ERS boost on the straights to defend or attack. It recharges under braking.',
  'DRS opens the rear wing flap in DRS zones for a big straight-line speed boost.',
  'Kerbs offer a little less grip than tarmac — and grass far less.',
  'Turn off assists in Settings → Gameplay for a faster but trickier car.',
  'Every key can be rebound in Settings → Controls. Gamepads are supported too.',
  'In the rain, grip drops considerably. Be gentle on the throttle.',
  'The braking racing line turns red where you need to slow down.',
  'Press the camera key to cycle between chase, T-cam, cockpit and nose views.',
];
