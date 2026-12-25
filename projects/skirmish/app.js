(() => {
  const Rules = window.SkirmishRules;
  const LOCAL_KEY = "skirmish-local-bout-v1";
  const CHANNEL = "skirmish-sync";
  const $ = (sel) => document.querySelector(sel);

  const lobbyEl = $("#lobby");
  const waitingEl = $("#waiting");
  const setupEl = $("#setup");
  const playEl = $("#play");
  const statusEl = $("#sync-status");
  const gmDrawer = $("#gm-drawer");
  const gmVeil = $("#gm-veil");
  const resetBtn = $("#btn-reset");
  const resetModal = $("#reset-modal");
  const resetVeil = $("#reset-veil");
  const DEFAULT_SETUP = [
    { name: "Red", armor: "heavy", weapon: "arming-sword", shield: true },
    { name: "Blue", armor: "medium", weapon: "axe", shield: true },
  ];

  let tuning = Rules.loadTuning();
  let setup = Rules.clone(DEFAULT_SETUP);
  let bout = null;
  let publicState = null;
  let mode = "lobby"; // lobby | local | host | guest
  let seat = null; // 0, 1, or null for table control
  let roomCode = null;
  let peer = null;
  let hostConn = null;
  const guestConns = new Map();
  let channel = null;
  let tableControl = true;
  let movePick = 1;
  let pendingDie = { attack: null, defend: null, react: null };

  function setStatus(msg, kind = "") {
    statusEl.textContent = msg;
    statusEl.dataset.kind = kind;
  }

  function roomAlphabet() {
    return "ABCDEFGHJKLMNPQRSTUVWXYZ";
  }

  function makeRoomCode() {
    const alphabet = roomAlphabet();
    const bytes = crypto.getRandomValues(new Uint8Array(4));
    return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
  }

  function peerIdFor(code) {
    return `skirmish-${code}`;
  }

  function joinUrl(code) {
    const url = new URL(location.href);
    url.search = "";
    url.hash = "";
    url.searchParams.set("room", code);
    return url.toString();
  }

  async function copyLink(code) {
    const link = joinUrl(code);
    try {
      await navigator.clipboard.writeText(link);
      setStatus(`Copied ${link}`, "ok");
    } catch {
      setStatus(link, "warn");
    }
  }

  function saveLocal() {
    if (mode !== "local") return;
    if (!bout) {
      localStorage.removeItem(LOCAL_KEY);
      return;
    }
    localStorage.setItem(LOCAL_KEY, JSON.stringify({ setup, bout, tuning }));
  }

  function loadLocal() {
    try {
      return JSON.parse(localStorage.getItem(LOCAL_KEY) || "null");
    } catch {
      return null;
    }
  }

  function viewState() {
    if (mode === "guest") return publicState;
    if (!bout) return null;
    return Rules.publicBout(bout, tuning);
  }

  function canControl(slot) {
    if (mode === "guest") return seat === slot;
    if (mode === "host" && !tableControl) return seat === slot;
    return true;
  }

  function canChooseOrder() {
    const state = viewState();
    if (!state || state.phase !== "choose-order") return false;
    if (mode === "local" || tableControl) return true;
    return seat === state.initiativeWinner;
  }

  function sendIntent(intent) {
    if (mode === "guest") {
      if (hostConn?.open) hostConn.send(JSON.stringify({ type: "intent", intent }));
      return;
    }
    if (intent?.type === "reset") {
      applyReset();
      return;
    }
    if (!bout) return;
    const result = Rules.applyIntent(bout, tuning, intent);
    if (!result.ok && result.error) setStatus(result.error, "warn");
    else if (result.note) setStatus(result.note, "warn");
    afterHostChange();
  }

  function afterHostChange() {
    publicState = bout ? Rules.publicBout(bout, tuning) : null;
    saveLocal();
    broadcast();
    render();
  }

  function broadcast() {
    const payload = {
      type: "state",
      room: roomCode,
      mode,
      publicState: bout ? Rules.publicBout(bout, tuning) : publicState,
      setup,
    };
    if (channel) channel.postMessage(payload);
    if (mode === "host") {
      const raw = JSON.stringify(payload);
      for (const conn of guestConns.values()) {
        if (conn.open) conn.send(raw);
      }
    }
  }

  function applyRemote(msg) {
    if (!msg || msg.type !== "state") return;
    publicState = msg.publicState;
    if (msg.setup) setup = msg.setup;
    if (msg.room) roomCode = msg.room;
    render();
  }

  function openChannel() {
    if (channel) channel.close();
    channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = (ev) => {
      if (mode === "guest") return;
      if (mode === "local" || mode === "host") {
        if (ev.data?.type === "tv-hello") broadcast();
      }
    };
  }

  function syncResetButton() {
    resetBtn.hidden = mode === "lobby";
  }

  function showLobby() {
    lobbyEl.classList.remove("hidden");
    waitingEl.classList.add("hidden");
    setupEl.classList.add("hidden");
    playEl.classList.add("hidden");
    syncResetButton();
  }

  function showWaiting() {
    lobbyEl.classList.add("hidden");
    waitingEl.classList.remove("hidden");
    setupEl.classList.add("hidden");
    playEl.classList.add("hidden");
    syncResetButton();
  }

  function showSetup() {
    lobbyEl.classList.add("hidden");
    waitingEl.classList.add("hidden");
    setupEl.classList.remove("hidden");
    playEl.classList.add("hidden");
    syncResetButton();
    renderSetup();
  }

  function showPlay() {
    lobbyEl.classList.add("hidden");
    waitingEl.classList.add("hidden");
    setupEl.classList.add("hidden");
    playEl.classList.remove("hidden");
    syncResetButton();
  }

  function weaponDisablesShield(weaponId) {
    return Boolean(tuning.weapons[weaponId]?.twoHand);
  }

  function renderSetup() {
    const root = $("#setup-cards");
    root.innerHTML = setup
      .map((w, slot) => {
        const twoHand = weaponDisablesShield(w.weapon);
        if (twoHand) w.shield = false;
        return `
        <article class="warrior-card slot-${slot}">
          <h3>${slot === 0 ? "Warrior I" : "Warrior II"}</h3>
          <label class="field">Name
            <input data-setup-name="${slot}" maxlength="24" value="${escapeHtml(w.name)}">
          </label>
          <div class="field">Armor
            <div class="chip-row">
              ${["heavy", "medium", "light"]
                .map(
                  (id) =>
                    `<button type="button" class="chip" data-setup-armor="${slot}:${id}" aria-pressed="${w.armor === id}">${tuning.armor[id].label}</button>`
                )
                .join("")}
              <button type="button" class="chip reserved" disabled title="Reserved for a later list">Unarmored · later</button>
            </div>
          </div>
          <div class="field">Weapon
            <div class="chip-row">
              ${Object.values(tuning.weapons)
                .map(
                  (wp) =>
                    `<button type="button" class="chip" data-setup-weapon="${slot}:${wp.id}" aria-pressed="${w.weapon === wp.id}">${wp.label}</button>`
                )
                .join("")}
            </div>
          </div>
          <div class="field">Shield
            <div class="chip-row">
              <button type="button" class="chip" data-setup-shield="${slot}" aria-pressed="${w.shield && !twoHand}" ${twoHand ? "disabled" : ""}>${
                twoHand ? "Shield unavailable" : w.shield ? "Shield ready" : "No shield"
              }</button>
            </div>
          </div>
        </article>`;
      })
      .join("");

    const roomBox = $("#setup-room");
    if (roomCode) {
      roomBox.classList.remove("hidden");
      $("#setup-code").textContent = roomCode;
    } else {
      roomBox.classList.add("hidden");
    }
  }

  function escapeHtml(text) {
    return String(text)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function pips(hp, max) {
    return Array.from({ length: max }, (_, i) => `<span class="pip ${i < hp ? "on" : ""}"></span>`).join("");
  }

  function renderFighters(state) {
    $("#fighters").innerHTML = state.warriors
      .map((w) => {
        const active = state.active === w.slot ? "active" : "";
        return `
        <article class="fighter slot-${w.slot} band-${w.staminaBand} ${active}">
          <div class="fighter-head">
            <div>
              <p class="slot-label">Fighter ${w.slot + 1}</p>
              <h3>${escapeHtml(w.name)}</h3>
              <p class="loadout">${w.armorLabel} · ${w.weaponLabel}${w.shield ? " · Shield" : " · No shield"}</p>
            </div>
            <span class="stamina-pill ${w.staminaBand}">${w.staminaLabel}</span>
          </div>
          <div class="hp-row" aria-label="${w.hp} hit points">${pips(w.hp, w.hpStart)}</div>
          <p class="facing-line">Move up to ${w.moveMax}</p>
        </article>`;
      })
      .join("");
  }

  function diePad(current, attr) {
    return `<div class="die-pad">${Array.from({ length: 10 }, (_, i) => {
      const n = i + 1;
      return `<button type="button" class="die-btn" data-${attr}="${n}" aria-pressed="${current === n}">${n}</button>`;
    }).join("")}</div>`;
  }

  function affordFor(slot) {
    if (mode !== "guest" && bout) return Rules.affordances(bout, tuning, slot);
    const state = viewState();
    if (state?.affordances?.[slot]) return state.affordances[slot];
    const w = state.warriors[slot];
    const weapon = tuning.weapons[w.weapon];
    const acting = state.phase === "act" && state.active === slot && w.hp > 0;
    const pending = state.pendingCombat;
    const inCombatAttack = state.phase === "combat" && pending?.attacker === slot && w.hp > 0;
    return {
      moveMax: w.moveMax,
      canMove: acting && !state.attackedThisAction,
      canFace: acting && !state.attackedThisAction,
      canFullAttack: (acting && !state.attackedThisAction) || inCombatAttack,
      canWeakAttack: (acting && !state.attackedThisAction) || inCombatAttack,
      canRest: acting,
      canParry: Boolean(weapon?.parry) && pending?.defender === slot && pending?.arc === "front",
      canReact: state.phase === "reaction" && state.pendingReaction?.defender === slot,
    };
  }

  function renderActions(state) {
    const title = $("#action-title");
    const hint = $("#action-hint");
    const body = $("#action-body");
    $("#turn-label").textContent = String(state.turn);
    $("#phase-label").textContent = phaseName(state);

    if (state.phase === "ended") {
      title.textContent = state.winner == null ? "Both fall" : `${state.warriors[state.winner].name} wins`;
      hint.textContent = "Start a new bout from the lobby when the table is ready.";
      body.innerHTML = `<button type="button" class="cta" id="btn-new">New bout</button>`;
      $("#btn-new")?.addEventListener("click", resetToLobby);
      return;
    }

    if (state.phase === "initiative" || state.phase === "choose-order") {
      const winner = state.warriors[state.initiativeWinner];
      title.textContent = `${winner.name} has the initiative`;
      hint.textContent = "Exact Initiative stays hidden. Choose to go first or defer.";
      if (canChooseOrder()) {
        body.innerHTML = `
          <div class="action-grid">
            <button type="button" class="cta" data-order="first">Go First</button>
            <button type="button" class="cta secondary" data-order="defer">Go Second (Defer)</button>
          </div>`;
      } else {
        body.innerHTML = `<p class="hint">Waiting for ${escapeHtml(winner.name)} to choose.</p>`;
      }
      return;
    }

    if (state.phase === "reaction" && state.pendingReaction) {
      const defender = state.warriors[state.pendingReaction.defender];
      const mover = state.warriors[state.pendingReaction.mover];
      title.textContent = `${defender.name} may react`;
      hint.textContent = `${mover.name} moved. Spend wind for a d10 Reaction — 5+ succeeds. Pivot on the table if you turn.`;
      if (!canControl(defender.slot)) {
        body.innerHTML = `<p class="hint">Waiting on ${escapeHtml(defender.name)}.</p>`;
        return;
      }
      const afford = affordFor(defender.slot);
      body.innerHTML = `
        <p class="label">Reaction d10</p>
        ${diePad(pendingDie.react, "react-die")}
        <div class="action-grid">
          <button type="button" class="cta" id="btn-roll-react">Roll in-app</button>
          <button type="button" class="cta" id="btn-react" ${afford.canReact ? "" : "disabled"}>Spend Reaction</button>
          <button type="button" class="ghost" id="btn-skip-react">Skip reaction</button>
        </div>`;
      return;
    }

    if (state.phase === "combat" && state.pendingCombat) {
      renderCombat(state);
      return;
    }

    const slot = state.active;
    const actor = state.warriors[slot];
    title.textContent = `${actor.name} acts`;
    hint.textContent = "Move, strike, or rest. Facing and adjacency stay on the table. Partial movement is allowed when wind is short.";
    if (!canControl(slot)) {
      body.innerHTML = `<p class="hint">Waiting on ${escapeHtml(actor.name)}.</p>`;
      return;
    }
    const afford = affordFor(slot);
    movePick = Math.min(Math.max(1, movePick), Math.max(1, afford.moveMax || 1));
    body.innerHTML = `
      <p class="label">Move hexes</p>
      <div class="stepper">
        <button type="button" class="ghost" id="btn-move-minus">−</button>
        <output id="move-out">${afford.moveMax ? movePick : 0}</output>
        <button type="button" class="ghost" id="btn-move-plus">+</button>
      </div>
      <div class="action-grid">
        <button type="button" class="cta" id="btn-move" ${afford.canMove ? "" : "disabled"}>Move</button>
        <button type="button" class="cta" id="btn-full" ${afford.canFullAttack ? "" : "disabled"}>Full Attack</button>
        <button type="button" class="cta secondary" id="btn-weak" ${afford.canWeakAttack ? "" : "disabled"}>Weak Attack</button>
        <button type="button" class="cta rest" id="btn-rest" ${afford.canRest ? "" : "disabled"}>Rest</button>
      </div>`;
  }

  function renderCombat(state) {
    const pending = state.pendingCombat;
    const attacker = state.warriors[pending.attacker];
    const defender = state.warriors[pending.defender];
    $("#action-title").textContent = `${attacker.name} strikes ${defender.name}`;
    $("#action-hint").textContent = "Tap Front, Flank, or Rear for the attack arc, then attack weight and Parry. Enter physical dice or roll in-app. Review the totals, then Accept.";
    const controlAttack = canControl(attacker.slot);
    const controlDefend = canControl(defender.slot);
    const table = mode === "local" || tableControl;
    const atkAfford = affordFor(attacker.slot);
    const defAfford = affordFor(defender.slot);
    const canParryOn = pending.arc === "front" && tuning.weapons[defender.weapon]?.parry && (pending.parry || defAfford.canParry);
    $("#action-body").innerHTML = `
      <div class="mod-row">
        <button type="button" class="mod" data-style="full" aria-pressed="${pending.style === "full"}" ${
          atkAfford.canFullAttack ? "" : "disabled"
        }>Full Attack</button>
        <button type="button" class="mod" data-style="weak" aria-pressed="${pending.style === "weak"}" ${
          atkAfford.canWeakAttack ? "" : "disabled"
        }>Weak Attack</button>
        <button type="button" class="mod" data-arc="front" aria-pressed="${pending.arc === "front"}">Front</button>
        <button type="button" class="mod" data-arc="flank" aria-pressed="${pending.arc === "flank"}">Flank</button>
        <button type="button" class="mod" data-arc="rear" aria-pressed="${pending.arc === "rear"}">Rear</button>
        <button type="button" class="mod" id="btn-parry" aria-pressed="${pending.parry}" ${
          canParryOn ? "" : "disabled"
        }>Parry</button>
      </div>
      <p class="label">${escapeHtml(attacker.name)} d10</p>
      ${diePad(pending.attackDie, "atk-die")}
      ${table || controlAttack ? `<button type="button" class="cta secondary" id="btn-roll-atk">Roll attack</button>` : ""}
      <p class="label">${escapeHtml(defender.name)} d10</p>
      ${diePad(pending.defendDie, "def-die")}
      ${table || controlDefend ? `<button type="button" class="cta secondary" id="btn-roll-def">Roll defense</button>` : ""}
      ${combatTotalsBox(state, pending)}`;
  }

  function combatPreviewFor(state, pending) {
    if (pending.preview) return pending.preview;
    if (mode !== "guest" && bout) return Rules.combatPreview(bout, tuning, bout.pendingCombat || pending);
    const mods = pending.modifiers || { attackMods: [], defendMods: [], attackBonus: 0, defendBonus: 0 };
    const attacker = state.warriors[pending.attacker];
    const defender = state.warriors[pending.defender];
    const weapon = tuning.weapons[attacker.weapon] || {};
    const attackDie = pending.attackDie || null;
    const defendDie = pending.defendDie || null;
    const ready = Boolean(attackDie && defendDie);
    const attackTotal = ready ? attackDie + (mods.attackBonus || 0) : null;
    const defendTotal = ready ? defendDie + (mods.defendBonus || 0) : null;
    const hit = ready ? attackTotal > defendTotal : null;
    const baseDamage = pending.style === "weak" ? weapon.weakDamage || 0 : weapon.fullDamage || 0;
    const vsHeavy = weapon.vsHeavy && defender.armor === "heavy" ? weapon.vsHeavy : 0;
    const damage = hit ? baseDamage + vsHeavy : 0;
    return {
      attackDie,
      defendDie,
      ready,
      attackMods: mods.attackMods || [],
      defendMods: mods.defendMods || [],
      attackTotal,
      defendTotal,
      hit,
      style: pending.style,
      weaponLabel: weapon.label || attacker.weaponLabel,
      baseDamage,
      vsHeavy,
      damage,
      defenderName: defender.name,
      defenderHp: defender.hp,
      hpAfter: hit ? Math.max(0, defender.hp - damage) : defender.hp,
    };
  }

  function modLabel(mod) {
    if (mod.id === "weapon") return `${mod.label} attack`;
    return mod.label;
  }

  function formulaText(die, mods, total) {
    if (!die || total == null) return "Waiting for the d10";
    const parts = [String(die)];
    for (const mod of mods) {
      if (mod.value > 0) parts.push(`+ ${mod.value}`);
      else if (mod.value < 0) parts.push(`− ${Math.abs(mod.value)}`);
      else parts.push("+ 0");
    }
    return `${parts.join(" ")} = ${total}`;
  }

  function breakdownRows(dieLabel, die, mods) {
    const dieText = die ? String(die) : "—";
    const rows = [`<li><span>${dieLabel}</span><strong>${dieText}</strong></li>`];
    for (const mod of mods) {
      rows.push(`<li><span>${escapeHtml(modLabel(mod))}</span><strong>${fmt(mod.value)}</strong></li>`);
    }
    return rows.join("");
  }

  function resultSummary(preview) {
    if (!preview.ready) {
      return `<p class="totals-wait">Enter or roll both d10s to see Hit or Miss, damage, and remaining HP.</p>`;
    }
    const vsHeavyLine = preview.vsHeavy
      ? `<li><span>Bonus vs Heavy armor</span><strong>+${preview.vsHeavy}</strong></li>`
      : "";
    if (preview.hit) {
      return `
        <p class="totals-callout hit">Hit — ${escapeHtml(preview.defenderName)} takes damage</p>
        <ul class="totals-lines">
          <li><span>${escapeHtml(preview.weaponLabel)} ${preview.style === "weak" ? "weak" : "full"} damage</span><strong>${preview.baseDamage}</strong></li>
          ${vsHeavyLine}
          <li class="totals-sum"><span>Damage</span><strong>${preview.damage}</strong></li>
          <li class="totals-sum"><span>${escapeHtml(preview.defenderName)} HP</span><strong>${preview.defenderHp} → ${preview.hpAfter}</strong></li>
        </ul>`;
    }
    return `
      <p class="totals-callout miss">Miss — ${escapeHtml(preview.defenderName)} turns the blow</p>
      <ul class="totals-lines">
        <li><span>Attack must beat Defense</span><strong>${preview.attackTotal} vs ${preview.defendTotal}</strong></li>
        <li><span>Damage</span><strong>0</strong></li>
        <li class="totals-sum"><span>${escapeHtml(preview.defenderName)} HP</span><strong>${preview.defenderHp}</strong></li>
      </ul>`;
  }

  function combatTotalsBox(state, pending) {
    const preview = combatPreviewFor(state, pending);
    const attackTotal = preview.attackTotal == null ? "—" : String(preview.attackTotal);
    const defendTotal = preview.defendTotal == null ? "—" : String(preview.defendTotal);
    return `
      <section class="totals-box" aria-live="polite">
        <h3>Totals &amp; Breakdown</h3>
        <div class="totals-grid">
          <div>
            <p class="label">Attack</p>
            <ul class="totals-lines">
              ${breakdownRows("Attack d10", preview.attackDie, preview.attackMods)}
              <li class="totals-sum"><span>Attack Total</span><strong>${attackTotal}</strong></li>
            </ul>
            <p class="totals-formula">${escapeHtml(formulaText(preview.attackDie, preview.attackMods, preview.attackTotal))}</p>
          </div>
          <div>
            <p class="label">Defense</p>
            <ul class="totals-lines">
              ${breakdownRows("Defense d10", preview.defendDie, preview.defendMods)}
              <li class="totals-sum"><span>Defense Total</span><strong>${defendTotal}</strong></li>
            </ul>
            <p class="totals-formula">${escapeHtml(formulaText(preview.defendDie, preview.defendMods, preview.defendTotal))}</p>
          </div>
        </div>
        <div class="totals-result">
          <p class="label">Result</p>
          ${resultSummary(preview)}
        </div>
        <button type="button" class="cta" id="btn-accept" ${preview.ready ? "" : "disabled"}>Accept</button>
      </section>`;
  }

  function fmt(n) {
    return n > 0 ? `+${n}` : String(n);
  }

  function phaseName(state) {
    if (state.phase === "choose-order") return "Initiative";
    if (state.phase === "act") return `${state.warriors[state.active].name} acts`;
    if (state.phase === "reaction") return "Reaction";
    if (state.phase === "combat") return "Combat";
    if (state.phase === "ended") return "Ended";
    return state.phase;
  }

  function renderLog(state) {
    $("#bout-log").innerHTML = (state.log || [])
      .slice(0, 16)
      .map((line) => `<li>${escapeHtml(line.text)}</li>`)
      .join("");
  }

  function render() {
    const state = viewState();
    if (!state) {
      if (mode === "lobby") showLobby();
      else if (mode === "guest") showWaiting();
      else if (mode === "local" || mode === "host") showSetup();
      else syncResetButton();
      return;
    }
    if (state.phase === "setup") {
      showSetup();
      return;
    }
    showPlay();
    const roomBox = $("#play-room");
    if (roomCode) {
      roomBox.classList.remove("hidden");
      $("#play-code").textContent = roomCode;
    } else {
      roomBox.classList.add("hidden");
    }
    renderFighters(state);
    renderActions(state);
    renderLog(state);
  }

  function startBout() {
    bout = Rules.newBout(setup, tuning);
    Rules.rollInitiative(bout, tuning);
    pendingDie = { attack: null, defend: null, react: null };
    afterHostChange();
  }

  function resetToLobby() {
    closeResetModal();
    bout = null;
    publicState = null;
    setup = Rules.clone(DEFAULT_SETUP);
    pendingDie = { attack: null, defend: null, react: null };
    mode = "lobby";
    seat = null;
    roomCode = null;
    tableControl = true;
    localStorage.removeItem(LOCAL_KEY);
    teardownPeer();
    showLobby();
    setStatus("Local table — no network needed.");
  }

  function openResetModal() {
    if (mode === "lobby") return;
    resetModal.hidden = false;
    resetVeil.hidden = false;
    $("#btn-reset-cancel").focus();
  }

  function closeResetModal() {
    resetModal.hidden = true;
    resetVeil.hidden = true;
  }

  function applyReset() {
    closeResetModal();
    bout = null;
    publicState = null;
    setup = Rules.clone(DEFAULT_SETUP);
    pendingDie = { attack: null, defend: null, react: null };
    movePick = 1;
    saveLocal();
    broadcast();
    if (mode === "guest") {
      showWaiting();
      setStatus("The bout was reset. Waiting for the host.", "warn");
      return;
    }
    showSetup();
    setStatus(
      mode === "host" ? `Room ${roomCode} reset. Arm the warriors again.` : "Bout reset. Arm the warriors again.",
      "ok"
    );
  }

  function confirmReset() {
    if (mode === "guest") {
      closeResetModal();
      if (hostConn?.open) {
        hostConn.send(JSON.stringify({ type: "intent", intent: { type: "reset" } }));
        setStatus("Asked the host to reset the bout.", "warn");
      } else {
        setStatus("Could not reach the host to reset.", "bad");
      }
      return;
    }
    applyReset();
  }

  function teardownPeer() {
    try {
      peer?.destroy();
    } catch {
      /* ignore */
    }
    peer = null;
    hostConn = null;
    guestConns.clear();
  }

  function wireConn(conn, role) {
    conn.on("data", (raw) => {
      let msg = raw;
      if (typeof raw === "string") {
        try {
          msg = JSON.parse(raw);
        } catch {
          return;
        }
      }
      if (role === "host" && msg.type === "hello") {
        if (seat == null) seat = 0;
        if (![...guestConns.values()].some((c) => c !== conn && c.seat === 1)) {
          conn.seat = 1;
        } else {
          conn.seat = "tv";
        }
        conn.send(
          JSON.stringify({
            type: "welcome",
            seat: conn.seat,
            publicState: bout ? Rules.publicBout(bout, tuning) : null,
            setup,
            room: roomCode,
          })
        );
        setStatus(`Guest joined · ${guestConns.size} linked`, "ok");
        return;
      }
      if (role === "host" && msg.type === "intent") {
        const actorSeat = conn.seat;
        if (actorSeat !== 0 && actorSeat !== 1 && !tableControl) return;
        const intent = msg.intent || {};
        if (intent.type === "reset") {
          if (actorSeat === "tv") return;
          applyReset();
          return;
        }
        if (intent.slot != null && intent.slot !== actorSeat && actorSeat !== "tv") return;
        if (intent.type === "choose-order" && bout?.initiativeWinner !== actorSeat) return;
        const result = Rules.applyIntent(bout, tuning, intent);
        if (!result.ok && result.error) setStatus(result.error, "warn");
        else if (result.note) setStatus(result.note, "warn");
        afterHostChange();
        return;
      }
      if (role === "guest" && (msg.type === "welcome" || msg.type === "state")) {
        if (msg.seat === 0 || msg.seat === 1) seat = msg.seat;
        applyRemote({ type: "state", publicState: msg.publicState, setup: msg.setup, room: msg.room });
        setStatus(seat === "tv" ? "Watching as guest" : `Linked as ${setup[seat]?.name || "warrior"}`, "ok");
      }
    });
    conn.on("close", () => {
      if (role === "host") {
        guestConns.delete(conn.peer);
        setStatus("A phone left the room. Host stays live.", "warn");
      } else {
        setStatus("Lost the host. Rejoin with the room code.", "bad");
      }
    });
  }

  function startHostPeer(code) {
    return new Promise((resolve, reject) => {
      if (typeof Peer === "undefined") {
        reject(new Error("PeerJS unavailable"));
        return;
      }
      peer = new Peer(peerIdFor(code));
      peer.on("open", (id) => resolve(id));
      peer.on("connection", (conn) => {
        guestConns.set(conn.peer, conn);
        wireConn(conn, "host");
      });
      peer.on("error", (err) => {
        if (err?.type === "unavailable-id") {
          try {
            peer.destroy();
          } catch {
            /* ignore */
          }
          peer = new Peer();
          peer.on("open", (id) => resolve(id));
          peer.on("connection", (conn) => {
            guestConns.set(conn.peer, conn);
            wireConn(conn, "host");
          });
          peer.on("error", reject);
        } else {
          reject(err);
        }
      });
    });
  }

  function joinHostPeer(code) {
    return new Promise((resolve, reject) => {
      if (typeof Peer === "undefined") {
        reject(new Error("PeerJS unavailable"));
        return;
      }
      const timer = setTimeout(() => reject(new Error("Join timed out")), 12000);
      peer = new Peer();
      peer.on("open", () => {
        hostConn = peer.connect(peerIdFor(code), { reliable: true });
        hostConn.on("open", () => {
          wireConn(hostConn, "guest");
          hostConn.send(JSON.stringify({ type: "hello" }));
          clearTimeout(timer);
          resolve();
        });
        hostConn.on("error", (err) => {
          clearTimeout(timer);
          reject(err);
        });
      });
      peer.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  function renderGm() {
    const form = $("#gm-form");
    const rows = [];
    const scalars = [
      ["hpStart", "Starting HP"],
      ["staminaStart", "Starting Stamina"],
      ["staminaGreenMin", "Green band minimum"],
      ["staminaYellowMin", "Yellow band minimum"],
      ["shieldDefense", "Shield defense"],
      ["moveStaminaPerHex", "Stamina per hex moved"],
      ["reactionStamina", "Reaction Stamina"],
      ["reactionTarget", "Reaction target (d10)"],
      ["restStamina", "Rest Stamina recovery"],
      ["restInitiative", "Rest Initiative recovery"],
      ["moveInitPerHex", "Initiative lost per hex"],
      ["attackInitFull", "Initiative lost, full attack"],
      ["attackInitWeak", "Initiative lost, weak attack"],
      ["flankAttackBonus", "Flank attack bonus"],
      ["rearAttackBonus", "Rear attack bonus"],
      ["weakAttackPenalty", "Weak attack penalty"],
    ];
    for (const [key, label] of scalars) {
      rows.push(`<label>${label}<input type="number" name="${key}" value="${tuning[key]}"></label>`);
    }
    for (const armor of Object.values(tuning.armor)) {
      rows.push(`<h3>${armor.label} armor</h3>`);
      rows.push(`<label>Move<input type="number" name="armor.${armor.id}.move" value="${armor.move}"></label>`);
      rows.push(`<label>Defense<input type="number" name="armor.${armor.id}.defense" value="${armor.defense}"></label>`);
      rows.push(`<label>Starting Initiative<input type="number" name="armor.${armor.id}.initStart" value="${armor.initStart}"></label>`);
      rows.push(`<label>End-of-turn Initiative tax<input type="number" name="armor.${armor.id}.initPenalty" value="${armor.initPenalty}"></label>`);
    }
    for (const weapon of Object.values(tuning.weapons)) {
      rows.push(`<h3>${weapon.label}</h3>`);
      rows.push(`<label>Full damage<input type="number" name="weapons.${weapon.id}.fullDamage" value="${weapon.fullDamage}"></label>`);
      rows.push(`<label>Weak damage<input type="number" name="weapons.${weapon.id}.weakDamage" value="${weapon.weakDamage}"></label>`);
      rows.push(`<label>Full Stamina<input type="number" name="weapons.${weapon.id}.fullStamina" value="${weapon.fullStamina}"></label>`);
      rows.push(`<label>Weak Stamina<input type="number" name="weapons.${weapon.id}.weakStamina" value="${weapon.weakStamina}"></label>`);
      rows.push(`<label>Attack bonus<input type="number" name="weapons.${weapon.id}.attack" value="${weapon.attack}"></label>`);
      rows.push(`<label>Parry bonus<input type="number" name="weapons.${weapon.id}.parryBonus" value="${weapon.parryBonus}"></label>`);
      rows.push(`<label>Parry Stamina<input type="number" name="weapons.${weapon.id}.parryStamina" value="${weapon.parryStamina}"></label>`);
      rows.push(`<label>Extra damage vs Heavy<input type="number" name="weapons.${weapon.id}.vsHeavy" value="${weapon.vsHeavy}"></label>`);
    }
    form.innerHTML = rows.join("");
  }

  function readGmForm() {
    const next = Rules.clone(tuning);
    const data = new FormData($("#gm-form"));
    for (const [name, raw] of data.entries()) {
      const value = Number(raw);
      if (!Number.isFinite(value)) continue;
      const parts = name.split(".");
      if (parts.length === 1) next[parts[0]] = value;
      else if (parts.length === 3) next[parts[0]][parts[1]][parts[2]] = value;
    }
    return next;
  }

  function openGm() {
    renderGm();
    gmDrawer.hidden = false;
    gmVeil.hidden = false;
  }

  function closeGm() {
    gmDrawer.hidden = true;
    gmVeil.hidden = true;
  }

  document.body.addEventListener("click", (ev) => {
    const t = ev.target.closest("button");
    if (!t) return;

    if (t.dataset.setupArmor) {
      const [slot, id] = t.dataset.setupArmor.split(":");
      setup[slot].armor = id;
      renderSetup();
      return;
    }
    if (t.dataset.setupWeapon) {
      const [slot, id] = t.dataset.setupWeapon.split(":");
      setup[slot].weapon = id;
      if (weaponDisablesShield(id)) setup[slot].shield = false;
      renderSetup();
      return;
    }
    if (t.dataset.setupShield != null) {
      const slot = Number(t.dataset.setupShield);
      if (!weaponDisablesShield(setup[slot].weapon)) setup[slot].shield = !setup[slot].shield;
      renderSetup();
      return;
    }
    if (t.dataset.order) {
      sendIntent({ type: "choose-order", goFirst: t.dataset.order === "first" });
      return;
    }
    if (t.dataset.arc) {
      sendIntent({ type: "combat-arc", arc: t.dataset.arc });
      return;
    }
    if (t.dataset.style) {
      if (t.disabled) return;
      sendIntent({ type: "combat-style", style: t.dataset.style });
      return;
    }
    if (t.dataset.atkDie) {
      sendIntent({ type: "combat-dice", attackDie: Number(t.dataset.atkDie) });
      return;
    }
    if (t.dataset.defDie) {
      sendIntent({ type: "combat-dice", defendDie: Number(t.dataset.defDie) });
      return;
    }
    if (t.dataset.reactDie) {
      pendingDie.react = Number(t.dataset.reactDie);
      render();
      return;
    }
    const id = t.id;
    if (id === "btn-move-minus") {
      movePick = Math.max(1, movePick - 1);
      render();
    } else if (id === "btn-move-plus") {
      const state = viewState();
      const max = affordFor(state.active).moveMax || 1;
      movePick = Math.min(max, movePick + 1);
      render();
    } else if (id === "btn-move") {
      sendIntent({ type: "move", slot: viewState().active, hexes: movePick });
    } else if (id === "btn-full") {
      sendIntent({ type: "attack", slot: viewState().active, style: "full" });
    } else if (id === "btn-weak") {
      sendIntent({ type: "attack", slot: viewState().active, style: "weak" });
    } else if (id === "btn-rest") {
      sendIntent({ type: "rest", slot: viewState().active });
    } else if (id === "btn-parry") {
      if (t.disabled) return;
      const on = viewState().pendingCombat?.parry;
      sendIntent({ type: "parry", on: !on });
    } else if (id === "btn-roll-atk") {
      sendIntent({ type: "combat-dice", attackDie: Rules.d(10) });
    } else if (id === "btn-roll-def") {
      sendIntent({ type: "combat-dice", defendDie: Rules.d(10) });
    } else if (id === "btn-accept") {
      sendIntent({ type: "resolve-combat" });
    } else if (id === "btn-roll-react") {
      pendingDie.react = Rules.d(10);
      render();
    } else if (id === "btn-react") {
      const state = viewState();
      sendIntent({
        type: "react",
        slot: state.pendingReaction.defender,
        die: pendingDie.react || Rules.d(10),
        approachDir: null,
      });
      pendingDie.react = null;
    } else if (id === "btn-skip-react") {
      sendIntent({ type: "skip-reaction" });
    }
  });

  document.body.addEventListener("input", (ev) => {
    const t = ev.target;
    if (t.dataset.setupName != null) {
      setup[Number(t.dataset.setupName)].name = t.value;
    }
  });

  $("#btn-local").addEventListener("click", () => {
    mode = "local";
    seat = null;
    tableControl = true;
    roomCode = null;
    openChannel();
    setStatus("Local bout on this device.", "ok");
    showSetup();
  });

  $("#btn-host").addEventListener("click", async () => {
    mode = "host";
    seat = 0;
    tableControl = true;
    roomCode = makeRoomCode();
    openChannel();
    showSetup();
    setStatus(`Opening room ${roomCode}…`, "warn");
    try {
      await startHostPeer(roomCode);
      setStatus(`Hosting ${roomCode}. Share the code or Copy link. Table control is on.`, "ok");
    } catch (err) {
      setStatus(`Room ${roomCode} is local-only until PeerJS connects. ${err.message || ""}`.trim(), "warn");
    }
    renderSetup();
  });

  $("#btn-join").addEventListener("click", async () => {
    const code = ($("#join-code").value || "").trim().toUpperCase();
    if (code.length !== 4) {
      setStatus("Enter a 4-letter room code.", "warn");
      return;
    }
    mode = "guest";
    tableControl = false;
    roomCode = code;
    setStatus(`Joining ${code}…`, "warn");
    try {
      await joinHostPeer(code);
      setStatus(`Joined ${code}. Waiting for the host.`, "ok");
    } catch (err) {
      setStatus(`Could not join ${code}. ${err.message || "Check the code and that the host tab is open."}`, "bad");
    }
  });

  $("#btn-start").addEventListener("click", () => {
    if (mode === "guest") return;
    startBout();
  });

  $("#btn-back-lobby").addEventListener("click", resetToLobby);
  resetBtn.addEventListener("click", openResetModal);
  $("#btn-reset-cancel").addEventListener("click", closeResetModal);
  $("#btn-reset-confirm").addEventListener("click", confirmReset);
  resetVeil.addEventListener("click", closeResetModal);
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && !resetModal.hidden) closeResetModal();
  });
  $("#btn-copy-setup").addEventListener("click", () => copyLink(roomCode));
  $("#btn-copy-play").addEventListener("click", () => copyLink(roomCode));
  $("#btn-tv").addEventListener("click", () => {
    const url = new URL("tv.html", location.href);
    if (roomCode) url.searchParams.set("room", roomCode);
    else url.searchParams.set("local", "1");
    window.open(url.toString(), "skirmish-tv");
  });
  $("#btn-gm").addEventListener("click", openGm);
  $("#btn-gm-close").addEventListener("click", closeGm);
  gmVeil.addEventListener("click", closeGm);
  $("#gm-form").addEventListener("submit", (ev) => {
    ev.preventDefault();
    tuning = Rules.mergeTuning(readGmForm());
    Rules.saveTuning(tuning);
    closeGm();
    setStatus("GM tuning saved on this device.", "ok");
    if (bout) afterHostChange();
    else renderSetup();
  });
  $("#btn-gm-reset").addEventListener("click", () => {
    tuning = Rules.resetTuning();
    renderGm();
    setStatus("GM tuning restored to defaults.", "ok");
  });

  function bootFromQuery() {
    const params = new URLSearchParams(location.search);
    const room = (params.get("room") || "").toUpperCase();
    if (room.length === 4) {
      $("#join-code").value = room;
      $("#btn-join").click();
      return;
    }
    const saved = loadLocal();
    if (saved?.bout) {
      mode = "local";
      tableControl = true;
      tuning = Rules.mergeTuning(saved.tuning || tuning);
      setup = saved.setup || setup;
      bout = saved.bout;
      openChannel();
      setStatus("Restored the local bout.", "ok");
      afterHostChange();
    }
  }

  openChannel();
  bootFromQuery();
})();

