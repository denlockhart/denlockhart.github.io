const timeEl = document.getElementById("time");
const stateEl = document.getElementById("state");
const heardEl = document.getElementById("heard");
const panelEl = document.getElementById("timer-panel");
const startBtn = document.getElementById("start");
const stopBtn = document.getElementById("stop");
const resetBtn = document.getElementById("reset");

const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent)
  || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

let running = false;
let elapsed = 0;
let startedAt = 0;
let frame = 0;
let ear = null;
let generation = 0;
let listening = false;
let live = false;
let heardAt = 0;
let pulse = 0;

function format(ms) {
  const total = Math.floor(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return String(minutes).padStart(2, "0") + ":" + String(seconds).padStart(2, "0");
}

function shown() {
  return running ? elapsed + (performance.now() - startedAt) : elapsed;
}

function paint() {
  timeEl.textContent = format(shown());
  stateEl.textContent = running ? "Running" : elapsed > 0 ? "Stopped" : "Ready";
  panelEl.classList.toggle("running", running);
}

function tick() {
  paint();
  if (running) frame = requestAnimationFrame(tick);
}

function startTimer() {
  if (running) return;
  running = true;
  startedAt = performance.now();
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(tick);
}

function stopTimer() {
  if (!running) return;
  elapsed += performance.now() - startedAt;
  running = false;
  cancelAnimationFrame(frame);
  paint();
}

function resetTimer() {
  running = false;
  elapsed = 0;
  cancelAnimationFrame(frame);
  paint();
}

function commandFrom(text) {
  const words = String(text || "")
    .toLowerCase()
    .replace(/[^a-z\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  let command = null;
  for (const word of words) {
    if (word === "start" || word === "started" || word === "starting" || word === "go") command = "start";
    if (word === "stop" || word === "stopped" || word === "stopping") command = "stop";
  }
  return command;
}

function applyVoice(text) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  if (clean) heardEl.textContent = "Heard “" + clean + "”";
  const command = commandFrom(clean);
  if (!command) return;
  const now = performance.now();
  if (heardAt && now - heardAt < 500) return;
  heardAt = now;
  heardEl.textContent = command === "start" ? "Heard “start”" : "Heard “stop”";
  if (command === "start") startTimer();
  if (command === "stop") stopTimer();
}

function SpeechApi() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

function keepAwake() {
  if (!navigator.wakeLock) return;
  navigator.wakeLock.request("screen").catch(() => {});
}

function silence(old) {
  if (!old) return;
  old.onstart = null;
  old.onaudiostart = null;
  old.onresult = null;
  old.onerror = null;
  old.onend = null;
  try { old.abort(); } catch (error) { /* already stopped */ }
}

function openEar(force) {
  if (ear && live && !force) return;
  const Api = SpeechApi();
  if (!window.isSecureContext) {
    heardEl.textContent = "Open this page in Safari at www.denlockhart.com/projects/voice-timer/.";
    return;
  }
  if (!Api) {
    heardEl.textContent = "This browser has no voice recognition. Use the Start and Stop buttons.";
    return;
  }
  const previous = ear;
  const mine = ++generation;
  silence(previous);
  const next = new Api();
  ear = next;
  live = false;
  listening = true;
  next.lang = "en-US";
  next.continuous = !iphone;
  next.interimResults = true;
  next.onstart = () => {
    if (mine !== generation) return;
    live = true;
    pulse = performance.now();
    heardEl.textContent = "Listening. Say start or stop.";
  };
  next.onaudiostart = () => {
    if (mine !== generation) return;
    live = true;
    pulse = performance.now();
  };
  next.onresult = (event) => {
    if (mine !== generation) return;
    live = true;
    pulse = performance.now();
    let latest = "";
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      latest += event.results[i][0].transcript + " ";
    }
    applyVoice(latest);
  };
  next.onerror = (event) => {
    if (mine !== generation) return;
    const code = event.error;
    if (code === "no-speech" || code === "aborted") return;
    live = false;
    if (code === "not-allowed" || code === "service-not-allowed") {
      listening = false;
      if (ear === next) ear = null;
      heardEl.textContent = "Tap the page and allow the microphone. Then say start or stop.";
    }
  };
  next.onend = () => {
    if (mine !== generation || !listening) return;
    live = false;
    window.setTimeout(() => {
      if (mine !== generation || !listening || ear !== next) return;
      try { next.start(); } catch (error) { /* the next tap starts a fresh listener */ }
    }, iphone ? 300 : 100);
  };
  try {
    next.start();
    pulse = performance.now();
    keepAwake();
  } catch (error) {
    if (ear === next) ear = null;
    live = false;
    listening = false;
    heardEl.textContent = "Tap the page and allow the microphone. Then say start or stop.";
  }
}

function watchEar() {
  if (!listening) return;
  if (!live && pulse && performance.now() - pulse > 8000) openEar(true);
  window.setTimeout(watchEar, 2000);
}

startBtn.addEventListener("click", startTimer);
stopBtn.addEventListener("click", stopTimer);
resetBtn.addEventListener("click", resetTimer);
document.addEventListener("pointerdown", () => {
  if (!live) openEar(true);
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !listening) return;
  keepAwake();
  if (!live) openEar(true);
});

const SHARE_URL = "https://www.denlockhart.com/projects/voice-timer/";
const installStatus = document.getElementById("install-status");

function setInstallStatus(msg) {
  installStatus.textContent = msg || "";
}

async function shareTimerLink() {
  setInstallStatus("");
  if (navigator.share) {
    try {
      await navigator.share({
        title: "Voice Timer",
        text: "Say start or stop.",
        url: SHARE_URL,
      });
      setInstallStatus("Shared.");
      return;
    } catch (err) {
      if (err && err.name === "AbortError") return;
    }
  }
  await copyTimerLink();
}

async function copyTimerLink() {
  setInstallStatus("");
  try {
    await navigator.clipboard.writeText(SHARE_URL);
    setInstallStatus("Copied: " + SHARE_URL);
  } catch (error) {
    setInstallStatus(SHARE_URL);
  }
}

document.getElementById("btn-share").addEventListener("click", shareTimerLink);
document.getElementById("btn-copy-link").addEventListener("click", copyTimerLink);

paint();
openEar(false);
watchEar();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}
