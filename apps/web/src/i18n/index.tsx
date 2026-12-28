import React, { createContext, useContext, useEffect, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { stripLocalePrefix, type WebLocale } from '../config/site';
import { EN_DICT, type WebDictionary } from './en';
import { VI_DICT } from './vi';

interface I18nContextValue {
  readonly locale: WebLocale;
  readonly canonicalPath: string;
  readonly dict: WebDictionary;
  readonly isVi: boolean;
}

const I18nContext = createContext<I18nContextValue>({
  locale: 'en',
  canonicalPath: '/',
  dict: EN_DICT,
  isVi: false,
});

export const WebI18nProvider: React.FC<{ readonly children: React.ReactNode }> = ({ children }) => {
  const location = useLocation();
  const { locale, canonical } = stripLocalePrefix(location.pathname);
  const dict = locale === 'vi' ? VI_DICT : EN_DICT;

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      canonicalPath: canonical,
      dict,
      isVi: locale === 'vi',
    }),
    [locale, canonical, dict]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useWebI18n(): I18nContextValue {
  return useContext(I18nContext);
}

export function useDocumentMeta(title: string, description: string): void {
  useEffect(() => {
    document.title = title;
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) {
      metaDesc.setAttribute('content', description);
    }
    const ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) {
      ogTitle.setAttribute('content', title);
    }
    const ogDesc = document.querySelector('meta[property="og:description"]');
    if (ogDesc) {
      ogDesc.setAttribute('content', description);
    }
  }, [title, description]);
}
