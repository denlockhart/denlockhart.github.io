# denlockhart.com — Agent Instructions

Edit this file to tell AI assistants how to work in this repo.

## What this repo is

A **multi-project static site** for Dennis Lockhart's personal web projects. It is hosted at [denlockhart.com](https://denlockhart.com/).

This is **not** a single-application repository. Think of it as a small project host:

- **Site shell** at the repo root — home page that lists projects
- **Individual projects** in `projects/<slug>/` — each is self-contained
- **Netlify** deploys the whole repo; `netlify.toml` maps short public URLs to project folders

## Live site

- **Home:** https://www.denlockhart.com/
- **Repo:** https://github.com/denlockhart/denlockhart.github.io
- **Hosting:** GitHub Pages (`.nojekyll`, `CNAME` for custom domain)

## Repository layout

```
denlockhart.com/
  index.html              # Home page — project index
  site.css                # Home page styles only
  netlify.toml            # Optional Netlify rewrites + headers
  .nojekyll               # GitHub Pages — skip Jekyll
  projects/
    army-builder/         # VF Army Builder (only project so far)
      README.md
      index.html, app.js, style.css, ...
      data/               # Game reference data (not user saves)
```

## Working on a specific project

1. Identify which project under `projects/` you are changing.
2. Read that project's `README.md` for project-specific rules.
3. Keep changes scoped to that project folder unless you are updating the home page, site styles, or Netlify config.
4. User-specific data (saved army lists, preferences, etc.) belongs in **browser localStorage**, not in the repo.

## Adding a new project

1. Create `projects/<slug>/` with the app files.
2. Add a project card to root `index.html`.
3. Add `projects/<slug>/README.md`.
4. Add Netlify rewrites in `netlify.toml` if the project needs a short URL (see root `README.md`).
5. Optionally add `.cursor/rules/<slug>.mdc` with `globs: projects/<slug>/**/*`.

## Local development

**One-off (foreground):**

```bash
npm start
```

**Always on (background, restarts if it crashes):**

```bash
npm install
npm run serve:daemon    # start in background
npm run serve:status    # check it's running
npm run serve:stop      # stop when you want
```

Site URL: **http://localhost:3000/**

| Page | Local URL |
|------|-----------|
| Home | http://localhost:3000/ |
| Army Builder | http://localhost:3000/projects/army-builder/ |
| HIIT Timer | http://localhost:3000/projects/hiit-timer/ |
| Voice Timer | http://localhost:3000/projects/voice-timer/ |
| Stratagem Sleeves | http://localhost:3000/projects/stratagem-sleeves/ |
| Tyranids QRS | http://localhost:3000/projects/tyranid-qrs/ |
| Market Day | http://localhost:3000/projects/stock-game/ |
| Plus Practice | http://localhost:3000/projects/addition-flashcards/ |
| Times Practice | http://localhost:3000/projects/multiplication-flashcards/ |
| The Viking Witch | http://localhost:3000/projects/viking-witch/ |
| The Midnight Conclave | http://localhost:3000/projects/heroic-adventures/ |
| Kings of War Army Builder | http://localhost:3000/projects/kow-army-builder/ |
| Warmaster Army Builder | http://localhost:3000/projects/warmaster-army-builder/ |
| Warmaster Combat | http://localhost:3000/projects/warmaster-combat/ |
| Player Screen | http://localhost:3000/projects/player-screen/ |
| Portrait | http://localhost:3000/projects/portrait/ |

Use `/projects/<slug>/` paths locally (Netlify short URLs may not work with `serve`).

**Start automatically when Windows logs in (once):**

```powershell
npm run serve:daemon
npm run serve:save
npm run serve:autostart
```

That drops a Startup shortcut so PM2 resurrects the site after reboot. Undo with `npm run serve:autostart:remove`.

(`pm2 startup` does not work on Windows — use `serve:autostart` instead.)

**Agent rule:** Before any deploy or push, remind the user to check **http://localhost:3000/** (or the relevant project URL) if the daemon is running.

## Deployment

- Production branch: `main` — push to deploy on GitHub Pages automatically.
- Custom domain: `www.denlockhart.com` via `CNAME` file and GoDaddy DNS.
- Only push when asked to deploy.
- **Mandatory:** Before any push/deploy, have the user check the local server first (`npm run serve:daemon` or `npm start`) and give them the relevant **http://localhost:3000/...** URL(s). Do not push until they have reviewed locally (or explicitly say they already did).

## Coding conventions (repo-wide)

- **Static site** — no framework, no bundler, no build step unless a project explicitly adds one.
- Keep diffs small and focused; match the style of the project you are editing.
- Do not add dependencies unless there is a clear need.
- Do not add markdown/docs files unless requested (except updating README/AGENTS when structure changes).

## Git and commits

- Create commits when you complete a feature or request.
- Do not push unless explicitly asked.

## Things to avoid

- Treating this repo as only the army builder — check whether changes belong at the site root or inside a project folder.
- Putting user-specific saved data in the repo — that belongs in localStorage.
- Over-engineering shared abstractions across projects — each project should stay self-contained.
