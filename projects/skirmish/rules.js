/* Skirmish rules engine — pure game logic, no DOM. Hidden stats stay in state.
 * Each side may field 1 to 5 warriors, named Red1–Red5 and Blue1–Blue5.
 * Each living warrior rolls Initiative - d100 and takes their own place in the
 * activation order. Ties after all modifiers are broken by a uniform random pick.
 * A warrior at 0 HP is out of the game and leaves the remaining Initiative order.
 * A Move records hexes and stays on the action screen. Disengage leaves combat
 * by 1 hex; chosen adjacent enemies then take free Flank attacks. Shift tries
 * to move 1 hex while staying adjacent. Facing, pivoting, and adjacency stay
 * on the table. Attack arc is declared on the action screen as Front, Flank, or Rear.
 * A Spent warrior (Red band) cannot attack, may move at most 1 hex this
 * activation, and must Rest to finish. Parry is automatic on a Front attack
 * when the defender's weapon can parry. Parry costs Initiative and no Stamina.
 * A Winded attacker (Yellow band) takes the Winded Attack modifier, judged
 * from the band before the attack's Stamina cost. */
(function (root) {
  const STORAGE_TUNING = "skirmish-tuning-v1";
  const FACING_NAMES = ["North", "Northeast", "Southeast", "South", "Southwest", "Northwest"];
  const MAX_PER_SIDE = 5;
  const SIDE_LABELS = ["Red", "Blue"];

  const DEFAULT_TUNING = {
    hpStart: 10,
    staminaStart: 100,
    staminaMax: 100,
    staminaGreenMin: 50,
    staminaYellowMin: 25,
    initiativeMin: 1,
    initiativeMax: 100,
    shieldDefense: 1,
    moveStaminaPerHex: 8,
    faceStamina: 4,
    restStamina: 25,
    restInitiative: 15,
    moveInitPerHex: 3,
    attackInitFull: 8,
    parryInit: 4,
    flankAttackBonus: 2,
    rearAttackBonus: 3,
    windedAttackMod: -1,
    shiftFailStamina: 4,
    armor: {
      heavy: {
        id: "heavy",
        label: "Heavy",
        hint: "Full Plate Knight",
        move: 2,
        defense: 2,
        initStart: 100,
        shiftChance: 45,
      },
      medium: {
        id: "medium",
        label: "Medium",
        hint: "Mail and plate pieces",
        move: 3,
        defense: 1,
        initStart: 100,
        shiftChance: 60,
      },
    },
    weapons: {
      "arming-sword": {
        id: "arming-sword",
        label: "Arming Sword",
        hint: "70% chance of +1 Def",
        fullStamina: 16,
        attack: 1,
        parry: true,
        parryBonus: 1,
        parryChance: 70,
        twoHand: false,
        special: "None",
        missDamage: 0,
        shieldAttackBonus: 0,
      },
      axe: {
        id: "axe",
        label: "Axe",
        hint: "40% chance of +1 Def",
        fullStamina: 20,
        attack: 1,
        parry: true,
        parryBonus: 1,
        parryChance: 40,
        twoHand: false,
        special: "None",
        missDamage: 0,
        shieldAttackBonus: 0,
      },
      mace: {
        id: "mace",
        label: "Mace",
        hint: "+1 Attack vs shields",
        fullStamina: 24,
        attack: 0,
        parry: false,
        parryBonus: 0,
        parryChance: 0,
        twoHand: false,
        special: "None",
        missDamage: 0,
        shieldAttackBonus: 1,
      },
      "two-hand-sword": {
        id: "two-hand-sword",
        label: "2-Handed Sword",
        hint: "No shield",
        fullStamina: 28,
        attack: 2,
        parry: false,
        parryBonus: 0,
        parryChance: 0,
        twoHand: true,
        special: "None",
        missDamage: 0,
        shieldAttackBonus: 0,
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

  function assignKnownTuning(target, incoming) {
    if (!incoming || typeof incoming !== "object") return;
    for (const key of Object.keys(target)) {
      if (!(key in incoming)) continue;
      const value = incoming[key];
      if (typeof target[key] === "number") {
        if (typeof value === "number" && Number.isFinite(value)) target[key] = value;
      } else if (typeof target[key] === "boolean") {
        if (typeof value === "boolean") target[key] = value;
      } else if (typeof target[key] === "string") {
        if (typeof value === "string") target[key] = value;
      }
    }
  }

  function mergeTuning(saved) {
    const base = clone(DEFAULT_TUNING);
    if (!saved || typeof saved !== "object") return base;
    const skip = { armor: true, weapons: true, reactionStamina: true, reactionTarget: true, reactionInit: true };
    for (const [key, value] of Object.entries(saved)) {
      if (skip[key]) continue;
      if (typeof value === "number" && Number.isFinite(value)) base[key] = value;
    }
    // Previous printed Rear default; leftover GM saves should pick up +3.
    if (saved.rearAttackBonus === 4) base.rearAttackBonus = 3;
    // Previous printed Stamina band defaults; leftover GM saves should pick up 50 / 25.
    if (saved.staminaGreenMin === 67) base.staminaGreenMin = 50;
    if (saved.staminaYellowMin === 34) base.staminaYellowMin = 25;
    // Older GM saves predate the Winded Attack modifier. Fill the printed -1 default.
    if (
      !("windedAttackMod" in saved) ||
      typeof saved.windedAttackMod !== "number" ||
      !Number.isFinite(saved.windedAttackMod)
    ) {
      base.windedAttackMod = DEFAULT_TUNING.windedAttackMod;
    }
    if (saved.armor) {
      for (const id of Object.keys(base.armor)) {
        assignKnownTuning(base.armor[id], saved.armor[id]);
        // Previous printed defaults; leftover GM saves should pick up the new start of 100.
        if (id === "heavy" && saved.armor[id] && saved.armor[id].initStart === 55) {
          base.armor[id].initStart = 100;
        }
        if (id === "medium" && saved.armor[id] && saved.armor[id].initStart === 70) {
          base.armor[id].initStart = 100;
        }
      }
    }
    if (saved.weapons) {
      for (const id of Object.keys(base.weapons)) {
        assignKnownTuning(base.weapons[id], saved.weapons[id]);
      }
      // Previous printed Arming Sword Parry defaults; leftover GM saves should pick up +1 / 70%.
      const savedSword = saved.weapons["arming-sword"];
      if (
        savedSword &&
        savedSword.parryBonus === 2 &&
        (savedSword.parryStamina === 20 || savedSword.parryStamina === 5 || savedSword.parryStamina == null)
      ) {
        base.weapons["arming-sword"].parryBonus = 1;
        base.weapons["arming-sword"].parryChance = 70;
      }
      // Previous printed Axe defaults; leftover GM saves should pick up Front Parry +1 / 40%.
      const savedAxe = saved.weapons.axe;
      if (
        savedAxe &&
        savedAxe.parry === false &&
        (savedAxe.parryBonus === 0 || savedAxe.parryBonus == null) &&
        (savedAxe.parryStamina === 0 || savedAxe.parryStamina == null)
      ) {
        base.weapons.axe.parry = true;
        base.weapons.axe.parryBonus = 1;
        base.weapons.axe.parryChance = 40;
      }
      // Previous printed Axe Parry always granted +1. Leftover GM saves should pick up 40%.
      if (
        savedAxe &&
        savedAxe.parry !== false &&
        (savedAxe.parryChance === 100 || savedAxe.parryChance == null) &&
        (savedAxe.parryBonus === 1 || savedAxe.parryBonus == null) &&
        (savedAxe.parryStamina === 10 || savedAxe.parryStamina === 20 || savedAxe.parryStamina == null)
      ) {
        base.weapons.axe.parryChance = 40;
      }
      // Previous printed 2-Handed Sword Attack bonus; leftover GM saves should pick up +2.
      const savedTwoHand = saved.weapons["two-hand-sword"];
      if (savedTwoHand && savedTwoHand.attack === 1) {
        base.weapons["two-hand-sword"].attack = 2;
      }
    }
    // Older GM saves predate Special / missDamage. Fill the printed defaults.
    // Leftover missDamageChance values from older saves are ignored.
    for (const id of Object.keys(base.weapons)) {
      const defaults = DEFAULT_TUNING.weapons[id];
      const savedWeapon = saved.weapons && saved.weapons[id];
      if (
        !savedWeapon ||
        !("missDamage" in savedWeapon) ||
        typeof savedWeapon.missDamage !== "number" ||
        !Number.isFinite(savedWeapon.missDamage)
      ) {
        base.weapons[id].missDamage = defaults.missDamage;
      }
      if (
        !savedWeapon ||
        !("special" in savedWeapon) ||
        typeof savedWeapon.special !== "string" ||
        savedWeapon.special === ""
      ) {
        base.weapons[id].special = defaults.special;
      }
      if (
        !savedWeapon ||
        !("parryChance" in savedWeapon) ||
        typeof savedWeapon.parryChance !== "number" ||
        !Number.isFinite(savedWeapon.parryChance)
      ) {
        // Previous printed Arming Sword Parry always granted +1. Pick up the 70% chance.
        if (id === "arming-sword") {
          base.weapons[id].parryChance = 70;
        } else if (id === "axe") {
          // Previous printed Axe Parry always granted +1. Pick up the 40% chance.
          base.weapons[id].parryChance = 40;
        } else if (savedWeapon && savedWeapon.parry) {
          base.weapons[id].parryChance = defaults.parryChance || 100;
        } else {
          base.weapons[id].parryChance = defaults.parryChance;
        }
      }
    }
    // Previous printed Mace Special; leftover GM saves should pick up None and 0 miss damage.
    const savedMace = saved.weapons && saved.weapons.mace;
    if (
      savedMace &&
      (savedMace.special === "Always deals 1 damage on a miss" ||
        savedMace.special === "50% chance to deal 1 damage on a miss" ||
        (savedMace.missDamage === 1 &&
          (savedMace.missDamageChance === 50 ||
            savedMace.missDamageChance === 100 ||
            savedMace.missDamageChance == null)))
    ) {
      base.weapons.mace.special = DEFAULT_TUNING.weapons.mace.special;
      base.weapons.mace.missDamage = 0;
    }
    if (
      !savedMace ||
      !("shieldAttackBonus" in savedMace) ||
      typeof savedMace.shieldAttackBonus !== "number" ||
      !Number.isFinite(savedMace.shieldAttackBonus)
    ) {
      base.weapons.mace.shieldAttackBonus = DEFAULT_TUNING.weapons.mace.shieldAttackBonus;
    }
    // Previous printed Arming Sword hint; leftover GM saves should pick up the 70% wording.
    const savedSwordHint = saved.weapons && saved.weapons["arming-sword"];
    if (
      savedSwordHint &&
      (savedSwordHint.hint === "Parry from the front" ||
        savedSwordHint.hint === "70% chance of +1 Def / 5 Stamina")
    ) {
      base.weapons["arming-sword"].hint = DEFAULT_TUNING.weapons["arming-sword"].hint;
    }
    // Previous printed Axe hint; leftover GM saves should pick up the 40% wording.
    const savedAxeHint = saved.weapons && saved.weapons.axe;
    if (
      savedAxeHint &&
      (savedAxeHint.hint === "Parry from the front" ||
        savedAxeHint.hint === "40% chance of +1 Def / 10 Stamina" ||
        savedAxeHint.hint == null ||
        savedAxeHint.hint === "")
    ) {
      base.weapons.axe.hint = DEFAULT_TUNING.weapons.axe.hint;
    }
    // Previous printed Mace hint; leftover GM saves should pick up the shield-attack wording.
    if (savedMace && (savedMace.hint === "No parry" || savedMace.hint == null || savedMace.hint === "")) {
      base.weapons.mace.hint = DEFAULT_TUNING.weapons.mace.hint;
    }
    for (const id of Object.keys(base.weapons)) {
      const defaults = DEFAULT_TUNING.weapons[id];
      const savedWeapon = saved.weapons && saved.weapons[id];
      if (
        !savedWeapon ||
        !("shieldAttackBonus" in savedWeapon) ||
        typeof savedWeapon.shieldAttackBonus !== "number" ||
        !Number.isFinite(savedWeapon.shieldAttackBonus)
      ) {
        base.weapons[id].shieldAttackBonus = defaults.shieldAttackBonus || 0;
      }
      delete base.weapons[id].missDamageChance;
      delete base.weapons[id].parryStamina;
      base.weapons[id].parryChance = parryChanceOf(base.weapons[id]);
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

  function sideLabel(side) {
    return SIDE_LABELS[side] || "Red";
  }

  function warriorName(side, indexOnSide) {
    return `${sideLabel(side)}${indexOnSide + 1}`;
  }

  function defaultWarriorSpec(side) {
    if (side === 1) return { armor: "medium", weapon: "axe", shield: true };
    return { armor: "heavy", weapon: "arming-sword", shield: true };
  }

  function clampCount(n) {
    const value = Math.floor(Number(n) || 1);
    return clamp(value, 1, MAX_PER_SIDE);
  }

  function normalizeWarriorSpec(spec, tuning, side, indexOnSide) {
    const fallback = defaultWarriorSpec(side);
    const incoming = spec && typeof spec === "object" ? spec : {};
    const armor = canonicalArmorId(tuning, incoming.armor || fallback.armor);
    const weapon = tuning.weapons[incoming.weapon] ? incoming.weapon : fallback.weapon;
    const twoHand = Boolean(tuning.weapons[weapon] && tuning.weapons[weapon].twoHand);
    return {
      name: warriorName(side, indexOnSide),
      armor,
      weapon,
      shield: Boolean(incoming.shield) && !twoHand,
    };
  }

  function defaultSetup(tuning) {
    return {
      red: [normalizeWarriorSpec(defaultWarriorSpec(0), tuning, 0, 0)],
      blue: [normalizeWarriorSpec(defaultWarriorSpec(1), tuning, 1, 0)],
    };
  }

  function canonicalArmorId(tuning, armorId) {
    return tuning.armor[armorId] ? armorId : "medium";
  }

  function armorOf(tuning, warrior) {
    const id = canonicalArmorId(tuning, warrior && warrior.armor);
    if (warrior && warrior.armor !== id) warrior.armor = id;
    return tuning.armor[id] || tuning.armor.medium;
  }

  function normalizeSetup(setup, tuning) {
    const next = defaultSetup(tuning);
    if (Array.isArray(setup)) {
      if (setup[0]) next.red = [normalizeWarriorSpec(setup[0], tuning, 0, 0)];
      if (setup[1]) next.blue = [normalizeWarriorSpec(setup[1], tuning, 1, 0)];
      return next;
    }
    if (!setup || typeof setup !== "object") return next;
    const redSrc = Array.isArray(setup.red) ? setup.red : [];
    const blueSrc = Array.isArray(setup.blue) ? setup.blue : [];
    const redCount = clampCount(setup.redCount || redSrc.length || 1);
    const blueCount = clampCount(setup.blueCount || blueSrc.length || 1);
    next.red = Array.from({ length: redCount }, (_, i) => normalizeWarriorSpec(redSrc[i], tuning, 0, i));
    next.blue = Array.from({ length: blueCount }, (_, i) => normalizeWarriorSpec(blueSrc[i], tuning, 1, i));
    return next;
  }

  function assignWarriorIdentity(warrior, slot, side, indexOnSide) {
    warrior.slot = slot;
    warrior.side = side;
    warrior.indexOnSide = indexOnSide;
    warrior.name = warriorName(side, indexOnSide);
  }

  function normalizeBout(bout, tuning) {
    if (!bout || !Array.isArray(bout.warriors)) return bout;
    const warriors = bout.warriors;
    const missingSide = warriors.some((w) => w && w.side == null);
    if (missingSide && warriors.length === 2) {
      assignWarriorIdentity(warriors[0], 0, 0, 0);
      assignWarriorIdentity(warriors[1], 1, 1, 0);
    } else {
      let redIndex = 0;
      let blueIndex = 0;
      warriors.forEach((warrior, slot) => {
        if (!warrior) return;
        const side = warrior.side === 1 ? 1 : 0;
        const indexOnSide = side === 1 ? blueIndex++ : redIndex++;
        assignWarriorIdentity(warrior, slot, side, indexOnSide);
      });
    }
    for (const warrior of warriors) armorOf(tuning, warrior);
    if (!Array.isArray(bout.acted) || bout.acted.length !== warriors.length) {
      bout.acted = warriors.map(() => false);
    }
    if (bout.activatingSide == null && bout.active != null && warriors[bout.active]) {
      bout.activatingSide = warriors[bout.active].side;
    }
    if (bout.initiativeWinner != null && bout.initiativeWinner !== 0 && bout.initiativeWinner !== 1) {
      if (warriors[bout.initiativeWinner]) bout.initiativeWinner = warriors[bout.initiativeWinner].side;
    }
    if (bout.initiativeWarrior == null && bout.initiativeWinner != null) {
      const holder = warriors.find((w) => w.side === bout.initiativeWinner && w.hp > 0) || warriors[bout.initiativeWinner];
      bout.initiativeWarrior = holder ? holder.slot : null;
    }
    if (bout.winner != null && bout.winner !== 0 && bout.winner !== 1 && warriors[bout.winner]) {
      bout.winner = warriors[bout.winner].side;
    }
    if (!Array.isArray(bout.activationOrder)) bout.activationOrder = [];
    bout.activationOrder = bout.activationOrder.filter((slot) => warriors[slot]);
    if (typeof bout.initiativeTied !== "boolean") bout.initiativeTied = false;
    bout.version = 3;
    migrateLegacyTurnOrder(bout, tuning);
    migrateRemovedReaction(bout, tuning);
    settleFallenWarriors(bout, tuning);
    if (bout.pendingDisengage == null) bout.pendingDisengage = null;
    if (bout.pendingShift == null) bout.pendingShift = null;
    if (bout.phase === "choose-disengage" || bout.phase === "choose-shift" || bout.phase === "shift-result") {
      if (bout.phase === "shift-result" && !bout.pendingShift) bout.phase = "act";
      if (bout.phase !== "shift-result" && !bout.pendingTarget) bout.phase = "act";
    }
    if (bout.phase === "combat" && bout.pendingCombat) {
      if (!bout.pendingCombat.attackDie) bout.pendingCombat.attackDie = d(10);
      if (!bout.pendingCombat.defendDie) bout.pendingCombat.defendDie = d(10);
      if (bout.pendingCombat.parryDie == null) bout.pendingCombat.parryDie = d(100);
      if (!bout.pendingCombat.freeAttack) bout.pendingCombat.style = "full";
      snapshotAttackerBand(bout, tuning, bout.pendingCombat);
      applyAutoParry(bout, tuning, bout.pendingCombat);
    }
    return bout;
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

  function isSpent(warrior, tuning) {
    return Boolean(warrior && warrior.hp > 0 && warrior.stamina < tuning.staminaYellowMin);
  }

  function windedAttackModOf(tuning) {
    const value = Number(tuning && tuning.windedAttackMod);
    return Number.isFinite(value) ? value : DEFAULT_TUNING.windedAttackMod;
  }

  function snapshotAttackerBand(bout, tuning, pending) {
    if (!pending) return null;
    if (pending.attackerBand === "green" || pending.attackerBand === "yellow" || pending.attackerBand === "red") {
      return pending.attackerBand;
    }
    const attacker = bout && bout.warriors ? bout.warriors[pending.attacker] : null;
    if (!attacker) return null;
    pending.attackerBand = staminaBand(attacker.hp, attacker.stamina, tuning);
    return pending.attackerBand;
  }

  function attackerBandForCombat(bout, tuning, pending) {
    if (pending && (pending.attackerBand === "green" || pending.attackerBand === "yellow" || pending.attackerBand === "red")) {
      return pending.attackerBand;
    }
    const attacker = bout && bout.warriors ? bout.warriors[pending.attacker] : null;
    if (!attacker) return "green";
    return staminaBand(attacker.hp, attacker.stamina, tuning);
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

  function makeWarrior(slot, side, indexOnSide, spec, tuning) {
    const ready = normalizeWarriorSpec(spec, tuning, side, indexOnSide);
    const armor = tuning.armor[ready.armor] || tuning.armor.medium;
    return {
      slot,
      side,
      indexOnSide,
      name: ready.name,
      armor: armor.id,
      weapon: ready.weapon,
      shield: ready.shield,
      hp: tuning.hpStart,
      stamina: tuning.staminaStart,
      initiative: armor.initStart,
      facing: side === 0 ? 3 : 0,
    };
  }

  function livingWarriors(bout, side) {
    return bout.warriors.filter((w) => w.hp > 0 && (side == null || w.side === side));
  }

  function opposingLiving(bout, slot) {
    const warrior = bout.warriors[slot];
    if (!warrior) return [];
    return livingWarriors(bout, 1 - warrior.side);
  }

  function sideAlive(bout, side) {
    return livingWarriors(bout, side).length > 0;
  }

  function newBout(setup, tuning) {
    const sides = normalizeSetup(setup, tuning);
    const warriors = [];
    sides.red.forEach((spec, indexOnSide) => {
      warriors.push(makeWarrior(warriors.length, 0, indexOnSide, spec, tuning));
    });
    sides.blue.forEach((spec, indexOnSide) => {
      warriors.push(makeWarrior(warriors.length, 1, indexOnSide, spec, tuning));
    });
    return {
      version: 2,
      phase: "initiative",
      turn: 1,
      warriors,
      adjacent: true,
      first: null,
      second: null,
      activatingSide: null,
      active: null,
      acted: warriors.map(() => false),
      movedThisAction: false,
      facedThisAction: false,
      attackedThisAction: false,
      initiativeWinner: null,
      initiativeWarrior: null,
      activationOrder: [],
      initiativeTied: false,
      pendingCombat: null,
      pendingTarget: null,
      pendingDisengage: null,
      pendingShift: null,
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
    const max = Math.max(0, Math.min(armor.move, byStamina));
    if (isSpent(warrior, tuning)) return Math.min(1, max);
    return max;
  }

  function activationMoveMax(bout, tuning, warrior) {
    if (!warrior) return 0;
    if (isSpent(warrior, tuning) && bout && bout.movedThisAction) return 0;
    return affordableMove(warrior, tuning);
  }

  function canAfford(warrior, cost) {
    return warrior.hp > 0 && warrior.stamina >= cost;
  }

  function affordances(bout, tuning, slot) {
    const w = bout.warriors[slot];
    if (!w) {
      return {
        moveMax: 0,
        canMove: false,
        canMeleeMove: false,
        canDisengage: false,
        canShift: false,
        canFace: false,
        canFullAttack: false,
        canRest: false,
        canParry: false,
        foeAlive: false,
      };
    }
    const weapon = weaponOf(tuning, w);
    const moveMax = activationMoveMax(bout, tuning, w);
    const acting = bout.phase === "act" && bout.active === slot && w.hp > 0;
    const pending = bout.pendingCombat;
    const inCombatAttack = bout.phase === "combat" && pending && pending.attacker === slot && w.hp > 0;
    const foeAlive = opposingLiving(bout, slot).length > 0;
    const spent = isSpent(w, tuning);
    return {
      moveMax,
      canMove: acting && !bout.attackedThisAction && moveMax > 0,
      canMeleeMove: acting && !bout.attackedThisAction && moveMax > 0,
      canDisengage: acting && !bout.attackedThisAction && moveMax > 0 && foeAlive,
      canShift:
        acting &&
        !bout.attackedThisAction &&
        moveMax > 0 &&
        foeAlive &&
        canAfford(w, tuning.moveStaminaPerHex),
      canFace: acting && !bout.attackedThisAction && canAfford(w, tuning.faceStamina),
      canFullAttack:
        foeAlive &&
        !spent &&
        ((acting && !bout.attackedThisAction) || inCombatAttack) &&
        canAfford(w, weapon.fullStamina),
      canRest: acting,
      canParry:
        weapon.parry &&
        w.hp > 0 &&
        pending &&
        pending.defender === slot &&
        pending.arc === "front",
      foeAlive,
    };
  }

  function publicWarrior(warrior, tuning) {
    const armor = armorOf(tuning, warrior);
    const weapon = weaponOf(tuning, warrior);
    const band = staminaBand(warrior.hp, warrior.stamina, tuning);
    return {
      slot: warrior.slot,
      side: warrior.side,
      indexOnSide: warrior.indexOnSide,
      name: warrior.name,
      armor: armor.id,
      armorLabel: armor.label,
      weapon: warrior.weapon,
      weaponLabel: weapon.label,
      weaponSpecial: weapon.special || "None",
      missDamage: missDamageOf(weapon),
      parryChance: parryChanceOf(weapon),
      shieldAttackBonus: shieldAttackBonusOf(weapon),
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
      activatingSide: bout.activatingSide,
      active: bout.active,
      acted: bout.acted.slice(),
      movedThisAction: bout.movedThisAction,
      facedThisAction: bout.facedThisAction,
      attackedThisAction: bout.attackedThisAction,
      initiativeWinner: bout.initiativeWinner,
      initiativeWarrior: bout.initiativeWarrior,
      activationOrder: livingActivationOrder(bout),
      initiativeTied: Boolean(bout.initiativeTied),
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
            parryDie: bout.pendingCombat.parryDie,
            freeAttack: Boolean(bout.pendingCombat.freeAttack),
            modifiers: combatModifiers(bout, tuning, bout.pendingCombat),
            preview: combatPreview(bout, tuning, bout.pendingCombat),
          }
        : null,
      pendingTarget: bout.pendingTarget
        ? {
            attacker: bout.pendingTarget.attacker,
            arc: normalizeArc(bout.pendingTarget.arc),
            kind: bout.pendingTarget.kind || "attack",
          }
        : null,
      pendingDisengage: bout.pendingDisengage
        ? {
            mover: bout.pendingDisengage.mover,
            attackers: (bout.pendingDisengage.attackers || []).slice(),
            index: bout.pendingDisengage.index || 0,
          }
        : null,
      pendingShift: bout.pendingShift
        ? {
            mover: bout.pendingShift.mover,
            opponent: bout.pendingShift.opponent,
            roll: bout.pendingShift.roll,
            chance: bout.pendingShift.chance,
            success: Boolean(bout.pendingShift.success),
          }
        : null,
      winner: bout.winner,
      log: bout.log.slice(),
      warriors: bout.warriors.map((w) => publicWarrior(w, tuning)),
      affordances: bout.warriors.map((_, slot) => affordances(bout, tuning, slot)),
    };
  }

  function shuffleInPlace(list) {
    for (let i = list.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = list[i];
      list[i] = list[j];
      list[j] = tmp;
    }
    return list;
  }

  function orderFromRolls(rolls) {
    const sorted = (rolls || []).slice().sort((a, b) => b.score - a.score);
    const order = [];
    let tied = false;
    let i = 0;
    while (i < sorted.length) {
      let j = i + 1;
      while (j < sorted.length && sorted[j].score === sorted[i].score) j += 1;
      const group = sorted.slice(i, j);
      if (group.length > 1) {
        tied = true;
        shuffleInPlace(group);
      }
      for (const roll of group) order.push(roll.slot);
      i = j;
    }
    return { order, tied };
  }

  function orderNames(bout, order) {
    return (order || [])
      .map((slot) => bout.warriors[slot] && bout.warriors[slot].name)
      .filter(Boolean)
      .join(", ");
  }

  function livingActivationOrder(bout) {
    const order = Array.isArray(bout && bout.activationOrder) ? bout.activationOrder : [];
    return order.filter((slot) => {
      const warrior = bout.warriors && bout.warriors[slot];
      return Boolean(warrior && warrior.hp > 0);
    });
  }

  function dropFallenFromInitiative(bout) {
    if (!bout || !Array.isArray(bout.warriors)) return;
    bout.activationOrder = livingActivationOrder(bout);
    const firstLiving = bout.activationOrder[0];
    const holder = bout.initiativeWarrior != null ? bout.warriors[bout.initiativeWarrior] : null;
    if (!holder || holder.hp <= 0) {
      const next = firstLiving != null ? bout.warriors[firstLiving] : livingWarriors(bout)[0];
      bout.initiativeWarrior = next ? next.slot : null;
      if (next) bout.initiativeWinner = next.side;
    }
    if (bout.first != null && (!bout.warriors[bout.first] || bout.warriors[bout.first].hp <= 0)) {
      bout.first = firstLiving != null ? firstLiving : null;
    }
    if (bout.second != null && (!bout.warriors[bout.second] || bout.warriors[bout.second].hp <= 0)) {
      bout.second = bout.activationOrder[1] != null ? bout.activationOrder[1] : null;
    }
  }

  function nextReadySlot(bout) {
    const order = livingActivationOrder(bout);
    for (const slot of order) {
      if (!bout.acted[slot]) return slot;
    }
    return null;
  }

  function beginWarriorActivation(bout, slot) {
    const warrior = bout.warriors[slot];
    if (!warrior || warrior.hp <= 0) return false;
    bout.active = slot;
    bout.activatingSide = warrior.side;
    bout.initiativeWarrior = bout.activationOrder[0] != null ? bout.activationOrder[0] : slot;
    startAction(bout);
    logLine(bout, `${warrior.name} acts.`);
    return true;
  }

  function beginNextActivation(bout, tuning) {
    if (endIfNeeded(bout)) return false;
    const slot = nextReadySlot(bout);
    if (slot == null) return false;
    return beginWarriorActivation(bout, slot);
  }

  function rollInitiative(bout, tuning) {
    const living = livingWarriors(bout);
    const rolls = living.map((w) => {
      const die = d(100);
      return { slot: w.slot, score: w.initiative - die, die };
    });
    const ranked = orderFromRolls(rolls);
    bout.activationOrder = ranked.order;
    bout.initiativeTied = ranked.tied;
    const firstSlot = ranked.order[0];
    const first = firstSlot != null ? bout.warriors[firstSlot] : null;
    bout.initiativeWarrior = first ? first.slot : null;
    bout.initiativeWinner = first ? first.side : 0;
    bout.first = first ? first.slot : null;
    bout.second = ranked.order[1] != null ? ranked.order[1] : null;
    bout.activatingSide = null;
    bout.active = null;
    bout.acted = bout.warriors.map(() => false);
    bout.pendingTarget = null;
    bout.pendingCombat = null;
    bout.phase = first ? "choose-order" : "ended";
    if (ranked.tied) {
      logLine(bout, "Initiative tied after modifiers; tied warriors were ordered at random.");
    }
    const names = orderNames(bout, ranked.order);
    if (names) logLine(bout, `Initiative order: ${names}.`);
    if (first) {
      logLine(bout, `${first.name} is first in the Initiative order and may go first or defer.`);
    }
    return bout.initiativeWinner;
  }

  function migrateLegacyTurnOrder(bout, tuning) {
    if (!bout || bout.phase === "ended" || bout.phase === "setup") return bout;
    if (Array.isArray(bout.activationOrder) && bout.activationOrder.length) return bout;
    if (bout.phase === "initiative") {
      rollInitiative(bout, tuning);
      return bout;
    }
    if (bout.phase === "choose-order") {
      rollInitiative(bout, tuning);
      return bout;
    }
    const acted = [];
    const waiting = [];
    for (const warrior of bout.warriors) {
      if (!warrior || warrior.hp <= 0) continue;
      if (bout.acted[warrior.slot]) acted.push(warrior.slot);
      else waiting.push(warrior.slot);
    }
    if (bout.active != null && waiting.includes(bout.active)) {
      waiting.splice(waiting.indexOf(bout.active), 1);
      waiting.unshift(bout.active);
    } else {
      shuffleInPlace(waiting);
    }
    bout.activationOrder = acted.concat(waiting);
    if (bout.phase === "choose-actor") beginNextActivation(bout, tuning);
    return bout;
  }

  function migrateRemovedReaction(bout, tuning) {
    if (!bout) return bout;
    const stuck = bout.phase === "reaction" || bout.phase === "choose-reactor";
    bout.pendingReaction = null;
    if (!stuck) return bout;
    if (bout.active != null && bout.warriors[bout.active] && bout.warriors[bout.active].hp > 0) {
      bout.phase = "act";
      maybeFinishAction(bout, tuning);
      return bout;
    }
    if (nextReadySlot(bout) != null) {
      beginNextActivation(bout, tuning);
      return bout;
    }
    bout.phase = "act";
    return bout;
  }

  function chooseOrder(bout, goFirst) {
    if (bout.phase !== "choose-order" && bout.phase !== "initiative") return;
    if (!Array.isArray(bout.activationOrder) || !bout.activationOrder.length) {
      rollInitiative(bout);
    }
    if (bout.phase !== "choose-order") return;
    if (goFirst === false && bout.activationOrder.length > 1) {
      const deferred = bout.activationOrder.shift();
      bout.activationOrder.push(deferred);
      const holder = bout.warriors[deferred];
      if (holder) logLine(bout, `${holder.name} defers and acts last this turn.`);
    }
    const firstSlot = nextReadySlot(bout);
    if (firstSlot != null) beginWarriorActivation(bout, firstSlot);
  }

  function chooseActor(bout, slot) {
    if (endIfNeeded(bout)) return { ok: true };
    if (bout.phase !== "choose-actor" && bout.phase !== "act") {
      return { ok: false, error: "No warrior to choose." };
    }
    const warrior = bout.warriors[slot];
    if (!warrior || warrior.hp <= 0) return { ok: false, error: "That warrior cannot act." };
    if (bout.acted[slot]) return { ok: false, error: "That warrior already acted this turn." };
    const expected = nextReadySlot(bout);
    if (expected != null && slot !== expected) {
      return { ok: false, error: "That warrior is not next in the Initiative order." };
    }
    beginWarriorActivation(bout, slot);
    return { ok: true };
  }

  function startAction(bout) {
    bout.movedThisAction = false;
    bout.facedThisAction = false;
    bout.attackedThisAction = false;
    bout.pendingCombat = null;
    bout.pendingTarget = null;
    bout.pendingDisengage = null;
    bout.pendingShift = null;
    bout.phase = "act";
  }

  function startNextTurn(bout, tuning) {
    bout.turn += 1;
    bout.phase = "initiative";
    bout.active = null;
    bout.activatingSide = null;
    bout.activationOrder = [];
    bout.initiativeTied = false;
    logLine(bout, `Turn ${bout.turn} begins.`);
    rollInitiative(bout, tuning);
  }

  function finishAction(bout, tuning) {
    dropFallenFromInitiative(bout);
    if (endIfNeeded(bout)) return;
    if (bout.active != null) bout.acted[bout.active] = true;
    if (beginNextActivation(bout, tuning)) return;
    startNextTurn(bout, tuning);
  }

  function settleFallenWarriors(bout, tuning) {
    if (!bout || !Array.isArray(bout.warriors)) return bout;
    dropFallenFromInitiative(bout);
    if (bout.phase === "ended" || bout.phase === "setup") return bout;
    if (endIfNeeded(bout)) return bout;

    if (bout.pendingCombat) {
      const attacker = bout.warriors[bout.pendingCombat.attacker];
      const defender = bout.warriors[bout.pendingCombat.defender];
      if (!attacker || attacker.hp <= 0 || !defender || defender.hp <= 0) {
        bout.pendingCombat = null;
        if (bout.phase === "combat") bout.phase = "act";
      }
    }
    if (bout.pendingTarget) {
      const attacker = bout.warriors[bout.pendingTarget.attacker];
      if (!attacker || attacker.hp <= 0) {
        bout.pendingTarget = null;
        if (bout.phase === "choose-target" || bout.phase === "choose-disengage" || bout.phase === "choose-shift") {
          bout.phase = "act";
        }
      }
    }
    if (bout.pendingDisengage) {
      const mover = bout.warriors[bout.pendingDisengage.mover];
      if (!mover || mover.hp <= 0) bout.pendingDisengage = null;
    }
    if (bout.pendingShift) {
      const mover = bout.warriors[bout.pendingShift.mover];
      if (!mover || mover.hp <= 0) {
        bout.pendingShift = null;
        if (bout.phase === "shift-result") bout.phase = "act";
      }
    }

    if (bout.phase === "choose-order" || bout.phase === "initiative") {
      const firstSlot = nextReadySlot(bout);
      if (firstSlot != null) {
        const first = bout.warriors[firstSlot];
        bout.initiativeWarrior = first.slot;
        bout.initiativeWinner = first.side;
        bout.first = first.slot;
        bout.second = bout.activationOrder[1] != null ? bout.activationOrder[1] : null;
      }
      return bout;
    }

    const active = bout.active != null ? bout.warriors[bout.active] : null;
    const activeFallen = bout.active != null && (!active || active.hp <= 0);
    if (activeFallen) {
      bout.active = null;
      bout.activatingSide = null;
      bout.pendingCombat = null;
      bout.pendingTarget = null;
    }

    if (
      activeFallen ||
      bout.phase === "choose-actor" ||
      ((bout.phase === "act" ||
        bout.phase === "combat" ||
        bout.phase === "choose-target" ||
        bout.phase === "choose-disengage" ||
        bout.phase === "choose-shift" ||
        bout.phase === "shift-result") &&
        bout.active == null)
    ) {
      if (beginNextActivation(bout, tuning)) return bout;
      if (bout.phase !== "ended") startNextTurn(bout, tuning);
    }
    return bout;
  }

  function endIfNeeded(bout) {
    const redAlive = sideAlive(bout, 0);
    const blueAlive = sideAlive(bout, 1);
    if (redAlive && blueAlive) return false;
    bout.phase = "ended";
    bout.pendingCombat = null;
    bout.pendingTarget = null;
    bout.active = null;
    if (!redAlive && !blueAlive) {
      bout.winner = null;
      logLine(bout, "Both sides fall.");
    } else {
      bout.winner = redAlive ? 0 : 1;
      const living = livingWarriors(bout, bout.winner);
      if (living.length === 1 && bout.warriors.filter((w) => w.side === bout.winner).length === 1) {
        logLine(bout, `${living[0].name} stands victorious.`);
      } else {
        logLine(bout, `${sideLabel(bout.winner)} stands victorious.`);
      }
    }
    return true;
  }

  function applyFace(bout, tuning, slot, facing) {
    if (bout.phase !== "act" || bout.active !== slot) return { ok: false, error: "Not your action." };
    const w = bout.warriors[slot];
    if (!w || w.hp <= 0) return { ok: false, error: "That warrior cannot act." };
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

  function applyMove(bout, tuning, slot, hexes, melee) {
    if (bout.phase !== "act" || bout.active !== slot) return { ok: false, error: "Not your action." };
    const w = bout.warriors[slot];
    if (!w || w.hp <= 0) return { ok: false, error: "That warrior cannot act." };
    const n = Math.max(0, Math.floor(Number(hexes) || 0));
    const spent = isSpent(w, tuning);
    if (spent && bout.movedThisAction) {
      return { ok: false, error: "Spent warriors cannot move again this activation." };
    }
    if (n < 1) return { ok: false, error: "Choose at least 1 hex." };
    if (spent && n > 1) return { ok: false, error: "Spent warriors can move at most 1 hex." };
    const max = activationMoveMax(bout, tuning, w);
    if (n > max) return { ok: false, error: "That march is too far for armor or wind." };
    spendStamina(w, n * tuning.moveStaminaPerHex, tuning);
    shiftInitiative(w, -n * tuning.moveInitPerHex, tuning);
    bout.movedThisAction = true;
    if (melee) {
      logLine(bout, `${w.name} made a melee move of ${n} hex${n === 1 ? "" : "es"}.`);
    } else {
      logLine(bout, `${w.name} moves ${n} hex${n === 1 ? "" : "es"}.`);
    }
    maybeFinishAction(bout, tuning);
    return { ok: true };
  }

  function livingFoeSlots(bout, slot) {
    return opposingLiving(bout, slot).map((w) => w.slot);
  }

  function normalizeTargetList(bout, slot, targets) {
    const allowed = new Set(livingFoeSlots(bout, slot));
    const seen = new Set();
    const list = [];
    for (const raw of Array.isArray(targets) ? targets : []) {
      const foe = Math.floor(Number(raw));
      if (!allowed.has(foe) || seen.has(foe)) continue;
      seen.add(foe);
      list.push(foe);
    }
    return list;
  }

  function canTakeFreeAttack(bout, tuning, slot) {
    const w = bout.warriors[slot];
    if (!w || w.hp <= 0) return false;
    if (isSpent(w, tuning)) return false;
    return canAfford(w, weaponOf(tuning, w).fullStamina);
  }

  function beginDisengagePick(bout, tuning, slot) {
    if (bout.phase !== "act" || bout.active !== slot) return { ok: false, error: "Not your action." };
    const afford = affordances(bout, tuning, slot);
    if (!afford.canDisengage) return { ok: false, error: "That warrior cannot disengage." };
    const foes = livingFoeSlots(bout, slot);
    if (!foes.length) return { ok: false, error: "No living opposing warrior." };
    if (foes.length === 1) return applyDisengage(bout, tuning, slot, foes);
    bout.pendingTarget = { attacker: slot, kind: "disengage" };
    bout.phase = "choose-disengage";
    logLine(bout, `${bout.warriors[slot].name} chooses who gets a free attack.`);
    return { ok: true };
  }

  function applyDisengage(bout, tuning, slot, targets) {
    if (
      (bout.phase !== "act" && bout.phase !== "choose-disengage") ||
      bout.active !== slot
    ) {
      return { ok: false, error: "Not your action." };
    }
    const w = bout.warriors[slot];
    if (!w || w.hp <= 0) return { ok: false, error: "That warrior cannot act." };
    const afford = affordances(bout, tuning, slot);
    if (bout.phase === "act" && !afford.canDisengage) {
      return { ok: false, error: "That warrior cannot disengage." };
    }
    if (isSpent(w, tuning) && bout.movedThisAction) {
      return { ok: false, error: "Spent warriors cannot move again this activation." };
    }
    if (activationMoveMax(bout, tuning, w) < 1) {
      return { ok: false, error: "That march is too far for armor or wind." };
    }
    const attackers = normalizeTargetList(bout, slot, targets);
    if (!attackers.length) return { ok: false, error: "Pick at least one adjacent enemy." };
    spendStamina(w, tuning.moveStaminaPerHex, tuning);
    shiftInitiative(w, -tuning.moveInitPerHex, tuning);
    bout.movedThisAction = true;
    bout.pendingTarget = null;
    bout.pendingDisengage = { mover: slot, attackers, index: 0 };
    logLine(bout, `${w.name} disengages 1 hex.`);
    nextDisengageAttack(bout, tuning);
    return { ok: true };
  }

  function nextDisengageAttack(bout, tuning) {
    const pending = bout.pendingDisengage;
    if (!pending) {
      bout.phase = "act";
      maybeFinishAction(bout, tuning);
      return false;
    }
    const mover = bout.warriors[pending.mover];
    if (!mover || mover.hp <= 0) {
      bout.pendingDisengage = null;
      bout.pendingCombat = null;
      settleFallenWarriors(bout, tuning);
      return false;
    }
    while (pending.index < pending.attackers.length) {
      const slot = pending.attackers[pending.index];
      pending.index += 1;
      const attacker = bout.warriors[slot];
      if (!attacker || attacker.hp <= 0) continue;
      if (!canTakeFreeAttack(bout, tuning, slot)) {
        logLine(
          bout,
          isSpent(attacker, tuning)
            ? `${attacker.name} is Spent and cannot take the free attack.`
            : `${attacker.name} is too spent for the free attack.`
        );
        continue;
      }
      openCombat(bout, tuning, slot, pending.mover, "flank");
      bout.pendingCombat.freeAttack = true;
      bout.pendingCombat.style = "disengage";
      logLine(bout, `${attacker.name} takes a free Flank attack on ${mover.name}.`);
      return true;
    }
    bout.pendingDisengage = null;
    if (endIfNeeded(bout)) return false;
    bout.phase = "act";
    maybeFinishAction(bout, tuning);
    return false;
  }

  function beginShiftPick(bout, tuning, slot) {
    if (bout.phase !== "act" || bout.active !== slot) return { ok: false, error: "Not your action." };
    const afford = affordances(bout, tuning, slot);
    if (!afford.canShift) return { ok: false, error: "That warrior cannot shift." };
    const foes = livingFoeSlots(bout, slot);
    if (!foes.length) return { ok: false, error: "No living opposing warrior." };
    if (foes.length === 1) return applyShift(bout, tuning, slot, foes[0]);
    bout.pendingTarget = { attacker: slot, kind: "shift" };
    bout.phase = "choose-shift";
    logLine(bout, `${bout.warriors[slot].name} chooses who to shift around.`);
    return { ok: true };
  }

  function shiftChanceOf(tuning, warrior) {
    const armor = armorOf(tuning, warrior);
    const value = Number(armor && armor.shiftChance);
    if (Number.isFinite(value)) return clamp(value, 0, 100);
    return armor && armor.id === "heavy" ? 45 : 60;
  }

  function shiftFailCost(tuning) {
    const value = Number(tuning && tuning.shiftFailStamina);
    return Number.isFinite(value) ? Math.max(0, value) : 4;
  }

  function applyShift(bout, tuning, slot, target) {
    if ((bout.phase !== "act" && bout.phase !== "choose-shift") || bout.active !== slot) {
      return { ok: false, error: "Not your action." };
    }
    const w = bout.warriors[slot];
    if (!w || w.hp <= 0) return { ok: false, error: "That warrior cannot act." };
    if (isSpent(w, tuning) && bout.movedThisAction) {
      return { ok: false, error: "Spent warriors cannot move again this activation." };
    }
    if (!canAfford(w, tuning.moveStaminaPerHex) || activationMoveMax(bout, tuning, w) < 1) {
      return { ok: false, error: "Too spent to shift." };
    }
    const foes = livingFoeSlots(bout, slot);
    let opponentSlot = target;
    if (opponentSlot == null && foes.length === 1) opponentSlot = foes[0];
    const opponent = bout.warriors[opponentSlot];
    if (!opponent || opponent.hp <= 0 || opponent.side === w.side) {
      return { ok: false, error: "Choose a living opposing warrior." };
    }
    const chance = shiftChanceOf(tuning, w);
    const roll = d(100);
    const success = roll <= chance;
    shiftInitiative(w, -tuning.moveInitPerHex, tuning);
    if (success) {
      spendStamina(w, tuning.moveStaminaPerHex, tuning);
      bout.movedThisAction = true;
      logLine(bout, `${w.name} shifts 1 hex. Shift Roll ${roll} vs ${chance}%.`);
    } else {
      const failCost = shiftFailCost(tuning);
      spendStamina(w, failCost, tuning);
      spendStamina(opponent, failCost, tuning);
      logLine(bout, `${w.name} fails the shift. Shift Roll ${roll} vs ${chance}%.`);
    }
    bout.pendingTarget = null;
    bout.pendingShift = {
      mover: slot,
      opponent: opponent.slot,
      roll,
      chance,
      success,
    };
    bout.phase = "shift-result";
    return { ok: true };
  }

  function continueShift(bout, tuning) {
    if (bout.phase !== "shift-result" || !bout.pendingShift) {
      return { ok: false, error: "No shift result to continue." };
    }
    const success = Boolean(bout.pendingShift.success);
    bout.pendingShift = null;
    bout.phase = "act";
    if (!success) {
      finishAction(bout, tuning);
      return { ok: true };
    }
    maybeFinishAction(bout, tuning);
    return { ok: true };
  }

  function hasRemainingAction(bout, tuning) {
    if (bout.phase !== "act" || bout.active == null) return false;
    const afford = affordances(bout, tuning, bout.active);
    return Boolean(
      afford.canMove || afford.canDisengage || afford.canShift || afford.canFullAttack || afford.canRest
    );
  }

  function maybeFinishAction(bout, tuning) {
    if (bout.phase !== "act") return;
    if (endIfNeeded(bout)) return;
    if (!hasRemainingAction(bout, tuning)) finishAction(bout, tuning);
  }

  function defenderParries(tuning, defender, pending) {
    if (!defender || !pending) return false;
    const weapon = weaponOf(tuning, defender);
    return Boolean(weapon && weapon.parry && (pending.arc || "front") === "front");
  }

  function applyAutoParry(bout, tuning, pending) {
    if (!pending) return false;
    const defender = bout && bout.warriors ? bout.warriors[pending.defender] : null;
    pending.parry = defenderParries(tuning, defender, pending);
    return pending.parry;
  }

  function combatModifiers(bout, tuning, pending) {
    const attacker = bout.warriors[pending.attacker];
    const defender = bout.warriors[pending.defender];
    const weapon = weaponOf(tuning, attacker);
    const armor = armorOf(tuning, defender);
    const arc = pending.arc || "front";
    const attackMods = [];
    const defendMods = [];
    attackMods.push({ id: "weapon", label: weapon.label, value: weapon.attack });
    const vsShield = shieldAttackBonusOf(weapon);
    if (defender.shield && vsShield) {
      attackMods.push({ id: "vs-shield", label: "vs Shield", value: vsShield });
    }
    attackMods.push({ id: "full", label: "Attack", value: 0 });
    if (arc === "flank") attackMods.push({ id: "flank", label: "Flank", value: tuning.flankAttackBonus });
    if (arc === "rear") attackMods.push({ id: "rear", label: "Rear", value: tuning.rearAttackBonus });
    if (arc === "front") attackMods.push({ id: "front", label: "Front", value: 0 });
    // Winded uses the attacker's band before the attack Stamina cost is paid.
    if (attackerBandForCombat(bout, tuning, pending) === "yellow") {
      attackMods.push({ id: "winded", label: "Winded", value: windedAttackModOf(tuning) });
    }
    defendMods.push({ id: "armor", label: `${armor.label} armor`, value: armor.defense });
    if (defender.shield && arc === "front") {
      defendMods.push({ id: "shield", label: "Shield", value: tuning.shieldDefense });
    }
    if (defenderParries(tuning, defender, pending)) {
      const defWeapon = weaponOf(tuning, defender);
      defendMods.push({
        id: "parry",
        label: `${defWeapon.label} Parry`,
        value: appliedParryBonus(defWeapon, pending.parryDie),
      });
    }
    const attackBonus = attackMods.reduce((s, m) => s + m.value, 0);
    const defendBonus = defendMods.reduce((s, m) => s + m.value, 0);
    return { attackMods, defendMods, attackBonus, defendBonus, arc, weapon, armor };
  }

  function missDamageOf(weapon) {
    const value = Number(weapon && weapon.missDamage);
    return Number.isFinite(value) && value > 0 ? value : 0;
  }

  function parryChanceOf(weapon) {
    if (!weapon || !weapon.parry) return 0;
    const raw = Number(weapon.parryChance);
    if (!Number.isFinite(raw)) return 100;
    if (raw <= 0) return 0;
    // Accept a stored 0.7 as 70% or 0.4 as 40%. Other values are already percents, so 1 stays 1%.
    const pct = raw === 0.7 ? 70 : raw === 0.4 ? 40 : raw;
    return clamp(pct, 0, 100);
  }

  function shieldAttackBonusOf(weapon) {
    const value = Number(weapon && weapon.shieldAttackBonus);
    return Number.isFinite(value) ? value : 0;
  }

  function specialSucceeds(specialDie, chancePct) {
    const chance = Number(chancePct);
    if (!Number.isFinite(chance) || chance <= 0) return false;
    if (chance >= 100) return true;
    const roll = Math.floor(Number(specialDie) || 0);
    return roll >= 1 && roll <= chance;
  }

  function parrySucceeds(parryDie, chancePct) {
    return specialSucceeds(parryDie, chancePct);
  }

  function appliedParryBonus(weapon, parryDie) {
    if (!weapon || !weapon.parry) return 0;
    const bonus = Number(weapon.parryBonus);
    if (!Number.isFinite(bonus) || bonus === 0) return 0;
    return parrySucceeds(parryDie, parryChanceOf(weapon)) ? bonus : 0;
  }

  function combatOutcome(attackTotal, defendTotal) {
    const hit = attackTotal > defendTotal;
    const margin = hit ? attackTotal - defendTotal : 0;
    return { hit, margin, damage: margin };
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
    const defWeapon = weaponOf(tuning, defender);
    const parryChance = parryChanceOf(defWeapon);
    const parryDie = pending.parryDie || null;
    const parrying = defenderParries(tuning, defender, pending);
    const parryBonusApplied = parrying ? appliedParryBonus(defWeapon, parryDie) : 0;
    const parrySucceeded = parrying ? parrySucceeds(parryDie, parryChance) : false;
    const outcome = ready
      ? combatOutcome(attackTotal, defendTotal)
      : { hit: null, margin: 0, damage: 0 };
    return {
      attackDie,
      defendDie,
      parryDie,
      ready,
      attackMods: mods.attackMods,
      defendMods: mods.defendMods,
      attackBonus: mods.attackBonus,
      defendBonus: mods.defendBonus,
      attackTotal,
      defendTotal,
      hit: outcome.hit,
      style: pending.style,
      weaponLabel: weapon.label,
      weaponSpecial: weapon.special || "None",
      parry: parrying,
      parryChance,
      parrySucceeded,
      parryBonusApplied,
      defenderWeaponLabel: defWeapon.label,
      margin: outcome.margin,
      damage: outcome.damage,
      defenderName: defender.name,
      defenderHp: defender.hp,
      hpAfter: Math.max(0, defender.hp - (outcome.damage || 0)),
    };
  }

  function normalizeArc(arc) {
    if (arc === "flank" || arc === "rear") return arc;
    return "front";
  }

  function openCombat(bout, tuning, slot, target, arc) {
    const w = bout.warriors[slot];
    const defender = bout.warriors[target];
    const chosenArc = normalizeArc(arc);
    bout.pendingTarget = null;
    bout.pendingCombat = {
      attacker: slot,
      defender: target,
      style: "full",
      approachDir: defender.facing,
      arc: chosenArc,
      parry: false,
      attackDie: d(10),
      defendDie: d(10),
      parryDie: d(100),
      modifiers: null,
      attackerBand: staminaBand(w.hp, w.stamina, tuning),
    };
    applyAutoParry(bout, tuning, bout.pendingCombat);
    bout.pendingCombat.modifiers = combatModifiers(bout, tuning, bout.pendingCombat);
    bout.phase = "combat";
    const arcName = arcLabel(chosenArc);
    logLine(
      bout,
      `${w.name} attacks ${defender.name} from the ${arcName.toLowerCase()}. Attack Roll ${bout.pendingCombat.attackDie}, Defense Roll ${bout.pendingCombat.defendDie}.`
    );
    return { ok: true };
  }

  function declareAttack(bout, tuning, slot, target, arc) {
    if (bout.phase !== "act" || bout.active !== slot) return { ok: false, error: "Not your action." };
    const w = bout.warriors[slot];
    if (!w || w.hp <= 0) return { ok: false, error: "That warrior cannot act." };
    const weapon = weaponOf(tuning, w);
    const chosenArc = normalizeArc(arc);
    if (isSpent(w, tuning)) return { ok: false, error: "Spent warriors cannot attack." };
    if (!canAfford(w, weapon.fullStamina)) return { ok: false, error: "Too spent for that attack." };
    const foes = opposingLiving(bout, slot);
    if (!foes.length) return { ok: false, error: "No living opposing warrior to strike." };
    let defenderSlot = target;
    if (defenderSlot == null && foes.length === 1) defenderSlot = foes[0].slot;
    if (defenderSlot == null) {
      bout.pendingTarget = { attacker: slot, arc: chosenArc };
      bout.phase = "choose-target";
      logLine(bout, `${w.name} chooses a target for a ${arcLabel(chosenArc).toLowerCase()} attack.`);
      return { ok: true };
    }
    const defender = bout.warriors[defenderSlot];
    if (!defender || defender.hp <= 0 || defender.side === w.side) {
      return { ok: false, error: "Choose a living opposing warrior." };
    }
    return openCombat(bout, tuning, slot, defenderSlot, chosenArc);
  }

  function chooseTarget(bout, tuning, slot) {
    if (bout.phase !== "choose-target" || !bout.pendingTarget) {
      return { ok: false, error: "No target to choose." };
    }
    const attacker = bout.pendingTarget.attacker;
    const arc = normalizeArc(bout.pendingTarget.arc);
    if (bout.active !== attacker) return { ok: false, error: "Not your action." };
    bout.phase = "act";
    bout.pendingTarget = null;
    return declareAttack(bout, tuning, attacker, slot, arc);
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
    applyAutoParry(bout, tuning, bout.pendingCombat);
    bout.pendingCombat.modifiers = combatModifiers(bout, tuning, bout.pendingCombat);
    return { ok: true };
  }

  function setCombatStyle(bout, tuning) {
    if (bout.phase !== "combat" || !bout.pendingCombat) return { ok: false };
    bout.pendingCombat.style = "full";
    bout.pendingCombat.modifiers = combatModifiers(bout, tuning, bout.pendingCombat);
    return { ok: true };
  }

  function setParry(bout, tuning) {
    // Old clients may still send a Parry toggle. Parry is now automatic.
    if (bout.phase !== "combat" || !bout.pendingCombat) return { ok: false };
    applyAutoParry(bout, tuning, bout.pendingCombat);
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
    if (!attacker || attacker.hp <= 0 || !defender || defender.hp <= 0) {
      const freeAttack = Boolean(pending.freeAttack);
      bout.pendingCombat = null;
      bout.phase = "act";
      if (freeAttack) nextDisengageAttack(bout, tuning);
      else settleFallenWarriors(bout, tuning);
      return { ok: false, error: "That warrior is out of the game." };
    }
    const weapon = weaponOf(tuning, attacker);
    const defWeapon = weaponOf(tuning, defender);
    pending.style = pending.freeAttack ? "disengage" : "full";
    if (isSpent(attacker, tuning) || !canAfford(attacker, weapon.fullStamina)) {
      const freeAttack = Boolean(pending.freeAttack);
      bout.pendingCombat = null;
      bout.phase = "act";
      const note = isSpent(attacker, tuning) ? "Spent warriors cannot attack." : "Too spent to finish the attack.";
      logLine(bout, `${attacker.name} cannot finish the attack. ${note}`);
      if (freeAttack) nextDisengageAttack(bout, tuning);
      else maybeFinishAction(bout, tuning);
      return { ok: true, cancelled: true, note };
    }
    if (pending.parryDie == null) pending.parryDie = d(100);
    applyAutoParry(bout, tuning, pending);
    snapshotAttackerBand(bout, tuning, pending);
    pending.modifiers = combatModifiers(bout, tuning, pending);
    spendStamina(attacker, weapon.fullStamina, tuning);
    shiftInitiative(attacker, -tuning.attackInitFull, tuning);
    if (pending.parry) {
      shiftInitiative(defender, -tuning.parryInit, tuning);
    }
    pending.modifiers = combatModifiers(bout, tuning, pending);
    const mods = combatModifiers(bout, tuning, pending);
    const attackTotal = pending.attackDie + mods.attackBonus;
    const defendTotal = pending.defendDie + mods.defendBonus;
    const outcome = combatOutcome(attackTotal, defendTotal);
    const hit = outcome.hit;
    const damage = outcome.damage;
    if (damage > 0) {
      defender.hp = Math.max(0, defender.hp - damage);
    }
    if (defender.hp <= 0) {
      logLine(bout, `${defender.name} falls and is out of the game.`);
      dropFallenFromInitiative(bout);
    }
    const arcName = arcLabel(pending.arc);
    if (pending.parry) {
      const parryChance = parryChanceOf(defWeapon);
      const parryBonusApplied = appliedParryBonus(defWeapon, pending.parryDie);
      if (parryChance > 0 && parryChance < 100) {
        if (parryBonusApplied > 0) {
          logLine(
            bout,
            `${defender.name} parries. Parry Roll ${pending.parryDie}: +${parryBonusApplied} Defense.`
          );
        } else {
          logLine(
            bout,
            `${defender.name} tries to parry. Parry Roll ${pending.parryDie} failed. +0 Defense.`
          );
        }
      }
    }
    if (hit) {
      logLine(
        bout,
        `${attacker.name} hits ${defender.name} from the ${arcName.toLowerCase()} for ${damage} (Margin: ${attackTotal} − ${defendTotal}). ${defender.name} has ${defender.hp} HP.`
      );
    } else {
      logLine(
        bout,
        `${defender.name} turns the blow from the ${arcName.toLowerCase()} (${defendTotal} vs ${attackTotal}). Damage 0.`
      );
    }
    const freeAttack = Boolean(pending.freeAttack);
    bout.pendingCombat = null;
    if (endIfNeeded(bout)) return { ok: true, hit, damage, attackTotal, defendTotal };
    if (freeAttack) {
      bout.phase = "act";
      nextDisengageAttack(bout, tuning);
      return { ok: true, hit, damage, attackTotal, defendTotal };
    }
    bout.attackedThisAction = true;
    bout.phase = "act";
    finishAction(bout, tuning);
    return { ok: true, hit, damage, attackTotal, defendTotal };
  }

  function applyRest(bout, tuning, slot) {
    if (bout.phase !== "act" || bout.active !== slot) return { ok: false, error: "Not your action." };
    const w = bout.warriors[slot];
    if (!w || w.hp <= 0) return { ok: false, error: "That warrior cannot act." };
    recoverStamina(w, tuning.restStamina, tuning);
    shiftInitiative(w, tuning.restInitiative, tuning);
    logLine(bout, `${w.name} rests and catches breath.`);
    finishAction(bout, tuning);
    return { ok: true };
  }

  function endAction(bout, tuning, slot) {
    if (bout.phase !== "act" || bout.active !== slot) return { ok: false, error: "Not your action." };
    const w = bout.warriors[slot];
    if (!w || w.hp <= 0) return { ok: false, error: "That warrior cannot act." };
    logLine(bout, `${w.name} ends the action.`);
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
    if (bout.phase !== "ended") settleFallenWarriors(bout, tuning);
    if (bout.phase === "ended") return { ok: false, error: "The bout has ended." };
    switch (intent.type) {
      case "choose-order":
        if (bout.phase !== "choose-order" && bout.phase !== "initiative") return { ok: false };
        chooseOrder(bout, Boolean(intent.goFirst));
        return { ok: true };
      case "choose-actor":
        return chooseActor(bout, intent.slot);
      case "face":
        return applyFace(bout, tuning, intent.slot, intent.facing);
      case "move":
        return applyMove(bout, tuning, intent.slot, intent.hexes, false);
      case "melee-move":
        return applyMove(bout, tuning, intent.slot, intent.hexes, true);
      case "disengage":
        if (Array.isArray(intent.targets)) return applyDisengage(bout, tuning, intent.slot, intent.targets);
        return beginDisengagePick(bout, tuning, intent.slot);
      case "shift":
        if (intent.target != null) return applyShift(bout, tuning, intent.slot, intent.target);
        return beginShiftPick(bout, tuning, intent.slot);
      case "shift-continue":
        return continueShift(bout, tuning);
      case "choose-reactor":
      case "skip-reaction":
      case "react":
        migrateRemovedReaction(bout, tuning);
        return { ok: true };
      case "attack":
        return declareAttack(bout, tuning, intent.slot, intent.target, intent.arc);
      case "choose-target":
        return chooseTarget(bout, tuning, intent.slot);
      case "combat-arc":
        return setCombatArc(bout, tuning, intent);
      case "combat-style":
        return setCombatStyle(bout, tuning);
      case "parry":
        return setParry(bout, tuning);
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
    MAX_PER_SIDE,
    SIDE_LABELS,
    DEFAULT_TUNING,
    sideLabel,
    warriorName,
    defaultSetup,
    clone,
    d,
    mergeTuning,
    loadTuning,
    saveTuning,
    resetTuning,
    canonicalArmorId,
    armorOf,
    normalizeSetup,
    normalizeBout,
    weaponOf,
    staminaBand,
    isSpent,
    windedAttackModOf,
    bandLabel,
    relativeFacing,
    arcFromRelative,
    arcLabel,
    normalizeArc,
    makeWarrior,
    newBout,
    livingWarriors,
    opposingLiving,
    publicBout,
    affordances,
    affordableMove,
    activationMoveMax,
    orderFromRolls,
    rollInitiative,
    livingActivationOrder,
    dropFallenFromInitiative,
    applyIntent,
    shiftChanceOf,
    shiftFailCost,
    combatModifiers,
    combatOutcome,
    combatPreview,
    missDamageOf,
    parryChanceOf,
    shieldAttackBonusOf,
    specialSucceeds,
    parrySucceeds,
    appliedParryBonus,
    defenderParries,
  };
})(window);
