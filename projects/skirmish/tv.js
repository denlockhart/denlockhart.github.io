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

  function warriorBySlot(s, slot) {
    return (s.warriors || []).find((w) => w.slot === slot) || s.warriors[slot] || null;
  }

  function sideWarriors(s, side) {
    return (s.warriors || []).filter((w) => w.side === side);
  }

  function sideTitle(s, side) {
    const list = sideWarriors(s, side);
    if (list.length === 1) return list[0].name;
    return side === 1 ? "Blue" : "Red";
  }

  function livingOrderSlots(s) {
    return (s.activationOrder || []).filter((slot) => {
      const warrior = warriorBySlot(s, slot);
      return warrior && warrior.hp > 0;
    });
  }

  function initiativeHolder(s) {
    const holder = s.initiativeWarrior != null ? warriorBySlot(s, s.initiativeWarrior) : null;
    if (holder && holder.hp > 0) return holder;
    const nextSlot = livingOrderSlots(s)[0];
    if (nextSlot != null) return warriorBySlot(s, nextSlot);
    return (s.warriors || []).find((w) => w.hp > 0 && w.side === s.initiativeWinner)
      || (s.warriors || []).find((w) => w.hp > 0)
      || s.warriors[0];
  }

  function fighterHtml(w, active) {
    return `
      <article class="tv-fighter slot-${w.side} band-${w.staminaBand}${active ? " active" : ""}" aria-label="${escapeHtml(w.name)}, ${escapeHtml(w.staminaLabel)}, ${w.hp} hit points">
        <h2>${escapeHtml(w.name)}</h2>
        <p class="loadout">${escapeHtml(w.armorLabel)} · ${escapeHtml(w.weaponLabel)}${w.shield ? " · Shield" : ""}${
          w.shieldAttackBonus ? ` · +${w.shieldAttackBonus} vs shields` : ""
        }</p>
        <div class="hp-pips" aria-label="${w.hp} hit points">${pips(w.hp, w.hpStart)}</div>
      </article>`;
  }

  function sideHtml(s, side) {
    const list = sideWarriors(s, side);
    return `<div class="tv-side-list count-${list.length}">${list
      .map((w) => fighterHtml(w, s.active === w.slot))
      .join("")}</div>`;
  }

  function orderNames(s) {
    return livingOrderSlots(s)
      .map((slot) => warriorBySlot(s, slot))
      .filter(Boolean)
      .map((w) => w.name);
  }

  function orderHtml(s) {
    const order = livingOrderSlots(s);
    if (!order.length) return "";
    const items = order
      .map((slot, index) => {
        const warrior = warriorBySlot(s, slot);
        if (!warrior) return "";
        const current = s.active === slot || (s.phase === "choose-order" && index === 0);
        const acted = Boolean(s.acted?.[slot]);
        const classes = [
          "tv-order-chip",
          `slot-${warrior.side}`,
          `band-${warrior.staminaBand}`,
          current ? "current" : "",
          acted ? "acted" : "",
        ]
          .filter(Boolean)
          .join(" ");
        return `<li class="${classes}"><span>${index + 1}</span>${escapeHtml(warrior.name)}</li>`;
      })
      .join("");
    const tie = s.initiativeTied ? `<p class="tv-order-tie">Tied. Order picked at random.</p>` : "";
    return `<div class="tv-order"><p class="label">Order</p><ol>${items}</ol>${tie}</div>`;
  }

  function phaseBanner(s) {
    if (!s) return "Waiting";
    if (s.phase === "choose-order") {
      const names = orderNames(s);
      const holder = initiativeHolder(s);
      return names.length
        ? `${holder.name} is first · ${names.join(" → ")}`
        : `${holder.name} is first in the Initiative order`;
    }
    if (s.phase === "choose-actor") {
      const next = livingOrderSlots(s).map((slot) => warriorBySlot(s, slot)).find((w) => w && !s.acted?.[w.slot]);
      return next ? `${next.name} is next` : "Initiative order";
    }
    if (s.phase === "choose-target" && s.pendingTarget) {
      return `${warriorBySlot(s, s.pendingTarget.attacker).name} chooses a target`;
    }
    if (s.phase === "choose-disengage" && s.pendingTarget) {
      return `${warriorBySlot(s, s.pendingTarget.attacker).name} disengages`;
    }
    if (s.phase === "choose-shift" && s.pendingTarget) {
      return `${warriorBySlot(s, s.pendingTarget.attacker).name} shifts`;
    }
    if (s.phase === "shift-result" && s.pendingShift) {
      const mover = warriorBySlot(s, s.pendingShift.mover);
      return `${mover ? mover.name : "Shift"} · ${s.pendingShift.success ? "Shift succeeded" : "Shift failed"} · Roll ${s.pendingShift.roll}`;
    }
    if (s.phase === "act") {
      const actor = warriorBySlot(s, s.active);
      if (actor && actor.staminaBand === "red") {
        return s.movedThisAction
          ? `${actor.name} acts · Spent · must Rest`
          : `${actor.name} acts · Spent · 1 hex max, then Rest`;
      }
      return `${actor.name} acts`;
    }
    if (s.phase === "combat") {
      const pending = s.pendingCombat;
      const preview = pending && pending.preview;
      const attacker = pending ? warriorBySlot(s, pending.attacker) : null;
      const defender = pending ? warriorBySlot(s, pending.defender) : null;
      const vsShield = preview && Array.isArray(preview.attackMods)
        ? preview.attackMods.find((mod) => mod.id === "vs-shield" && mod.value)
        : null;
      const free = pending && (pending.freeAttack || pending.style === "disengage") ? "Free Flank · " : "";
      const rolls =
        pending && pending.attackDie && pending.defendDie
          ? `${free}${attacker ? attacker.name : "Attack"} Attack Roll ${pending.attackDie} · ${defender ? defender.name : "Defense"} Defense Roll ${pending.defendDie}${
              vsShield ? ` · vs Shield +${vsShield.value}` : ""
            }${
              preview && preview.parry && (preview.parryChance || 0) > 0
                ? ` · ${preview.defenderWeaponLabel || "Weapon"} Parry Roll ${pending.parryDie}${preview.parrySucceeded ? ` · +${preview.parryBonusApplied || 0} Def` : " · Parry failed · +0 Def"}`
                : ""
            }`
          : "Melee";
      if (preview && preview.ready) {
        if (preview.hit) {
          return `${rolls} · Hit · Margin ${preview.attackTotal} − ${preview.defendTotal} · ${preview.damage} damage`;
        }
        return `${rolls} · Miss · ${preview.attackTotal} vs ${preview.defendTotal} · Damage 0`;
      }
      return rolls;
    }
    if (s.phase === "ended") {
      if (s.winner == null) return "Both sides fall";
      const roster = (s.warriors || []).filter((w) => w.side === s.winner);
      if (roster.length === 1) return `${roster[0].name} stands`;
      return `${s.winner === 1 ? "Blue" : "Red"} stands`;
    }
    return s.phase;
  }

  function render() {
    if (!state) return;
    document.body.classList.add("tv-live");
    $("#tv-join").hidden = true;
    $("#tv-stage").hidden = false;
    $("#tv-log-wrap").hidden = false;
    $("#tv-title").textContent = `${sideTitle(state, 0)} vs ${sideTitle(state, 1)}`;
    $("#tv-turn").textContent = String(state.turn);
    $("#tv-phase").textContent = phaseBanner(state);
    $("#tv-room").textContent = room || "Local";
    $("#tv-red").className = "tv-side slot-0";
    $("#tv-blue").className = "tv-side slot-1";
    $("#tv-red").innerHTML = sideHtml(state, 0);
    $("#tv-blue").innerHTML = sideHtml(state, 1);
    $("#tv-banner").innerHTML = `${escapeHtml(phaseBanner(state))}${orderHtml(state)}`;
    $("#tv-log").innerHTML = (state.log || [])
      .slice(0, 12)
      .map((line) => `<li>${escapeHtml(line.text)}</li>`)
      .join("");
  }

  function showCleared() {
    document.body.classList.remove("tv-live");
    $("#tv-join").hidden = true;
    $("#tv-stage").hidden = true;
    $("#tv-log-wrap").hidden = true;
    $("#tv-title").textContent = "Waiting";
    $("#tv-turn").textContent = "—";
    $("#tv-phase").textContent = "Setup";
    $("#tv-log").innerHTML = "";
    $("#tv-red").innerHTML = "";
    $("#tv-blue").innerHTML = "";
    $("#tv-red").className = "tv-side slot-0";
    $("#tv-blue").className = "tv-side slot-1";
    setStatus("Bout reset. Waiting.");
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
    setStatus("Live");
  }

  function watchLocal() {
    if (channel) channel.close();
    channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = (ev) => {
      if (ev.data?.type === "state") applyPublic(ev.data.publicState, ev.data.room);
    };
    channel.postMessage({ type: "tv-hello" });
    setStatus("Watching local.");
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
