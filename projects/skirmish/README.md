# Skirmish

Man-to-man medieval combat tracker for Dennis's historical tabletop game on a physical hex grid. Two warriors, hidden Stamina and Initiative, and opposed d10 fights.

## Local URL

http://localhost:3000/projects/skirmish/

TV / monitor view: http://localhost:3000/projects/skirmish/tv.html

## Play

1. Open a **Local bout** on one phone, or **Host** a 4-letter room for two phones.
2. Name each warrior, pick Heavy / Medium / Light armor, a weapon, and a shield. Unarmored is reserved. A 2-Handed Sword turns the shield off.
3. Each turn the app rolls hidden Initiative. The winner goes first or defers.
4. Move, face, and judge adjacency on the real hex table, then record hexes, attacks, reactions, and rest here. **Rest** stays available for the whole activation, including after a move.
5. Enter physical d10 results or tap **Roll**. During combat, tap **Front**, **Flank**, or **Rear** for the attack arc. Armor works from every side. A shield and an Arming Sword parry only from the front three hexes. The Arming Sword Parry default is **+2 defense for 20 Stamina**. Full Attack and Parry grey out when that warrior cannot afford them. The **Totals & Breakdown** box shows each roll, every modifier, Hit or Miss, and damage. Tap **Accept** to apply the clash.

Stamina and Initiative stay hidden. Fighter cards and the TV turn Green (Fresh), Yellow (Winded), or Red (Spent), and darken when a warrior is Dead.

## Multiplayer

PeerJS room codes, same pattern as Market Day. The host tab stays open. **Copy link** shares the join URL. The TV view can watch a local bout or join the same room. No custom backend and no login.

## GM tuning

The **GM** button opens default numbers: weapon damage and Stamina, armor defense and movement, reaction target, rest recovery, and the rest. Arming Sword defaults include Parry bonus 2 and Parry Stamina 20. Values save in `localStorage`. **Reset to defaults** restores the printed list.


