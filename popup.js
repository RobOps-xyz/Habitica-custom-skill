const STORAGE_KEYS = {
  userId: "habitica_userId",
  apiToken: "habitica_apiToken",
  skills: "habitica_skills",
};

const state = {
  view: "skills",
  skills: [],
  stats: null,
  connected: false,
  castingId: null,
  draft: null,
};

function $(id) {
  return document.getElementById(id);
}

function hasChromeStorage() {
  return typeof chrome !== "undefined" && chrome.storage && chrome.storage.local;
}

function storageGet(keys) {
  return new Promise((resolve) => {
    if (hasChromeStorage()) {
      chrome.storage.local.get(keys, resolve);
      return;
    }
    const result = {};
    for (const key of keys) {
      try {
        const raw = localStorage.getItem("hcs_" + key);
        result[key] = raw == null ? undefined : JSON.parse(raw);
      } catch {
        result[key] = undefined;
      }
    }
    resolve(result);
  });
}

function storageSet(obj) {
  return new Promise((resolve) => {
    if (hasChromeStorage()) {
      chrome.storage.local.set(obj, resolve);
      return;
    }
    for (const [key, value] of Object.entries(obj)) {
      localStorage.setItem("hcs_" + key, JSON.stringify(value));
    }
    resolve();
  });
}

function showToast(msg, type = "success") {
  const toast = $("toast");
  toast.textContent = msg;
  toast.className = type;
  toast.hidden = false;
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => {
    toast.hidden = true;
  }, 5200);
}

function getCredentials() {
  return {
    userId: $("userId").value.trim(),
    apiToken: $("apiToken").value.trim(),
  };
}

function headers(creds) {
  return {
    "x-api-user": creds.userId,
    "x-api-key": creds.apiToken,
    "x-client": creds.userId + "-HabiticaCustomSkills",
    "Content-Type": "application/json",
  };
}

function showView(name) {
  state.view = name;
  $("skillsView").hidden = name !== "skills";
  $("variablesView").hidden = name !== "variables";
  $("editorView").hidden = name !== "editor";
  $("settingsView").hidden = name !== "settings";
  document.querySelector(".tabs").hidden = name !== "skills" && name !== "variables";
  document.querySelectorAll(".tab").forEach((tab) => {
    tab.classList.toggle("active", tab.dataset.tab === name);
  });
  $("settingsBtn").classList.toggle("active", name === "settings");
  $("settingsBtn").setAttribute("aria-pressed", name === "settings" ? "true" : "false");
}

function fmt(n) {
  return typeof n === "number" && Number.isFinite(n) ? String(Math.round(n)) : "—";
}

function setText(id, value) {
  const el = $(id);
  if (el) el.textContent = value;
}

function renderStats() {
  const stats = state.stats;
  const hp = stats ? Math.round(stats.hp) : null;
  const maxHp = stats && typeof stats.maxHealth === "number" ? Math.round(stats.maxHealth) : null;
  const mp = stats ? Math.round(stats.mp) : null;
  const maxMp = stats && typeof stats.maxMP === "number" ? Math.round(stats.maxMP) : null;

  setText("statHp", hp == null ? "—" : maxHp != null ? hp + "/" + maxHp : String(hp));
  setText("statMp", mp == null ? "—" : maxMp != null ? mp + "/" + maxMp : String(mp));
  setText("statGp", stats ? fmt(stats.gp) : "—");
  setText("statXp", stats ? fmt(stats.exp) : "—");

  ["str", "con", "int", "per"].forEach((key) => {
    const el = $("buff" + key[0].toUpperCase() + key.slice(1));
    if (!el) return;
    el.textContent = stats ? fmt(readCurrent(stats, key)) : "—";
    el.classList.toggle("is-empty", !stats);
  });

  $("statsBar").classList.toggle("is-empty", !stats);
}

function effectBadges(effects) {
  return effects.map((effect) => {
    const def = getVariable(effect.variable);
    if (!def) return "";
    const sign = effect.delta < 0 ? "cost" : "gain";
    return `<span class="badge badge-${def.key} badge-${sign}">${formatDelta(effect.delta)} ${def.short}</span>`;
  }).join("");
}

