// The live 3D tree.
import * as THREE from "./libraries.js";
import { OrbitControls, PackedSplats, SparkRenderer } from "./libraries.js";
import { SplatFileType, SplatMesh } from "./libraries.js";
import { TwoLooks, colored } from "./looks.js";
import { EDGE, room, showLive, showPicture } from "./page.js";
import { addProps } from "./scene.js";

const NO_3D = "This browser cannot show the moving tree, so this is a picture of it.";
const PAUSED = "The moving tree is paused, so this is a picture of it.";
const LOOKS = ["white", "multicolor"]; // The color files, in the order of room.look.
const FRONT = -0.62; // The side with the bow, as an angle.
const RISE = 0.09; // How far above the middle of the tree the visitor starts, as an angle.
const REST = 9000; // How long the tree stands still after a touch, in milliseconds.
// For each key: the turn across, the turn up and the change in distance.
const KEYS = {
  ArrowLeft: [-0.12, 0, 1],
  ArrowRight: [0.12, 0, 1],
  ArrowUp: [0, 0.08, 1],
  ArrowDown: [0, -0.08, 1],
  "+": [0, 0, 0.9],
  "=": [0, 0, 0.9], // The plus key without shift.
  "-": [0, 0, 1.1],
};
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const $ = (id) => document.getElementById(id);

// Loading

/** Tries a download up to four times. A phone loses its connection now and then. */
async function retry(download) {
  for (let seconds = 1; ; seconds *= 2) {
    try {
      return await download();
    } catch (error) {
      if (seconds > 4) throw error;
      await new Promise((done) => setTimeout(done, seconds * 1000));
    }
  }
}

async function get(path, options) {
  const answer = await fetch(path, options);
  if (!answer.ok) throw new Error(`${path}: ${answer.status}`);
  return answer;
}

/** Loads one scene file. A new try goes on where the last one stopped. */
function load(name, size, progress) {
  const bytes = new Uint8Array(size);
  let at = 0;
  return retry(async () => {
    const options = at ? { headers: { Range: `bytes=${at}-` } } : {};
    const answer = await get(`scene/${name}.bin`, options);
    if (answer.status !== 206) at = 0; // The server sends the whole file again.
    const stream = answer.body.getReader();
    for (let next = await stream.read(); !next.done; next = await stream.read()) {
      bytes.set(next.value, at);
      at += next.value.length;
      progress(name, at);
    }
    if (at !== size) throw new Error(`${name}: cut short`);
    return bytes;
  });
}

/** Loads the scene's files. The shape is shared by both looks, so it is loaded once. */
function makeLoader({ sizes: [shapeSize, ...colorSizes], models: index }, first) {
  const loaded = {};
  const progress = (name, bytes) => {
    loaded[name] = bytes;
    const sum = Object.values(loaded).reduce((a, b) => a + b);
    $("progress").value = sum / (shapeSize + colorSizes[first]);
  };
  const shape = load("shape", shapeSize, progress);
  const models = {};
  /** Adds one look's colors to every model. Shape and colors together are a whole SOG file. */
  const addLook = async (look) => {
    const colors = load(LOOKS[look], colorSizes[look], progress);
    const files = await Promise.all([shape, colors]);
    // One model after another: a phone has little memory to spare.
    for (const [name, spans] of Object.entries(index)) {
      const parts = [spans[0], spans[look + 1]].map((span, i) => files[i].subarray(...span));
      const fileBytes = new Uint8Array(parts[0].length + parts[1].length);
      fileBytes.set(parts[0]);
      fileBytes.set(parts[1], parts[0].length);
      const splats = new PackedSplats({ fileBytes, fileType: SplatFileType.PCSOGSZIP });
      models[name] ??= new TwoLooks();
      models[name].looks[look] = await splats.initialized;
    }
  };
  return { models, addLook };
}

// The visitor's view

/** The surface to draw on, or nothing where the browser has no 3D. */
function makeRenderer() {
  try {
    const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true });
    renderer.setClearColor(0, 0);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    const canvas = renderer.domElement;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "The Christmas tree in 3D. Drag or use the arrow keys "
      + "to turn it. Pinch, scroll or press plus and minus to move closer or away.");
    // A phone may take the 3D away, for example to save memory. It often gives it back.
    canvas.addEventListener("webglcontextlost", () => showPicture(PAUSED));
    $("stage").append(canvas);
    return renderer;
  } catch {
    return null;
  }
}

