// One set of Gaussians in two colors. Only the color changes with the lights, so nothing moves.
import { dyno } from "./libraries.js";

export const colored = dyno.dynoFloat(1); // How much of the colored look shows, from 0 to 1.

/** Spark calls these methods on any set of Gaussians, also the two that do nothing here. */
export class TwoLooks {
  looks = []; // White, multicolor. One may still be missing.
  get any() { return this.looks.find(Boolean); }
  prepareFetchSplat() {}
  dispose() {}
  getNumSplats() { return this.any.getNumSplats(); }
  hasRgbDir() { return this.any.hasRgbDir(); }
  getNumSh() { return this.any.getNumSh(); }
  setMaxSh(most) { for (const look of this.looks) look?.setMaxSh(most); }
  forEachSplat(callback) { this.any.forEachSplat(callback); }
  fetchSplat(at) {
    const [white, multicolor] = this.looks;
    if (!white || !multicolor) return this.any.fetchSplat(at);
    const colorOf = (splat) => dyno.splitGsplat(splat).outputs.rgb;
    const gsplat = white.fetchSplat(at);
    const rgb = dyno.mix(colorOf(gsplat), colorOf(multicolor.fetchSplat(at)), colored);
    return dyno.combineGsplat({ gsplat, rgb });
  }
}