function renderSkills() {
  const list = $("skillList");
  const empty = $("skillsEmpty");
  $("connectBanner").hidden = state.connected;

  if (!state.skills.length) {
    list.innerHTML = "";
    empty.hidden = false;
    return;
  }

  empty.hidden = true;
  list.innerHTML = state.skills.map((skill) => {
    const casting = state.castingId === skill.id;
    const disabled = !state.connected || Boolean(state.castingId);
    return `
      <article class="skill-card" data-skill-id="${skill.id}">
        <div class="skill-top">
          <div class="skill-icon" aria-hidden="true">${skill.icon}</div>
          <div class="skill-copy">
            <h3 class="skill-name">${escapeHtml(skill.name)}</h3>
            ${skill.description ? `<p class="skill-desc">${escapeHtml(skill.description)}</p>` : ""}
            <div class="skill-costs">${effectBadges(skill.effects)}</div>
          </div>
          <div class="skill-actions">
            <button type="button" class="icon-btn" data-action="edit" title="Edit skill" aria-label="Edit ${escapeAttr(skill.name)}">✎</button>
            <button type="button" class="icon-btn" data-action="delete" title="Delete skill" aria-label="Delete ${escapeAttr(skill.name)}">✕</button>
          </div>
        </div>
        <button type="button" class="cast-btn" data-action="cast" ${disabled ? "disabled" : ""}>
          ${casting ? "Casting…" : "Cast skill"}
        </button>
      </article>
    `;
  }).join("");
}

