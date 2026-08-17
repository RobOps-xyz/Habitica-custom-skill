/**
 * Controllable skill variables.
 *
 * This file is the contract for what a custom skill may change.
 * The Variables tab in the popup is generated from this list.
 *
 * Each skill is a named list of signed deltas:
 *   { variable: "mp", delta: -20 }  // costs 20 mana
 *   { variable: "gp", delta: 15 }   // grants 15 gold
 *
 * Habitica path is the key sent to PUT /api/v3/user.
 */
const SKILL_SCHEMA_VERSION = 1;

const VARIABLE_GROUPS = [
  {
    id: "resources",
    label: "Resources",
    blurb: "Pool values on your character. Costs fail if you cannot afford them.",
  },
  {
    id: "buffs",
    label: "Stat buffs",
    blurb: "Temporary bonuses. They stack with buffs you already have and reset at Cron (your daily reset).",
  },
];

const VARIABLES = {
  hp: {
    key: "hp",
    label: "Health",
    short: "HP",
    group: "resources",
    path: "stats.hp",
    statKey: "hp",
    description: "Current hit points. Skills cannot push HP below 0 or above your maximum health.",
    requiresBalance: true,
    capMin: 0,
    capMaxFrom: "maxHealth",
  },
  mp: {
    key: "mp",
    label: "Mana",
    short: "MP",
    group: "resources",
    path: "stats.mp",
    statKey: "mp",
    description: "Current mana. Skills cannot push MP below 0 or above your maximum mana.",
    requiresBalance: true,
    capMin: 0,
    capMaxFrom: "maxMP",
  },
  gp: {
    key: "gp",
    label: "Gold",
    short: "GP",
    group: "resources",
    path: "stats.gp",
    statKey: "gp",
    description: "Gold coins. Skills cannot push gold below 0.",
    requiresBalance: true,
    capMin: 0,
  },
  xp: {
    key: "xp",
    label: "Experience",
    short: "XP",
    group: "resources",
    path: "stats.exp",
    statKey: "exp",
    description: "Experience toward your next level. Setting XP above the level threshold does not always level you immediately — Habitica may apply the level-up on a later sync.",
    requiresBalance: true,
    capMin: 0,
  },
  str: {
    key: "str",
    label: "Strength buff",
    short: "STR",
    group: "buffs",
    path: "stats.buffs.str",
    buffKey: "str",
    description: "Temporary Strength. Stacks with your current STR buff. Resets at Cron.",
    requiresBalance: false,
  },
  con: {
    key: "con",
    label: "Constitution buff",
    short: "CON",
    group: "buffs",
    path: "stats.buffs.con",
    buffKey: "con",
    aliases: ["stamina"],
    description: "Temporary Constitution (the original Warrior's Bounty “Stamina”). Stacks with your current CON buff. Resets at Cron.",
    requiresBalance: false,
  },
  int: {
    key: "int",
    label: "Intelligence buff",
    short: "INT",
    group: "buffs",
    path: "stats.buffs.int",
    buffKey: "int",
    description: "Temporary Intelligence. Stacks with your current INT buff. Resets at Cron.",
    requiresBalance: false,
  },
  per: {
    key: "per",
    label: "Perception buff",
    short: "PER",
    group: "buffs",
    path: "stats.buffs.per",
    buffKey: "per",
    description: "Temporary Perception. Stacks with your current PER buff. Resets at Cron.",
    requiresBalance: false,
  },
};

const VARIABLE_ORDER = ["hp", "mp", "gp", "xp", "str", "con", "int", "per"];

const SKILL_ICONS = [
  "💰", "⚔️", "🛡️", "✨", "🔥", "💚", "💧", "🍀",
  "🎯", "🌙", "⚡", "🏹", "🪄", "🐉", "❤️", "🪨",
];

const DEFAULT_SKILLS = [
  {
    id: "default-warriors-bounty",
    name: "Warrior's Bounty",
    icon: "💰",
    description: "Spend focus to claim gold, earn experience, restore health, and steel constitution.",
    effects: [
      { variable: "mp", delta: -20 },
      { variable: "hp", delta: 2 },
      { variable: "gp", delta: 15 },
      { variable: "xp", delta: 25 },
      { variable: "con", delta: 10 },
    ],
  },
];

