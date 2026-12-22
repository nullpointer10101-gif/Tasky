import React, { createContext, useContext, useState, useEffect } from 'react';
import en from '../locales/en.json';
import ru from '../locales/ru.json';
import hi from '../locales/hi.json';
import ar from '../locales/ar.json';
import tr from '../locales/tr.json';
import es from '../locales/es.json';
import pt from '../locales/pt.json';
import id from '../locales/id.json';

const dictionaries = { en, ru, hi, ar, tr, es, pt, id };

const I18nContext = createContext(null);

export const useTranslation = () => useContext(I18nContext);

function resolveInitialLang() {
  const saved = localStorage.getItem('tasky_lang');
  if (saved && dictionaries[saved]) return saved;
  const tgCode = (window.Telegram?.WebApp?.initDataUnsafe?.user?.language_code || '').toLowerCase().slice(0, 2);
  if (tgCode && dictionaries[tgCode]) return tgCode;
  return 'en';
}

export function I18nProvider({ children }) {
  const [lang, setLang] = useState(resolveInitialLang);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  const changeLanguage = (newLang) => {
    if (dictionaries[newLang]) {
      setLang(newLang);
      localStorage.setItem('tasky_lang', newLang);
    }
  };

  const t = (key, params) => {
    const keys = key.split('.');
    let value = dictionaries[lang];
    for (const k of keys) {
      if (value === undefined || value === null) break;
      value = value[k];
    }
    if (value === undefined || value === null) {
      let fallback = dictionaries['en'];
      for (const k of keys) {
        if (fallback === undefined || fallback === null) break;
        fallback = fallback[k];
      }
      value = fallback ?? key;
    }
    if (typeof value === 'string' && params && typeof params === 'object') {
      return value.replace(/\{\{(\w+)\}\}/g, (_, p) =>
        params[p] !== undefined && params[p] !== null ? String(params[p]) : ''
      );
    }
    return value;
  };

  return (
    <I18nContext.Provider value={{ lang, changeLanguage, t }}>
      {children}
    </I18nContext.Provider>
  );
}