/** Dragging, zooming, the keyboard, and a slow turn while nobody touches the tree. */
function makeControls(camera, canvas, radius) {
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = radius * 0.95; // Nearer than this the tree turns soft.
  controls.maxDistance = radius * 5;
  controls.maxPolarAngle = Math.PI * 0.53; // Stay above the snow.
  controls.autoRotateSpeed = 0.9;
  const turn = () => { controls.autoRotate = !calm.matches; };
  turn();
  let rest;
  const pause = () => {
    clearTimeout(rest);
    controls.autoRotate = false;
  };
  const resume = () => {
    clearTimeout(rest);
    rest = setTimeout(turn, REST);
  };
  controls.addEventListener("start", pause);
  controls.addEventListener("end", resume);
  addEventListener("keydown", (event) => {
    // With another key held, these belong to the browser: Ctrl and + zooms the page.
    if (!(event.key in KEYS) || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    pause();
    const [across, up, away] = KEYS[event.key];
    const at = new THREE.Spherical().setFromVector3(camera.position);
    const down = Math.max(at.phi - up, 0.01); // Not over the top of the tree.
    camera.position.setFromSphericalCoords(at.radius * away, down, at.theta + across);
    controls.update(); // Keeps to the same limits as a drag.
    resume();
  });
  return controls;
}

/** Keeps the tree in its room on the screen. Returns what to do before each picture. */
function fitTree(renderer, camera, controls, { radius, ground_y: ground, base_radius: base }) {
  const track = base * 1.42; // The track with the train on it.
  let home = 0; // The distance at which the tree fills its room.
  let drop = 0; // How far the middle of the room is below the middle of the screen.

  /** Where a point of the scene lands, in pixels from the middle of the screen. */
  const land = (x, y, z) => {
    const spot = new THREE.Vector3(x, y, z).project(camera);
    return { x: (spot.x * innerWidth) / 2, y: (spot.y * innerHeight) / 2 };
  };
  const findHome = () => {
    // Halve the range each time: farther when the tree is too big for its room, else nearer.
    let near = controls.minDistance, far = controls.maxDistance;
    for (let i = 0; i < 24; i++) {
      home = (near + far) / 2;
      camera.position.setFromSphericalCoords(home, Math.PI / 2 - RISE, FRONT);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      const top = land(0, radius * 0.97, 0).y;
      const bottom = land(Math.sin(FRONT) * track, ground, Math.cos(FRONT) * track).y;
      const side = land(Math.cos(FRONT) * track, ground, -Math.sin(FRONT) * track).x;
      if (top - bottom > room.foot - room.tip || side > room.reach * EDGE) near = home;
      else far = home;
      drop = (room.tip + room.foot) / 2 - (innerHeight - top - bottom) / 2;
    }
  };
  const aim = () => {
    // Close up, the tree moves back to the middle of the screen.
    const away = THREE.MathUtils.smoothstep(controls.getDistance(), controls.minDistance, home);
    const across = (innerWidth / 2 - room.middle) * away;
    camera.setViewOffset(innerWidth, innerHeight, across, -drop * away, innerWidth, innerHeight);
  };
  const fit = () => {
    const before = camera.position.clone();
    const zoom = home && controls.getDistance() / home;
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    camera.clearViewOffset();
    findHome();
    // The visitor keeps their side of the tree and their zoom.
    if (zoom) camera.position.copy(before.setLength(home * zoom));
    controls.update();
    aim();
  };
  addEventListener("room", fit);
  fit();
  return aim;
}

// The scene

/** Fills the scene with the tree and its props. Returns all meshes, and how to move the props. */
function build(scene, models, { up, center, radius, ground_y: groundY, base_radius: baseRadius }) {
  const meshes = [];
  const makeMesh = (name) => {
    const mesh = new SplatMesh({ splats: models[name] });
    meshes.push(mesh);
    return mesh;
  };
  const tree = makeMesh("tree");
  // The tree was filmed at a slant: turn it upright, with its middle at zero.
  const filmed = new THREE.Vector3(...up).normalize();
  tree.quaternion.setFromUnitVectors(filmed, new THREE.Vector3(0, 1, 0));
  tree.position.set(...center).applyQuaternion(tree.quaternion).negate();
  scene.add(tree);
  return { meshes, moveProps: addProps(scene, makeMesh, { radius, groundY, baseRadius }) };
}

/** Moves the color of the lights a little towards the chosen look. */
function blendLights(meshes, step) {
  const left = room.look - colored.value;
  if (!left) return;
  if (calm.matches || Math.abs(left) < 0.004) colored.value = room.look;
  else colored.value += left * (1 - Math.exp(-step / 260));
  for (const mesh of meshes) mesh.updateVersion();
}

/** Draws picture after picture. Goes live once the first ones are done. */
function animate(renderer, scene, camera, { controls, aim, meshes, moveProps, onLive }) {
  let last = 0, seconds = 0, drawn = 0, usual = 0;
  renderer.setAnimationLoop((now) => {
    const step = Math.min(now - last, 100);
    last = now;
    if (renderer.getContext().isContextLost()) {
      drawn = 0; // Once the 3D is back, the page goes live again.
      return;
    }
    seconds += step / 1000;
    blendLights(meshes, step);
    moveProps(calm.matches ? 0 : seconds, colored.value);
    controls.update(step / 1000);
    aim();
    renderer.render(scene, camera);
    // The first few pictures are not sorted yet, so the still stays in front of them.
    if (++drawn === 12) onLive();
    // A slow phone draws fewer pixels.
    usual = usual * 0.95 + step * 0.05;
    const sharp = renderer.getPixelRatio();
    const slow = drawn % 90 === 0 && usual > 42;
    if (slow && sharp > 1) renderer.setPixelRatio(Math.max(1, sharp * 0.8));
  });
}

/** The button that changes the lights. It shows only while there is a live tree in both looks. */
function makeButton() {
  const button = $("lights");
  const label = () => { button.textContent = room.look ? "White lights" : "Colored lights"; };
  button.onclick = () => {
    room.look = 1 - room.look;
    label();
  };
  addEventListener("look", label);
  label();
  let bothLooks = false;
  const update = () => { button.hidden = !bothLooks || !document.body.classList.contains("live"); };
  const allow = () => {
    bothLooks = true;
    update();
  };
  return { update, allow };
}

/** Adds the part of Spark that sorts and draws the Gaussians. */
function addSpark(renderer, scene) {
  // Cutting the Gaussians off earlier than the usual 2.8 cannot be seen, and draws much faster.
  const make = () => new SparkRenderer({ renderer, maxStdDev: 2.4 });
  let spark = make();
  scene.add(spark);
  // Spark never sorts again after the 3D was lost, so a new one takes over.
  renderer.domElement.addEventListener("webglcontextrestored", () => {
    scene.remove(spark);
    spark.dispose();
    spark = make();
    scene.add(spark);
  });
}

export async function start() {
  const renderer = makeRenderer();
  if (!renderer) return showPicture(NO_3D);
  const about = await retry(async () => (await get("scene/scene.json")).json());
  const { framing } = about;
  const scene = new THREE.Scene();
  addSpark(renderer, scene);
  const camera = new THREE.PerspectiveCamera(45, 1, framing.radius / 100, framing.radius * 100);
  const controls = makeControls(camera, renderer.domElement, framing.radius);
  const aim = fitTree(renderer, camera, controls, framing);

  // The look on show comes first. The other one follows while the tree already turns.
  const first = room.look;
  colored.value = first;
  const { models, addLook } = makeLoader(about, first);
  await addLook(first);
  const { meshes, moveProps } = build(scene, models, framing);
  const button = makeButton();
  const onLive = () => {
    showLive();
    button.update();
  };
  animate(renderer, scene, camera, { controls, aim, meshes, moveProps, onLive });
  try {
    await addLook(1 - first);
    for (const mesh of meshes) mesh.updateGenerator();
    button.allow();
  } catch {
    // One look alone is still a tree.
  }
}
