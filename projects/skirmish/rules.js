/* Skirmish rules engine — pure game logic, no DOM. Hidden stats stay in state. */
(function (root) {
  const STORAGE_TUNING = "skirmish-tuning-v1";
  const FACING_NAMES = ["North", "Northeast", "Southeast", "South", "Southwest", "Northwest"];

  const DEFAULT_TUNING = {
    hpStart: 10,
    staminaStart: 100,
    staminaMax: 100,
    staminaGreenMin: 67,
    staminaYellowMin: 34,
    initiativeMin: 1,
    initiativeMax: 100,
    shieldDefense: 1,
    moveStaminaPerHex: 8,
    faceStamina: 4,
    reactionStamina: 10,
    reactionTarget: 5,
    restStamina: 25,
    restInitiative: 15,
    moveInitPerHex: 3,
    attackInitFull: 8,
    attackInitWeak: 5,
    parryInit: 4,
    reactionInit: 3,
    flankAttackBonus: 2,
    rearAttackBonus: 4,
    weakAttackPenalty: 2,
    armor: {
      heavy: {
        id: "heavy",
        label: "Heavy",
        hint: "Full Plate Knight",
        move: 2,
        defense: 3,
        initStart: 55,
        initPenalty: 8,
      },
      medium: {
        id: "medium",
        label: "Medium",
        hint: "Mail and plate pieces",
        move: 3,
        defense: 2,
        initStart: 70,
        initPenalty: 4,
      },
      light: {
        id: "light",
        label: "Light",
        hint: "Padded jack or leather",
        move: 4,
        defense: 1,
        initStart: 85,
        initPenalty: 2,
      },
    },
    weapons: {
      "arming-sword": {
        id: "arming-sword",
        label: "Arming Sword",
        hint: "Parry from the front",
        fullDamage: 2,
        weakDamage: 1,
        fullStamina: 16,
        weakStamina: 10,
        attack: 1,
        parry: true,
        parryBonus: 2,
        parryStamina: 20,
        twoHand: false,
        vsHeavy: 0,
      },
      axe: {
        id: "axe",
        label: "Axe",
        hint: "Strong chopping damage",
        fullDamage: 3,
        weakDamage: 2,
        fullStamina: 20,
        weakStamina: 12,
        attack: 1,
        parry: false,
        parryBonus: 0,
        parryStamina: 0,
        twoHand: false,
        vsHeavy: 0,
      },
      mace: {
        id: "mace",
        label: "Mace",
        hint: "Bites through plate",
        fullDamage: 3,
        weakDamage: 2,
        fullStamina: 24,
        weakStamina: 14,
        attack: 0,
        parry: false,
        parryBonus: 0,
        parryStamina: 0,
        twoHand: false,
        vsHeavy: 2,
      },
      "two-hand-sword": {
        id: "two-hand-sword",
        label: "2-Handed Sword",
        hint: "Heavy blows, no shield",
        fullDamage: 4,
        weakDamage: 2,
        fullStamina: 28,
        weakStamina: 16,
        attack: 1,
        parry: false,
        parryBonus: 0,
        parryStamina: 0,
        twoHand: true,
        vsHeavy: 0,
      },
    },
  };

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }

  function d(sides) {
    return 1 + Math.floor(Math.random() * sides);
  }

  function mergeTuning(saved) {
    const base = clone(DEFAULT_TUNING);
    if (!saved || typeof saved !== "object") return base;
    const skip = { armor: true, weapons: true };
    for (const [key, value] of Object.entries(saved)) {
      if (skip[key]) continue;
      if (typeof value === "number" && Number.isFinite(value)) base[key] = value;
    }
    if (saved.armor) {
      for (const id of Object.keys(base.armor)) {
        Object.assign(base.armor[id], saved.armor[id] || {});
      }
    }
    if (saved.weapons) {
      for (const id of Object.keys(base.weapons)) {
        Object.assign(base.weapons[id], saved.weapons[id] || {});
      }
    }
    return base;
  }

  function loadTuning() {
    try {
      return mergeTuning(JSON.parse(localStorage.getItem(STORAGE_TUNING) || "null"));
    } catch {
      return clone(DEFAULT_TUNING);
    }
  }

  function saveTuning(tuning) {
    localStorage.setItem(STORAGE_TUNING, JSON.stringify(tuning));
  }

  function resetTuning() {
    localStorage.removeItem(STORAGE_TUNING);
    return clone(DEFAULT_TUNING);
  }

  function armorOf(tuning, warrior) {
    return tuning.armor[warrior.armor] || tuning.armor.medium;
  }

  function weaponOf(tuning, warrior) {
    return tuning.weapons[warrior.weapon] || tuning.weapons["arming-sword"];
  }

  function staminaBand(hp, stamina, tuning) {
    if (hp <= 0) return "dead";
    if (stamina >= tuning.staminaGreenMin) return "green";
    if (stamina >= tuning.staminaYellowMin) return "yellow";
    return "red";
  }

  function bandLabel(band) {
    if (band === "dead") return "Dead";
    if (band === "green") return "Fresh";
    if (band === "yellow") return "Winded";
    return "Spent";
  }

  function relativeFacing(defenderFacing, approachDir) {
    return (approachDir - defenderFacing + 6) % 6;
  }

  function arcFromRelative(rel) {
    if (rel === 0 || rel === 1 || rel === 5) return "front";
    if (rel === 2 || rel === 4) return "flank";
    return "rear";
  }

  function arcLabel(arc) {
    if (arc === "front") return "Front";
    if (arc === "flank") return "Flank";
    return "Rear";
  }

  function shortestTurn(from, to) {
    const raw = (to - from + 6) % 6;
    if (raw === 0) return 0;
    return raw <= 3 ? 1 : -1;
  }

  function turnToward(facing, targetDir) {
    const step = shortestTurn(facing, targetDir);
    return (facing + step + 6) % 6;
  }

  function makeWarrior(slot, spec, tuning) {
    const armor = tuning.armor[spec.armor] || tuning.armor.medium;
    const weaponId = tuning.weapons[spec.weapon] ? spec.weapon : "arming-sword";
    const weapon = tuning.weapons[weaponId];
    const shield = Boolean(spec.shield) && !weapon.twoHand;
    return {
      slot,
      name: (spec.name || (slot === 0 ? "Red" : "Blue")).trim().slice(0, 24) || (slot === 0 ? "Red" : "Blue"),
      armor: armor.id,
      weapon: weaponId,
      shield,
      hp: tuning.hpStart,
      stamina: tuning.staminaStart,
      initiative: armor.initStart,
      facing: slot === 0 ? 3 : 0,
    };
  }

  function newBout(setup, tuning) {
    return {
      version: 1,
      phase: "initiative",
      turn: 1,
      warriors: [makeWarrior(0, setup[0], tuning), makeWarrior(1, setup[1], tuning)],
      adjacent: true,
      first: null,
      second: null,
      active: null,
      acted: [false, false],
      movedThisAction: false,
      facedThisAction: false,
      attackedThisAction: false,
      initiativeWinner: null,
      pendingCombat: null,
      pendingReaction: null,
      winner: null,
      log: [],
    };
  }

  function logLine(bout, text) {
    bout.log.unshift({ t: Date.now(), turn: bout.turn, text });
    if (bout.log.length > 80) bout.log.length = 80;
  }

  function spendStamina(warrior, amount, tuning) {
    warrior.stamina = clamp(warrior.stamina - amount, 0, tuning.staminaMax);
  }

  function recoverStamina(warrior, amount, tuning) {
    warrior.stamina = clamp(warrior.stamina + amount, 0, tuning.staminaMax);
  }

  function shiftInitiative(warrior, delta, tuning) {
    warrior.initiative = clamp(warrior.initiative + delta, tuning.initiativeMin, tuning.initiativeMax);
  }

  function affordableMove(warrior, tuning) {
    const armor = armorOf(tuning, warrior);
    const byStamina = Math.floor(warrior.stamina / Math.max(1, tuning.moveStaminaPerHex));
    return Math.max(0, Math.min(armor.move, byStamina));
  }

  function canAfford(warrior, cost) {
    return warrior.hp > 0 && warrior.stamina >= cost;
  }

  function affordances(bout, tuning, slot) {
    const w = bout.warriors[slot];
    const foe = bout.warriors[1 - slot];
    const weapon = weaponOf(tuning, w);
    const moveMax = affordableMove(w, tuning);
    const acting = bout.phase === "act" && bout.active === slot && w.hp > 0;
    const pending = bout.pendingCombat;
    const inCombatAttack = bout.phase === "combat" && pending && pending.attacker === slot && w.hp > 0;
    return {
      moveMax,
      canMove: acting && !bout.attackedThisAction && moveMax > 0,
      canFace: acting && !bout.attackedThisAction && canAfford(w, tuning.faceStamina),
      canFullAttack:
        ((acting && !bout.attackedThisAction) || inCombatAttack) && canAfford(w, weapon.fullStamina),
      canWeakAttack:
        ((acting && !bout.attackedThisAction) || inCombatAttack) && canAfford(w, weapon.weakStamina),
      canRest: acting,
      canParry:
        weapon.parry &&
        w.hp > 0 &&
        canAfford(w, weapon.parryStamina) &&
        pending &&
        pending.defender === slot &&
        pending.arc === "front",
      canReact:
        bout.phase === "reaction" &&
        bout.pendingReaction &&
        bout.pendingReaction.defender === slot &&
        canAfford(w, tuning.reactionStamina),
      foeAlive: foe.hp > 0,
    };
  }

  function publicWarrior(warrior, tuning) {
    const armor = armorOf(tuning, warrior);
    const weapon = weaponOf(tuning, warrior);
    const band = staminaBand(warrior.hp, warrior.stamina, tuning);
    return {
      slot: warrior.slot,
      name: warrior.name,
      armor: warrior.armor,
      armorLabel: armor.label,
      weapon: warrior.weapon,
      weaponLabel: weapon.label,
      shield: warrior.shield,
      hp: warrior.hp,
      hpStart: tuning.hpStart,
      facing: warrior.facing,
      facingLabel: FACING_NAMES[warrior.facing],
      staminaBand: band,
      staminaLabel: bandLabel(band),
      moveMax: armor.move,
    };
  }

  function publicBout(bout, tuning) {
    if (!bout) return null;
    return {
      version: bout.version,
      phase: bout.phase,
      turn: bout.turn,
      adjacent: bout.adjacent,
      first: bout.first,
      second: bout.second,
      active: bout.active,
      acted: bout.acted.slice(),
      movedThisAction: bout.movedThisAction,
      facedThisAction: bout.facedThisAction,
      attackedThisAction: bout.attackedThisAction,
      initiativeWinner: bout.initiativeWinner,
      pendingCombat: bout.pendingCombat
        ? {
            attacker: bout.pendingCombat.attacker,
            defender: bout.pendingCombat.defender,
            style: bout.pendingCombat.style,
            approachDir: bout.pendingCombat.approachDir,
            arc: bout.pendingCombat.arc,
            parry: bout.pendingCombat.parry,
            attackDie: bout.pendingCombat.attackDie,
            defendDie: bout.pendingCombat.defendDie,
            modifiers: combatModifiers(bout, tuning, bout.pendingCombat),
            preview: combatPreview(bout, tuning, bout.pendingCombat),
          }
        : null,
      pendingReaction: bout.pendingReaction
        ? {
            mover: bout.pendingReaction.mover,
            defender: bout.pendingReaction.defender,
            approachDir: bout.pendingReaction.approachDir,
            die: bout.pendingReaction.die,
          }
        : null,
      winner: bout.winner,
      log: bout.log.slice(),
      warriors: bout.warriors.map((w) => publicWarrior(w, tuning)),
      affordances: [affordances(bout, tuning, 0), affordances(bout, tuning, 1)],
    };
  }

  function rollInitiative(bout, tuning) {
    const rolls = bout.warriors.map((w) => {
      const die = d(100);
      return { slot: w.slot, score: w.initiative - die, die };
    });
    let winner = rolls[0].score === rolls[1].score ? (Math.random() < 0.5 ? 0 : 1) : rolls[0].score > rolls[1].score ? 0 : 1;
    let guard = 0;
    while (rolls[0].score === rolls[1].score && guard < 8) {
      rolls[0].die = d(100);
      rolls[1].die = d(100);
      rolls[0].score = bout.warriors[0].initiative - rolls[0].die;
      rolls[1].score = bout.warriors[1].initiative - rolls[1].die;
      winner = rolls[0].score === rolls[1].score ? winner : rolls[0].score > rolls[1].score ? 0 : 1;
      guard += 1;
    }
    bout.initiativeWinner = winner;
    bout.phase = "choose-order";
    bout.first = null;
    bout.second = null;
    bout.active = null;
    bout.acted = [false, false];
    logLine(bout, `${bout.warriors[winner].name} holds the initiative and may go first or defer.`);
    return winner;
  }

  function chooseOrder(bout, goFirst) {
    const winner = bout.initiativeWinner;
    if (winner == null) return;
    bout.first = goFirst ? winner : 1 - winner;
    bout.second = 1 - bout.first;
    bout.active = bout.first;
    bout.phase = "act";
    bout.acted = [false, false];
    bout.movedThisAction = false;
    bout.facedThisAction = false;
    bout.attackedThisAction = false;
    const firstName = bout.warriors[bout.first].name;
    const choice = goFirst ? "goes first" : "defers";
    logLine(bout, `${bout.warriors[winner].name} ${choice}. ${firstName} acts.`);
  }

  function startAction(bout) {
    bout.movedThisAction = false;
    bout.facedThisAction = false;
    bout.attackedThisAction = false;
    bout.pendingCombat = null;
    bout.pendingReaction = null;
    bout.phase = "act";
  }

  function finishAction(bout, tuning) {
    if (bout.warriors[0].hp <= 0 || bout.warriors[1].hp <= 0) {
      endIfNeeded(bout);
      return;
    }
    bout.acted[bout.active] = true;
    if (!bout.acted[bout.second]) {
      bout.active = bout.second;
      startAction(bout);
      logLine(bout, `${bout.warriors[bout.active].name} acts.`);
      return;
    }
    for (const w of bout.warriors) {
      const armor = armorOf(tuning, w);
      shiftInitiative(w, -armor.initPenalty, tuning);
    }
    bout.turn += 1;
    bout.phase = "initiative";
    bout.active = null;
    logLine(bout, `Turn ${bout.turn} begins.`);
    rollInitiative(bout, tuning);
  }

  function endIfNeeded(bout) {
    const a = bout.warriors[0];
    const b = bout.warriors[1];
    if (a.hp > 0 && b.hp > 0) return false;
    bout.phase = "ended";
    bout.pendingCombat = null;
    bout.pendingReaction = null;
    if (a.hp <= 0 && b.hp <= 0) {
      bout.winner = null;
      logLine(bout, "Both warriors fall.");
    } else {
      bout.winner = a.hp > 0 ? 0 : 1;
      logLine(bout, `${bout.warriors[bout.winner].name} stands victorious.`);
    }
    return true;
  }

  function applyFace(bout, tuning, slot, facing) {
    if (bout.phase !== "act" || bout.active !== slot) return { ok: false, error: "Not your action." };
    const w = bout.warriors[slot];
    const next = ((facing % 6) + 6) % 6;
    if (next === w.facing) return { ok: true };
    if (!canAfford(w, tuning.faceStamina)) return { ok: false, error: "Too spent to pivot." };
    spendStamina(w, tuning.faceStamina, tuning);
    w.facing = next;
    bout.facedThisAction = true;
    logLine(bout, `${w.name} pivots to ${FACING_NAMES[next]}.`);
    maybeFinishAction(bout, tuning);
    return { ok: true };
  }

  function applyMove(bout, tuning, slot, hexes) {
    if (bout.phase !== "act" || bout.active !== slot) return { ok: false, error: "Not your action." };
    const w = bout.warriors[slot];
    const n = Math.max(0, Math.floor(Number(hexes) || 0));
    const max = affordableMove(w, tuning);
    if (n < 1) return { ok: false, error: "Choose at least 1 hex." };
    if (n > max) return { ok: false, error: "That march is too far for armor or wind." };
    spendStamina(w, n * tuning.moveStaminaPerHex, tuning);
    shiftInitiative(w, -n * tuning.moveInitPerHex, tuning);
    bout.movedThisAction = true;
    logLine(bout, `${w.name} moves ${n} hex${n === 1 ? "" : "es"}.`);
    if (bout.warriors[1 - slot].hp > 0) {
      bout.pendingReaction = {
        mover: slot,
        defender: 1 - slot,
        approachDir: null,
        die: null,
      };
      bout.phase = "reaction";
      logLine(bout, `${bout.warriors[1 - slot].name} may react to the movement.`);
    } else {
      maybeFinishAction(bout, tuning);
    }
    return { ok: true };
  }

  function hasRemainingAction(bout, tuning) {
    if (bout.phase !== "act" || bout.active == null) return false;
    const afford = affordances(bout, tuning, bout.active);
    return Boolean(afford.canMove || afford.canFullAttack || afford.canWeakAttack || afford.canRest);
  }

  function maybeFinishAction(bout, tuning) {
    if (bout.phase !== "act") return;
    if (endIfNeeded(bout)) return;
    if (!hasRemainingAction(bout, tuning)) finishAction(bout, tuning);
  }

  function skipReaction(bout, tuning) {
    if (bout.phase !== "reaction" || !bout.pendingReaction) return { ok: false };
    logLine(bout, `${bout.warriors[bout.pendingReaction.defender].name} skips the reaction.`);
    bout.pendingReaction = null;
    bout.phase = "act";
    maybeFinishAction(bout, tuning);
    return { ok: true };
  }

  function resolveReaction(bout, tuning, slot, die, approachDir) {
    if (bout.phase !== "reaction" || !bout.pendingReaction) return { ok: false, error: "No reaction pending." };
    if (bout.pendingReaction.defender !== slot) return { ok: false, error: "Not your reaction." };
    const w = bout.warriors[slot];
    if (!canAfford(w, tuning.reactionStamina)) return { ok: false, error: "Too spent to react." };
    const roll = clamp(Math.floor(Number(die) || 0), 1, 10);
    spendStamina(w, tuning.reactionStamina, tuning);
    shiftInitiative(w, -tuning.reactionInit, tuning);
    bout.pendingReaction.die = roll;
    bout.pendingReaction.approachDir = approachDir;
    const success = roll >= tuning.reactionTarget;
    if (success) {
      logLine(bout, `${w.name} reacts (${roll}) and may pivot on the table.`);
    } else {
      logLine(bout, `${w.name} fails the reaction (${roll}).`);
    }
    bout.pendingReaction = null;
    bout.phase = "act";
    maybeFinishAction(bout, tuning);
    return { ok: true, success, roll };
  }

  function combatModifiers(bout, tuning, pending) {
    const attacker = bout.warriors[pending.attacker];
    const defender = bout.warriors[pending.defender];
    const weapon = weaponOf(tuning, attacker);
    const armor = armorOf(tuning, defender);
    const arc = pending.arc || "front";
    const style = pending.style;
    const attackMods = [];
    const defendMods = [];
    attackMods.push({ id: "weapon", label: weapon.label, value: weapon.attack });
    if (style === "weak") attackMods.push({ id: "weak", label: "Weak Attack", value: -tuning.weakAttackPenalty });
    else attackMods.push({ id: "full", label: "Full Attack", value: 0 });
    if (arc === "flank") attackMods.push({ id: "flank", label: "Flank", value: tuning.flankAttackBonus });
    if (arc === "rear") attackMods.push({ id: "rear", label: "Rear", value: tuning.rearAttackBonus });
    if (arc === "front") attackMods.push({ id: "front", label: "Front", value: 0 });
    defendMods.push({ id: "armor", label: `${armor.label} armor`, value: armor.defense });
    if (defender.shield && arc === "front") {
      defendMods.push({ id: "shield", label: "Shield", value: tuning.shieldDefense });
    }
    if (pending.parry && weaponOf(tuning, defender).parry && arc === "front") {
      defendMods.push({ id: "parry", label: "Parry", value: weaponOf(tuning, defender).parryBonus });
    }
    const attackBonus = attackMods.reduce((s, m) => s + m.value, 0);
    const defendBonus = defendMods.reduce((s, m) => s + m.value, 0);
    return { attackMods, defendMods, attackBonus, defendBonus, arc, weapon, armor };
  }

  function combatPreview(bout, tuning, pending) {
    const mods = combatModifiers(bout, tuning, pending);
    const attacker = bout.warriors[pending.attacker];
    const defender = bout.warriors[pending.defender];
    const weapon = weaponOf(tuning, attacker);
    const attackDie = pending.attackDie || null;
    const defendDie = pending.defendDie || null;
    const ready = Boolean(attackDie && defendDie);
    const attackTotal = ready ? attackDie + mods.attackBonus : null;
    const defendTotal = ready ? defendDie + mods.defendBonus : null;
    const hit = ready ? attackTotal > defendTotal : null;
    const baseDamage = pending.style === "weak" ? weapon.weakDamage : weapon.fullDamage;
    const vsHeavy = weapon.vsHeavy && defender.armor === "heavy" ? weapon.vsHeavy : 0;
    const damage = hit ? baseDamage + vsHeavy : 0;
    return {
      attackDie,
      defendDie,
      ready,
      attackMods: mods.attackMods,
      defendMods: mods.defendMods,
      attackBonus: mods.attackBonus,
      defendBonus: mods.defendBonus,
      attackTotal,
      defendTotal,
      hit,
      style: pending.style,
      weaponLabel: weapon.label,
      baseDamage,
      vsHeavy,
      damage,
      defenderName: defender.name,
      defenderHp: defender.hp,
      hpAfter: hit ? Math.max(0, defender.hp - damage) : defender.hp,
    };
  }

  function declareAttack(bout, tuning, slot, style) {
    if (bout.phase !== "act" || bout.active !== slot) return { ok: false, error: "Not your action." };
    const w = bout.warriors[slot];
    const weapon = weaponOf(tuning, w);
    const cost = style === "weak" ? weapon.weakStamina : weapon.fullStamina;
    if (!canAfford(w, cost)) return { ok: false, error: "Too spent for that attack." };
    bout.pendingCombat = {
      attacker: slot,
      defender: 1 - slot,
      style: style === "weak" ? "weak" : "full",
      approachDir: bout.warriors[1 - slot].facing,
      arc: "front",
      parry: false,
      attackDie: null,
      defendDie: null,
      modifiers: null,
    };
    const rel = relativeFacing(bout.warriors[1 - slot].facing, bout.pendingCombat.approachDir);
    bout.pendingCombat.arc = arcFromRelative(rel);
    bout.pendingCombat.modifiers = combatModifiers(bout, tuning, bout.pendingCombat);
    bout.phase = "combat";
    logLine(bout, `${w.name} makes a ${style === "weak" ? "weak" : "full"} attack.`);
    return { ok: true };
  }

  function setCombatArc(bout, tuning, intent) {
    if (bout.phase !== "combat" || !bout.pendingCombat) return { ok: false };
    let arc = "front";
    if (intent && (intent.arc === "front" || intent.arc === "flank" || intent.arc === "rear")) {
      arc = intent.arc;
    } else if (intent && intent.approachDir != null) {
      const defender = bout.warriors[bout.pendingCombat.defender];
      bout.pendingCombat.approachDir = ((intent.approachDir % 6) + 6) % 6;
      arc = arcFromRelative(relativeFacing(defender.facing, bout.pendingCombat.approachDir));
    }
    bout.pendingCombat.arc = arc;
    if (bout.pendingCombat.arc !== "front") bout.pendingCombat.parry = false;
    bout.pendingCombat.modifiers = combatModifiers(bout, tuning, bout.pendingCombat);
    return { ok: true };
  }

  function setCombatStyle(bout, tuning, style) {
    if (bout.phase !== "combat" || !bout.pendingCombat) return { ok: false };
    const next = style === "weak" ? "weak" : "full";
    const attacker = bout.warriors[bout.pendingCombat.attacker];
    const weapon = weaponOf(tuning, attacker);
    const cost = next === "weak" ? weapon.weakStamina : weapon.fullStamina;
    if (!canAfford(attacker, cost)) return { ok: false, error: "Too spent for that attack." };
    bout.pendingCombat.style = next;
    bout.pendingCombat.modifiers = combatModifiers(bout, tuning, bout.pendingCombat);
    return { ok: true };
  }

  function setParry(bout, tuning, on) {
    if (bout.phase !== "combat" || !bout.pendingCombat) return { ok: false };
    const defender = bout.warriors[bout.pendingCombat.defender];
    const weapon = weaponOf(tuning, defender);
    if (!weapon.parry) return { ok: false, error: "This weapon cannot parry." };
    if (bout.pendingCombat.arc !== "front") return { ok: false, error: "Parry only from the front." };
    if (on && !canAfford(defender, weapon.parryStamina)) return { ok: false, error: "Too spent to parry." };
    bout.pendingCombat.parry = Boolean(on);
    bout.pendingCombat.modifiers = combatModifiers(bout, tuning, bout.pendingCombat);
    return { ok: true };
  }

  function setCombatDice(bout, attackDie, defendDie) {
    if (bout.phase !== "combat" || !bout.pendingCombat) return { ok: false };
    if (attackDie != null) bout.pendingCombat.attackDie = clamp(Math.floor(Number(attackDie) || 0), 1, 10);
    if (defendDie != null) bout.pendingCombat.defendDie = clamp(Math.floor(Number(defendDie) || 0), 1, 10);
    return { ok: true };
  }

  function resolveCombat(bout, tuning) {
    if (bout.phase !== "combat" || !bout.pendingCombat) return { ok: false, error: "No combat pending." };
    const pending = bout.pendingCombat;
    if (!pending.attackDie || !pending.defendDie) return { ok: false, error: "Both warriors need a d10 result." };
    const attacker = bout.warriors[pending.attacker];
    const defender = bout.warriors[pending.defender];
    const weapon = weaponOf(tuning, attacker);
    const defWeapon = weaponOf(tuning, defender);
    const notes = [];
    const fullOk = canAfford(attacker, weapon.fullStamina);
    const weakOk = canAfford(attacker, weapon.weakStamina);
    if (pending.style === "full" && !fullOk && weakOk) {
      pending.style = "weak";
      notes.push("Too spent for Full — using Weak.");
      logLine(bout, `${attacker.name} is too spent for a full attack and strikes weakly instead.`);
    } else if (pending.style === "weak" && !weakOk && fullOk) {
      pending.style = "full";
      notes.push("Too spent for Weak — using Full.");
      logLine(bout, `${attacker.name} cannot make a weak attack and strikes fully instead.`);
    } else if ((pending.style === "full" && !fullOk) || (pending.style === "weak" && !weakOk)) {
      bout.pendingCombat = null;
      bout.phase = "act";
      logLine(bout, `${attacker.name} is too spent to finish the attack.`);
      maybeFinishAction(bout, tuning);
      return { ok: true, cancelled: true, note: "Too spent to finish the attack." };
    }
    if (pending.parry && (!defWeapon.parry || pending.arc !== "front" || !canAfford(defender, defWeapon.parryStamina))) {
      pending.parry = false;
      notes.push("Parry dropped.");
      logLine(bout, `${defender.name} cannot parry this blow.`);
    }
    pending.modifiers = combatModifiers(bout, tuning, pending);
    const cost = pending.style === "weak" ? weapon.weakStamina : weapon.fullStamina;
    spendStamina(attacker, cost, tuning);
    shiftInitiative(attacker, pending.style === "weak" ? -tuning.attackInitWeak : -tuning.attackInitFull, tuning);
    if (pending.parry && defWeapon.parry && pending.arc === "front") {
      spendStamina(defender, defWeapon.parryStamina, tuning);
      shiftInitiative(defender, -tuning.parryInit, tuning);
    }
    const mods = combatModifiers(bout, tuning, pending);
    const attackTotal = pending.attackDie + mods.attackBonus;
    const defendTotal = pending.defendDie + mods.defendBonus;
    let damage = 0;
    let hit = attackTotal > defendTotal;
    if (hit) {
      damage = pending.style === "weak" ? weapon.weakDamage : weapon.fullDamage;
      if (weapon.vsHeavy && defender.armor === "heavy") damage += weapon.vsHeavy;
      defender.hp = Math.max(0, defender.hp - damage);
    }
    bout.attackedThisAction = true;
    const arcName = arcLabel(pending.arc);
    if (hit) {
      logLine(
        bout,
        `${attacker.name} hits ${defender.name} from the ${arcName.toLowerCase()} for ${damage} (${attackTotal} vs ${defendTotal}). ${defender.name} has ${defender.hp} HP.`
      );
    } else {
      logLine(
        bout,
        `${defender.name} turns the blow from the ${arcName.toLowerCase()} (${defendTotal} vs ${attackTotal}).`
      );
    }
    bout.pendingCombat = null;
    const note = notes.length ? notes.join(" ") : undefined;
    if (endIfNeeded(bout)) return { ok: true, hit, damage, attackTotal, defendTotal, note };
    bout.phase = "act";
    finishAction(bout, tuning);
    return { ok: true, hit, damage, attackTotal, defendTotal, note };
  }

  function applyRest(bout, tuning, slot) {
    if (bout.phase !== "act" || bout.active !== slot) return { ok: false, error: "Not your action." };
    const w = bout.warriors[slot];
    recoverStamina(w, tuning.restStamina, tuning);
    shiftInitiative(w, tuning.restInitiative, tuning);
    logLine(bout, `${w.name} rests and catches breath.`);
    finishAction(bout, tuning);
    return { ok: true };
  }

  function endAction(bout, tuning, slot) {
    if (bout.phase !== "act" || bout.active !== slot) return { ok: false, error: "Not your action." };
    logLine(bout, `${bout.warriors[slot].name} ends the action.`);
    finishAction(bout, tuning);
    return { ok: true };
  }

  function setAdjacent(bout, adjacent) {
    bout.adjacent = Boolean(adjacent);
    logLine(bout, bout.adjacent ? "The warriors are adjacent." : "The warriors are apart.");
    return { ok: true };
  }

  function applyIntent(bout, tuning, intent) {
    if (!bout || !intent || !intent.type) return { ok: false, error: "Bad intent." };
    switch (intent.type) {
      case "choose-order":
        if (bout.phase !== "choose-order") return { ok: false };
        chooseOrder(bout, Boolean(intent.goFirst));
        return { ok: true };
      case "face":
        return applyFace(bout, tuning, intent.slot, intent.facing);
      case "move":
        return applyMove(bout, tuning, intent.slot, intent.hexes);
      case "skip-reaction":
        return skipReaction(bout, tuning);
      case "react":
        return resolveReaction(bout, tuning, intent.slot, intent.die, intent.approachDir);
      case "attack":
        return declareAttack(bout, tuning, intent.slot, intent.style);
      case "combat-arc":
        return setCombatArc(bout, tuning, intent);
      case "combat-style":
        return setCombatStyle(bout, tuning, intent.style);
      case "parry":
        return setParry(bout, tuning, intent.on);
      case "combat-dice":
        return setCombatDice(bout, intent.attackDie, intent.defendDie);
      case "resolve-combat":
        return resolveCombat(bout, tuning);
      case "rest":
        return applyRest(bout, tuning, intent.slot);
      case "end-action":
        return endAction(bout, tuning, intent.slot);
      case "adjacent":
        return setAdjacent(bout, intent.adjacent);
      default:
        return { ok: false, error: "Unknown intent." };
    }
  }

  root.SkirmishRules = {
    STORAGE_TUNING,
    FACING_NAMES,
    DEFAULT_TUNING,
    clone,
    d,
    mergeTuning,
    loadTuning,
    saveTuning,
    resetTuning,
    armorOf,
    weaponOf,
    staminaBand,
    bandLabel,
    relativeFacing,
    arcFromRelative,
    arcLabel,
    makeWarrior,
    newBout,
    publicBout,
    affordances,
    affordableMove,
    rollInitiative,
    applyIntent,
    combatModifiers,
    combatPreview,
  };
})(window);

