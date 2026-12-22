# The Midnight Conclave

Printable GM session manuscript for [Heroic Adventures 2nd Edition](https://www.alexlockhart.me/2025/10/announcing-heroic-adventures-2nd-edition.html), laid out like *The Cursed Spire*: background, village with **Read to players**, NPCs as `Name, role, age`, rooms, and stat blocks (`Initiative, Skill, Agility, Strength, Willpower, Arcana. HP. Attack… exploding`).

Fan content — monster numbers are table shorthand, not official stats. Verify against the rulebook before play.

## Local URL

http://localhost:3000/projects/heroic-adventures/

PDF: http://localhost:3000/projects/heroic-adventures/The-Midnight-Conclave.pdf

Rebuild after editing `adventure.json`:

```bash
npm run heroic-adventures:pdf
```

## Files

| File | Use |
|------|-----|
| `adventure.json` | All story copy and fan stat blocks |
| `index.html` / `app.js` / `style.css` | Packet layout and print |

Edit the JSON to change the adventure; bump `?v=` on the CSS/JS/JSON URLs if the browser caches an old packet.
