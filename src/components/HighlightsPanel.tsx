import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ClipboardCopy, MessageCircle, Music2, Search, Share2, Sparkles, Trash2 } from 'lucide-react';
import { t } from '../i18n';
import { giinApi } from '../supabaseClient';
import {
  buildHighlightLink, buildTikTokCaption, buildWhatsAppShareUrl,
  copyTextToClipboard, deleteLocalHighlight, formatHighlightClock, listLocalHighlights,
  mergeHighlights, type MeetingHighlight,
} from '../utils/highlights';

// Parity Wave G, Highlights (New 9) plus share a moment (New 40).
//
// The hub lists every moment marked in a meeting: the meeting, the
// time into the meeting, who marked it and the note. There is no
// video clip here, and the hub says so on every highlight: cutting a
// real clip needs cloud recording, which is blocked, so a highlight
// is a timestamped note, not a file. Sharing is real where it can
// be: WhatsApp opens a wa.me link in a new tab, TikTok copies a
// caption to paste in the TikTok app (no upload API without keys),
// and Copy link copies a link back to this highlight.

export const HighlightShareSheet: React.FC<{ highlight: MeetingHighlight }> = ({ highlight }) => {
  const [copiedKind, setCopiedKind] = useState<string | null>(null);
  const [sharedKind, setSharedKind] = useState<string | null>(null);

  const recordShare = (destination: string) => {
    setSharedKind(destination);
    void giinApi.recordHighlightShare(highlight.id, destination).catch(() => {});
  };

  const handleCopyCaption = async () => {
    const ok = await copyTextToClipboard(buildTikTokCaption(highlight));
    if (ok) {
      setCopiedKind('tiktok');
      recordShare('tiktok');
    }
  };

  const handleCopyLink = async () => {
    const ok = await copyTextToClipboard(buildHighlightLink(highlight.id));
    if (ok) {
      setCopiedKind('link');
      recordShare('copy-link');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      <div className="glass-panel" style={{ padding: '0.9rem 1rem', background: 'rgba(250, 189, 2, 0.06)' }}>
        <p style={{ fontSize: '0.85rem', fontWeight: 700, margin: 0 }}>{t('highlights.no_clip')}</p>
        <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', margin: '0.3rem 0 0', lineHeight: 1.5 }}>{t('highlights.no_clip_hint')}</p>
      </div>

      <h3 style={{ fontSize: '1rem', fontFamily: 'var(--font-heading)', margin: 0 }}>{t('highlights.share_title')}</h3>
      <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.5 }}>{t('highlights.share_hint')}</p>

      <a
        href={buildWhatsAppShareUrl(highlight)}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => recordShare('whatsapp')}
        className="premium-btn premium-btn-secondary"
        style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '0.7rem 1rem', fontSize: '0.9rem', textDecoration: 'none', justifyContent: 'flex-start' }}
      >
        <MessageCircle size={16} /> {t('highlights.open_whatsapp')}
      </a>
      <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('highlights.whatsapp_hint')}</p>

      <button
        type="button"
        className="premium-btn premium-btn-secondary"
        style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '0.7rem 1rem', fontSize: '0.9rem', justifyContent: 'flex-start' }}
        onClick={() => void handleCopyCaption()}
      >
        <Music2 size={16} /> {copiedKind === 'tiktok' ? t('highlights.caption_copied') : t('highlights.copy_caption')}
      </button>
      <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('highlights.tiktok_hint')}</p>
      <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('highlights.tiktok_note')}</p>

      <button
        type="button"
        className="premium-btn premium-btn-secondary"
        style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '0.7rem 1rem', fontSize: '0.9rem', justifyContent: 'flex-start' }}
        onClick={() => void handleCopyLink()}
      >
        <ClipboardCopy size={16} /> {copiedKind === 'link' ? t('highlights.link_copied') : t('highlights.copy_link')}
      </button>
      <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0, wordBreak: 'break-all' }}>{buildHighlightLink(highlight.id)}</p>
      {sharedKind && (
        <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('highlights.share_saved')}</p>
      )}
    </div>
  );
};

