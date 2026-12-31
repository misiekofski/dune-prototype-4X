import { CHAPTERS, DIFFICULTIES, EVENTS, HEROES, NAMED_WORLDS, PROLOGUE, TITANS, UNITS, type Effects, type HeroId, type TitanId, type UnitId } from '@jihad/content';
import { shipUrl } from './art';
import { objectiveLine } from './advisor';
import { hasPerk, legacyPoints, maxDifficulty, showLegacy } from './meta';
import { sfx } from './sfx';
import { command, hero, restart, store } from './store';
import { toast } from './ui';

const el = document.getElementById('intro')!;
const worldName = (id: string) => NAMED_WORLDS.find((w) => w.id === id)?.name ?? id;

/** Story + hero choice, then a fresh game led by that hero. */
export function newCampaign(canCancel: boolean) {
  showIntro((id, difficulty) => {
    restart(id, difficulty);
    const h = hero();
    showChapter(0, null, () => toast(`<b>${h.name}</b> takes command at ${worldName(h.home)}.`, 'good', 5000));
  }, canCancel);
}

/** A Titan enters the war: portrait, story and what makes it dangerous. */
export function showTitans(ids: TitanId[], onClose?: () => void) {
  const [id, ...rest] = ids;
  const t = TITANS.find((x) => x.id === id);
  if (!t) return onClose?.();
  sfx.lost();
  el.innerHTML = `<div class="intro-card story titan-card">
    <div class="chapter">A Titan enters the war</div>
    <img class="titan-art" src="${shipUrl(t.id)}" alt="">
    <h2>${UNITS[t.id].name}, ${t.title}</h2>
    <p>${t.story}</p>
    <p class="titan-ability">☠ ${t.ability}<br><span class="dim">⚔${UNITS[t.id].attack} ⛨${UNITS[t.id].hull} · Destroy it for a reward and Legacy.</span></p>
    <div class="row"><button data-i="go" class="primary" autofocus>Face the Titan</button></div>
  </div>`;
  el.hidden = false;
  el.querySelector<HTMLElement>('[autofocus]')?.focus();
  el.onclick = (e) => {
    if (!(e.target as HTMLElement).closest('[data-i=go]')) return;
    sfx.click();
    close();
    showTitans(rest, onClose);
  };
}

/** Chapter card: optional "chapter complete" header, then the next chapter's story and objectives. */
export function showChapter(index: number, completed: number | null, onClose?: () => void) {
  const ch = CHAPTERS[index];
  const done = completed === null ? null : CHAPTERS[completed];
  if (!ch && !done) return onClose?.();
  el.innerHTML = `<div class="intro-card story">
    ${done ? `<div class="complete"><span class="chapter">Chapter ${completed! + 1} complete</span><b>${done.title}</b><span>Reward: ${done.rewardText}</span></div>` : ''}
    ${
      ch
        ? `<div class="chapter">Chapter ${index + 1} of ${CHAPTERS.length}</div>
      <h2>${ch.title}</h2>
      <p>${ch.story}</p>
      <h3>Objectives</h3>
      <ul class="objectives">${ch.objectives.map((o) => `<li>${objectiveLine(store.game, o).text}</li>`).join('')}</ul>`
        : ''
    }
    <div class="row"><button data-i="go" class="primary" autofocus>${index === 0 && completed === null ? 'Begin' : 'Continue'}</button></div>
  </div>`;
  el.hidden = false;
  el.querySelector<HTMLElement>('[autofocus]')?.focus();
  el.onclick = (e) => {
    if (!(e.target as HTMLElement).closest('[data-i=go]')) return;
    sfx.click();
    close();
    onClose?.();
  };
}

