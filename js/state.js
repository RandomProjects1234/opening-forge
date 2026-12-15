// Boot-time data loading shared by every page.
import { human } from './human/human.js';
import { loadOpenings } from './rep/openings.js';
import { settings, onSettings } from './settings.js';
import { repo } from './rep/repo.js';

export const ready = { human: null, openings: null, repo: null, scout: null };

function syncHuman() {
  human.prior = settings.prior;
  human.explorerToken = settings.lichessToken || '';
  human.explorerSpeeds = settings.explorerSpeeds || 'blitz,rapid,classical';
  human.useExplorer = !!settings.useExplorer;
  human.cache.clear();
}

export function boot() {
  syncHuman();
  ready.openings = loadOpenings();
  ready.repo = repo.load();
  ready.human = human.init('data/human/').then(() => human).catch((e) => { console.warn(e); return human; });
  ready.scout = import('./human/scout.js').then((m) => m.loadActiveScout()).catch((e) => { console.warn('scout', e); return null; });
  onSettings((k) => { if (['prior', 'lichessToken', 'explorerSpeeds', 'useExplorer', '*'].includes(k)) syncHuman(); });
  return ready;
}
