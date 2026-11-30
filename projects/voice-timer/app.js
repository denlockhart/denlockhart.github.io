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
let recognition = null;
let wantListen = false;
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
  if (now - heardAt < 500) return;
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

function stopEar() {
  const ear = recognition;
  recognition = null;
  if (!ear) return;
  ear.onend = null;
  ear.onerror = null;
  ear.onresult = null;
  try { ear.abort(); } catch (error) { /* already stopped */ }
}

function listenOnce() {
  if (!wantListen) return;
  const Api = SpeechApi();
  if (!Api) return;
  stopEar();
  const ear = new Api();
  recognition = ear;
  ear.lang = "en-US";
  ear.continuous = !iphone;
  ear.interimResults = true;
  ear.onstart = () => { pulse = performance.now(); };
  ear.onaudiostart = () => { pulse = performance.now(); };
  ear.onresult = (event) => {
    pulse = performance.now();
    let latest = "";
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      latest += event.results[i][0].transcript + " ";
    }
    applyVoice(latest);
  };
  ear.onerror = (event) => {
    const code = event.error;
    if (code === "no-speech" || code === "aborted") return;
    if (code === "not-allowed" || code === "service-not-allowed") {
      wantListen = false;
      stopEar();
      heardEl.textContent = "Allow the microphone for this site, then tap the page.";
    }
  };
  ear.onend = () => {
    if (ear !== recognition || !wantListen) return;
    recognition = null;
    window.setTimeout(listenOnce, iphone ? 200 : 80);
  };
  try {
    ear.start();
    pulse = performance.now();
  } catch (error) {
    window.setTimeout(() => {
      if (ear === recognition && wantListen) listenOnce();
    }, 400);
  }
}

function watchEar() {
  if (!wantListen) return;
  if (iphone && pulse && performance.now() - pulse > 12000) {
    pulse = performance.now();
    listenOnce();
  }
  window.setTimeout(watchEar, 2000);
}

let watching = false;

function turnOnVoice() {
  if (!window.isSecureContext) {
    heardEl.textContent = "The iPhone microphone works on the www.denlockhart.com link, opened in Safari.";
    return;
  }
  if (!SpeechApi()) {
    heardEl.textContent = "This browser has no voice recognition. Open the page in Safari.";
    return;
  }
  if (wantListen && recognition) return;
  wantListen = true;
  heardEl.textContent = "Listening. Say start or stop.";
  keepAwake();
  listenOnce();
  if (!watching) {
    watching = true;
    watchEar();
  }
}

startBtn.addEventListener("click", startTimer);
stopBtn.addEventListener("click", stopTimer);
document.addEventListener("pointerdown", turnOnVoice);
resetBtn.addEventListener("click", resetTimer);

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !wantListen) return;
  keepAwake();
  listenOnce();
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
turnOnVoice();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}
