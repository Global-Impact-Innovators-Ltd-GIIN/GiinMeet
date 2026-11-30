import React from 'react';
import { Globe, ChevronDown } from 'lucide-react';
import { LANGUAGES, t, useUiLanguage } from '../i18n';
import { Tooltip } from './Tooltip';

// Icon first: a globe with the language code beside it (EN, FR, RW)
// and a dropdown arrow. The code is the whole label; the full
// language name lives in the tooltip, and the dropdown lists the
// three codes only, by abbreviation.
export const LanguageSwitcher: React.FC = () => {
  const { lang, setLang } = useUiLanguage();
  return (
    <Tooltip label={t('common.language')} tapMode="activate">
      <label
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.35rem',
          padding: '0.35rem 0.6rem',
          borderRadius: '8px',
          border: '1px solid var(--border-color)',
          backgroundColor: 'var(--bg-card)',
          color: 'var(--text-primary)',
          fontSize: '0.85rem',
          cursor: 'pointer',
          flexShrink: 0,
        }}
      >
        <Globe size={15} color="var(--text-muted)" />
        <select
          value={lang}
          onChange={(e) => setLang(e.target.value as 'en' | 'fr' | 'rw')}
          aria-label={t('common.language')}
          style={{
            border: 'none',
            background: 'transparent',
            color: 'var(--text-primary)',
            fontSize: '0.85rem',
            fontWeight: 700,
            cursor: 'pointer',
            outline: 'none',
            maxWidth: '52px',
            appearance: 'none',
            WebkitAppearance: 'none',
            MozAppearance: 'none',
          }}
        >
          {LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>
              {l.code.toUpperCase()}
            </option>
          ))}
        </select>
        <ChevronDown size={14} color="var(--text-muted)" style={{ flexShrink: 0, pointerEvents: 'none' }} />
      </label>
    </Tooltip>
  );
};
