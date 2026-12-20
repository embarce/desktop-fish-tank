import type { Settings } from '../app/domain/model';
import * as bridge from '../app/domain/bridge';
import { el } from '../app/lib/dom';

const copy = {
  sound: ['细小的水声', '喂食时的一粒气泡，和一点轻轻的水流。', '仅在开启后播放，默认静音。'],
  reducedMotion: ['减少动态', '鱼群、水波与切换界面保持安静。', '使用较少动画，仍可手动喂食和触摸。'],
  contextHint: ['知道我在认真工作', '只借用前台应用类别，不读取窗口标题。', '常驻感知为后续功能；不会默认开启。'],
  keepAwake: ['让屏幕多亮一会儿', '赏鱼时暂缓显示器休眠。', '不会修改你的系统节能设置。'],
  autoStart: ['开机时想起这片水', '登录后在桌面右下角留一盏窗。', '由系统的登录项目管理。'],
  wear: ['窗外穿过的天气', '下雨或有风的时候，水面也换一种呼吸。', '仅作用于视觉，不同步系统位置。'],
} as const;

export async function mountSettings(root: HTMLElement): Promise<void> {
  document.documentElement.dataset['view'] = 'settings';
  root.innerHTML = '<style>' + css + '</style>';
  let settings = await bridge.readSettings();
  const env = await bridge.getEnvironment();
  const titlebar = el('header', { class: 'set-titlebar' });
  const mark = el('span', { class: 'set-mark' }, ['潮']);
  titlebar.append(el('div', { class: 'set-lockup' }, [mark, el('div', {}, [el('span', { class: 'eyebrow' }, ['LANTERN TIDE  /  YOUR LITTLE TIDE']), el('strong', {}, ['日常与设置'])])]), el('span', { class: 'layers' }));
  const close = el('button', { class: 'set-x', type: 'button', 'aria-label': '保存在本次变更并关闭设置' }, ['×']); close.addEventListener('click', () => void bridge.windowAction('close')); titlebar.append(close);
  const content = el('div', { class: 'set-body' });
  const intro = el('section', { class: 'set-intro' }, [el('span', { class: 'intro-index' }, ['01  /  呼吸之间']), el('h1', {}, ['给小鱼留一个位置，', el('br'), '也给自己的注意力留一点。']), el('p', {}, ['一片放在窗角的桌面水域。先照看几条小鱼，再看窗外今天的样子。'])]);
  content.append(intro);
  const saveState = el('span', { class: 'save-state', role: 'status' }, ['偏好只保存在这台电脑。']);
  const commit = (change?: () => void) => { change?.(); saveState.textContent = '已记下，下一次打开时仍在这里。'; void bridge.saveSettings(settings); };
  const switchFor = (label: string, key: keyof Settings, subtitle: string) => {
    const input = el('input', { type: 'checkbox', role: 'switch', checked: settings[key] === true, 'aria-label': label });
    input.addEventListener('change', () => commit(() => { Object.assign(settings, { [key]: input.checked }); }));
    return el('div', { class: 'set-line' }, [el('div', {}, [el('span', { class: 'set-label' }, [label]), el('small', {}, [subtitle])]), el('label', { class: 'switch' }, [input, el('span')])]);
  };
  const rowGroup = el('div', { class: 'set-card' });
  rowGroup.append(switchFor(copy.sound[0], 'sound', copy.sound[1]), switchFor(copy.reducedMotion[0], 'reducedMotion', copy.reducedMotion[1]));
  content.append(el('section', { class: 'set-section' }, [el('div', { class: 'set-kicker' }, [el('span', {}, ['水声与动作']), el('span', { class: 'kicker-count' }, ['AQUARIUM'])]), rowGroup]));
  // Size is a radio group rather than a switch: three real presets, applied at once.
  const sizes: readonly (readonly [string, number])[] = [['桌宠', 0.5], ['小窗', 0.7], ['标准', 1]];
  const sizeChoices = el('div', { class: 'size-choices', role: 'radiogroup', 'aria-label': '鱼缸大小' });
  for (const [label, value] of sizes) {
    const input = el('input', { type: 'radio', name: 'tank-scale', value: String(value), checked: Math.abs(settings.tankScale - value) < .01 });
    input.addEventListener('change', () => {
      if (!input.checked) return;
      commit(() => { Object.assign(settings, { tankScale: value }); });
      void bridge.setTankScale(value).catch(e => { saveState.textContent = `没能调整窗口：${String(e)}`; });
    });
    sizeChoices.append(el('label', { class: 'size-choice' }, [input, el('span', {}, [label])]));
  }
  const sizeCard = el('div', { class: 'set-card' }, [el('div', { class: 'set-line' }, [
    el('div', {}, [el('span', { class: 'set-label' }, ['放在桌角的大小']), el('small', {}, ['桌宠最省地方；标准是完整的一扇窗。'])]), sizeChoices])]);
  content.append(el('section', { class: 'set-section' }, [el('div', { class: 'set-kicker' }, [el('span', {}, ['鱼缸大小']), el('span', { class: 'kicker-count' }, ['SIZE'])]), sizeCard]));
  const future = el('div', { class: 'future-card' });
  for (const key of ['contextHint', 'keepAwake', 'autoStart'] as const) {
    const check = el('input', { type: 'checkbox', role: 'switch', checked: settings[key], disabled: true, 'aria-label': copy[key][0] + '（即将开放）' });
    future.append(el('div', { class: 'future-line' }, [el('div', {}, [el('span', { class: 'set-label' }, [copy[key][0], el('em', {}, ['待接入'])]), el('small', {}, [copy[key][1]])]), el('label', { class: 'switch' }, [check, el('span')])]));
  }
  content.append(el('section', { class: 'set-section' }, [el('div', { class: 'set-kicker' }, [el('span', {}, ['与电脑的默契']), el('span', { class: 'kicker-count' }, ['CAPABILITIES'])]), future, el('p', { class: 'micro' }, ['这些开关暂未生效，不会被悄悄打开。']) ]));
  const city = el('input', { class: 'city-input', name: 'city', type: 'text', maxlength: 48, autocomplete: 'off', placeholder: '城市，如 Hangzhou / 杭州', value: settings.forecastCity, 'aria-label': '天气查询城市' });
  const button = el('button', { type: 'submit', class: 'forecast-button' }, ['看看窗外']);
  const result = el('p', { class: 'forecast-result', role: 'status' }, [env.hint ?? '联网查询一次风雨；不保存位置。']);
  const form = el('form', { class: 'forecast-form' }, [city, button]); form.addEventListener('submit', event => { event.preventDefault(); button.disabled = true; result.textContent = '在听那边的天气……'; void bridge.getWeather(city.value.trim() || null).then(async e => { settings = { ...settings, forecastCity: city.value.trim() }; result.textContent = e.hint ? `${e.hint} · 水面的天气已经换了。` : '窗外回到此刻的天空。'; await bridge.saveSettings(settings); }).catch(e => result.textContent = String(e)).finally(() => { button.disabled = false; }); });
  content.append(el('section', { class: 'set-section weather-section' }, [el('div', { class: 'set-kicker' }, [el('span', {}, ['窗外的天气']), el('span', { class: 'kicker-count' }, ['WEATHER'])]), el('p', { class: 'micro' }, ['手动选择城市并查询。出门时带上伞，回家时看看鱼。']), form, result]));
  content.append(el('footer', { class: 'set-footer' }, [saveState, el('span', { class: 'version' }, ['TIDE 0.1.0  /  玻璃温室'])]));
  root.append(titlebar, content);
  // Reserve native titlebar drag space. Text selection remains available in the city field.
  titlebar.addEventListener('pointerdown', event => { if (event.target === titlebar || (event.target as HTMLElement).closest('.set-lockup,.layers')) void bridge.windowAction('drag'); });
}