export const HighlightsPanel: React.FC<{ initialHighlightId?: string | null }> = ({ initialHighlightId }) => {
  const [highlights, setHighlights] = useState<MeetingHighlight[]>([]);
  const [serverAvailable, setServerAvailable] = useState<boolean | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [meetingFilter, setMeetingFilter] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(initialHighlightId || null);

  const load = async () => {
    setLoading(true);
    const local = listLocalHighlights();
    setHighlights(local);
    try {
      const res: any = await giinApi.listHighlights();
      if (res?.ok) {
        setServerAvailable(true);
        setHighlights(mergeHighlights(local, (res.highlights || []) as MeetingHighlight[]));
      } else if (res?.error === 'NOT_CONFIGURED' || res?.reason === 'NOT_CONFIGURED') {
        setServerAvailable(false);
      } else {
        setServerAvailable(null);
      }
    } catch (e) {
      setServerAvailable(null);
    }
    setLoading(false);
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (initialHighlightId) setSelectedId(initialHighlightId);
  }, [initialHighlightId]);

  const meetings = useMemo(() => {
    const seen = new Map<string, string>();
    highlights.forEach((h) => {
      if (h.meetingId && !seen.has(h.meetingId)) seen.set(h.meetingId, h.meetingTitle || h.meetingId);
    });
    return Array.from(seen.entries()).map(([id, title]) => ({ id, title }));
  }, [highlights]);

  const filtered = highlights.filter((h) => {
    if (meetingFilter && h.meetingId !== meetingFilter) return false;
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (h.note || '').toLowerCase().includes(q) || (h.meetingTitle || '').toLowerCase().includes(q) || (h.markedByName || '').toLowerCase().includes(q);
  });

  const selected = highlights.find((h) => h.id === selectedId) || null;

  const handleDelete = async (h: MeetingHighlight) => {
    if (!window.confirm(t('highlights.delete_confirm'))) return;
    deleteLocalHighlight(h.id);
    setHighlights((prev) => prev.filter((x) => x.id !== h.id));
    if (selectedId === h.id) setSelectedId(null);
    try {
      await giinApi.deleteHighlight(h.id);
    } catch (e) { /* local delete already done, server delete is best effort */ }
  };

  const fmtDate = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem', padding: '1.5rem 2rem', maxWidth: '960px' }}>
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          <Sparkles size={20} color="var(--color-accent)" />
          <h2 style={{ fontSize: '1.35rem', fontFamily: 'var(--font-heading)', margin: 0 }}>{t('highlights.title')}</h2>
        </div>
        <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', margin: '0.5rem 0 0', lineHeight: 1.5 }}>
          {t('highlights.hint')}
        </p>
      </div>

      {serverAvailable === false && (
        <div className="glass-panel" style={{ padding: '1rem 1.25rem' }}>
          <p style={{ fontSize: '0.85rem', margin: 0, lineHeight: 1.5 }}>{t('highlights.setup_note')}</p>
        </div>
      )}

      {selected ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <button type="button" className="premium-btn premium-btn-secondary" style={{ alignSelf: 'flex-start', padding: '0.4rem 0.8rem', fontSize: '0.85rem' }} onClick={() => setSelectedId(null)}>
            <ArrowLeft size={14} /> {t('highlights.back_to_list')}
          </button>
          <div className="glass-panel" style={{ padding: '1.25rem 1.5rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <span style={{ fontSize: '1.6rem', fontWeight: 800, fontFamily: 'var(--font-heading)' }}>{formatHighlightClock(selected.timestampSeconds)}</span>
            <span style={{ fontSize: '1rem', fontWeight: 700 }}>{selected.note || t('highlights.untitled_moment')}</span>
            <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
              {selected.meetingTitle || t('highlights.unknown_meeting')}
              {selected.markedByName ? `, ${t('highlights.marked_by', { v1: selected.markedByName })}` : ''}
              {fmtDate(selected.createdAt) ? `, ${fmtDate(selected.createdAt)}` : ''}
              {!selected.serverSaved ? `, ${t('highlights.local_only')}` : ''}
            </span>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }} onClick={() => void handleDelete(selected)}>
                <Trash2 size={13} /> {t('highlights.delete')}
              </button>
            </div>
          </div>
          <HighlightShareSheet highlight={selected} />
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: '1 1 220px', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', padding: '0.5rem 0.75rem' }}>
              <Search size={16} color="var(--text-muted)" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('highlights.search_placeholder')}
                style={{ border: 'none', outline: 'none', background: 'transparent', color: 'var(--text-main)', fontSize: '0.9rem', flex: 1, minWidth: 0 }}
              />
            </div>
            <select
              value={meetingFilter}
              onChange={(e) => setMeetingFilter(e.target.value)}
              style={{ border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', padding: '0.5rem 0.75rem', background: 'var(--bg-card, transparent)', color: 'var(--text-main)', fontSize: '0.9rem' }}
            >
              <option value="">{t('highlights.all_meetings')}</option>
              {meetings.map((m) => (
                <option key={m.id} value={m.id}>{m.title}</option>
              ))}
            </select>
          </div>

          {loading && <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{t('common.loading')}</p>}

          {!loading && filtered.length === 0 && (
            <div className="glass-panel" style={{ padding: '1.25rem 1.5rem' }}>
              <p style={{ fontSize: '0.9rem', margin: 0 }}>{t('highlights.empty')}</p>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: '0.5rem 0 0', lineHeight: 1.5 }}>{t('highlights.empty_hint')}</p>
            </div>
          )}

          {!loading && filtered.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {filtered.map((h) => (
                <div key={h.id} style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', padding: '0.75rem 0', borderBottom: '1px solid var(--border-color)' }}>
                  <span style={{ fontSize: '0.95rem', fontWeight: 800, fontFamily: 'var(--font-heading)', minWidth: '64px' }}>{formatHighlightClock(h.timestampSeconds)}</span>
                  <span style={{ flex: '1 1 180px', minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: '0.9rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.note || t('highlights.untitled_moment')}</span>
                    <span style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      {h.meetingTitle || t('highlights.unknown_meeting')}
                      {h.markedByName ? `, ${h.markedByName}` : ''}
                      {fmtDate(h.createdAt) ? `, ${fmtDate(h.createdAt)}` : ''}
                      {!h.serverSaved ? `, ${t('highlights.local_only')}` : ''}
                    </span>
                  </span>
                  <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }} onClick={() => setSelectedId(h.id)}>
                    <Share2 size={13} /> {t('highlights.share_title')}
                  </button>
                  <button type="button" className="premium-btn premium-btn-secondary" style={{ padding: '0.4rem 0.8rem', fontSize: '0.8rem' }} onClick={() => void handleDelete(h)}>
                    <Trash2 size={13} /> {t('highlights.delete')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
};
