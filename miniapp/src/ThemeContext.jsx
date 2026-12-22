import React, { createContext, useContext, useEffect, useState } from 'react';

const ThemeContext = createContext({
  theme: 'light',
  setTheme: () => {},
  toggleTheme: () => {},
});

export const useTheme = () => useContext(ThemeContext);

export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(() => {
    try {
      const saved = localStorage.getItem('tasky_theme_v2');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch (_) {}
    return 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    root.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('tasky_theme_v2', theme);
    } catch (_) {}

    const bgHex = theme === 'dark' ? '#0B0D10' : '#F3F5F9';
    const surfaceHex = theme === 'dark' ? '#12151B' : '#FFFFFF';
    try {
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) metaTheme.setAttribute('content', bgHex);
      window.Telegram?.WebApp?.setHeaderColor?.(surfaceHex);
      window.Telegram?.WebApp?.setBackgroundColor?.(bgHex);
    } catch (_) {}
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}
