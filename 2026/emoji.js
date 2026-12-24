// Finds emoji in a text, each one whole.
// A picture, but not ©, ® or ™, which are letters here.
const SIGN = String.raw`(?![©®™](?!\uFE0F))\p{Extended_Pictographic}`;
const KEYCAP = String.raw`[#*\d](?=\uFE0F)`;
const COLOR_OR_SKIN = String.raw`(?:\uFE0F|\p{Emoji_Modifier})?\u20E3?`;
const REGION = String.raw`[\u{E0020}-\u{E007F}]*`; // Flags such as Scotland's.
const ONE = `(?:${SIGN}|${KEYCAP})${COLOR_OR_SKIN}${REGION}`;
const FLAG = String.raw`\p{Regional_Indicator}{2}`;
// Joined emoji, such as a family, are single ones with U+200D between them.
export const EMOJI = new RegExp(String.raw`${FLAG}|${ONE}(?:\u200D${ONE})*`, "gu");
