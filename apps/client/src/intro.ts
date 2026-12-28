import { CHAPTERS, HEROES, NAMED_WORLDS, PROLOGUE, type HeroId } from '@jihad/content';
import { objectiveLine } from './advisor';
import { sfx } from './sfx';
import { hero, restart, store } from './store';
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

function close() {
  el.hidden = true;
  el.innerHTML = '';
}

export const introOpen = () => !el.hidden;
