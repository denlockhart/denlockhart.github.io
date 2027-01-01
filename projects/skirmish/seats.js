/* Seat assignment and action permission for hosted Skirmish games.
 * Host is Red (0). The first player guest is Blue (1). TV and extra phones watch. */
(function (root) {
  function helloRole(msg) {
    return msg && msg.role === "tv" ? "tv" : "player";
  }

  function assignGuestSeat(connections, hello, conn) {
    if (helloRole(hello) === "tv") return "tv";
    const taken = (connections || []).some((other) => other && other !== conn && other.seat === 1);
    return taken ? "tv" : 1;
  }

  function readSeat(value) {
    if (value === 0 || value === 1 || value === "tv") return value;
    return null;
  }

  function playerGuestConnected(connections) {
    return (connections || []).some((conn) => conn && conn.seat === 1);
  }

  function canControlSide(opts) {
    const mode = opts?.mode;
    const seat = opts?.seat;
    const tableControl = Boolean(opts?.tableControl);
    const side = opts?.side;
    if (mode === "guest") return seat === side;
    if (mode === "host" && !tableControl) return seat === side;
    return true;
  }

  function warriorSide(bout, slot) {
    const warrior = bout?.warriors?.[slot];
    if (warrior && (warrior.side === 0 || warrior.side === 1)) return warrior.side;
    return null;
  }

  function intentSide(bout, intent) {
    if (!bout || !intent) return null;
    if (intent.type === "choose-order") {
      const holder = bout.warriors?.[bout.initiativeWarrior];
      if (holder && (holder.side === 0 || holder.side === 1)) return holder.side;
      return bout.initiativeWinner === 0 || bout.initiativeWinner === 1 ? bout.initiativeWinner : null;
    }
    if (intent.type === "choose-target" || intent.type === "disengage" || intent.type === "shift") {
      const attacker = intent.slot != null ? intent.slot : bout.pendingTarget?.attacker;
      return warriorSide(bout, attacker);
    }
    if (intent.type === "resolve-combat") return warriorSide(bout, bout.pendingCombat?.attacker);
    if (intent.type === "shift-continue") return warriorSide(bout, bout.pendingShift?.mover);
    if (intent.slot != null) return warriorSide(bout, intent.slot);
    return null;
  }

  function intentAllowed(opts) {
    const actorSeat = opts?.actorSeat;
    const tableControl = Boolean(opts?.tableControl);
    const intent = opts?.intent || {};
    const bout = opts?.bout;
    if (actorSeat === "tv") return false;
    if (intent.type === "reset" || intent.type === "undo") {
      return actorSeat === 0 || actorSeat === 1 || tableControl;
    }
    if (actorSeat !== 0 && actorSeat !== 1) return tableControl;
    const side = intentSide(bout, intent);
    if (side == null) return true;
    return side === actorSeat;
  }

  root.SkirmishSeats = {
    helloRole,
    assignGuestSeat,
    readSeat,
    playerGuestConnected,
    canControlSide,
    intentSide,
    intentAllowed,
  };
})(typeof window !== "undefined" ? window : globalThis);
