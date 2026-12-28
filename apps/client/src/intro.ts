import { CHAPTERS, EVENTS, HEROES, NAMED_WORLDS, PROLOGUE, UNITS, type Effects, type HeroId, type UnitId } from '@jihad/content';
import { objectiveLine } from './advisor';
import { sfx } from './sfx';
import { command, hero, restart, store } from './store';
import { toast } from './ui';

const el = document.getElementById('intro')!;
const worldName = (id: string) => NAMED_WORLDS.find((w) => w.id === id)?.name ?? id;

/** Story + hero choice, then a fresh game led by that hero. */
export function newCampaign(canCancel: boolean) {
  showIntro((id) => {
    restart(id);
    const h = hero();
    showChapter(0, null, () => toast(`<b>${h.name}</b> takes command at ${worldName(h.home)}.`, 'good', 5000));
  }, canCancel);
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
export function showIntro(onChoose: (hero: HeroId) => void, canCancel: boolean) {
  let page = 0;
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
      el.innerHTML = `<div class="intro-card wide">
        <h2>Choose your hero</h2>
        <p class="dim">Who will lead the Jihad? Each hero starts from their homeworld with a different strength.</p>
        <div class="heroes">${HEROES.map(
          (h) => `<button class="hero" data-hero="${h.id}" style="--hero:${h.color}">
            <span class="crest">${h.sigil}</span>
            <span class="hname">${h.name}</span>
            <span class="htitle">${h.title}</span>
            <span class="home">Homeworld: <b>${worldName(h.home)}</b></span>
            <span class="hstory">${h.story}</span>
            <span class="hbonus">${h.bonus}</span>
          </button>`,
        ).join('')}</div>
        ${canCancel ? '<div class="row center"><button data-i="cancel" class="secondary">Back to current game</button></div>' : ''}
      </div>`;
    }
    el.querySelector<HTMLElement>('[autofocus], .hero')?.focus();
  };

  el.onclick = (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-i], [data-hero]');
    if (!t) return;
    sfx.click();
    const { i, hero } = t.dataset;
    if (i === 'next') page++;
    else if (i === 'skip') page = PROLOGUE.length;
    else if (i === 'cancel') return close();
    else if (hero) {
      close();
      return onChoose(hero as HeroId);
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
