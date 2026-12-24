// The page: the words from the link. The 3D tree and its libraries load after.
import { PLAIN, read } from "./code.js";
import { EMOJI } from "./emoji.js";

export const EDGE = 0.92; // The share of its room that the track may fill.
const NOT_LOADED = "The moving tree did not load, so this is a picture of it. Reload to try again.";

// Letters in a row, tallest size (a share of the screen), and row height (a share of the size).
const KINDS = {
  small: { letters: 24, tallest: 0.062, lineHeight: 1.12 },
  big: { letters: 14, tallest: 0.15, lineHeight: 1.04 },
  third: { letters: 30, tallest: 0.036, lineHeight: 1.25 },
};
// Tree tip, front and width of the track in the still pictures, as shares of their height.
const STILL = { top: 0.1444, bottom: 0.8985, wide: 0.5899 };

/** Where the tree stands, in pixels, and which lights are on: 0 white, 1 colored. */
export const room = { tip: 0, foot: 0, middle: 0, reach: 0, look: 1 };

const $ = (id) => document.getElementById(id);
let texts = []; // Each has its kind, its rows on the page, and later its size.
let place = "top";

// Reading the link

/** How many letters wide a text is. An emoji takes the room of two. */
const length = (text) => [...text.replace(EMOJI, "MM")].length;

/** Fills rows with words, each row at most `longest` letters where words allow. */
function wrap(text, longest) {
  const rows = [];
  for (const word of text.split(/ +/)) {
    const longer = `${rows.at(-1)} ${word}`;
    if (rows.length && length(longer) <= longest) rows[rows.length - 1] = longer;
    else rows.push(word);
  }
  return rows;
}

/** Up to three rows of about the same length. */
function balance(text, letters) {
  const words = text.split(/ +/).length;
  const count = Math.min(Math.ceil(length(text) / letters), 3, words);
  let longest = Math.ceil(length(text) / count);
  while (wrap(text, longest).length > count) longest++;
  return wrap(text, longest);
}

/** A row on the page, as text only. Each emoji gets its own size, to match the letters. */
function makeRow(kind, text) {
  const row = document.createElement("span");
  row.className = `line ${kind}`;
  let at = 0;
  for (const { 0: sign, index } of text.matchAll(EMOJI)) {
    const emoji = document.createElement("span");
    emoji.className = "emoji";
    emoji.textContent = sign;
    row.append(text.slice(at, index), emoji);
    at = index + sign.length;
  }
  row.append(text.slice(at));
  return row;
}

let reading = 0;
async function showWords() {
  const turn = ++reading;
  const card = (await read(location.hash.slice(1))) ?? PLAIN;
  if (turn !== reading) return; // A newer link came in the meantime.
  const lines = [
    { kind: card.big === "greeting" ? "big" : "small", text: card.greeting },
    { kind: card.big === "name" ? "big" : "small", text: card.name },
    { kind: "third", text: card.third },
  ];
  texts = lines.filter(({ text }) => text).map(({ kind, text }) => (
    { kind, rows: balance(text, KINDS[kind].letters).map((row) => makeRow(kind, row)) }
  ));
  place = card.place;
  room.look = card.lights === "white" ? 0 : 1;
  document.documentElement.lang = card.lang || "en";
  $("message").replaceChildren(...texts.flatMap(({ rows }) => rows).flatMap((row) => [row, " "]));
  if (!document.body.classList.contains("live")) showStill();
  layOut();
  dispatchEvent(new Event("look"));
}

// Laying out the words and the tree

/** What this screen has room for. */
function readScreen() {
  const wide = innerWidth, tall = innerHeight, low = tall < 520;
  // A narrow screen has no room beside the tree, and a phone on its side has room only there.
  const beside = wide > tall * 1.15 && (low || place === "left" || place === "right");
  const under = place === "bottom" && !beside;
  const foot = tall - (low ? 72 : 92); // The button goes below this.
  return { wide, tall, beside, under, foot };
}

/** How wide a row is, for each pixel of letter size. */
function measure(row) {
  row.style.fontSize = "100px";
  const letters = document.createRange();
  letters.selectNodeContents(row);
  return letters.getBoundingClientRect().width / 100;
}

