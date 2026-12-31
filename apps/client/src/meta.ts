// Achievements, lore codex and Legacy: progress kept across campaigns in this browser.
import { ACHIEVEMENTS, CODEX, DIFFICULTIES, LEGACY_WIN_BONUS, PERKS, TITANS, TITAN_REWARD, type CodexEntry, type CodexUnlock, type PerkId } from '@jihad/content';
import type { GameState } from '@jihad/sim';
import { sfx } from './sfx';
import { toast } from './ui';
import changelog from '../../../CHANGELOG.md?raw';

const KEY = 'jihad.meta';
interface Meta {
  achievements: string[];
  codex: string[];
  legacy: number; // unspent Legacy points
  perks: PerkId[];
  maxDifficulty: number; // highest unlocked DIFFICULTIES index
  awarded: number[]; // seeds of campaigns already paid out, so a reload never pays twice
}

const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? v : []);
const meta: Meta = (() => {
  try {
    const m = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return {
      achievements: arr(m?.achievements),
      codex: arr(m?.codex),
      legacy: Number.isFinite(m?.legacy) ? m.legacy : 0,
      perks: arr<PerkId>(m?.perks).filter((id) => PERKS.some((x) => x.id === id)),
      maxDifficulty: Math.min(DIFFICULTIES.length - 1, Math.max(0, m?.maxDifficulty | 0)),
      awarded: arr(m?.awarded),
    };
  } catch {
    return { achievements: [], codex: [], legacy: 0, perks: [], maxDifficulty: 0, awarded: [] };
  }
})();

export const ownedPerks = () => [...meta.perks];
export const hasPerk = (id: PerkId) => meta.perks.includes(id);
export const legacyPoints = () => meta.legacy;
export const maxDifficulty = () => meta.maxDifficulty;

/** Pays Legacy once per finished campaign. Returns what was earned and any newly unlocked difficulty. */
export function awardLegacy(g: GameState): { earned: number; unlocked: string | null } {
  if (!g.winner || meta.awarded.includes(g.seed)) return { earned: 0, unlocked: null };
  const won = g.winner === 'league';
  const titans = (g.titansSlain ?? []).length * TITAN_REWARD.legacy;
  const earned = Math.round((g.chapter + (won ? LEGACY_WIN_BONUS : 0) + titans) * DIFFICULTIES[g.difficulty].legacy);
  meta.legacy += earned;
  meta.awarded = [...meta.awarded.slice(-49), g.seed];
  let unlocked: string | null = null;
  if (won && g.difficulty === meta.maxDifficulty && meta.maxDifficulty < DIFFICULTIES.length - 1) {
    meta.maxDifficulty++;
    unlocked = DIFFICULTIES[meta.maxDifficulty].name;
  }
  save();
  return { earned, unlocked };
}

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
  titan_slayer: (g) => (g.titansSlain ?? []).length > 0,
  titanomachy: (g) => TITANS.every((t) => (g.titansSlain ?? []).includes(t.id)),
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
    case 'titan':
      return (g.titansSlain ?? []).includes(u.id);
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
    toast(`${a.icon} <b>${a.title}</b>`, 'good', 4000);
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
  legacy: meta.legacy,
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
    case 'titan':
      return 'Destroy a certain Titan.';
    default:
      return '';
  }
}

// ---- Version and release notes ----


export const VERSION = __APP_VERSION__;
const SEEN_KEY = 'jihad.seenVersion';

/** True until the player opens the notes of this version once. */
export function notesUnseen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) !== VERSION;
  } catch {
    return false;
  }
}

/** Just enough Markdown for CHANGELOG.md: ## version, ### group, - bullet, plain lines. Our own file, not user input. */
function notesHtml(md: string): string {
  const out: string[] = [];
  let list = false;
  const close = () => list && (out.push('</ul>'), (list = false));
  for (const line of md.slice(md.indexOf('\n## ')).split(/\r?\n/).slice(1)) {
    const bold = line.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    if (line.startsWith('### ')) close(), out.push(`<h4>${line.slice(4)}</h4>`);
    else if (line.startsWith('## ')) close(), out.push(`<h3>${line.slice(3)}</h3>`);
    else if (line.startsWith('- ')) {
      if (!list) out.push('<ul>'), (list = true);
      out.push(`<li>${bold.slice(2)}</li>`);
    } else if (line.trim()) close(), out.push(`<p class="dim small">${bold}</p>`);
  }
  close();
  return out.join('');
}

export function showReleaseNotes(onClose?: () => void) {
  try {
    localStorage.setItem(SEEN_KEY, VERSION);
  } catch {
    // private mode: the "new" dot just stays
  }
  open(`<div class="chapter">Version ${VERSION}</div><h2>Release notes</h2><div class="notes">${notesHtml(changelog)}</div>`, onClose);
}

function open(html: string, onClose?: () => void) {
  el.innerHTML = `<div class="intro-card wide meta-card">${html}<div class="row center"><button data-i="close" class="primary">Close</button></div></div>`;
  el.hidden = false;
  el.querySelector<HTMLElement>('[data-i=close]')?.focus({ preventScroll: true }); // open at the top, not at the button
  el.onclick = (e) => {
    if (!(e.target as HTMLElement).closest('[data-i=close]')) return;
    sfx.click();
    el.hidden = true;
    el.innerHTML = '';
    onClose?.();
  };
}

/** Legacy shop: permanent perks for every future campaign. */
export function showLegacy(onClose?: () => void) {
  const render = () => {
    open(
      `<div class="chapter">Between wars</div><h2>Legacy <span class="dim">✦ ${meta.legacy}</span></h2>
      <p class="dim small">Earn ✦ by finishing campaigns. Harder levels pay more. Perks apply to every new campaign.</p>
      <div class="perks">${PERKS.map((k) => {
        const own = meta.perks.includes(k.id);
        return `<button class="perk ${own ? 'got' : ''}" data-perk="${k.id}" ${own || meta.legacy < k.cost ? 'disabled' : ''} title="${k.desc}">
          <span class="ach-icon">${k.icon}</span><span><b>${k.name}</b><span class="dim small">${k.desc}</span></span><span class="ucost">${own ? '✔' : `✦ ${k.cost}`}</span>
        </button>`;
      }).join('')}</div>`,
      onClose,
    );
    const close = el.onclick!;
    el.onclick = (e) => {
      const id = (e.target as HTMLElement).closest<HTMLElement>('[data-perk]')?.dataset.perk as PerkId | undefined;
      const k = PERKS.find((x) => x.id === id);
      if (!k) return close.call(el, e);
      if (meta.perks.includes(k.id) || meta.legacy < k.cost) return;
      meta.legacy -= k.cost;
      meta.perks.push(k.id);
      save();
      sfx.capture();
      render();
    };
  };
  render();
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
