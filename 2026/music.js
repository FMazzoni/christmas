// The song. It starts with the first touch on the page. After that, only the button changes it.

// To change the tune, replace music.m4a and set the length of its loop here, in seconds.
const LOOP = 43.2;

const OVERLAP = 0.1; // The file goes on a little past the loop at both ends, so no gap is heard.
const LOUD = 0.5;
const FADE = 0.25; // In seconds. After four times this, a fade is as good as done.

const button = document.getElementById("music");
const hint = document.getElementById("hint");
let on = false;
let audio, volume, song;

/** Fetches the song and starts it, still silent. */
async function load() {
  const answer = await fetch("music.m4a");
  if (!answer.ok) throw new Error(`music.m4a: ${answer.status}`);
  const buffer = await audio.decodeAudioData(await answer.arrayBuffer());
  const player = new AudioBufferSourceNode(audio, {
    buffer, loop: true, loopStart: OVERLAP, loopEnd: OVERLAP + LOOP,
  });
  player.connect(volume);
  player.start(0, OVERLAP);
}

function fadeTo(loud) {
  volume.gain.setTargetAtTime(loud, audio.currentTime, FADE);
}

async function play() {
  // An iPhone allows sound only when it starts right here, inside the tap.
  // Without "playback", it stays silent while the ring switch is off.
  if (navigator.audioSession) navigator.audioSession.type = "playback";
  if (!audio) {
    audio = new AudioContext();
    volume = new GainNode(audio, { gain: 0 });
    volume.connect(audio.destination);
  }
  song ??= load();
  await Promise.all([audio.resume(), song]);
  if (on) fadeTo(LOUD);
}

/** Fades out, then pauses. The next tap goes on from there. */
function stop() {
  if (!audio) return;
  fadeTo(0);
  setTimeout(() => { if (!on) audio.suspend(); }, FADE * 4000);
}

function show() {
  button.setAttribute("aria-pressed", on);
}

async function turn(next) {
  on = next;
  show();
  if (!on) return stop();
  try {
    await play();
  } catch {
    // No sound here, or no file: the button goes back to off, and a new tap tries again.
    song = undefined;
    on = false;
    show();
    stop();
  }
}

const TOUCHES = ["touchend", "click"]; // All phones and computers allow sound from these.

function firstTouch(event) {
  if (button.contains(event.target)) return; // The button speaks for itself.
  if (navigator.userActivation?.isActive === false) {
    hint.hidden = false; // An iPhone allows sound after a tap, but not after a swipe or a pinch.
    return;
  }
  stopWaiting();
  turn(true);
}

function stopWaiting() {
  hint.hidden = true;
  for (const touch of TOUCHES) removeEventListener(touch, firstTouch, true);
}

for (const touch of TOUCHES) addEventListener(touch, firstTouch, true);

button.addEventListener("click", () => {
  stopWaiting();
  turn(!on);
});

document.addEventListener("visibilitychange", () => {
  if (!audio || !on) return;
  if (document.hidden) audio.suspend();
  else audio.resume();
});

button.hidden = false;
