import { IconMoon, IconSun } from '../icons.jsx';

export function ThemeToggle({ theme, onChange }) {
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button
      type="button"
      className="icon-button theme-toggle"
      onClick={() => onChange(next)}
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
    >
      {theme === 'dark' ? <IconSun width="20" height="20" /> : <IconMoon width="20" height="20" />}
    </button>
  );
}
