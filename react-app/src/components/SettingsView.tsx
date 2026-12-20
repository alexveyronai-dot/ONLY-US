import { useEffect, useState } from "react";

type Customization = {
  theme: string; fontScale: number; density: string; bubbles: string; motion: boolean;
  bg: string; fg: string; line: string; mine: string; theirs: string; bubbleText: string;
  fontFamily: string; width: number; radius: number; buttonShape: string; wallpaper: string;
  detailOpacity: number; showTopbar: boolean; showNav: boolean;
};
const KEY = "only-us-customization-v2";
const DEFAULTS: Customization = {
  theme: "midnight", fontScale: 100, density: "standard", bubbles: "rounded", motion: true,
  bg: "#111019", fg: "#F4F0FF", line: "#75658F", mine: "#7660A8", theirs: "#242131", bubbleText: "#FFFFFF",
  fontFamily: "system", width: 760, radius: 16, buttonShape: "round", wallpaper: "plain",
  detailOpacity: 68, showTopbar: true, showNav: true
};
function read(): Customization {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; }
  catch { return DEFAULTS; }
}
const PRESETS: Record<string, Partial<Customization>> = {
  midnight: { bg: "#111019", fg: "#F4F0FF", line: "#75658F", mine: "#7660A8", theirs: "#242131", bubbleText: "#FFFFFF" },
  graphite: { bg: "#111416", fg: "#F1F4F3", line: "#65716D", mine: "#526E65", theirs: "#222A28", bubbleText: "#FFFFFF" },
  dusk: { bg: "#17121B", fg: "#F8F0F8", line: "#A47D9C", mine: "#865B7C", theirs: "#302331", bubbleText: "#FFFFFF" }
};

type Props = { onOpenLab: () => void; onSignOut: () => void };

export default function SettingsView({ onOpenLab, onSignOut }: Props) {
  const [settings, setSettings] = useState<Customization>(read);
  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(settings));
    const root = document.documentElement;
    const fonts: Record<string, string> = { system: "system-ui,-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif", inter: "Inter,system-ui,sans-serif", serif: "Georgia,Times New Roman,serif", mono: "ui-monospace,SFMono-Regular,Consolas,monospace" };
    root.style.setProperty("--app-font-family", fonts[settings.fontFamily] || fonts.system);
    root.style.setProperty("--app-bg", settings.bg);
    root.style.setProperty("--app-fg", settings.fg);
    root.style.setProperty("--app-line", settings.line);
    root.style.setProperty("--app-mine", settings.mine);
    root.style.setProperty("--app-theirs", settings.theirs);
    root.style.setProperty("--app-bubble-text", settings.bubbleText);
    root.style.setProperty("--app-font-scale", String(settings.fontScale / 100));
    root.style.setProperty("--app-width", settings.width + "px");
    root.style.setProperty("--app-bubble-radius", settings.radius + "px");
    root.style.setProperty("--app-detail-opacity", String(settings.detailOpacity / 100));
    root.dataset.density = settings.density;
    root.dataset.bubbles = settings.bubbles;
    root.dataset.motion = settings.motion ? "on" : "off";
    root.dataset.buttonShape = settings.buttonShape;
    root.dataset.wallpaper = settings.wallpaper;
    root.dataset.showTopbar = settings.showTopbar ? "on" : "off";
    root.dataset.showNav = settings.showNav ? "on" : "off";
  }, [settings]);
  const update = <K extends keyof Customization>(key: K, value: Customization[K]) => setSettings(current => ({ ...current, [key]: value }));
  return <section className="content-view settings-view">
    <header className="section-heading"><p className="eyebrow">ONLY US · ПЕРСОНАЛИЗАЦИЯ</p><h2>Настройки</h2><p className="muted">Внешний вид сохраняется на этом устройстве.</p></header>
    <section className="settings-group"><h3>Оформление</h3>
      <div className="theme-presets">{Object.keys(PRESETS).map(key => <button type="button" className={settings.theme === key ? "theme-preset active" : "theme-preset"} key={key} onClick={() => setSettings(current => ({ ...current, theme: key, ...PRESETS[key] }))}>{key === "midnight" ? "Midnight" : key === "graphite" ? "Graphite" : "Dusk"}</button>)}</div>
      <div className="settings-colors">{([["bg","Фон"],["fg","Текст"],["line","Линии"],["mine","Мои сообщения"],["theirs","Ответы"],["bubbleText","Текст пузыря"]] as const).map(([key,label]) => <label key={key}><span>{label}</span><input type="color" value={settings[key]} onChange={e => update(key,e.target.value)} /></label>)}</div>
    </section>
    <section className="settings-group"><h3>Размеры и плотность</h3>
      <label className="range-field"><span>Размер текста <b>{settings.fontScale}%</b></span><input type="range" min="85" max="120" step="1" value={settings.fontScale} onChange={e => update("fontScale",Number(e.target.value))} /></label>
      <label className="range-field"><span>Ширина контента <b>{settings.width}px</b></span><input type="range" min="360" max="1000" step="10" value={settings.width} onChange={e => update("width",Number(e.target.value))} /></label>
      <label className="range-field"><span>Скругление <b>{settings.radius}px</b></span><input type="range" min="8" max="28" value={settings.radius} onChange={e => update("radius",Number(e.target.value))} /></label>
      <label className="settings-select"><span>Плотность интерфейса</span><select value={settings.density} onChange={e => update("density",e.target.value)}><option value="compact">Компактная</option><option value="standard">Стандартная</option><option value="comfortable">Свободная</option></select></label>
      <label className="settings-select"><span>Шрифт</span><select value={settings.fontFamily} onChange={e => update("fontFamily",e.target.value)}><option value="system">Системный</option><option value="inter">Inter</option><option value="serif">Serif</option><option value="mono">Mono</option></select></label>
      <label className="settings-select"><span>Форма сообщений</span><select value={settings.bubbles} onChange={e => update("bubbles",e.target.value)}><option value="rounded">Скруглённые</option><option value="sharp">Прямые</option></select></label>
    </section>
    <section className="settings-group"><h3>Поведение</h3>
      {([["motion","Анимации"],["showTopbar","Верхняя панель"],["showNav","Подписи навигации"]] as const).map(([key,label]) => <label className="settings-toggle" key={key}><span>{label}</span><input type="checkbox" checked={settings[key]} onChange={e => update(key,e.target.checked)} /></label>)}
      <label className="range-field"><span>Прозрачность деталей <b>{settings.detailOpacity}%</b></span><input type="range" min="20" max="100" value={settings.detailOpacity} onChange={e => update("detailOpacity",Number(e.target.value))} /></label>
      <label className="settings-select"><span>Форма кнопок</span><select value={settings.buttonShape} onChange={e => update("buttonShape",e.target.value)}><option value="round">Скруглённые</option><option value="square">Квадратные</option></select></label>
      <label className="settings-select"><span>Фон интерфейса</span><select value={settings.wallpaper} onChange={e => update("wallpaper",e.target.value)}><option value="plain">Чистый</option><option value="gradient">Градиент</option><option value="soft">Мягкий свет</option></select></label>
    </section>
    <button className="secondary-button" type="button" onClick={() => setSettings(DEFAULTS)}>Сбросить оформление</button>
    <button className="secondary-button" type="button" onClick={onOpenLab}>Открыть лабораторию</button>
    <button className="secondary-button" type="button" onClick={onSignOut}>Выйти из аккаунта</button>
  </section>;
}
