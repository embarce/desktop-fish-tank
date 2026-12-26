import '@fontsource-variable/noto-serif-sc';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource/silkscreen/400.css';
import '@fontsource/silkscreen/700.css';
import './styles/index.css';
import { mountTank } from './components/tank';
import { mountSettings } from './components/settings';
import { mountConch } from './components/conch';
import { mountSpecies } from './components/species';
import { initI18n } from './app/i18n';

const root = document.querySelector<HTMLDivElement>('#app');
if (!root) throw new Error('找不到鱼缸根节点');
void initI18n().finally(() => {
  const view = new URLSearchParams(location.search).get('view');
  if (view === 'settings') void mountSettings(root);
  else if (view === 'conch') void mountConch(root);
  else if (view === 'species') void mountSpecies(root);
  else void mountTank(root, view === 'client' ? 'client' : 'float');
});
