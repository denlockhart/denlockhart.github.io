import json
import pathlib

COMMON = [
    ("Any", "Act on Initiative",
     "You can play any card to allow 1 unit from a brigade that failed an activation test or that did not receive a message to take an action."),
    ("10", "Capture",
     "Play this card in your fate phase. Pick 1 enemy controlled objective. If you control it at the end of the game, it counts as 2 objectives when determining the winner of the game."),
    ("9", "Surprise Attack",
     "Play this card before a unit makes an assault. That unit can carry out 1 move before it assaults."),
    ("8", "Inspiration",
     "Play this card after a friendly unit fails a valour test or brigade fails a fortitude test. The test is passed."),
    ("7", "Directed Fire",
     "Play this card when an enemy unit is chosen as a target in the fire phase. Add 1 to the fire value of the attacking unit. In addition, artillery units on a hill can trace a line of sight to the target across units that are not on a hill."),
    ("6", "Deadly Attack",
     "Play this card after a friendly unit fails 1 or more hit tests. Reroll the failed hit tests."),
    ("5", "Stubborn",
     "Play this card before a unit carries out an action. Remove 1 loss marker from that unit (even if it has only 1 loss)."),
    ("4", "Breakthrough",
     "Play this card at the end of your melee phase. Pick 1 brigade. Units from that brigade can make 1 move (they cannot assault, retreat or double)."),
    ("3", "Confusion",
     "Play this card at the start of an enemy turn. The enemy cannot automatically activate a brigade that turn and any enemy reinforcements due to arrive that turn arrive 1 turn later."),
    ("2", "Tide of Battle",
     "Play this card immediately. Shuffle all your discarded fate cards (including this one) back into your fate deck."),
    ("Ace", "All Out Attack",
     "Play this card at the start of your melee phase. Pick 1 friendly leader. Add 1 to the melee value of friendly units that are within 12\" of that leader in that phase."),
]

NATIONAL = {
    "napoleonic-british": [
        ("King", "Perfect Volleys",
         "Play this card in your fire phase. Pick 1 British brigade. Add 1 to the fire value of British infantry units from that brigade for the rest of the phase."),
        ("Queen", "Defensive Fire",
         "Play this card in the enemy melee phase. Pick 1 British brigade. Add 1 to the melee value of British infantry units from that brigade for the rest of the phase."),
        ("Jack", "Scum of the Earth",
         "Play this card in a melee phase. Subtract 1 from valour tests for enemy units that are in contact with one or more British infantry units in the phase."),
    ],
    "napoleonic-french": [
        ("King", "Vive L'Empereur!",
         "Play this card when a French brigade successfully activates. Add 6\" to the move distance of its units for the rest of the phase."),
        ("Queen", "Attaque à Outrance",
         "Play this card in a melee phase. Pick 1 French brigade. For the rest of the phase add 1 to the melee value of units from that brigade that are in attack column formation."),
        ("Jack", "Les Grognards",
         "Play this card in your fate phase. Pick 1 French unit that has suffered 1 or more losses. Add 1 to the unit's melee value and Tenacity for the rest of the game."),
    ],
    "napoleonic-spanish": [
        ("King", "Conquerors of the Conquerors",
         "Play this card when you test the status of an unpredictable unit, instead of rolling the dice. Add 1 to the unit's melee value and tenacity for the rest of the battle."),
        ("Queen", "An Invisible Enemy",
         "Play this card when an enemy player makes a successful messenger test. The test is failed."),
        ("Jack", "The Spanish Ulcer",
         "Play this card when an enemy unit occupies a defendable terrain feature or finishes a move within 6\" of an objective that you control. The unit suffers 1 loss."),
    ],
}

ORDER = ["Any", "King", "Queen", "Jack", "10", "9", "8", "7", "6", "5", "4", "3", "2", "Ace"]

def build_fate_cards(army_id):
    by_rank = {rank: (name, text) for rank, name, text in COMMON}
    for rank, name, text in NATIONAL[army_id]:
        by_rank[rank] = (name, text)
    return [
        {"rank": rank, "name": by_rank[rank][0], "text": by_rank[rank][1]}
        for rank in ORDER
    ]

project = pathlib.Path(__file__).resolve().parents[1]
army_dir = project / "data" / "armies"
bundled = {}
for army_id in NATIONAL:
    path = army_dir / f"{army_id}.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    cards = build_fate_cards(army_id)
    data["fateCards"] = cards
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    bundled[army_id] = cards
    print("Updated", path.name)

js = "window.VF_FATE_CARDS = " + json.dumps(bundled, indent=2, ensure_ascii=False) + ";\n"
for out in (project / "web" / "fate-cards.js",):
    out.write_text(js, encoding="utf-8")
    print("Wrote", out)
