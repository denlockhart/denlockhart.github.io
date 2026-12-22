(() => {
  const CHANNEL = "skirmish-sync";
  const $ = (sel) => document.querySelector(sel);
  const statusEl = $("#tv-status");
  let peer = null;
  let conn = null;
  let channel = null;
  let state = null;
  let room = null;

  function setStatus(msg) {
    statusEl.textContent = msg;
  }

  function pips(hp, max) {
    return Array.from({ length: max }, (_, i) => `<span class="pip ${i < hp ? "on" : ""}"></span>`).join("");
  }

  function escapeHtml(text) {
    return String(text)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
  }

  function fighterHtml(w) {
    return `
      <p class="slot-label">Fighter ${w.slot + 1}</p>
      <h2>${escapeHtml(w.name)}</h2>
      <p class="loadout">${escapeHtml(w.armorLabel)} · ${escapeHtml(w.weaponLabel)}${w.shield ? " · Shield" : " · No shield"}</p>
      <div class="hp-pips" aria-label="${w.hp} hit points">${pips(w.hp, w.hpStart)}</div>
      <div class="stamina-orb ${w.staminaBand}"><span class="orb" aria-hidden="true"></span>${escapeHtml(w.staminaLabel)}</div>`;
  }

  function phaseBanner(s) {
    if (!s) return "Waiting";
    if (s.phase === "choose-order") return `${s.warriors[s.initiativeWinner].name} has the initiative`;
    if (s.phase === "act") return `${s.warriors[s.active].name} acts`;
    if (s.phase === "reaction") return `${s.warriors[s.pendingReaction.defender].name} may react`;
    if (s.phase === "combat") return "Blades meet";
    if (s.phase === "ended") {
      if (s.winner == null) return "Both fall";
      return `${s.warriors[s.winner].name} stands`;
    }
    return s.phase;
  }

  function render() {
    if (!state) return;
    $("#tv-join").hidden = true;
    $("#tv-stage").hidden = false;
    $("#tv-log-wrap").hidden = false;
    $("#tv-title").textContent = `${state.warriors[0].name} vs ${state.warriors[1].name}`;
    $("#tv-turn").textContent = String(state.turn);
    $("#tv-phase").textContent = phaseBanner(state);
    $("#tv-room").textContent = room || "Local";
    $("#tv-red").className = `tv-fighter slot-0 band-${state.warriors[0].staminaBand}`;
    $("#tv-blue").className = `tv-fighter slot-1 band-${state.warriors[1].staminaBand}`;
    $("#tv-red").innerHTML = fighterHtml(state.warriors[0]);
    $("#tv-blue").innerHTML = fighterHtml(state.warriors[1]);
    $("#tv-banner").textContent = phaseBanner(state);
    $("#tv-log").innerHTML = (state.log || [])
      .slice(0, 12)
      .map((line) => `<li>${escapeHtml(line.text)}</li>`)
      .join("");
  }

  function showCleared() {
    $("#tv-join").hidden = true;
    $("#tv-stage").hidden = true;
    $("#tv-log-wrap").hidden = true;
    $("#tv-title").textContent = "Waiting for a bout";
    $("#tv-turn").textContent = "—";
    $("#tv-phase").textContent = "Setup";
    $("#tv-log").innerHTML = "";
    $("#tv-red").innerHTML = "";
    $("#tv-blue").innerHTML = "";
    setStatus("The bout was reset. Waiting for the next fight.");
  }

  function applyPublic(next, nextRoom) {
    if (nextRoom) room = nextRoom;
    if (!next) {
      if (state) {
        state = null;
        showCleared();
      }
      return;
    }
    state = next;
    render();
    setStatus("Live — Stamina shows as color only.");
  }

  function watchLocal() {
    if (channel) channel.close();
    channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = (ev) => {
      if (ev.data?.type === "state") applyPublic(ev.data.publicState, ev.data.room);
    };
    channel.postMessage({ type: "tv-hello" });
    setStatus("Watching the local table.");
    $("#tv-room").textContent = "Local";
  }

  function joinRoom(code) {
    room = code;
    $("#tv-room").textContent = code;
    if (typeof Peer === "undefined") {
      setStatus("PeerJS did not load. Watching local broadcast only.");
      watchLocal();
      return;
    }
    setStatus(`Joining ${code}…`);
    peer = new Peer();
    peer.on("open", () => {
      conn = peer.connect(`skirmish-${code}`, { reliable: true });
      conn.on("open", () => {
        conn.send(JSON.stringify({ type: "hello", role: "tv" }));
        setStatus(`TV linked to ${code}.`);
      });
      conn.on("data", (raw) => {
        let msg = raw;
        if (typeof raw === "string") {
          try {
            msg = JSON.parse(raw);
          } catch {
            return;
          }
        }
        if (msg.type === "state" || msg.type === "welcome" || "publicState" in msg) {
          applyPublic(msg.publicState, msg.room || code);
        }
      });
      conn.on("close", () => setStatus("Lost the host. Rejoin with the room code."));
    });
    peer.on("error", () => {
      setStatus("Could not reach that room. Watching local broadcast as fallback.");
      watchLocal();
    });
  }

  $("#tv-join-btn").addEventListener("click", () => {
    const code = ($("#tv-code").value || "").trim().toUpperCase();
    if (code.length !== 4) {
      setStatus("Enter a 4-letter room code.");
      return;
    }
    joinRoom(code);
  });
  $("#tv-local-btn").addEventListener("click", watchLocal);

  const params = new URLSearchParams(location.search);
  const roomParam = (params.get("room") || "").toUpperCase();
  if (roomParam.length === 4) {
    $("#tv-code").value = roomParam;
    joinRoom(roomParam);
  } else if (params.get("local") === "1") {
    watchLocal();
  }
})();