/** Gives each text one size for all its rows. Returns the height of all of them. */
function sizeLines({ wide, tall, beside }) {
  const lineWidth = beside ? wide * 0.4 : Math.min(wide * 0.88, tall * 0.8);
  for (const text of texts) {
    const tallest = tall * KINDS[text.kind].tallest * (beside ? 1.3 : 1);
    text.size = Math.min(tallest, ...text.rows.map((row) => lineWidth / measure(row)));
  }
  // No line is larger than the big one, however long that is.
  const biggest = texts.find(({ kind }) => kind === "big").size;
  let height = 0;
  for (const text of texts) {
    text.size = Math.min(text.size, biggest);
    text.gap = height ? tall * 0.008 : 0;
    height += text.gap + text.rows.length * text.size * KINDS[text.kind].lineHeight;
  }
  // Long wishes shrink as a whole, to leave the tree its room.
  const shrink = Math.min(1, (tall * (beside ? 0.56 : 0.34)) / height);
  for (const text of texts) {
    text.size *= shrink;
    text.gap *= shrink;
  }
  return height * shrink;
}

/** Stacks the rows in their place. Returns where they start and end. */
function placeLines({ tall, beside, under, foot }, height) {
  let top = tall * 0.075;
  if (beside) top = tall * 0.4 - height / 2;
  if (under) top = foot + 4 - height - texts.at(-1).size * 0.22; // Tails such as "g" hang lower.
  const start = top;
  for (const { kind, rows, size, gap } of texts) {
    top += gap;
    for (const row of rows) {
      Object.assign(row.style, { fontSize: `${size}px`, top: `${top}px` });
      top += size * KINDS[kind].lineHeight;
    }
  }
  return { start, end: top };
}

/** Gives the tree the room that the words leave. */
function placeTree({ wide, tall, beside, under, foot }, { start, end }) {
  const last = texts.at(-1);
  // The tip may just touch big letters, but stays off small ones.
  room.tip = end + (last.kind === "big" ? last.size * -0.03 : tall * 0.045);
  room.foot = foot;
  room.middle = wide / 2;
  if (under) {
    room.tip = tall * 0.07;
    room.foot = start - tall * 0.05;
  }
  if (beside) {
    room.tip = tall * 0.085;
    room.middle = wide * (place === "right" ? 0.3 : 0.7);
  }
  room.reach = Math.min(room.middle, wide - room.middle);
}

/** Puts the still picture exactly where the live tree will be. */
function placeStill() {
  const high = (room.foot - room.tip) / (STILL.bottom - STILL.top);
  const height = Math.min(high, (room.reach * 2 * EDGE) / STILL.wide);
  const top = (room.tip + room.foot) / 2 - (height * (STILL.top + STILL.bottom)) / 2;
  Object.assign($("still").style, { height: `${height}px`, top: `${top}px` });
}

function layOut() {
  const screen = readScreen();
  const { wide, beside, under } = screen;
  const lines = placeLines(screen, sizeLines(screen));
  placeTree(screen, lines);
  placeStill();
  const onRight = place === "right";
  $("message").style.left = `${beside ? wide * (onRight ? 0.52 : 0.04) : 0}px`;
  $("message").style.right = `${beside ? wide * (onRight ? 0.04 : 0.52) : 0}px`;
  // The style sheet moves the buttons and fades the snow with these.
  const { style, classList } = document.body;
  classList.toggle("bottom", under);
  style.setProperty("--middle", `${room.middle - wide / 2}px`);
  style.setProperty("--room", `${room.reach * 2}px`);
  style.setProperty("--foot", `${room.foot}px`);
  style.setProperty("--words", `${lines.start}px`);
  dispatchEvent(new Event("room"));
}

// The still picture and the live tree

const showStill = () => { $("still").src = room.look ? "still.webp" : "still-white.webp"; };

/** Goes back to the still picture, and says why. */
export function showPicture(reason) {
  document.body.classList.remove("live");
  showStill();
  $("still").removeAttribute("aria-hidden");
  $("progress").hidden = $("lights").hidden = true;
  $("status").textContent = reason;
}

export function showLive() {
  document.body.classList.add("live");
  $("still").setAttribute("aria-hidden", "true");
  $("progress").hidden = true;
  $("status").textContent = "";
}

addEventListener("hashchange", showWords);
addEventListener("resize", layOut);
document.fonts.addEventListener("loadingdone", layOut);
import("./music.js").catch(() => {}); // Without it, the page just has no song.
showWords()
  .then(() => import("./tree.js"))
  .then((tree) => tree.start())
  .catch(() => showPicture(NOT_LOADED));
