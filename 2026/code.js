// Reads the code after "#" in a link.
import { readKey, checkKey } from "./public-keys.js";

export const LIMITS = { greeting: 60, name: 40, third: 40 };
// The order is part of the format: add only at the end.
export const PLACES = ["top", "bottom", "left", "right"];
export const BIG = ["name", "greeting"];
export const LIGHTS = ["colored", "white"];
/** What the page shows without a good code. */
export const PLAIN = {
  greeting: "Merry Christmas", name: "", third: "", lang: "",
  place: "top", big: "greeting", lights: "colored",
};

export const VERSION = 2, HEAD = 13;
export const CURVE = { name: "ECDSA", namedCurve: "P-256" };
export const SIGN = { name: "ECDSA", hash: "SHA-256" };
const SIGNATURE = 64;
const LONGEST = 1100; // Characters. No honest code is longer.
// Line breaks, private signs, and marks that turn a text around.
const HIDDEN = /[\p{Cc}\p{Zl}\p{Zp}\p{Co}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/u;

/** Bytes as base64, in the form that is safe in a link, and back. */
export const toCode = (bytes) => btoa(String.fromCharCode(...bytes))
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const fromCode = (code) => {
  const letters = atob(code.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(letters, (letter) => letter.charCodeAt(0));
};

/** What is wrong with a card, or nothing. */
export function problem(card) {
  if (!card.greeting) return "The greeting is empty.";
  for (const [line, most] of Object.entries(LIMITS)) {
    const text = card[line], long = [...text].length;
    if (long > most) return `The ${line} is too long: ${long} characters, and ${most} fit.`;
    if (HIDDEN.test(text)) return `The ${line} has a line break or a hidden character.`;
    if (text !== text.trim()) return `The ${line} starts or ends with a space.`;
  }
  for (const [part, choices] of Object.entries({ place: PLACES, big: BIG, lights: LIGHTS })) {
    if (choices.includes(card[part])) continue;
    return `"${card[part]}" is not a choice for ${part}. Use ${choices.join(", ")}.`;
  }
  if (card.big === "name" && !card.name) {
    return "The name cannot be the big line: there is no name.";
  }
  if (!/^([a-z]{2})?$/.test(card.lang)) {
    return "The language must be two small letters, such as es.";
  }
}

/** Content is 1 byte of settings, 2 letters of language (or zeros), then the lines, one per row. */
function unpack(content) {
  const [settings] = content;
  if (settings > 15) return null;
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const text = decoder.decode(content.slice(1)).replace(/\0+$/, "");
  const [greeting, name = "", third = "", ...more] = text.slice(2).split("\n");
  if (more.length) return null;
  const card = {
    greeting, name, third,
    lang: text.slice(0, 2).replace("\0\0", ""),
    place: PLACES[settings & 3],
    big: BIG[(settings >> 2) & 1],
    lights: LIGHTS[settings >> 3],
  };
  return problem(card) ? null : card;
}

async function isOurs(body, signature) {
  const signer = await crypto.subtle.importKey("jwk", checkKey, CURVE, false, ["verify"]);
  return crypto.subtle.verify(SIGN, signer, signature, body);
}

async function decrypt(body) {
  const raw = fromCode(readKey);
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  const how = { name: "AES-GCM", iv: body.slice(1, HEAD) };
  return new Uint8Array(await crypto.subtle.decrypt(how, key, body.slice(HEAD)));
}

/** The card in a code, or null for a bad one. */
export async function read(code) {
  try {
    if (!code || code.length > LONGEST || !/^[\w-]+$/.test(code)) return null;
    const bytes = fromCode(code);
    if (bytes[0] !== VERSION || bytes.length <= HEAD + SIGNATURE) return null;
    // One card has one spelling: the last character may not carry stray bits.
    if (toCode(bytes) !== code) return null;
    const body = bytes.slice(0, -SIGNATURE);
    if (!(await isOurs(body, bytes.slice(-SIGNATURE)))) return null;
    return unpack(await decrypt(body));
  } catch {
    return null;
  }
}