function renderCatalog() {
  const root = $("variableCatalog");
  const usage = {};
  state.skills.forEach((skill) => {
    skill.effects.forEach((effect) => {
      usage[effect.variable] = (usage[effect.variable] || 0) + 1;
    });
  });

  root.innerHTML = VARIABLE_GROUPS.map((group) => {
    const vars = listVariables().filter((item) => item.group === group.id);
    const cards = vars.map((item) => {
      const current = state.stats ? readCurrent(state.stats, item.key) : null;
      const max = item.capMaxFrom && state.stats && typeof state.stats[item.capMaxFrom] === "number"
        ? state.stats[item.capMaxFrom]
        : null;
      const now = current == null
        ? "Connect to see your value"
        : max != null
          ? `${Math.round(current)} / ${Math.round(max)}`
          : String(Math.round(current));
      const used = usage[item.key] || 0;
      return `
        <article class="var-card var-${item.key}">
          <div class="var-head">
            <span class="var-short">${item.short}</span>
            <h3 class="var-label">${item.label}</h3>
          </div>
          <p class="var-desc">${item.description}</p>
          <dl class="var-meta">
            <div><dt>API field</dt><dd><code>${item.path}</code></dd></div>
            <div><dt>You now</dt><dd>${escapeHtml(now)}</dd></div>
            <div><dt>Used by</dt><dd>${used === 1 ? "1 skill" : used + " skills"}</dd></div>
          </dl>
        </article>
      `;
    }).join("");
    return `
      <section class="var-group">
        <h2 class="var-group-title">${group.label}</h2>
        <p class="var-group-blurb">${group.blurb}</p>
        ${cards}
      </section>
    `;
  }).join("");

  $("schemaSample").textContent = JSON.stringify({
    schemaVersion: SKILL_SCHEMA_VERSION,
    skills: [DEFAULT_SKILLS[0]],
  }, null, 2);
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttr(value) {
  return escapeHtml(value).replace(/'/g, "&#39;");
}

function emptyDraft() {
  return {
    id: newSkillId(),
    name: "",
    icon: "✨",
    description: "",
    effects: [{ variable: "mp", delta: -10 }],
  };
}

function openEditor(skill) {
  state.draft = skill
    ? {
      id: skill.id,
      name: skill.name,
      icon: skill.icon,
      description: skill.description,
      effects: skill.effects.map((effect) => ({ ...effect })),
    }
    : emptyDraft();

  $("editorTitle").textContent = skill ? "Edit skill" : "New skill";
  $("skillName").value = state.draft.name;
  $("skillDesc").value = state.draft.description;
  renderIconPicker();
  renderEffectRows();
  renderPreview();
  showView("editor");
  $("skillName").focus();
}

function renderIconPicker() {
  $("iconPicker").innerHTML = SKILL_ICONS.map((icon) => {
    const selected = state.draft.icon === icon ? " selected" : "";
    return `<button type="button" class="icon-choice${selected}" data-icon="${icon}" aria-label="Icon ${icon}" aria-pressed="${state.draft.icon === icon}">${icon}</button>`;
  }).join("");
}

function usedVariables(exceptIndex) {
  return new Set(
    state.draft.effects
      .map((effect, index) => (index === exceptIndex ? null : effect.variable))
      .filter(Boolean)
  );
}

function renderEffectRows() {
  $("effectRows").innerHTML = state.draft.effects.map((effect, index) => {
    const used = usedVariables(index);
    const options = listVariables().map((item) => {
      const disabled = used.has(item.key) ? " disabled" : "";
      const selected = item.key === effect.variable ? " selected" : "";
      return `<option value="${item.key}"${selected}${disabled}>${item.short} — ${item.label}</option>`;
    }).join("");
    return `
      <div class="effect-row" data-index="${index}">
        <select class="effect-var" aria-label="Variable">${options}</select>
        <input class="effect-delta" type="number" step="1" value="${effect.delta}" aria-label="Change amount"/>
        <button type="button" class="icon-btn effect-remove" title="Remove effect" aria-label="Remove effect" ${state.draft.effects.length === 1 ? "disabled" : ""}>✕</button>
      </div>
    `;
  }).join("");
}

function syncDraftFromForm() {
  state.draft.name = $("skillName").value;
  state.draft.description = $("skillDesc").value;
  $("effectRows").querySelectorAll(".effect-row").forEach((row) => {
    const index = Number(row.dataset.index);
    const variable = row.querySelector(".effect-var").value;
    const delta = Number(row.querySelector(".effect-delta").value);
    state.draft.effects[index] = { variable, delta };
  });
}

function renderPreview() {
  const preview = $("effectPreview");
  const valid = state.draft.effects.filter((effect) => {
    return getVariable(effect.variable) && Number.isFinite(Number(effect.delta)) && Number(effect.delta) !== 0;
  });
  preview.innerHTML = valid.length
    ? effectBadges(valid.map((effect) => ({ variable: effect.variable, delta: Number(effect.delta) })))
    : `<span class="muted">Add a non-zero change to preview the skill.</span>`;
}

async function persistSkills() {
  await storageSet({ [STORAGE_KEYS.skills]: state.skills });
  renderSkills();
  if (state.view === "variables") renderCatalog();
}

async function fetchStats(silent = false) {
  const creds = getCredentials();
  if (!creds.userId || !creds.apiToken) {
    state.connected = false;
    state.stats = null;
    renderStats();
    renderSkills();
    if (!silent) showToast("Enter your credentials first.", "error");
    return null;
  }

  try {
    const res = await fetch("https://habitica.com/api/v3/user", { headers: headers(creds) });
    const data = await res.json();
    if (data.success) {
      state.stats = data.data.stats;
      state.connected = true;
      renderStats();
      renderSkills();
      if (state.view === "variables") renderCatalog();
      return data.data.stats;
    }
    state.connected = false;
    state.stats = null;
    renderStats();
    renderSkills();
    if (!silent) showToast(data.message || "Could not load stats.", "error");
    return null;
  } catch {
    if (!silent) showToast("Network error. Check your connection.", "error");
    return null;
  }
}

async function castSkill(skill) {
  const creds = getCredentials();
  if (!creds.userId || !creds.apiToken) {
    showView("settings");
    showToast("Save your credentials first.", "error");
    return;
  }

  state.castingId = skill.id;
  renderSkills();

  try {
    const res1 = await fetch("https://habitica.com/api/v3/user", { headers: headers(creds) });
    const data1 = await res1.json();
    if (!data1.success) throw new Error(data1.message || "Could not fetch stats");

    const stats = data1.data.stats;
    state.stats = stats;
    renderStats();

    const shortage = checkAffordable(stats, skill.effects);
    if (shortage) {
      showToast(shortage, "error");
      return;
    }

    const { body, applied } = buildUpdateBody(stats, skill.effects);
    const res2 = await fetch("https://habitica.com/api/v3/user", {
      method: "PUT",
      headers: headers(creds),
      body: JSON.stringify(body),
    });
    const data2 = await res2.json();
    if (!data2.success) throw new Error(data2.message || "Skill failed");

    state.stats = data2.data.stats;
    renderStats();
    const summary = applied
      .map((item) => `${formatDelta(item.delta)} ${getVariable(item.key).short}`)
      .join("  ");
    showToast(`${skill.icon} ${skill.name}  ·  ${summary}`, "success");
  } catch (err) {
    showToast("Error: " + err.message, "error");
  } finally {
    state.castingId = null;
    renderSkills();
  }
}

function mergeImported(incoming) {
  const byId = new Map(state.skills.map((skill) => [skill.id, skill]));
  let added = 0;
  let replaced = 0;
  incoming.forEach((skill) => {
    if (byId.has(skill.id)) replaced += 1;
    else added += 1;
    byId.set(skill.id, skill);
  });
  state.skills = Array.from(byId.values());
  return { added, replaced };
}

function exportSkills() {
  const pack = {
    schemaVersion: SKILL_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    skills: state.skills,
  };
  const blob = new Blob([JSON.stringify(pack, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "habitica-skills.json";
  link.click();
  URL.revokeObjectURL(url);
  showToast("Skills exported.", "success");
}

function bindEvents() {
  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      if (tab.dataset.tab === "variables") {
        renderCatalog();
        showView("variables");
      } else {
        showView("skills");
      }
    });
  });

  $("settingsBtn").addEventListener("click", () => {
    showView(state.view === "settings" ? "skills" : "settings");
  });

  $("openSettings").addEventListener("click", () => showView("settings"));
  $("backFromEditor").addEventListener("click", () => showView("skills"));
  $("backFromSettings").addEventListener("click", () => showView("skills"));
  $("newSkillBtn").addEventListener("click", () => openEditor(null));
  $("emptyNewSkill").addEventListener("click", () => openEditor(null));

  $("skillList").addEventListener("click", (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const card = button.closest("[data-skill-id]");
    const skill = state.skills.find((item) => item.id === card.dataset.skillId);
    if (!skill) return;
    if (button.dataset.action === "cast") castSkill(skill);
    if (button.dataset.action === "edit") openEditor(skill);
    if (button.dataset.action === "delete") {
      if (!confirm(`Delete “${skill.name}”? This cannot be undone.`)) return;
      state.skills = state.skills.filter((item) => item.id !== skill.id);
      persistSkills();
      showToast("Skill deleted.", "success");
    }
  });

  $("iconPicker").addEventListener("click", (event) => {
    const button = event.target.closest("[data-icon]");
    if (!button) return;
    state.draft.icon = button.dataset.icon;
    renderIconPicker();
  });

  $("effectRows").addEventListener("change", (event) => {
    if (!event.target.classList.contains("effect-var")) return;
    syncDraftFromForm();
    renderEffectRows();
    renderPreview();
  });

  $("effectRows").addEventListener("input", (event) => {
    if (!event.target.classList.contains("effect-delta")) return;
    syncDraftFromForm();
    renderPreview();
  });

  $("effectRows").addEventListener("click", (event) => {
    const remove = event.target.closest(".effect-remove");
    if (!remove) return;
    const row = remove.closest(".effect-row");
    syncDraftFromForm();
    state.draft.effects.splice(Number(row.dataset.index), 1);
    if (!state.draft.effects.length) state.draft.effects.push({ variable: "mp", delta: -10 });
    renderEffectRows();
    renderPreview();
  });

  $("addEffect").addEventListener("click", () => {
    syncDraftFromForm();
    const used = usedVariables(-1);
    const next = listVariables().find((item) => !used.has(item.key));
    if (!next) {
      showToast("Every variable is already on this skill.", "error");
      return;
    }
    state.draft.effects.push({ variable: next.key, delta: next.group === "resources" ? -5 : 5 });
    renderEffectRows();
    renderPreview();
  });

  $("saveSkill").addEventListener("click", () => {
    syncDraftFromForm();
    const skill = normalizeSkill(state.draft, state.draft.id);
    const error = validateSkill(skill);
    if (error) {
      showToast(error, "error");
      return;
    }
    const index = state.skills.findIndex((item) => item.id === skill.id);
    if (index >= 0) state.skills[index] = skill;
    else state.skills.push(skill);
    persistSkills();
    showView("skills");
    showToast(index >= 0 ? "Skill updated." : "Skill saved.", "success");
  });

  $("exportBtn").addEventListener("click", exportSkills);
  $("exportBtnVars").addEventListener("click", exportSkills);

  $("importFile").addEventListener("change", (event) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = parseSkillPack(JSON.parse(reader.result));
        if (parsed.error) {
          showToast(parsed.error, "error");
          return;
        }
        const { added, replaced } = mergeImported(parsed.skills);
        persistSkills();
        showToast(`Imported ${added} new, replaced ${replaced}.`, "success");
      } catch {
        showToast("Invalid JSON file.", "error");
      }
    };
    reader.readAsText(file);
  });

  $("jsonFile").addEventListener("change", (event) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const json = JSON.parse(reader.result);
        const id = json.userId || json.user_id || json.id || json.habiticaUserId || "";
        const token = json.apiToken || json.api_token || json.token || json.habiticaApiToken || json.key || "";
        if (id) $("userId").value = id;
        if (token) $("apiToken").value = token;
        if (id && token) {
          storageSet({
            [STORAGE_KEYS.userId]: id,
            [STORAGE_KEYS.apiToken]: token,
          }).then(() => fetchStats());
          showToast("Credentials loaded from file.", "success");
        } else {
          showToast("Couldn't find userId/apiToken in that file.", "error");
        }
      } catch {
        showToast("Invalid JSON file.", "error");
      }
    };
    reader.readAsText(file);
  });

  $("saveBtn").addEventListener("click", async () => {
    const creds = getCredentials();
    if (!creds.userId || !creds.apiToken) {
      showToast("Fill in both fields first.", "error");
      return;
    }
    await storageSet({
      [STORAGE_KEYS.userId]: creds.userId,
      [STORAGE_KEYS.apiToken]: creds.apiToken,
    });
    const stats = await fetchStats();
    if (stats) {
      showView("skills");
      showToast("Connected. Stats loaded.", "success");
    }
  });

  $("toggleToken").addEventListener("click", () => {
    const input = $("apiToken");
    const hidden = input.type === "password";
    input.type = hidden ? "text" : "password";
    $("toggleToken").textContent = hidden ? "Hide" : "Show";
  });
}

