// What stands around the tree: snow, a track with a train, presents, steam and falling snow.
import * as THREE from "./libraries.js";
import { dyno, SplatMesh } from "./libraries.js";

const LOOP = 8; // All motion repeats after this many seconds.
const TAU = Math.PI * 2;
const FLAKES = 560;
const PUFFS = 120;

// A unit is about the engine's height.
const TRACK_RADIUS = 4.1;
const BASE_RADIUS = 3.025;
const RAIL_TOP = 0.085;
const WHEEL_OUT = 0.175;
const WHEELS = { big: { turns: 22, file: "big-wheel" }, small: { turns: 33, file: "small-wheel" } };
const CARS = [
  { name: "engine", length: 1.2, wheel: WHEELS.big, axles: [-0.24, 0.16] },
  { name: "tender", length: 0.68, wheel: WHEELS.small, axles: [-0.2, 0.2] },
  { name: "wagon", length: 0.88, wheel: WHEELS.small, axles: [-0.27, 0.27] },
  { name: "coach", length: 1.02, wheel: WHEELS.small, axles: [-0.32, 0.32] },
];
const GAP = 0.13;
const PIN = 0.08; // How far the rod's pins sit from the middle of the engine's wheels.
const START = 1.05; // Where on the track the loop begins: in front of the tree.
const CHIMNEY = new THREE.Vector3(0.455, 1.0, 0);
// The car above keeps light off its wheels.
const UNDER_CAR = new THREE.Color(0.62, 0.6, 0.6);

/** Puts the props around the tree. Returns a function that moves them to a time, in seconds. */
export function addProps(scene, makeMesh, { radius, groundY, baseRadius }) {
  const root = new THREE.Group();
  root.position.y = groundY;
  scene.add(root);

  const built = new THREE.Group();
  built.scale.setScalar(baseRadius / BASE_RADIUS); // One scale for all fits them to any tree.
  root.add(built);
  /** One more copy of a prop, turned from z up to y up. */
  const prop = (name, shade) => {
    const holder = new THREE.Group(), mesh = makeMesh(name);
    holder.rotation.x = -Math.PI / 2;
    if (shade) mesh.recolor.copy(shade);
    return holder.add(mesh);
  };
  built.add(prop("snow"), prop("ground"));
  const train = makeTrain(prop);
  built.add(train.group);
  const steam = makeSteam();
  built.add(steam.mesh);
  const snowfall = makeSnowfall({ radius, baseRadius });
  root.add(snowfall.mesh);

  return (seconds, colored) => {
    const phase = (seconds % LOOP) / LOOP;
    train.move(phase);
    steam.move(phase, colored);
    snowfall.move(phase, colored);
  };
}