/** Prologue chapters, then hero choice. canCancel = a game is already running behind it. */
export function showIntro(onChoose: (hero: HeroId, difficulty: number) => void, canCancel: boolean) {
  let page = 0;
  let difficulty = Math.min(store.game.difficulty ?? 0, maxDifficulty());
  const render = () => {
    if (page < PROLOGUE.length) {
      const p = PROLOGUE[page];
      el.innerHTML = `<div class="intro-card story" key="${page}">
        <div class="chapter">Chapter ${page + 1} of ${PROLOGUE.length}</div>
        <h2>${p.title}</h2>
        <p>${p.text}</p>
        <div class="row">
          <button data-i="skip" class="secondary">Skip story</button>
          <button data-i="next" class="primary" autofocus>Continue</button>
        </div>
      </div>`;
    } else {
      const top = maxDifficulty();
      el.innerHTML = `<div class="intro-card wide">
        <h2>Choose your hero</h2>
        <div class="difficulty" role="radiogroup" aria-label="Difficulty">${DIFFICULTIES.map((d, i) => {
          const tip = i > top ? 'Win on the level before to unlock' : `Machines: ×${d.machineIncome} income, ×${d.machineAttack} damage · Legacy ×${d.legacy}`;
          return `<button data-diff="${i}" role="radio" aria-checked="${i === difficulty}" class="${i === difficulty ? 'on' : ''}" ${i > top ? 'disabled' : ''} title="${tip}">${i > top ? '🔒 ' : ''}${d.name}</button>`;
        }).join('')}</div>
        <div class="heroes">${HEROES.map((h) => {
          const locked = !!h.perk && !hasPerk(h.perk);
          return `<button class="hero" data-hero="${h.id}" style="--hero:${h.color}" ${locked ? 'disabled' : ''} title="${locked ? 'Unlock in Legacy' : h.story}">
            <span class="crest">${locked ? '🔒' : h.sigil}</span>
            <span class="hname">${h.name}</span>
            <span class="htitle">${h.title} · ${worldName(h.home)}</span>
            <span class="hbonus">${h.bonus}</span>
          </button>`;
        }).join('')}</div>
        <div class="row center"><button data-i="legacy" class="secondary">✦ Legacy ${legacyPoints()}</button>${canCancel ? '<button data-i="cancel" class="secondary">Back to game</button>' : ''}</div>
      </div>`;
    }
    el.querySelector<HTMLElement>('[autofocus], .hero')?.focus();
  };

  el.onclick = (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-i], [data-hero], [data-diff]');
    if (!t) return;
    sfx.click();
    const { i, hero, diff } = t.dataset;
    if (diff) difficulty = Number(diff);
    else if (i === 'legacy') {
      const handler = el.onclick;
      return showLegacy(() => {
        el.onclick = handler;
        el.hidden = false;
        render();
      });
    } else if (i === 'next') page++;
    else if (i === 'skip') page = PROLOGUE.length;
    else if (i === 'cancel') return close();
    else if (hero) {
      close();
      return onChoose(hero as HeroId, difficulty);
    }
    render();
  };
  el.hidden = false;
  render();
}

const signed = (n: number) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`);

/** Human-readable summary of a dilemma option's effects. */
export function effectText(e: Effects): string {
  const parts: string[] = [];
  if (e.zeal) parts.push(`${signed(e.zeal)} Zeal`);
  if (e.production) parts.push(`${signed(e.production)} production`);
  for (const [id, n] of Object.entries(e.units ?? {})) parts.push(`+${n} ${UNITS[id as UnitId].name}${n! > 1 ? 's' : ''}`);
  if (e.attack) parts.push(`+${Math.round(e.attack * 100)}% damage`);
  if (e.machineProduction) parts.push(`${signed(e.machineProduction)} machine production`);
  if (e.capitalIndustry) parts.push(`${signed(e.capitalIndustry)} industry at Salusa`);
  if (e.randomIndustry) parts.push(`${signed(e.randomIndustry)} industry on one world`);
  return parts.join(' · ') || 'No effect';
}

/** The pending story dilemma, if any. Choosing applies it and shows the outcome. */
export function showDecision(onDone?: () => void) {
  const ev = EVENTS.find((e) => e.id === store.game.pendingEvent);
  if (!ev) return onDone?.();
  el.innerHTML = `<div class="intro-card story decision">
    <div class="chapter">A decision awaits</div>
    <h2>${ev.title}</h2>
    <p>${ev.text}</p>
    <p class="speaker">— ${ev.speaker}</p>
    ${store.game.rerolls > 0 ? '<button class="secondary small-btn" data-reroll title="Second Counsel: swap this decision for another (once per campaign)">⟲ Other counsel</button>' : ''}
    <div class="choices">${ev.options
      .map(
        (o, i) => `<button class="choice" data-choice="${i}">
          <b>${o.label}</b>
          <span class="effects">${effectText(o.effects)}</span>
        </button>`,
      )
      .join('')}</div>
  </div>`;
  el.hidden = false;
  el.querySelector<HTMLElement>('.choice')?.focus();
  el.onclick = (e) => {
    if ((e.target as HTMLElement).closest('[data-reroll]')) {
      sfx.click();
      command({ type: 'reroll' });
      return showDecision(onDone);
    }
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-choice]');
    if (!btn) return;
    const option = Number(btn.dataset.choice);
    sfx.order();
    close();
    command({ type: 'choose', eventId: ev.id, option });
    toast(`<b>${ev.title}:</b> ${ev.options[option].outcome}`, 'good', 6000);
    onDone?.();
  };
}

function close() {
  el.hidden = true;
  el.innerHTML = '';
}

export const introOpen = () => !el.hidden;
