// Achievements and lore codex: progress kept across campaigns in this browser.
import { ACHIEVEMENTS, CODEX, type CodexEntry, type CodexUnlock } from '@jihad/content';
import type { GameState } from '@jihad/sim';
import { sfx } from './sfx';
import { toast } from './ui';

const KEY = 'jihad.meta';
interface Meta {
  achievements: string[];
  codex: string[];
}

const meta: Meta = (() => {
  try {
    const m = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return { achievements: Array.isArray(m?.achievements) ? m.achievements : [], codex: Array.isArray(m?.codex) ? m.codex : [] };
  } catch {
    return { achievements: [], codex: [] };
  }
})();

const save = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(meta));
  } catch {
    // storage blocked: unlocks just won't persist
  }
};

const won = (g: GameState) => g.winner === 'league';
const league = (g: GameState) => g.systems.filter((s) => s.owner === 'league');

const CHECKS: Record<string, (g: GameState) => boolean> = {
  first_blow: (g) => g.chapter >= 1,
  victory: won,
  win_serena: (g) => won(g) && g.hero === 'serena',
  win_xavier: (g) => won(g) && g.hero === 'xavier',
  win_vorian: (g) => won(g) && g.hero === 'vorian',
  win_norma: (g) => won(g) && g.hero === 'norma',
  all_heroes: () => ['serena', 'xavier', 'vorian', 'norma'].every((h) => meta.achievements.includes(`win_${h}`)),
  swift: (g) => won(g) && g.turn <= 30,
  untouched: (g) => won(g) && g.worldsLost === 0,
  purity: (g) => won(g) && g.choices.tlulaxa !== 0,
  holy_fire: (g) => g.zeal >= 90,
  liberator: (g) => league(g).length >= 15,
  shield_wall: (g) => league(g).filter((s) => s.upgrades.fortress >= 2).length >= 3,
  forges: (g) => league(g).reduce((a, s) => a + s.industry, 0) >= 60,
  know_enemy: (g) => g.choices.robot === 0,
};

function unlocked(g: GameState, u: CodexUnlock): boolean {
  switch (u.kind) {
    case 'start':
      return true;
    case 'hero':
      return g.hero === u.id;
    case 'event':
      return g.usedEvents.includes(u.id);
    case 'capture':
      return g.systems.find((s) => s.id === u.system)?.owner === 'league';
    case 'chapter':
      return g.chapter > u.index;
    case 'victory':
      return won(g);
  }
}

/** Call on every state change: unlocks new achievements and codex entries, with a toast for each. */
export function checkMeta(g: GameState) {
  let changed = false;
  // ACHIEVEMENTS order matters: all_heroes comes after the per-hero wins.
  for (const a of ACHIEVEMENTS) {
    if (meta.achievements.includes(a.id) || !CHECKS[a.id]?.(g)) continue;
    meta.achievements.push(a.id);
    changed = true;
    sfx.capture();
    toast(`<b>${a.icon} Achievement unlocked: ${a.title}</b><br>${a.desc}`, 'good', 6000);
  }
  for (const c of CODEX) {
    if (meta.codex.includes(c.id) || !unlocked(g, c.unlock)) continue;
    meta.codex.push(c.id);
    changed = true;
    if (c.unlock.kind !== 'start') toast(`<b>New codex entry:</b> ${c.title}`, 'info', 4000);
  }
  if (changed) save();
}

export const metaCounts = () => ({
  achievements: `${meta.achievements.length}/${ACHIEVEMENTS.length}`,
  codex: `${meta.codex.length}/${CODEX.length}`,
});

// ---------- viewers (full-screen, same layer as the story cards) ----------

const el = document.getElementById('intro')!;

function hint(u: CodexUnlock): string {
  switch (u.kind) {
    case 'hero':
      return 'Lead the Jihad as a certain hero.';
    case 'event':
      return 'Face a certain decision.';
    case 'capture':
      return 'Liberate a certain world.';
    case 'chapter':
      return `Complete chapter ${u.index + 1}.`;
    case 'victory':
      return 'Win the war.';
    default:
      return '';
  }
}

function open(html: string) {
  el.innerHTML = `<div class="intro-card wide meta-card">${html}<div class="row center"><button data-i="close" class="primary">Close</button></div></div>`;
  el.hidden = false;
  el.querySelector<HTMLElement>('[data-i=close]')?.focus({ preventScroll: true }); // open at the top, not at the button
  el.onclick = (e) => {
    if (!(e.target as HTMLElement).closest('[data-i=close]')) return;
    sfx.click();
    el.hidden = true;
    el.innerHTML = '';
  };
}

export function showCodex() {
  const cats: CodexEntry['category'][] = ['People', 'Worlds', 'Machines', 'Lore'];
  open(`<div class="chapter">Archives of the Jihad</div><h2>Codex <span class="dim">${metaCounts().codex}</span></h2>
    ${cats
      .map(
        (cat) => `<h3>${cat}</h3><div class="codex">${CODEX.filter((c) => c.category === cat)
          .map((c) =>
            meta.codex.includes(c.id)
              ? `<article class="entry"><b>${c.title}</b><p>${c.text}</p></article>`
              : `<article class="entry locked"><b>???</b><p class="dim">${hint(c.unlock)}</p></article>`,
          )
          .join('')}</div>`,
      )
      .join('')}`);
}

export function showAchievements() {
  open(`<div class="chapter">Deeds remembered</div><h2>Achievements <span class="dim">${metaCounts().achievements}</span></h2>
    <div class="achievements">${ACHIEVEMENTS.map((a) => {
      const got = meta.achievements.includes(a.id);
      return `<div class="ach ${got ? 'got' : ''}"><span class="ach-icon">${got ? a.icon : '?'}</span><span><b>${a.title}</b><span class="dim small">${a.desc}</span></span></div>`;
    }).join('')}</div>`);
}