/** The same numbers on every load. */
function seeded(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const mix = THREE.MathUtils.lerp;

/** Put something on the track, `turn` along it, facing along x. */
function onTrack(object, turn) {
  object.position.set(Math.cos(turn) * TRACK_RADIUS, RAIL_TOP, Math.sin(turn) * TRACK_RADIUS);
  object.rotation.set(0, -(turn + Math.PI / 2), 0);
}

function makeTrain(prop) {
  const group = new THREE.Group();
  const wheels = [], rods = [];
  let behind = 0;
  const cars = CARS.map(({ name, length, wheel, axles }, i) => {
    const car = new THREE.Group();
    if (i > 0) behind += (CARS[i - 1].length + length) / 2 + GAP;
    car.add(prop(name));
    const size = TRACK_RADIUS / wheel.turns;
    for (const x of axles) for (const side of [-1, 1]) {
      const spot = new THREE.Group();
      spot.position.set(x, size, side * WHEEL_OUT);
      spot.add(prop(wheel.file, UNDER_CAR));
      car.add(spot);
      wheels.push({ spot, side, turns: wheel.turns });
    }
    if (i === 0) for (const side of [-1, 1]) {
      const spot = new THREE.Group();
      spot.add(prop("rod"));
      if (side > 0) spot.rotation.y = Math.PI;
      car.add(spot);
      rods.push({ spot, side, size, x: (axles[0] + axles[1]) / 2 });
    }
    group.add(car);
    return { car, lag: behind / TRACK_RADIUS };
  });
  return {
    group,
    move(phase) {
      const head = START + phase * TAU;
      for (const { car, lag } of cars) onTrack(car, head - lag);
      for (const { spot, side, turns } of wheels) {
        // Wheels are built facing away from the tree. Opposite ones sit a quarter turn apart.
        const roll = phase * turns * TAU;
        spot.rotation.set(0, side > 0 ? Math.PI : 0, side > 0 ? roll + Math.PI / 2 : -roll);
      }
      const roll = phase * WHEELS.big.turns * TAU;
      for (const { spot, side, size, x } of rods) {
        const at = -roll - (side > 0 ? Math.PI / 2 : 0);
        const out = side * (WHEEL_OUT + 0.047);
        spot.position.set(x + Math.cos(at) * PIN, size + Math.sin(at) * PIN, out);
      }
    },
  };
}

// Steam and falling snow

/** Soft dots in one mesh. `place(dot, i, phase)` sets a dot's center, size, solid and shade. */
function makeDots(count, light, place) {
  const dot = { center: new THREE.Vector3(), size: new THREE.Vector3(), solid: 0, shade: 1 };
  const still = new THREE.Quaternion(), color = new THREE.Color();
  const each = (phase, colored, put) => {
    for (let i = 0; i < count; i++) {
      place(dot, i, phase);
      color.copy(light.white).lerp(light.multicolor, colored).multiplyScalar(dot.shade);
      put(i, dot.center, dot.size, still, dot.solid, color);
    }
  };
  const mesh = new SplatMesh({
    constructSplats: (splats) => each(0, 0, (_, ...dots) => splats.pushSplat(...dots)),
  });
  return {
    mesh,
    move(phase, colored) {
      if (!mesh.isInitialized) return;
      each(phase, colored, (...dots) => mesh.packedSplats.setSplat(...dots));
      mesh.packedSplats.needsUpdate = true;
      mesh.needsUpdate = true;
    },
  };
}

/** Wisps that leave the chimney one after another, spread as they rise and thin out. */
function makeSteam() {
  const random = seeded(3), spot = new THREE.Object3D();
  const wisp = () => [random() - 0.5, random() - 0.5, random(), random()];
  const wisps = Array.from({ length: PUFFS }, wisp);
  const light = { white: new THREE.Color("#cfc6ba"), multicolor: new THREE.Color("#bdb4c0") };
  return makeDots(PUFFS, light, (dot, i, phase) => {
    const [aside, along, wide, strong] = wisps[i], born = i / PUFFS;
    const life = Math.min(((phase - born + 1) % 1) / mix(0.12, 0.24, wide), 1);
    onTrack(spot, START + born * TAU);
    spot.updateMatrix();
    dot.center.copy(CHIMNEY).applyMatrix4(spot.matrix);
    dot.center.x += 0.42 * aside * life;
    dot.center.y += mix(0.6, 0.95, strong) * (1 - (1 - life) ** 2);
    dot.center.z += 0.42 * along * life;
    const size = mix(0.022, mix(0.07, 0.15, wide), life ** 0.7);
    dot.size.set(size, size * mix(0.7, 1.3, strong), size);
    dot.solid = 0.26 * mix(0.5, 1, strong) * (1 - life) * Math.min(life * 12, 1);
  });
}

/** Shrink away what comes near the camera, where a flake would be a great pale disc. */
function hideNear(mesh, gone, whole) {
  const { Gsplat, combineGsplat, splitGsplat, dynoBlock, dynoConst } = dyno;
  const { length, mul, smoothstep, sub } = dyno;
  mesh.enableViewToObject = true;
  mesh.objectModifier = dynoBlock({ gsplat: Gsplat }, { gsplat: Gsplat }, ({ gsplat }) => {
    const { center, scales, opacity } = splitGsplat(gsplat).outputs;
    const far = length(sub(center, mesh.context.viewToObject.translate));
    const left = smoothstep(dynoConst("float", gone), dynoConst("float", whole), far);
    const faded = { gsplat, scales: mul(scales, left), opacity: mul(opacity, left) };
    return { gsplat: combineGsplat(faded) };
  });
}

/** Flakes that sway as they fall; each falls once per loop. */
function makeSnowfall({ radius, baseRadius }) {
  const random = seeded(7), sway = radius * 0.05;
  const flakes = Array.from({ length: FLAKES }, () => {
    const far = Math.sqrt(mix((baseRadius * 0.75) ** 2, (radius * 1.45) ** 2, random()));
    const turn = random() * TAU;
    return {
      x: Math.cos(turn) * far,
      z: Math.sin(turn) * far,
      start: random(),
      swing: random() * TAU,
      size: radius * mix(0.0016, 0.0046, random() ** 3),
      high: radius * mix(1.9, 3, random()),
      sways: 1 + Math.floor(random() * 2),
      shade: mix(0.8, 1, random()),
      long: mix(0.7, 1.6, random()),
    };
  });
  const light = { white: new THREE.Color("#fff3df"), multicolor: new THREE.Color("#fdf1ea") };
  const dots = makeDots(FLAKES, light, (dot, i, phase) => {
    const flake = flakes[i], fall = (phase + flake.start) % 1;
    const swing = TAU * phase * flake.sways + flake.swing;
    dot.center.x = flake.x + Math.sin(swing) * sway;
    dot.center.y = flake.high * (1 - fall);
    dot.center.z = flake.z + Math.cos(swing) * sway;
    dot.size.set(flake.size, flake.size * flake.long, flake.size);
    dot.shade = flake.shade;
    dot.solid = 0.85 * Math.min(fall / 0.06, (1 - fall) / 0.04, 1);
  });
  hideNear(dots.mesh, radius * 0.45, radius * 1.3);
  return dots;
}
