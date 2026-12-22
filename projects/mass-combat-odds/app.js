const ATTACKER_PRESETS = {
  "line-infantry": { stands: 1, attacksPerStand: 1 },
  "heavy-infantry": { stands: 1, attacksPerStand: 1 },
  "elite-infantry": { stands: 1, attacksPerStand: 1 },
  cavalry: { stands: 2, attacksPerStand: 1 },
  "artillery-battery": { stands: 1, attacksPerStand: 1 },
};

const $ = (id) => document.getElementById(id);

const els = {
  attackerPreset: $("attacker-preset"),
  stands: $("stands"),
  attacksPerStand: $("attacks-per-stand"),
  defenderPreset: $("defender-preset"),
  targetAc: $("target-ac"),
  targetStands: $("target-stands"),
  needRoll: $("need-roll"),
  hitPct: $("hit-pct"),
  expectedHits: $("expected-hits"),
  totalAttacks: $("total-attacks"),
  verdict: $("verdict"),
  distribution: $("distribution"),
  btnRoll: $("btn-roll"),
  btnClear: $("btn-clear"),
  rollSummary: $("roll-summary"),
  rollList: $("roll-list"),
};

/** Hit when d20 >= AC. */
function hitProbability(ac) {
  if (ac <= 1) return 1;
  if (ac > 20) return 0;
  return (21 - ac) / 20;
}

function neededRoll(ac) {
  if (ac <= 1) return "1+ (auto-hit)";
  if (ac > 20) return "— (cannot hit)";
  return `${ac}+`;
}

function binomialPmf(n, k, p) {
  if (k < 0 || k > n) return 0;
  let coeff = 1;
  for (let i = 0; i < k; i++) coeff = (coeff * (n - i)) / (i + 1);
  return coeff * p ** k * (1 - p) ** (n - k);
}

function pct(n) {
  return `${(n * 100).toFixed(1)}%`;
}

function readInputs() {
  const stands = Math.max(1, parseInt(els.stands.value, 10) || 1);
  const attacksPerStand = Math.max(1, parseInt(els.attacksPerStand.value, 10) || 1);
  const ac = Math.max(1, parseInt(els.targetAc.value, 10) || 1);
  const targetStands = Math.max(1, parseInt(els.targetStands.value, 10) || 1);
  const totalAttacks = stands * attacksPerStand;
  const pHit = hitProbability(ac);
  const expected = totalAttacks * pHit;

  return { stands, attacksPerStand, ac, targetStands, totalAttacks, pHit, expected };
}

function verdictText(pHit) {
  if (pHit >= 0.55) return "Favourable — massed fire should tell.";
  if (pHit >= 0.35) return "Contested — volume of fire matters.";
  if (pHit >= 0.15) return "Poor — need weight of numbers.";
  if (pHit > 0) return "Difficult — only high rolls get through.";
  return "Cannot hit — AC is higher than 20.";
}

function renderDistribution(n, p) {
  if (n > 40) {
    els.distribution.innerHTML = `<p class="muted">Distribution hidden for ${n} attacks (expected value shown above).</p>`;
    return;
  }

  const rows = [];
  for (let k = 0; k <= n; k++) {
    const prob = binomialPmf(n, k, p);
    if (prob < 0.001 && k !== Math.round(n * p)) continue;
    rows.push({ k, prob });
  }

  const maxProb = Math.max(...rows.map((r) => r.prob), 0.001);
  els.distribution.innerHTML = `
    <h3>Hit distribution (${n} attacks)</h3>
    <ul class="dist-bars">
      ${rows
        .map(
          ({ k, prob }) => `
        <li>
          <span class="dist-label">${k}</span>
          <span class="dist-bar" style="width:${(prob / maxProb) * 100}%"></span>
          <span class="dist-pct">${pct(prob)}</span>
        </li>`
        )
        .join("")}
    </ul>`;
}

function updateOdds() {
  const { totalAttacks, pHit, expected, ac, targetStands } = readInputs();

  els.needRoll.textContent = neededRoll(ac);
  els.hitPct.textContent = pct(pHit);
  els.expectedHits.textContent = expected.toFixed(2);
  els.totalAttacks.textContent = String(totalAttacks);
  els.verdict.textContent = verdictText(pHit);

  const overflow =
    expected > targetStands
      ? ` Expected hits exceed ${targetStands} target stand${targetStands === 1 ? "" : "s"} — surplus may spill to rear ranks.`
      : "";
  els.verdict.textContent += overflow;

  renderDistribution(totalAttacks, pHit);
}

function applyAttackerPreset() {
  const preset = ATTACKER_PRESETS[els.attackerPreset.value];
  if (!preset) return;
  els.stands.value = preset.stands;
  els.attacksPerStand.value = preset.attacksPerStand;
  updateOdds();
}

function applyDefenderPreset() {
  const val = els.defenderPreset.value;
  if (val === "custom") return;
  els.targetAc.value = val;
  updateOdds();
}

function rollDie() {
  return Math.floor(Math.random() * 20) + 1;
}

function isHit(face, ac) {
  return face >= ac;
}

function resolveVolley() {
  const { totalAttacks, ac } = readInputs();
  const rolls = [];
  let hits = 0;

  for (let i = 0; i < totalAttacks; i++) {
    const face = rollDie();
    const hit = isHit(face, ac);
    if (hit) hits++;
    rolls.push({ face, hit });
  }

  els.rollSummary.textContent = `${hits} hit${hits === 1 ? "" : "s"} of ${totalAttacks} attacks (roll ≥ AC ${ac}).`;
  els.rollList.innerHTML = rolls
    .map(
      (r, i) =>
        `<li class="${r.hit ? "hit" : "miss"}"><span class="roll-idx">${i + 1}</span> d20 = ${r.face} · ${r.hit ? "HIT" : "miss"}</li>`
    )
    .join("");
}

function clearRolls() {
  els.rollSummary.textContent = "No rolls yet.";
  els.rollList.innerHTML = "";
}

for (const el of [els.stands, els.attacksPerStand, els.targetAc, els.targetStands]) {
  el.addEventListener("input", () => {
    els.attackerPreset.value = "custom";
    els.defenderPreset.value = "custom";
    updateOdds();
  });
}

els.attackerPreset.addEventListener("change", applyAttackerPreset);
els.defenderPreset.addEventListener("change", applyDefenderPreset);
els.btnRoll.addEventListener("click", resolveVolley);
els.btnClear.addEventListener("click", clearRolls);

updateOdds();