function listVariables() {
  return VARIABLE_ORDER.map((key) => VARIABLES[key]);
}

function getVariable(key) {
  if (VARIABLES[key]) return VARIABLES[key];
  return listVariables().find((v) => (v.aliases || []).includes(key)) || null;
}

function readCurrent(stats, key) {
  const def = getVariable(key);
  if (!stats || !def) return 0;
  if (def.buffKey) {
    const value = stats.buffs && stats.buffs[def.buffKey];
    return typeof value === "number" ? value : 0;
  }
  return typeof stats[def.statKey] === "number" ? stats[def.statKey] : 0;
}

function applyDelta(stats, key, delta) {
  const def = getVariable(key);
  let next = readCurrent(stats, key) + delta;
  if (typeof def.capMin === "number") next = Math.max(def.capMin, next);
  if (def.capMaxFrom && typeof stats[def.capMaxFrom] === "number") {
    next = Math.min(stats[def.capMaxFrom], next);
  }
  return next;
}

function checkAffordable(stats, effects) {
  for (const effect of effects) {
    const def = getVariable(effect.variable);
    if (!def) return `Unknown variable “${effect.variable}”.`;
    if (effect.delta < 0 && def.requiresBalance) {
      const current = readCurrent(stats, def.key);
      const floor = typeof def.capMin === "number" ? def.capMin : 0;
      if (current + effect.delta < floor) {
        return `Not enough ${def.label}. Need ${Math.abs(effect.delta)}, you have ${Math.round(current)}.`;
      }
    }
  }
  return null;
}

function buildUpdateBody(stats, effects) {
  const body = {};
  const applied = [];
  for (const effect of effects) {
    const def = getVariable(effect.variable);
    if (!def) continue;
    const from = readCurrent(stats, def.key);
    const to = applyDelta(stats, def.key, effect.delta);
    body[def.path] = to;
    applied.push({ key: def.key, from, to, delta: effect.delta });
  }
  return { body, applied };
}

function formatDelta(delta) {
  const rounded = Math.round(delta);
  return (rounded > 0 ? "+" : "") + rounded;
}

function validateSkill(skill) {
  if (!skill || typeof skill !== "object") return "Skill must be an object.";
  if (!String(skill.name || "").trim()) return "Give the skill a name.";
  if (!Array.isArray(skill.effects) || skill.effects.length === 0) {
    return "Add at least one effect.";
  }
  const seen = new Set();
  for (const effect of skill.effects) {
    const def = getVariable(effect && effect.variable);
    if (!def) return `Unknown variable “${effect && effect.variable}”.`;
    const delta = Number(effect.delta);
    if (!Number.isFinite(delta) || delta === 0) {
      return `${def.label} needs a non-zero number.`;
    }
    if (seen.has(def.key)) return `“${def.label}” is listed twice.`;
    seen.add(def.key);
  }
  return null;
}

function normalizeSkill(raw, fallbackId) {
  const effects = Array.isArray(raw.effects)
    ? raw.effects
      .map((effect) => {
        const def = getVariable(effect && effect.variable);
        const delta = Number(effect && effect.delta);
        if (!def || !Number.isFinite(delta) || delta === 0) return null;
        return { variable: def.key, delta };
      })
      .filter(Boolean)
    : [];

  const icon = String(raw.icon || "✨").trim() || "✨";
  return {
    id: String(raw.id || fallbackId || newSkillId()),
    name: String(raw.name || "Untitled skill").trim() || "Untitled skill",
    icon: icon.slice(0, 4),
    description: String(raw.description || "").trim(),
    effects,
  };
}

function newSkillId() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return "skill-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function parseSkillPack(data) {
  let list = [];
  if (Array.isArray(data)) list = data;
  else if (data && Array.isArray(data.skills)) list = data.skills;
  else if (data && data.name && data.effects) list = [data];
  else return { skills: [], error: "JSON must be a skill, an array of skills, or { skills: [...] }." };

  const skills = [];
  for (const raw of list) {
    const skill = normalizeSkill(raw);
    const error = validateSkill(skill);
    if (error) return { skills: [], error: `${skill.name}: ${error}` };
    skills.push(skill);
  }
  if (!skills.length) return { skills: [], error: "No valid skills in that file." };
  return { skills, error: null };
}