async function init() {
  bindEvents();
  const data = await storageGet([STORAGE_KEYS.userId, STORAGE_KEYS.apiToken, STORAGE_KEYS.skills]);
  if (data[STORAGE_KEYS.userId]) $("userId").value = data[STORAGE_KEYS.userId];
  if (data[STORAGE_KEYS.apiToken]) $("apiToken").value = data[STORAGE_KEYS.apiToken];

  if (Array.isArray(data[STORAGE_KEYS.skills])) {
    state.skills = data[STORAGE_KEYS.skills].map((raw) => normalizeSkill(raw)).filter((skill) => !validateSkill(skill));
  } else {
    state.skills = DEFAULT_SKILLS.map((skill) => ({ ...skill, effects: skill.effects.map((effect) => ({ ...effect })) }));
    await storageSet({ [STORAGE_KEYS.skills]: state.skills });
  }

  renderStats();
  renderSkills();
  showView("skills");

  if (location.hash === "#variables") {
    renderCatalog();
    showView("variables");
  } else if (location.hash === "#editor") {
    openEditor(null);
  } else if (location.hash === "#settings") {
    showView("settings");
  }

  if (data[STORAGE_KEYS.userId] && data[STORAGE_KEYS.apiToken]) {
    fetchStats(true);
  }
}

init();
