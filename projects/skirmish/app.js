(() => {
  const Rules = window.SkirmishRules;
  const LOCAL_KEY = "skirmish-local-bout-v2";
  const LOCAL_KEY_V1 = "skirmish-local-bout-v1";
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
  let tuning = Rules.loadTuning();
  let setup = Rules.defaultSetup(tuning);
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
  const UNDO_LIMIT = 40;
  const UNDO_TYPES = new Set([
    "choose-order",
    "choose-actor",
    "move",
    "melee-move",
    "attack",
    "choose-target",
    "resolve-combat",
    "rest",
  ]);
  let undoStack = [];
  let remoteCanUndo = false;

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
    localStorage.setItem(LOCAL_KEY, JSON.stringify({ setup, bout, tuning, undoStack }));
  }

  function loadLocal() {
    try {
      const current = JSON.parse(localStorage.getItem(LOCAL_KEY) || "null");
      if (current) return current;
      return JSON.parse(localStorage.getItem(LOCAL_KEY_V1) || "null");
    } catch {
      return null;
    }
  }

  function viewState() {
    if (mode === "guest") return publicState;
    if (!bout) return null;
    return Rules.publicBout(bout, tuning);
  }

  function warriorBySlot(state, slot) {
    return (state?.warriors || []).find((w) => w.slot === slot) || state?.warriors?.[slot] || null;
  }

  function sideOf(state, slot) {
    const warrior = warriorBySlot(state, slot);
    if (warrior && (warrior.side === 0 || warrior.side === 1)) return warrior.side;
    return slot === 1 ? 1 : 0;
  }

  function canControlSide(side) {
    if (mode === "guest") return seat === side;
    if (mode === "host" && !tableControl) return seat === side;
    return true;
  }

  function canControl(slot) {
    return canControlSide(sideOf(viewState(), slot));
  }

  function canChooseOrder() {
    const state = viewState();
    if (!state || state.phase !== "choose-order") return false;
    if (mode === "local" || tableControl) return true;
    const holder = initiativeHolder(state);
    return holder ? seat === holder.side : seat === state.initiativeWinner;
  }

  function sideWarriors(state, side) {
    return (state.warriors || []).filter((w) => w.side === side);
  }

  function livingOpponents(state, slot) {
    const side = sideOf(state, slot);
    return (state.warriors || []).filter((w) => w.side !== side && w.hp > 0);
  }

  function initiativeHolder(state) {
    const holder = state.initiativeWarrior != null ? warriorBySlot(state, state.initiativeWarrior) : null;
    if (holder && holder.hp > 0) return holder;
    const nextSlot = orderSlots(state).find((slot) => {
      const warrior = warriorBySlot(state, slot);
      return warrior && warrior.hp > 0;
    });
    if (nextSlot != null) return warriorBySlot(state, nextSlot);
    return (state.warriors || []).find((w) => w.hp > 0 && w.side === state.initiativeWinner)
      || (state.warriors || []).find((w) => w.hp > 0)
      || state.warriors[0];
  }

  function winnerLabel(state) {
    if (state.winner == null) return "Both sides fall";
    const living = (state.warriors || []).filter((w) => w.side === state.winner);
    if (living.length === 1 && (state.warriors || []).filter((w) => w.side === state.winner).length === 1) {
      return `${living[0].name} wins`;
    }
    return `${Rules.sideLabel(state.winner)} wins`;
  }

  function canUndoNow() {
    if (mode === "guest") return remoteCanUndo;
    return undoStack.length > 0;
  }

  function pushUndo(snapshot) {
    undoStack.push(snapshot);
    if (undoStack.length > UNDO_LIMIT) undoStack.shift();
  }

  function clearUndo() {
    undoStack = [];
    remoteCanUndo = false;
  }

  function applyUndo() {
    if (mode === "guest") {
      if (hostConn?.open) hostConn.send(JSON.stringify({ type: "intent", intent: { type: "undo" } }));
      return;
    }
    if (!undoStack.length) return;
    bout = Rules.normalizeBout(undoStack.pop(), tuning);
    afterHostChange();
    setStatus("Stepped back to the previous action.", "ok");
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
    if (intent?.type === "undo") {
      applyUndo();
      return;
    }
    if (!bout) return;
    const snapshot = UNDO_TYPES.has(intent?.type) ? Rules.clone(bout) : null;
    const result = Rules.applyIntent(bout, tuning, intent);
    if (!result.ok && result.error) setStatus(result.error, "warn");
    else if (result.note) setStatus(result.note, "warn");
    if (result.ok && snapshot) pushUndo(snapshot);
    afterHostChange();
  }

  function afterHostChange() {
    if (bout) bout = Rules.normalizeBout(bout, tuning);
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
      canUndo: undoStack.length > 0,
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
    if (msg.setup) setup = Rules.normalizeSetup(msg.setup, tuning);
    if (msg.room) roomCode = msg.room;
    if ("canUndo" in msg) remoteCanUndo = Boolean(msg.canUndo);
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

  function setupSideKey(side) {
    return side === 1 ? "blue" : "red";
  }

  function renderWarriorCard(side, index, spec) {
    spec.armor = Rules.canonicalArmorId(tuning, spec.armor);
    const twoHand = weaponDisablesShield(spec.weapon);
    if (twoHand) spec.shield = false;
    const name = Rules.warriorName(side, index);
    const selectedWeapon = tuning.weapons[spec.weapon] || {};
    return `
        <article class="warrior-card slot-${side}">
          <h3>${name}</h3>
          <div class="field">Armor
            <div class="chip-row">
              ${["heavy", "medium"]
                .map(
                  (id) =>
                    `<button type="button" class="chip" data-setup-armor="${side}:${index}:${id}" aria-pressed="${spec.armor === id}">${tuning.armor[id].label}</button>`
                )
                .join("")}
            </div>
          </div>
          <div class="field">Weapon
            <div class="chip-row">
              ${Object.values(tuning.weapons)
                .map(
                  (wp) =>
                    `<button type="button" class="chip" data-setup-weapon="${side}:${index}:${wp.id}" aria-pressed="${spec.weapon === wp.id}">${wp.label}</button>`
                )
                .join("")}
            </div>
            <p class="weapon-detail">Special: ${escapeHtml(selectedWeapon.special || "None")}</p>
            ${
              selectedWeapon.parry
                ? `<p class="weapon-detail">Parry: ${escapeHtml(parryHint(selectedWeapon))}</p>`
                : ""
            }
            ${
              shieldAttackHint(selectedWeapon)
                ? `<p class="weapon-detail">${escapeHtml(shieldAttackHint(selectedWeapon))}</p>`
                : ""
            }
          </div>
          <div class="field">Shield
            <div class="chip-row">
              <button type="button" class="chip" data-setup-shield="${side}:${index}" aria-pressed="${spec.shield && !twoHand}" ${twoHand ? "disabled" : ""}>${
                twoHand ? "Shield unavailable" : spec.shield ? "Shield ready" : "No shield"
              }</button>
            </div>
          </div>
        </article>`;
  }

  function renderSideSetup(side) {
    const key = setupSideKey(side);
    const list = setup[key];
    const label = Rules.sideLabel(side);
    return `
      <section class="side-setup slot-${side}">
        <div class="side-setup-head">
          <h3>${label}</h3>
          <div class="count-row" role="group" aria-label="${label} warrior count">
            ${[1, 2, 3, 4, 5]
              .map(
                (n) =>
                  `<button type="button" class="chip count-chip" data-setup-count="${side}:${n}" aria-pressed="${list.length === n}">${n}</button>`
              )
              .join("")}
          </div>
        </div>
        <div class="warrior-setup">
          ${list.map((spec, index) => renderWarriorCard(side, index, spec)).join("")}
        </div>
      </section>`;
  }

  function renderSetup() {
    setup = Rules.normalizeSetup(setup, tuning);
    const root = $("#setup-cards");
    root.innerHTML = `${renderSideSetup(0)}${renderSideSetup(1)}`;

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

  function fighterCard(state, w) {
    const active = state.active === w.slot ? "active" : "";
    const acted = state.acted?.[w.slot] && w.hp > 0 ? "acted" : "";
    const afford = state.affordances?.[w.slot];
    const moveShown =
      state.active === w.slot && afford
        ? afford.moveMax
        : w.staminaBand === "red"
          ? Math.min(1, w.moveMax)
          : w.moveMax;
    return `
        <article class="fighter slot-${w.side} band-${w.staminaBand} ${active} ${acted}">
          <div class="fighter-head">
            <div>
              <p class="slot-label">${escapeHtml(Rules.sideLabel(w.side))}</p>
              <h3>${escapeHtml(w.name)}</h3>
              <p class="loadout">${w.armorLabel} · ${w.weaponLabel}${w.shield ? " · Shield" : " · No shield"}</p>
              <p class="weapon-special">Special: ${escapeHtml(w.weaponSpecial || tuning.weapons[w.weapon]?.special || "None")}</p>
              ${
                tuning.weapons[w.weapon]?.parry
                  ? `<p class="weapon-special">Parry: ${escapeHtml(parryHint(tuning.weapons[w.weapon]))}</p>`
                  : ""
              }
              ${
                shieldAttackHint(tuning.weapons[w.weapon])
                  ? `<p class="weapon-special">${escapeHtml(shieldAttackHint(tuning.weapons[w.weapon]))}</p>`
                  : ""
              }
            </div>
            <span class="stamina-pill ${w.staminaBand}">${w.staminaLabel}</span>
          </div>
          <div class="hp-row" aria-label="${w.hp} hit points">${pips(w.hp, w.hpStart)}</div>
          <p class="facing-line">Move up to ${moveShown}${state.acted?.[w.slot] && w.hp > 0 ? " · Acted" : ""}</p>
        </article>`;
  }

  function orderSlots(state) {
    return Array.isArray(state.activationOrder) ? state.activationOrder : [];
  }

  function livingOrderSlots(state) {
    return orderSlots(state).filter((slot) => {
      const warrior = warriorBySlot(state, slot);
      return warrior && warrior.hp > 0;
    });
  }

  function renderOrderStrip(state) {
    const order = livingOrderSlots(state);
    if (!order.length) return "";
    const chips = order
      .map((slot, index) => {
        const warrior = warriorBySlot(state, slot);
        if (!warrior) return "";
        const current = state.active === slot || (state.phase === "choose-order" && index === 0);
        const acted = Boolean(state.acted?.[slot]);
        const classes = [
          "order-chip",
          `slot-${warrior.side}`,
          `band-${warrior.staminaBand}`,
          current ? "current" : "",
          acted ? "acted" : "",
        ]
          .filter(Boolean)
          .join(" ");
        return `<li class="${classes}"><span class="order-index">${index + 1}</span>${escapeHtml(warrior.name)}</li>`;
      })
      .join("");
    const tieNote = state.initiativeTied
      ? `<p class="hint order-tie">Initiative tied after modifiers. Tied warriors were ordered at random.</p>`
      : "";
    return `
      <section class="order-strip panel" aria-label="Initiative order">
        <p class="label">Initiative order</p>
        <ol class="order-list">${chips}</ol>
        ${tieNote}
        <p class="hint">Exact Initiative stays hidden. Each living warrior takes their own place in this order.</p>
      </section>`;
  }

  function renderFighters(state) {
    $("#fighters").innerHTML = `${renderOrderStrip(state)}${[0, 1]
      .map((side) => {
        const list = sideWarriors(state, side);
        return `
        <section class="side-roster slot-${side}">
          <h3 class="side-title">${Rules.sideLabel(side)}</h3>
          <div class="side-fighters count-${list.length}">
            ${list.map((w) => fighterCard(state, w)).join("")}
          </div>
        </section>`;
      })
      .join("")}`;
  }

  function affordFor(slot) {
    if (mode !== "guest" && bout) return Rules.affordances(bout, tuning, slot);
    const state = viewState();
    if (state?.affordances?.[slot]) return state.affordances[slot];
    const w = warriorBySlot(state, slot);
    const weapon = tuning.weapons[w.weapon];
    const acting = state.phase === "act" && state.active === slot && w.hp > 0;
    const pending = state.pendingCombat;
    const inCombatAttack = state.phase === "combat" && pending?.attacker === slot && w.hp > 0;
    const spent = w.staminaBand === "red";
    const moveMax = spent ? (state.movedThisAction ? 0 : Math.min(1, w.moveMax || 0)) : w.moveMax;
    return {
      moveMax,
      canMove: acting && !state.attackedThisAction && moveMax > 0,
      canMeleeMove: acting && !state.attackedThisAction && moveMax > 0,
      canFace: acting && !state.attackedThisAction,
      canFullAttack: !spent && ((acting && !state.attackedThisAction) || inCombatAttack),
      canRest: acting,
      canParry: Boolean(weapon?.parry) && pending?.defender === slot && pending?.arc === "front",
    };
  }

  function spentHint(actor, afford, movedThisAction) {
    if (!actor || actor.staminaBand !== "red") return "";
    if (movedThisAction || !afford?.canMove) {
      return `${actor.name} is Spent. They cannot attack, cannot move further this activation, and must Rest.`;
    }
    return `${actor.name} is Spent. They can move at most 1 hex, cannot attack, and must Rest.`;
  }

  function renderActions(state) {
    const title = $("#action-title");
    const hint = $("#action-hint");
    const body = $("#action-body");
    $("#turn-label").textContent = String(state.turn);
    $("#phase-label").textContent = phaseName(state);
    hint.hidden = false;

    if (state.phase === "ended") {
      title.textContent = winnerLabel(state);
      hint.textContent = "Start a new bout from the lobby when the table is ready.";
      body.innerHTML = `<button type="button" class="cta" id="btn-new">New bout</button>`;
      $("#btn-new")?.addEventListener("click", resetToLobby);
      return;
    }

    if (state.phase === "initiative" || state.phase === "choose-order") {
      const winner = initiativeHolder(state);
      const order = livingOrderSlots(state)
        .map((slot) => warriorBySlot(state, slot)?.name)
        .filter(Boolean);
      title.textContent = `${winner.name} is first in the Initiative order`;
      hint.textContent = order.length
        ? `Exact Initiative stays hidden. Order: ${order.join(" → ")}. ${winner.name} may go first or defer to the end of this turn.`
        : "Exact Initiative stays hidden. Each living warrior rolled their own Initiative.";
      if (canChooseOrder()) {
        body.innerHTML = `
          <div class="action-grid">
            <button type="button" class="cta" data-order="first">Go First</button>
            <button type="button" class="cta secondary" data-order="defer">Defer</button>
          </div>`;
      } else {
        body.innerHTML = `<p class="hint">Waiting for ${escapeHtml(winner.name)} to choose.</p>`;
      }
      return;
    }

    if (state.phase === "choose-target" && state.pendingTarget) {
      const attacker = warriorBySlot(state, state.pendingTarget.attacker);
      const foes = livingOpponents(state, attacker.slot);
      const arc = Rules.normalizeArc ? Rules.normalizeArc(state.pendingTarget.arc) : state.pendingTarget.arc || "front";
      const arcName = Rules.arcLabel ? Rules.arcLabel(arc) : arc === "flank" ? "Flank" : arc === "rear" ? "Rear" : "Front";
      title.textContent = `${attacker.name} chooses a target`;
      hint.textContent = `Pick which living opposing warrior to strike with a ${arcName} attack. The app then rolls Attack and Defense.`;
      if (!canControl(attacker.slot)) {
        body.innerHTML = `<p class="hint">Waiting on ${escapeHtml(attacker.name)} to choose a target.</p>`;
        return;
      }
      body.innerHTML = `
        <div class="pick-grid">
          ${foes
            .map(
              (w) =>
                `<button type="button" class="cta pick-btn band-${w.staminaBand}" data-choose-target="${w.slot}">${escapeHtml(w.name)} · ${escapeHtml(w.staminaLabel)}</button>`
            )
            .join("")}
        </div>`;
      return;
    }

    if (state.phase === "combat" && state.pendingCombat) {
      renderCombat(state);
      return;
    }

    const slot = state.active;
    const actor = warriorBySlot(state, slot);
    if (!actor) {
      title.textContent = "Waiting";
      hint.textContent = "The Initiative order is set. Exact Initiative stays hidden.";
      body.innerHTML = "";
      return;
    }
    const remaining = livingOrderSlots(state)
      .filter((orderSlot) => !state.acted?.[orderSlot] && orderSlot !== slot)
      .map((orderSlot) => warriorBySlot(state, orderSlot).name);
    title.textContent = `${actor.name} acts`;
    const affordPreview = affordFor(slot);
    const spentNote = spentHint(actor, affordPreview, state.movedThisAction);
    const baseHint = remaining.length
      ? `Move, Move Melee, strike, or rest. Next in Initiative order: ${remaining.join(", ")}. Atk is Front, Atk Flank is +2 Attack with no Shield or Parry, and Atk Rear is +3 Attack with no Shield or Parry. Facing and adjacency stay on the table. Partial movement is allowed when wind is short.`
      : "Move, Move Melee, strike, or rest. Atk is Front, Atk Flank is +2 Attack with no Shield or Parry, and Atk Rear is +3 Attack with no Shield or Parry. Facing and adjacency stay on the table. Partial movement is allowed when wind is short.";
    hint.textContent = baseHint;
    if (!canControl(slot)) {
      body.innerHTML = `${spentNote ? `<p class="spent-hint">${escapeHtml(spentNote)}</p>` : ""}<p class="hint">Waiting on ${escapeHtml(actor.name)}.</p>`;
      return;
    }
    const afford = affordPreview;
    movePick = Math.min(Math.max(1, movePick), Math.max(1, afford.moveMax || 1));
    body.innerHTML = `
      ${spentNote ? `<p class="spent-hint">${escapeHtml(spentNote)}</p>` : ""}
      <p class="label">Move hexes</p>
      <div class="stepper">
        <button type="button" class="ghost" id="btn-move-minus">−</button>
        <output id="move-out">${afford.moveMax ? movePick : 0}</output>
        <button type="button" class="ghost" id="btn-move-plus">+</button>
      </div>
      <div class="action-grid">
        <button type="button" class="cta move" id="btn-move" ${afford.canMove ? "" : "disabled"}>Move</button>
        <button type="button" class="cta move" id="btn-melee-move" ${afford.canMeleeMove ? "" : "disabled"}>Move Melee</button>
        <button type="button" class="cta atk" data-arc-attack="front" ${afford.canFullAttack ? "" : "disabled"}>Atk</button>
        <button type="button" class="cta atk" data-arc-attack="flank" ${afford.canFullAttack ? "" : "disabled"}>Atk Flank</button>
        <button type="button" class="cta atk" data-arc-attack="rear" ${afford.canFullAttack ? "" : "disabled"}>Atk Rear</button>
        <button type="button" class="cta rest" id="btn-rest" ${afford.canRest ? "" : "disabled"}>Rest</button>
      </div>`;
  }

  function renderCombat(state) {
    const pending = state.pendingCombat;
    const attacker = warriorBySlot(state, pending.attacker);
    const defender = warriorBySlot(state, pending.defender);
    const arc = pending.arc || "front";
    const arcSuffix = arc === "flank" || arc === "rear" ? ` (${arc === "flank" ? "Flank" : "Rear"})` : "";
    $("#action-title").textContent = `Melee: ${attacker.name} strikes ${defender.name}${arcSuffix}`;
    const hint = $("#action-hint");
    hint.textContent = "";
    hint.hidden = true;
    $("#action-body").innerHTML = `
      <div class="roll-readouts" aria-live="polite">
        <div class="roll-readout">
          <p class="label">Attack Roll</p>
          <output class="roll-value" aria-label="${escapeHtml(attacker.name)} Attack Roll">${pending.attackDie || "—"}</output>
        </div>
        <div class="roll-readout">
          <p class="label">Defense Roll</p>
          <output class="roll-value" aria-label="${escapeHtml(defender.name)} Defense Roll">${pending.defendDie || "—"}</output>
        </div>
      </div>
      ${combatTotalsBox(state, pending)}`;
  }

  function parryHint(weapon) {
    if (!weapon || !weapon.parry) return "No parry";
    const chance = Rules.parryChanceOf
      ? Rules.parryChanceOf(weapon)
      : Math.max(0, Number(weapon.parryChance) || 0);
    const bonus = Number(weapon.parryBonus) || 0;
    if (chance > 0 && chance < 100) {
      return `${chance}% chance of +${bonus} Def`;
    }
    return `+${bonus} Defense`;
  }

  function shieldAttackHint(weapon) {
    const bonus = Rules.shieldAttackBonusOf
      ? Rules.shieldAttackBonusOf(weapon)
      : Number(weapon && weapon.shieldAttackBonus) || 0;
    if (!bonus) return "";
    return `+${bonus} Attack vs shields`;
  }

  function combatPreviewFor(state, pending) {
    if (pending.preview) return pending.preview;
    if (mode !== "guest" && bout) return Rules.combatPreview(bout, tuning, bout.pendingCombat || pending);
    const mods = pending.modifiers || { attackMods: [], defendMods: [], attackBonus: 0, defendBonus: 0 };
    const attacker = warriorBySlot(state, pending.attacker);
    const defender = warriorBySlot(state, pending.defender);
    const weapon = tuning.weapons[attacker.weapon] || {};
    const attackDie = pending.attackDie || null;
    const defendDie = pending.defendDie || null;
    const ready = Boolean(attackDie && defendDie);
    const attackTotal = ready ? attackDie + (mods.attackBonus || 0) : null;
    const defendTotal = ready ? defendDie + (mods.defendBonus || 0) : null;
    const defWeapon = tuning.weapons[defender.weapon] || {};
    const parryChance = Rules.parryChanceOf
      ? Rules.parryChanceOf(defWeapon)
      : defWeapon.parry
        ? Math.max(0, Number(defWeapon.parryChance) || 0)
        : 0;
    const parryDie = pending.parryDie || null;
    const parrying = Boolean(defWeapon.parry && pending.arc === "front");
    const parrySucceeded = Boolean(
      parrying &&
        (Rules.parrySucceeds
          ? Rules.parrySucceeds(parryDie, parryChance)
          : parryChance >= 100 || (parryDie && parryDie <= parryChance))
    );
    const parryBonusApplied = parrySucceeded ? Number(defWeapon.parryBonus) || 0 : 0;
    const outcome = ready
      ? Rules.combatOutcome(attackTotal, defendTotal)
      : { hit: null, margin: 0, damage: 0 };
    return {
      attackDie,
      defendDie,
      parryDie,
      ready,
      attackMods: mods.attackMods || [],
      defendMods: mods.defendMods || [],
      attackTotal,
      defendTotal,
      hit: outcome.hit,
      style: pending.style,
      weaponLabel: weapon.label || attacker.weaponLabel,
      weaponSpecial: weapon.special || attacker.weaponSpecial || "None",
      parry: parrying,
      parryChance,
      parrySucceeded,
      parryBonusApplied,
      defenderWeaponLabel: defWeapon.label || defender.weaponLabel,
      margin: outcome.margin,
      damage: outcome.damage,
      defenderName: defender.name,
      defenderHp: defender.hp,
      hpAfter: Math.max(0, defender.hp - (outcome.damage || 0)),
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
      const shown = mod.id === "parry" ? (mod.value >= 0 ? `+${mod.value}` : String(mod.value)) : fmt(mod.value);
      rows.push(`<li><span>${escapeHtml(modLabel(mod))}</span><strong>${shown}</strong></li>`);
    }
    return rows.join("");
  }

  function resultSummary(preview) {
    if (!preview.ready) {
      return `<p class="totals-wait">Waiting for the Attack Roll and Defense Roll to show Hit or Miss, damage, and remaining HP.</p>`;
    }
    if (preview.hit) {
      return `
        <p class="totals-callout hit">Hit — ${escapeHtml(preview.defenderName)} takes damage</p>
        <ul class="totals-lines">
          <li><span>Margin: Attack − Defense</span><strong>${preview.attackTotal} − ${preview.defendTotal} = ${preview.margin}</strong></li>
          <li class="totals-sum"><span>Damage</span><strong>${preview.damage}</strong></li>
          <li class="totals-sum"><span>${escapeHtml(preview.defenderName)} HP</span><strong>${preview.defenderHp} → ${preview.hpAfter}</strong></li>
        </ul>`;
    }
    return `
      <p class="totals-callout miss">Miss — ${escapeHtml(preview.defenderName)} turns the blow</p>
      <ul class="totals-lines">
        <li><span>Attack must beat Defense</span><strong>${preview.attackTotal} vs ${preview.defendTotal}</strong></li>
        <li><span>Margin: Attack − Defense</span><strong>0</strong></li>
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
        <h3>Melee Results</h3>
        ${resultSummary(preview)}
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
        <button type="button" class="cta" id="btn-accept" ${preview.ready ? "" : "disabled"}>Accept</button>
      </section>`;
  }

  function fmt(n) {
    return n > 0 ? `+${n}` : String(n);
  }

  function phaseName(state) {
    if (state.phase === "choose-order") return "Initiative";
    if (state.phase === "choose-actor") {
      const next = livingOrderSlots(state).find((slot) => !state.acted?.[slot]);
      const warrior = next != null ? warriorBySlot(state, next) : null;
      return warrior ? `${warrior.name} next` : "Initiative";
    }
    if (state.phase === "choose-target") return "Choose target";
    if (state.phase === "act") return `${warriorBySlot(state, state.active).name} acts`;
    if (state.phase === "combat") return "Melee";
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
    const backBtn = $("#btn-back");
    if (backBtn) backBtn.hidden = !canUndoNow();
  }

  function startBout() {
    bout = Rules.newBout(setup, tuning);
    Rules.rollInitiative(bout, tuning);
    clearUndo();
    afterHostChange();
  }

  function resetToLobby() {
    closeResetModal();
    bout = null;
    publicState = null;
    setup = Rules.defaultSetup(tuning);
    clearUndo();
    mode = "lobby";
    seat = null;
    roomCode = null;
    tableControl = true;
    localStorage.removeItem(LOCAL_KEY);
    localStorage.removeItem(LOCAL_KEY_V1);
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
    setup = Rules.defaultSetup(tuning);
    movePick = 1;
    clearUndo();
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
            canUndo: undoStack.length > 0,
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
        if (intent.type === "undo") {
          if (actorSeat === "tv") return;
          applyUndo();
          return;
        }
        if (actorSeat !== "tv") {
          if (intent.type === "choose-target") {
            const attacker = bout?.warriors?.[bout.pendingTarget?.attacker];
            if (attacker && attacker.side !== actorSeat) return;
          } else if (intent.slot != null) {
            const actorWarrior = bout?.warriors?.[intent.slot];
            if (actorWarrior && actorWarrior.side !== actorSeat) return;
          }
        }
        if (intent.type === "choose-order") {
          const holder = bout?.warriors?.[bout.initiativeWarrior];
          const holderSide = holder ? holder.side : bout?.initiativeWinner;
          if (holderSide !== actorSeat) return;
        }
        if (intent.type === "choose-actor") {
          const actorWarrior = bout?.warriors?.[intent.slot];
          if (actorWarrior && actorWarrior.side !== actorSeat) return;
        }
        if (!bout) return;
        const snapshot = UNDO_TYPES.has(intent.type) ? Rules.clone(bout) : null;
        const result = Rules.applyIntent(bout, tuning, intent);
        if (!result.ok && result.error) setStatus(result.error, "warn");
        else if (result.note) setStatus(result.note, "warn");
        if (result.ok && snapshot) pushUndo(snapshot);
        afterHostChange();
        return;
      }
      if (role === "guest" && (msg.type === "welcome" || msg.type === "state")) {
        if (msg.seat === 0 || msg.seat === 1) seat = msg.seat;
        applyRemote({
          type: "state",
          publicState: msg.publicState,
          setup: msg.setup,
          room: msg.room,
          canUndo: msg.canUndo,
        });
        setStatus(seat === "tv" ? "Watching as guest" : `Linked as ${Rules.sideLabel(seat)}`, "ok");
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
      ["restStamina", "Rest Stamina recovery"],
      ["restInitiative", "Rest Initiative recovery"],
      ["moveInitPerHex", "Initiative lost per hex"],
      ["attackInitFull", "Initiative lost, attack"],
      ["flankAttackBonus", "Flank attack bonus"],
      ["rearAttackBonus", "Rear attack bonus"],
      ["windedAttackMod", "Winded attack modifier"],
    ];
    for (const [key, label] of scalars) {
      rows.push(`<label>${label}<input type="number" name="${key}" value="${tuning[key]}"></label>`);
    }
    for (const armor of Object.values(tuning.armor)) {
      rows.push(`<h3>${armor.label} armor</h3>`);
      rows.push(`<label>Move<input type="number" name="armor.${armor.id}.move" value="${armor.move}"></label>`);
      rows.push(`<label>Defense<input type="number" name="armor.${armor.id}.defense" value="${armor.defense}"></label>`);
      rows.push(`<label>Starting Initiative<input type="number" name="armor.${armor.id}.initStart" value="${armor.initStart}"></label>`);
    }
    for (const weapon of Object.values(tuning.weapons)) {
      rows.push(`<h3>${weapon.label}</h3>`);
      rows.push(`<label>Attack Stamina<input type="number" name="weapons.${weapon.id}.fullStamina" value="${weapon.fullStamina}"></label>`);
      rows.push(`<label>Attack bonus<input type="number" name="weapons.${weapon.id}.attack" value="${weapon.attack}"></label>`);
      rows.push(`<label>Attack bonus vs shield<input type="number" name="weapons.${weapon.id}.shieldAttackBonus" value="${weapon.shieldAttackBonus ?? 0}"></label>`);
      rows.push(`<label>Parry bonus<input type="number" name="weapons.${weapon.id}.parryBonus" value="${weapon.parryBonus}"></label>`);
      rows.push(`<label>Parry chance %<input type="number" name="weapons.${weapon.id}.parryChance" value="${weapon.parryChance ?? 0}"></label>`);
      rows.push(`<label>Special<input type="text" name="weapons.${weapon.id}.special" value="${escapeHtml(weapon.special || "None")}"></label>`);
      rows.push(`<label>Miss damage<input type="number" name="weapons.${weapon.id}.missDamage" value="${weapon.missDamage ?? 0}"></label>`);
    }
    form.innerHTML = rows.join("");
  }

  function readGmForm() {
    const next = Rules.clone(tuning);
    const data = new FormData($("#gm-form"));
    for (const [name, raw] of data.entries()) {
      const parts = name.split(".");
      if (parts.length === 3 && parts[2] === "special") {
        next[parts[0]][parts[1]][parts[2]] = String(raw);
        continue;
      }
      const value = Number(raw);
      if (!Number.isFinite(value)) continue;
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

    if (t.dataset.setupCount) {
      const [sideRaw, countRaw] = t.dataset.setupCount.split(":");
      const side = Number(sideRaw);
      const count = Math.max(1, Math.min(5, Number(countRaw) || 1));
      const key = setupSideKey(side);
      const list = setup[key].slice();
      while (list.length < count) {
        list.push(
          side === 1
            ? { armor: "medium", weapon: "axe", shield: true }
            : { armor: "heavy", weapon: "arming-sword", shield: true }
        );
      }
      list.length = count;
      setup[key] = list;
      setup = Rules.normalizeSetup(setup, tuning);
      renderSetup();
      return;
    }
    if (t.dataset.setupArmor) {
      const [sideRaw, indexRaw, id] = t.dataset.setupArmor.split(":");
      setup[setupSideKey(Number(sideRaw))][Number(indexRaw)].armor = id;
      renderSetup();
      return;
    }
    if (t.dataset.setupWeapon) {
      const [sideRaw, indexRaw, id] = t.dataset.setupWeapon.split(":");
      const spec = setup[setupSideKey(Number(sideRaw))][Number(indexRaw)];
      spec.weapon = id;
      if (weaponDisablesShield(id)) spec.shield = false;
      renderSetup();
      return;
    }
    if (t.dataset.setupShield != null) {
      const [sideRaw, indexRaw] = String(t.dataset.setupShield).split(":");
      const spec = setup[setupSideKey(Number(sideRaw))][Number(indexRaw)];
      if (!weaponDisablesShield(spec.weapon)) spec.shield = !spec.shield;
      renderSetup();
      return;
    }
    if (t.dataset.chooseActor != null) {
      sendIntent({ type: "choose-actor", slot: Number(t.dataset.chooseActor) });
      return;
    }
    if (t.dataset.chooseTarget != null) {
      sendIntent({ type: "choose-target", slot: Number(t.dataset.chooseTarget) });
      return;
    }
    if (t.dataset.order) {
      sendIntent({ type: "choose-order", goFirst: t.dataset.order === "first" });
      return;
    }
    if (t.dataset.arcAttack) {
      sendIntent({ type: "attack", slot: viewState().active, arc: t.dataset.arcAttack });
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
    } else if (id === "btn-melee-move") {
      sendIntent({ type: "melee-move", slot: viewState().active, hexes: movePick });
    } else if (id === "btn-rest") {
      sendIntent({ type: "rest", slot: viewState().active });
    } else if (id === "btn-accept") {
      sendIntent({ type: "resolve-combat" });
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
  $("#btn-back").addEventListener("click", applyUndo);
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
      setup = Rules.normalizeSetup(saved.setup || setup, tuning);
      bout = Rules.normalizeBout(saved.bout, tuning);
      localStorage.removeItem(LOCAL_KEY_V1);
      undoStack = Array.isArray(saved.undoStack) ? saved.undoStack.slice(-UNDO_LIMIT) : [];
      openChannel();
      setStatus("Restored the local bout.", "ok");
      afterHostChange();
    }
  }

  openChannel();
  bootFromQuery();
})();
