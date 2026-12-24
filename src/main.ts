import '@fontsource-variable/noto-serif-sc';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource/silkscreen/400.css';
import '@fontsource/silkscreen/700.css';
import './styles/index.css';
import { mountTank } from './components/tank';
import { mountSettings } from './components/settings';
import { mountConch } from './components/conch';

const root = document.querySelector<HTMLDivElement>('#app');
if (!root) throw new Error('找不到鱼缸根节点');
const view = new URLSearchParams(location.search).get('view');
if (view === 'settings') void mountSettings(root);
else if (view === 'conch') void mountConch(root);
else void mountTank(root);
