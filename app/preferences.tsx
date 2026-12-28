import { useEffect, useState } from "react";
import { Check, Monitor, Moon, Sun, Palette, SlidersHorizontal, RotateCcw } from "lucide-react";
import { slipLanguages, type SlipLanguage } from "./opd-slip";

const themes = { system: Monitor, light: Sun, dark: Moon };
type Theme = keyof typeof themes;
const themeKey = "sysengine.theme";
const scheme = "(prefers-color-scheme: dark)";
function read(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function useTheme() {
  const [choice, setChoice] = useState<Theme>();
  const [dark, setDark] = useState(false);
  const [saved, setSaved] = useState(true);

  useEffect(() => {
    function load() {
      const value = read(themeKey);
      setChoice(value === "dark" || value === "light" ? value : "system");
    }
    load();
    function sync(e: StorageEvent) {
      if (!e.key || e.key === themeKey) load();
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  useEffect(() => {
    if (!choice) return;
    const media = window.matchMedia(scheme);
    function apply() {
      const night = choice === "dark" || (choice === "system" && media.matches);
      document.documentElement.dataset.theme = night ? "dark" : "light";
      setDark(night);
    }
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [choice]);

  function choose(value: Theme) {
    setChoice(value);
    setSaved(write(themeKey, value));
  }
  return {choice, dark, choose, saved};
}
type ThemeControl = ReturnType<typeof useTheme>;

export function ThemeButton({ theme }: { theme: ThemeControl }) {
  const label = theme.dark ? "Switch to light mode" : "Switch to dark mode";
  return <button type="button" className="head-icon theme-button" data-human=""
    aria-label={label} title={label}
    onClick={() => theme.choose(theme.dark ? "light" : "dark")}>
    {theme.dark ? <Sun /> : <Moon />}
  </button>;
}

const defaults = {
  compact: false,
  hideContact: false,
  clock24: false,
  numericDate: false,
  refreshSeconds: 30,
  waitAlert: 30,
  language: "en" as SlipLanguage,
};
export type Preferences = typeof defaults;
const refreshOptions = [15, 30, 60, 120];
const waitOptions = [0, 15, 30, 45, 60, 90];
function readPreferences(key: string): Preferences {
  try {
    const v = JSON.parse(read(key) || "{}");
    return {
      compact: v.compact === true,
      hideContact: v.hideContact === true,
      clock24: v.clock24 === true,
      numericDate: v.numericDate === true,
      refreshSeconds: refreshOptions.includes(v.refreshSeconds) ? v.refreshSeconds : defaults.refreshSeconds,
      waitAlert: waitOptions.includes(v.waitAlert) ? v.waitAlert : defaults.waitAlert,
      language: typeof v.language === "string" && Object.hasOwn(slipLanguages,v.language) ? v.language : defaults.language,
    };
  } catch { return defaults; }
}

export function usePreferences(userId?: number) {
  const key = "sysengine.preferences." + userId;
  const [prefs, setPrefs] = useState(defaults);
  const [saved, setSaved] = useState(true);
  useEffect(() => {
    if (!userId) return;
    setPrefs(readPreferences(key));
    function sync(e: StorageEvent) {
      if (!e.key || e.key === key) setPrefs(readPreferences(key));
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key, userId]);
  function change(patch: Partial<Preferences>) {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    setSaved(write(key, JSON.stringify(next)));
  }
  return { prefs, change, saved };
}

export function displayDate(day: string, prefs: Preferences) {
  return prefs.numericDate ? day.split("-").reverse().join("/") :
    new Date(day + "T12:00").toLocaleDateString("en-IN", {dateStyle: "medium"});
}
export function displayTime(slot: string, prefs: Preferences) {
  const hours = Number(slot.slice(0,2));
  return prefs.clock24 ? slot : (hours % 12 || 12) + slot.slice(2) + (hours >= 12 ? " PM" : " AM");
}

function Switch({ label, checked, change }: {label: string; checked: boolean; change: (value: boolean) => void}) {
  return <button type="button" className="setting-line switch-line" role="switch" aria-checked={checked}
    onClick={() => change(!checked)}>
    {label}<i aria-hidden="true" />
  </button>;
}

export function PreferencesPanel({ theme, settings }: { theme: ThemeControl; settings: ReturnType<typeof usePreferences> }) {
  const { prefs, change } = settings;
  return (
    <div className="preferences" data-human="">
      <div className="box preference-card">
        <h2><Palette />Appearance</h2>
        <p>The theme applies to everyone using this browser.</p>
        <div className="theme-options" role="group" aria-label="Color theme">
          {(["light","dark","system"] as const).map((option) => {
            const Icon = themes[option];
            return <button key={option} className={"theme-choice theme-" + option}
              aria-pressed={theme.choice === option} onClick={() => theme.choose(option)}>
              <i className="theme-sample" aria-hidden="true"><i /><i /><i /></i>
              <span><Icon />{option[0].toUpperCase()+option.slice(1)}{theme.choice === option && <Check />}</span>
            </button>;
          })}
        </div>
        <Switch label="Compact table rows" checked={prefs.compact} change={(compact) => change({compact})} />
        <Switch label="Hide phone and birth date in patient list" checked={prefs.hideContact} change={(hideContact) => change({hideContact})} />
        <label className="setting-line">Visit date
          <select value={prefs.numericDate ? "numeric" : "short"} onChange={e=>change({numericDate:e.target.value==="numeric"})}>
            <option value="short">31 Jan 2026</option>
            <option value="numeric">31/01/2026</option>
          </select>
        </label>
        <label className="setting-line">Visit time · IST
          <select value={prefs.clock24 ? "24" : "12"} onChange={e=>change({clock24:e.target.value==="24"})}>
            <option value="12">12-hour · 2:30 PM</option>
            <option value="24">24-hour · 14:30</option>
          </select>
        </label>
      </div>
      <div className="box preference-card">
        <h2><SlidersHorizontal />OPD desk</h2>
        <p>Each check-in gets a token. Numbers restart daily at midnight IST.</p>
        <label className="setting-line">Printed slip language
          <select value={prefs.language} onChange={e=>change({language:e.target.value as SlipLanguage})}>
            {Object.entries(slipLanguages).map(([code,name])=><option key={code} value={code}>{name}</option>)}
          </select>
        </label>
        <label className="setting-line">Long wait alert
          <select value={prefs.waitAlert} onChange={e=>change({waitAlert:+e.target.value})}>
            {waitOptions.map(n=><option key={n} value={n}>{n ? n+" minutes" : "Off"}</option>)}
          </select>
        </label>
        <label className="setting-line">Refresh records
          <select value={prefs.refreshSeconds} onChange={e=>change({refreshSeconds:+e.target.value})}>
            {refreshOptions.map(n=><option key={n} value={n}>Every {n<60 ? n+" seconds" : n===60 ? "minute" : "2 minutes"}</option>)}
          </select>
        </label>
        <div className="preference-note">
          <p role="status">{theme.saved && settings.saved ? "Your other preferences save automatically for your account in this browser." : "Browser storage unavailable. Changes may be lost on reload."}</p>
          <button className="link" onClick={() => {change(defaults);theme.choose("system");}}><RotateCcw />Reset preferences</button>
        </div>
      </div>
    </div>
  );
}
