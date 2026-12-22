const root = document.getElementById("packet");
const btnPrint = document.getElementById("btn-print");

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function paras(parent, list) {
  if (!list) return;
  for (const t of list) parent.appendChild(el("p", null, t));
}

function renderRead(lines, tag) {
  const box = el("div", "read");
  box.appendChild(el("span", "tag", tag || "Read to players"));
  paras(box, lines);
  return box;
}

function renderNpcs(parent, list) {
  if (!list?.length) return;
  for (const n of list) {
    const block = el("div", "npc");
    block.appendChild(el("p", "line", n.line));
    block.appendChild(el("p", null, n.text));
    parent.appendChild(block);
  }
}

const MONSTER_COLS = [
  ["skill", "Skill"],
  ["damage", "Damage"],
  ["toughness", "Toughness"],
  ["block", "Block"],
  ["health", "Health"],
  ["arcana", "Arcana"],
  ["agility", "Agility"],
  ["willpower", "Willpower"],
  ["init", "Init"],
];

function renderMonsterBlock(block) {
  const wrap = el("div", "stat monster-block");
  wrap.appendChild(el("h3", null, block.title));
  if (block.intro) wrap.appendChild(el("p", null, block.intro));

  const table = el("table", "monster-table");
  const thead = el("thead");
  const headRow = el("tr");
  headRow.appendChild(el("th", null, ""));
  for (const [, label] of MONSTER_COLS) headRow.appendChild(el("th", null, label));
  thead.appendChild(headRow);
  table.appendChild(thead);

  const tbody = el("tbody");
  for (const m of block.monsters || []) {
    const row = el("tr", "nums");
    row.appendChild(el("th", null, m.name));
    for (const [key] of MONSTER_COLS) {
      row.appendChild(el("td", null, m[key] == null ? "—" : String(m[key])));
    }
    tbody.appendChild(row);
    if (m.notes?.length) {
      const noteRow = el("tr", "notes");
      const cell = document.createElement("td");
      cell.colSpan = MONSTER_COLS.length + 1;
      const list = el("ul");
      for (const n of m.notes) list.appendChild(el("li", null, n));
      cell.appendChild(list);
      noteRow.appendChild(cell);
      tbody.appendChild(noteRow);
    }
  }
  table.appendChild(tbody);
  wrap.appendChild(table);
  return wrap;
}

function renderSection(sec) {
  const wrap = el("section", "section" + (sec.pageBreak ? " page-break" : ""));
  if (sec.heading) {
    wrap.appendChild(el(sec.level === 4 ? "h4" : "h2", null, sec.heading));
  }
  if (sec.readAloud?.length) wrap.appendChild(renderRead(sec.readAloud));
  if (sec.reads?.length) {
    for (const r of sec.reads) wrap.appendChild(renderRead(r.lines, r.tag));
  }
  paras(wrap, sec.paragraphs);

  if (sec.staff?.length) {
    wrap.appendChild(el("h4", null, "Who runs the inn"));
    renderNpcs(wrap, sec.staff);
  }
  if (sec.patrons?.length) {
    wrap.appendChild(el("h4", null, "Patrons"));
    renderNpcs(wrap, sec.patrons);
  }
  renderNpcs(wrap, sec.npcs);

  if (sec.encounter) {
    const box = el("div", "encounter");
    box.appendChild(el("h3", null, sec.encounter.title));
    if (sec.encounter.foes) box.appendChild(el("p", null, sec.encounter.foes));
    if (sec.encounter.notes) box.appendChild(el("p", null, sec.encounter.notes));
    if (sec.encounter.tactics) box.appendChild(el("p", null, "Tactics: " + sec.encounter.tactics));
    if (sec.encounter.terrain?.length) {
      const ul = el("ul");
      for (const t of sec.encounter.terrain) ul.appendChild(el("li", null, t));
      box.appendChild(ul);
    }
    wrap.appendChild(box);
  }

  if (sec.monsterBlock) {
    wrap.appendChild(renderMonsterBlock(sec.monsterBlock));
  }

  if (sec.stats?.length) {
    for (const s of sec.stats) {
      const block = el("div", "stat");
      const p = el("p");
      const name = el("span", "name", s.name + " Stats: ");
      p.appendChild(name);
      p.appendChild(document.createTextNode(s.block));
      block.appendChild(p);
      wrap.appendChild(block);
    }
  }

  if (sec.items?.length) {
    for (const it of sec.items) {
      const block = el("div", "item");
      const p = el("p");
      p.appendChild(el("span", "name", it.name + ". "));
      p.appendChild(document.createTextNode(it.text));
      block.appendChild(p);
      wrap.appendChild(block);
    }
  }

  if (sec.afterReads?.length) {
    for (const r of sec.afterReads) wrap.appendChild(renderRead(r.lines, r.tag));
  }

  return wrap;
}

async function init() {
  const res = await fetch("adventure.json?v=42");
  if (!res.ok) {
    root.appendChild(el("p", null, "Could not load adventure.json."));
    return;
  }
  const data = await res.json();
  const head = el("header", "masthead");
  head.appendChild(el("h1", null, data.title));
  head.appendChild(el("p", "subtitle", data.subtitle));
  head.appendChild(el("p", "disclaimer", data.disclaimer));
  root.appendChild(head);
  data.sections.filter((sec) => !sec.hidden).forEach((sec) => root.appendChild(renderSection(sec)));
}

btnPrint.addEventListener("click", () => window.print());
init();