const css = `
.set-titlebar { height: 88px; margin: 0 29px; display: flex; align-items: center; border-bottom: 1px solid #51766d24; gap: 12px; user-select: none; }
.set-lockup { display: flex; align-items: center; gap: 12px; }
.set-mark { display: grid; place-items: center; background: #124744; border-radius: 12px; color: #f3cc86; width: 36px; height: 36px; font: 500 18px "Noto Serif SC Variable"; }
.eyebrow { font: 7px "Bricolage Grotesque Variable", sans-serif; letter-spacing: 1.35px; display: block; color: #426d68; margin-bottom: 2px; }
.set-lockup strong { font-family: "Noto Serif SC Variable", sans-serif; font-weight: 600; font-size: 18px; letter-spacing: 1.8px; color: #1e413d; }
.layers { margin-left: auto; display: block; width: 19px; height: 19px; opacity: .41; background: radial-gradient(circle at 50% 18%,#264842 2px,transparent 2.5px),linear-gradient(#264842,#264842) 50% 60% / 18px 1px no-repeat, linear-gradient(#264842,#264842) 50% 85% / 11px 1px no-repeat; transform: rotate(180deg); }
.set-x { align-self: flex-start; margin-top: 22px; margin-left: 6px; border: 0; background: transparent; color: #2d514a; font: 25px/26px sans-serif; width: 28px; height: 30px; border-radius: 50%; }
.set-x:hover { background: #1d544015; }
.set-body { padding: 28px 35px 0; height: calc(100% - 88px); overflow: auto; scrollbar-width: thin; scrollbar-color: #bbc8bb62 transparent; }
.intro-index { color: #46746c; letter-spacing: 1.1px; font-size: 9px; font-weight: 550; }
.set-intro h1 { font: 540 28px/1.62 "Noto Serif SC Variable"; letter-spacing: .9px; margin: 10px 0 3px; color: #143d37; }
.set-intro p { color: #526d61; font: 12px/1.85 "Noto Serif SC Variable"; margin: 6px 0 0; }
.set-section { margin-top: 23px; }
.set-kicker { display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid #72998e35; margin-bottom: 7px; padding-bottom: 8px; color: #193d36; font: 550 12px "Noto Serif SC Variable"; letter-spacing: .9px; }
.kicker-count { font: 7px "Bricolage Grotesque Variable"; color: #577d758c; letter-spacing: 1.7px; }
.set-card { background: #fafcf687; border-radius: 14px; padding: 0 15px; border: 1px solid #70988b26; }
.set-line, .future-line { min-height: 61px; display: flex; gap: 16px; align-items: center; justify-content: space-between; }
.set-line + .set-line, .future-line + .future-line { border-top: 1px solid #71948720; }
.set-label { display: flex; align-items: center; gap: 8px; font: 13px "Noto Serif SC Variable"; color: #204639; }
.set-card small, .future-line small { display: block; margin-top: 4px; font: 10px "Noto Serif SC Variable"; color: #637a70; }
.switch { display: inline-flex; flex-shrink: 0; width: 35px; height: 20px; padding: 2px; position: relative; }
.switch input { appearance: none; margin: 0; width: 35px; height: 20px; border-radius: 20px; background: #98aaa14f; position: absolute; inset: 0; transition: background .15s; }
.switch input::after { content: ''; position: absolute; left: 3px; top: 3px; width: 14px; height: 14px; border-radius: 50%; background: #f9fcf3; box-shadow: 0 1px 3px #14383230; transition: transform .15s; }
.switch input:checked { background: #17695e; }
.switch input:checked::after { transform: translateX(15px); }
.switch input:disabled { opacity: .47; }
.size-choices { display: inline-flex; flex-shrink: 0; border: 1px solid #749b8a54; border-radius: 9px; overflow: hidden; background: #fcfff78a; }
.size-choice { position: relative; display: inline-flex; }
.size-choice + .size-choice { border-left: 1px solid #749b8a54; }
.size-choice input { appearance: none; margin: 0; position: absolute; inset: 0; cursor: pointer; }
.size-choice input:focus-visible { outline: none; }
.size-choice span { padding: 7px 11px; font: 11px "Noto Serif SC Variable"; color: #2d514a; pointer-events: none; }
.size-choice input:checked + span { background: #20554c; color: #edf4dd; }
.size-choice input:focus-visible + span { outline: 2px solid #efba63; outline-offset: -2px; }
.future-card { background: #eef3e960; border: 1px dashed #6a938039; border-radius: 14px; padding: 0 15px; }
.future-line .set-label { color: #547067; }
.future-line small { color: #779086; }
.set-label em { background: #c3d6c895; color: #3a5e54; border-radius: 5px; font: normal 7px sans-serif; padding: 2px 5px; letter-spacing: 1px; }
.micro { font: 10px/1.8 "Noto Serif SC Variable", sans-serif; color: #607c72; margin: 8px 2px 0; }
.weather-section { margin-top: 22px; }
.weather-section .micro { margin: 0 0 10px; }
.forecast-form { display: flex; gap: 8px; }
.city-input { flex: 1; min-width: 0; border: 1px solid #749b8a54; padding: 9px 12px; background: #fcfff78a; border-radius: 8px; color: #17483f; font: 12px "Noto Serif SC Variable"; }
.city-input::placeholder { color: #668479; }
.forecast-button { background: #20554c; color: #edf4dd; border-radius: 8px; border: 1px solid #20554c; padding: 0 15px; font: 500 11px "Noto Serif SC Variable"; letter-spacing: .5px; }
.forecast-button:hover { background: #12493f; }
.forecast-result { margin: 8px 1px 0; min-height: 16px; font: 10px/1.6 "Noto Serif SC Variable"; color: #3f6559; }
.set-footer { padding: 22px 0 22px; display: flex; justify-content: space-between; align-items: center; gap: 10px; border-top: 1px solid #70988b3a; margin-top: 23px; }
.save-state { font: 9px "Noto Serif SC Variable"; color: #41665c; }
.version { font: 7px "Bricolage Grotesque Variable"; letter-spacing: .9px; color: #6c8a7e; }
`;
