// Wave C, New 12 - Status: 24-hour updates. Prototype: scr-status,
// scr-status-add, scr-status-text, scr-status-photo, scr-status-video,
// scr-status-view. A status lasts 24 hours, then it is gone. Your own
// status shows Seen by. Other people's statuses open the same viewer
// with segments, reactions, Previous/Next and a private reply box.
// Until giinmeet_parity_social.sql runs, everything is saved on this
// device only and the banner says so.
//
// Honest limits: a private reply is saved on this device as a draft
// and the viewer offers Chat Center to send it, because there is no
// direct-message send wired from Status yet. A meeting highlight clip
// opens the Highlights hub (Wave G, New 9), where the moment is picked
// and shared from. There is no video clip file yet (cloud recording
// is not switched on), so the highlight shared is the marked moment.
import React, { useEffect, useRef, useState } from 'react';
import { CircleDot, Plus, ArrowLeft, Eye, ChevronLeft, ChevronRight, Send, Image, Type, Clapperboard, Trash2, MessageSquare } from 'lucide-react';
import { t } from '../i18n';
import {
  SOCIAL_NOT_SET_UP_MESSAGE, STATUS_COLORS, SOCIAL_REACTIONS, initials,
  loadLocal, saveLocal, uid, timeAgo, hoursLeft, readFileAsDataUrl,
  probeSocialSupport, socialGet, socialPost,
  type StatusUpdate,
} from '../utils/social';

const LS_STATUS = 'giin_social_statuses';
const LS_REPLIES = 'giin_social_status_replies';

interface StatusProps {
  user: { id: string; email: string; name: string } | null;
  onOpenChats: () => void;
  onOpenHighlights?: () => void;
}

const btnPrimary: React.CSSProperties = { background: 'var(--color-primary, #2563EB)', color: '#fff', border: 'none', borderRadius: 8, padding: '0.6rem 1rem', cursor: 'pointer', fontSize: '0.9rem', fontWeight: 600 };
const btnGhost: React.CSSProperties = { background: 'transparent', color: 'var(--text-primary, #111)', border: '1px solid var(--border-color, #ddd)', borderRadius: 8, padding: '0.6rem 1rem', cursor: 'pointer', fontSize: '0.9rem' };
const cardStyle: React.CSSProperties = { background: 'var(--bg-card, #fff)', border: '1px solid var(--border-color, #e5e7eb)', borderRadius: 12, padding: '1rem' };
const inputStyle: React.CSSProperties = { width: '100%', padding: '0.6rem 0.75rem', borderRadius: 8, border: '1px solid var(--border-color, #ddd)', fontSize: '0.95rem', background: 'var(--bg-card, #fff)', color: 'var(--text-primary, #111)' };

export const Status: React.FC<StatusProps> = ({ user, onOpenChats, onOpenHighlights }) => {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [statuses, setStatuses] = useState<StatusUpdate[]>(() => loadLocal<StatusUpdate[]>(LS_STATUS, []));
  const [replies, setReplies] = useState<Record<string, string>>(() => loadLocal<Record<string, string>>(LS_REPLIES, {}));
  const [screen, setScreen] = useState<'hub' | 'add' | 'text' | 'photo' | 'viewer'>('hub');
  const [viewerOwner, setViewerOwner] = useState<string | null>(null);
  const [viewerIdx, setViewerIdx] = useState(0);
  const [expiredCount, setExpiredCount] = useState(0);
  const [notice, setNotice] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const [textValue, setTextValue] = useState('');
  const [textColor, setTextColor] = useState(STATUS_COLORS[0]);
  const [audience, setAudience] = useState<'contacts' | 'everyone' | 'close'>('contacts');
  const [photoData, setPhotoData] = useState<string | null>(null);
  const [caption, setCaption] = useState('');
  const [replyText, setReplyText] = useState('');

  const photoRef = useRef<HTMLInputElement | null>(null);
  const myName = user?.name || 'You';
  const myId = user?.id || 'local-user';

  const live = statuses.filter((s) => new Date(s.expiresAt).getTime() > Date.now());

  useEffect(() => {
    const all = loadLocal<StatusUpdate[]>(LS_STATUS, []);
    const expired = all.filter((s) => new Date(s.expiresAt).getTime() <= Date.now());
    if (expired.length > 0) {
      setExpiredCount(expired.length);
      setStatuses(all.filter((s) => new Date(s.expiresAt).getTime() > Date.now()));
    }
    let alive = true;
    (async () => {
      const ok = await probeSocialSupport();
      if (!alive) return;
      setSupported(ok);
      if (ok) {
        const res = await socialGet('/api/status');
        if (alive && res.ok && res.data && Array.isArray(res.data.statuses)) setStatuses(res.data.statuses);
      }
    })();
    return () => { alive = false; };
  }, []);

  useEffect(() => { saveLocal(LS_STATUS, statuses); }, [statuses]);
  useEffect(() => { saveLocal(LS_REPLIES, replies); }, [replies]);

  const myStatuses = live.filter((s) => s.ownerId === myId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const grouped = new Map<string, StatusUpdate[]>();
  live.filter((s) => s.ownerId !== myId).forEach((s) => {
    const list = grouped.get(s.ownerName) || [];
    list.push(s);
    grouped.set(s.ownerName, list);
  });
  const others = [...grouped.entries()].map(([name, list]) => ({ name, list: list.sort((a, b) => a.createdAt.localeCompare(b.createdAt)) }));

  const viewerList = viewerOwner === '__mine__' ? myStatuses : (grouped.get(viewerOwner || '') || []);
  const current = viewerList[viewerIdx] || null;

  const openViewer = async (owner: string, idx: number) => {
    setViewerOwner(owner);
    setViewerIdx(idx);
    setScreen('viewer');
    setReplyText('');
    const target = (owner === '__mine__' ? myStatuses : grouped.get(owner) || [])[idx];
    if (target && target.ownerId !== myId && !target.seenBy.includes(myName)) {
      const next = statuses.map((s) => s.id === target.id ? { ...s, views: s.views + 1, seenBy: [...s.seenBy, myName] } : s);
      setStatuses(next);
      if (supported) await socialPost('/api/status', { action: 'view', statusId: target.id });
    }
  };

  const postStatus = async (kind: 'text' | 'photo') => {
    if (!user) { setNotice({ kind: 'error', text: t('social.sign_in_first') }); return; }
    if (kind === 'text' && !textValue.trim()) { setNotice({ kind: 'error', text: t('social.status_text_needed') }); return; }
    if (kind === 'photo' && !photoData) { setNotice({ kind: 'error', text: t('social.status_photo_needed') }); return; }
    setBusy(true);
    const now = new Date();
    const local: StatusUpdate = {
      id: uid('st'), ownerId: myId, ownerName: myName, kind,
      text: kind === 'text' ? textValue.trim() : '', caption: kind === 'photo' ? caption.trim() : '',
      color: textColor, imageData: photoData, audience,
      views: 0, seenBy: [], reactions: {},
      createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString(),
      savedOnDevice: !supported,
    };
    if (supported) {
      const res = await socialPost('/api/status', { action: 'create', kind, text: local.text, caption: local.caption, color: textColor, imageData: photoData, audience });
      setBusy(false);
      if (!res.ok || !res.data?.status) { setNotice({ kind: 'error', text: t('social.post_failed') }); return; }
      setStatuses((prev) => [res.data.status, ...prev]);
    } else {
      setBusy(false);
      setStatuses((prev) => [local, ...prev]);
      setNotice({ kind: 'ok', text: t('social.saved_on_device') });
    }
    setTextValue(''); setPhotoData(null); setCaption('');
    // Posting lands in the full status viewer on your own live status.
    setViewerOwner('__mine__');
    setViewerIdx(0);
    setScreen('viewer');
  };

  const deleteStatus = async (id: string) => {
    if (supported) await socialPost('/api/status', { action: 'delete', statusId: id });
    setStatuses((prev) => prev.filter((s) => s.id !== id));
    if (viewerList.length <= 1) { setScreen('hub'); setViewerOwner(null); }
    else setViewerIdx(0);
  };

  const react = async (st: StatusUpdate, emoji: string) => {
    const next = statuses.map((s) => {
      if (s.id !== st.id) return s;
      const reactions = { ...s.reactions };
      reactions[emoji] = (reactions[emoji] || 0) + 1;
      return { ...s, reactions };
    });
    setStatuses(next);
    if (supported) await socialPost('/api/status', { action: 'react', statusId: st.id, emoji });
  };

  const sendReply = async () => {
    if (!current || !replyText.trim()) return;
    setReplies((prev) => ({ ...prev, [current.id]: replyText.trim() }));
    setReplyText('');
    setNotice({ kind: 'ok', text: t('social.reply_saved_draft') });
  };

  return (
    <div style={{ maxWidth: 860, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {supported === false && (
        <div style={{ ...cardStyle, borderColor: '#D97706', background: 'rgba(217, 119, 6, 0.08)' }}>
          <strong>{t('social.not_set_up_title')}</strong>
          <p style={{ margin: '0.4rem 0 0', fontSize: '0.9rem' }}>{SOCIAL_NOT_SET_UP_MESSAGE}</p>
        </div>
      )}
      {notice && (
        <div style={{ ...cardStyle, borderColor: notice.kind === 'error' ? '#EF4444' : '#059669' }}>
          {notice.text}
          <button onClick={() => setNotice(null)} style={{ float: 'right', background: 'none', border: 'none', cursor: 'pointer', fontSize: '1.1rem' }} aria-label="Dismiss">×</button>
        </div>
      )}

      {screen === 'hub' && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}><CircleDot size={22} /> {t('nav.status')}</h2>
            <span style={{ color: 'var(--text-muted, #666)', fontSize: '0.9rem' }}>{t('social.status_hint')}</span>
            <button style={{ ...btnPrimary, marginLeft: 'auto' }} onClick={() => setScreen('add')}>
              <Plus size={16} style={{ verticalAlign: '-3px', marginRight: 4 }} />{t('social.add_status')}
            </button>
          </div>
          {expiredCount > 0 && <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-muted, #666)' }}>{t('social.expired_removed', { count: expiredCount })}</p>}

          <div style={{ ...cardStyle, display: 'flex', alignItems: 'center', gap: '0.75rem', cursor: myStatuses.length ? 'pointer' : 'default' }} onClick={() => { if (myStatuses.length) openViewer('__mine__', 0); }}>
            <span style={{ width: 52, height: 52, borderRadius: '50%', background: myStatuses.length ? '#059669' : 'var(--border-color, #ddd)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '1.1rem' }}>{initials(myName)}</span>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 600 }}>{t('social.my_status')}</div>
              <div style={{ fontSize: '0.85rem', color: 'var(--text-muted, #666)' }}>
                {myStatuses.length === 0 ? t('social.no_status_yet') : `${myStatuses.length} ${t('social.updates')} · ${myStatuses.reduce((n, s) => n + s.views, 0)} ${t('social.views')} · ${t('social.expires')} ${hoursLeft(myStatuses[0].expiresAt)}`}
              </div>
            </div>
            <button style={btnGhost} onClick={(e) => { e.stopPropagation(); setScreen('add'); }}>{t('social.add_status')}</button>
          </div>

          {others.length === 0 ? (
            <div style={cardStyle}><p style={{ margin: 0 }}>{t('social.no_other_statuses')}</p></div>
          ) : others.map((o) => (
            <div key={o.name} style={{ ...cardStyle, display: 'flex', alignItems: 'center', gap: '0.75rem', cursor: 'pointer' }} onClick={() => openViewer(o.name, 0)}>
              <span style={{ width: 48, height: 48, borderRadius: '50%', background: '#2563EB', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700 }}>{initials(o.name)}</span>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600 }}>{o.name}</div>
                <div style={{ fontSize: '0.85rem', color: 'var(--text-muted, #666)' }}>
                  {o.list.length} {t('social.updates')} · {o.list[0].kind === 'text' ? o.list[0].text.slice(0, 60) : (o.list[0].caption || t('social.photo_status'))} · {timeAgo(o.list[0].createdAt)}
                </div>
              </div>
              <span style={{ fontSize: '0.85rem', color: 'var(--text-muted, #666)' }}>{o.list.reduce((n, s) => n + s.views, 0)} <Eye size={12} style={{ verticalAlign: '-1px' }} /></span>
            </div>
          ))}
        </>
      )}

      {screen === 'add' && (
        <div style={cardStyle}>
          <button style={{ ...btnGhost, marginBottom: '1rem' }} onClick={() => setScreen('hub')}><ArrowLeft size={14} style={{ verticalAlign: '-2px' }} /> {t('social.back')}</button>
          <h2 style={{ marginTop: 0 }}>{t('social.add_status')}</h2>
          <p style={{ color: 'var(--text-muted, #666)' }}>{t('social.status_add_hint')}</p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <button style={{ ...btnGhost, textAlign: 'left', display: 'flex', gap: 10, alignItems: 'center' }} onClick={() => setScreen('text')}>
              <Type size={20} /> <span><strong>{t('social.text_status')}</strong><br /><span style={{ fontSize: '0.85rem', color: 'var(--text-muted, #666)' }}>{t('social.text_status_hint')}</span></span>
            </button>
            <button style={{ ...btnGhost, textAlign: 'left', display: 'flex', gap: 10, alignItems: 'center' }} onClick={() => setScreen('photo')}>
              <Image size={20} /> <span><strong>{t('social.photo_status')}</strong><br /><span style={{ fontSize: '0.85rem', color: 'var(--text-muted, #666)' }}>{t('social.photo_status_hint')}</span></span>
            </button>
            <button style={{ ...btnGhost, textAlign: 'left', display: 'flex', gap: 10, alignItems: 'center' }} onClick={() => onOpenHighlights && onOpenHighlights()}>
              <Clapperboard size={20} /> <span><strong>{t('social.clip_status')}</strong><br /><span style={{ fontSize: '0.85rem', color: 'var(--text-muted, #666)' }}>{t('social.clip_status_hint')}</span></span>
            </button>
          </div>
        </div>
      )}

      {screen === 'text' && (
        <div style={cardStyle}>
          <button style={{ ...btnGhost, marginBottom: '1rem' }} onClick={() => setScreen('add')}><ArrowLeft size={14} style={{ verticalAlign: '-2px' }} /> {t('social.back')}</button>
          <h2 style={{ marginTop: 0 }}>{t('social.text_status')}</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <textarea value={textValue} onChange={(e) => setTextValue(e.target.value)} placeholder={t('social.status_text_placeholder')} style={{ ...inputStyle, minHeight: 90, background: textColor, color: '#fff' }} />
            <div>
              <div style={{ fontSize: '0.9rem', marginBottom: 6 }}>{t('social.background_colour')}</div>
              <div style={{ display: 'flex', gap: 8 }}>
                {STATUS_COLORS.map((col) => (
                  <button key={col} aria-label={col} onClick={() => setTextColor(col)} style={{ width: 32, height: 32, borderRadius: '50%', background: col, border: textColor === col ? '3px solid #111' : '2px solid transparent', cursor: 'pointer' }} />
                ))}
              </div>
            </div>
            <label>{t('social.who_can_see')}
              <select value={audience} onChange={(e) => setAudience(e.target.value as 'contacts' | 'everyone' | 'close')} style={inputStyle}>
                <option value="contacts">{t('social.audience_contacts')}</option>
                <option value="everyone">{t('social.audience_everyone')}</option>
                <option value="close">{t('social.audience_close')}</option>
              </select>
            </label>
            <button style={btnPrimary} onClick={() => postStatus('text')} disabled={busy || !textValue.trim()}>{busy ? t('social.posting') : t('social.post_status')}</button>
          </div>
        </div>
      )}

      {screen === 'photo' && (
        <div style={cardStyle}>
          <button style={{ ...btnGhost, marginBottom: '1rem' }} onClick={() => setScreen('add')}><ArrowLeft size={14} style={{ verticalAlign: '-2px' }} /> {t('social.back')}</button>
          <h2 style={{ marginTop: 0 }}>{t('social.photo_status')}</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <input type="file" accept="image/*" ref={photoRef} style={{ display: 'none' }} onChange={async (e) => { const f = e.target.files?.[0]; if (f) setPhotoData(await readFileAsDataUrl(f)); }} />
            <button style={btnGhost} onClick={() => photoRef.current?.click()}>{photoData ? t('social.change_photo') : t('social.pick_photo')}</button>
            {photoData && <img src={photoData} alt="" style={{ maxWidth: '100%', borderRadius: 8 }} />}
            <input value={caption} onChange={(e) => setCaption(e.target.value)} placeholder={t('social.caption_optional')} style={inputStyle} />
            <label>{t('social.who_can_see')}
              <select value={audience} onChange={(e) => setAudience(e.target.value as 'contacts' | 'everyone' | 'close')} style={inputStyle}>
                <option value="contacts">{t('social.audience_contacts')}</option>
                <option value="everyone">{t('social.audience_everyone')}</option>
                <option value="close">{t('social.audience_close')}</option>
              </select>
            </label>
            <button style={btnPrimary} onClick={() => postStatus('photo')} disabled={busy || !photoData}>{busy ? t('social.posting') : t('social.post_status')}</button>
          </div>
        </div>
      )}

      {screen === 'viewer' && current && (
        <div style={{ ...cardStyle, background: current.kind === 'text' ? current.color : 'var(--bg-card, #fff)', color: current.kind === 'text' ? '#fff' : 'var(--text-primary, #111)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button style={{ ...btnGhost, color: 'inherit' }} onClick={() => setScreen('hub')}><ArrowLeft size={14} style={{ verticalAlign: '-2px' }} /> {t('social.back')}</button>
            <strong style={{ flex: 1 }}>{current.ownerName} · {timeAgo(current.createdAt)} · {t('social.expires')} {hoursLeft(current.expiresAt)}</strong>
            <span style={{ fontSize: '0.85rem' }}>{viewerIdx + 1} / {viewerList.length}</span>
          </div>
          <div style={{ display: 'flex', gap: 4, margin: '0.75rem 0' }}>
            {viewerList.map((s, i) => (
              <button key={s.id} aria-label={`Segment ${i + 1}`} onClick={() => setViewerIdx(i)} style={{ flex: 1, height: 4, borderRadius: 2, border: 'none', background: i === viewerIdx ? '#fff' : 'rgba(128,128,128,0.5)', cursor: 'pointer', padding: 0 }} />
            ))}
          </div>
          {current.kind === 'text' ? (
            <p style={{ fontSize: '1.4rem', fontWeight: 600, margin: '1.5rem 0', textAlign: 'center' }}>{current.text}</p>
          ) : (
            <>
              {current.imageData && <img src={current.imageData} alt="" style={{ maxWidth: '100%', borderRadius: 8 }} />}
              {current.caption && <p style={{ margin: '0.75rem 0' }}>{current.caption}</p>}
            </>
          )}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button style={btnGhost} disabled={viewerIdx === 0} onClick={() => setViewerIdx((i) => Math.max(0, i - 1))}><ChevronLeft size={16} /> {t('social.previous')}</button>
            <button style={btnGhost} disabled={viewerIdx >= viewerList.length - 1} onClick={() => setViewerIdx((i) => Math.min(viewerList.length - 1, i + 1))}>{t('social.next')} <ChevronRight size={16} /></button>
            {SOCIAL_REACTIONS.map((e) => (
              <button key={e} onClick={() => react(current, e)} style={{ background: 'transparent', border: '1px solid currentColor', borderRadius: 999, padding: '0.25rem 0.6rem', cursor: 'pointer', fontSize: '0.9rem', color: 'inherit' }}>
                {e} {(current.reactions[e] || 0) > 0 ? current.reactions[e] : ''}
              </button>
            ))}
            <span style={{ fontSize: '0.85rem', marginLeft: 'auto' }}><Eye size={12} /> {current.views} {t('social.views')}</span>
          </div>
          {current.ownerId === myId ? (
            <div style={{ marginTop: '1rem' }}>
              <strong>{t('social.seen_by')}</strong>
              <p style={{ margin: '0.25rem 0', fontSize: '0.9rem' }}>{current.seenBy.length === 0 ? t('social.nobody_viewed_yet') : current.seenBy.join(', ')}</p>
              <button style={{ ...btnGhost, color: '#EF4444', borderColor: '#EF4444' }} onClick={() => deleteStatus(current.id)}><Trash2 size={14} style={{ verticalAlign: '-2px' }} /> {t('social.delete_status')}</button>
            </div>
          ) : (
            <div style={{ marginTop: '1rem' }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <input value={replyText} onChange={(e) => setReplyText(e.target.value)} placeholder={t('social.reply_placeholder')} style={{ ...inputStyle, color: 'var(--text-primary, #111)', background: 'var(--bg-card, #fff)' }} onKeyDown={(e) => { if (e.key === 'Enter') sendReply(); }} />
                <button style={btnPrimary} onClick={sendReply} disabled={!replyText.trim()}><Send size={16} /></button>
              </div>
              {replies[current.id] && (
                <p style={{ fontSize: '0.85rem', margin: '0.5rem 0' }}>{t('social.your_reply')}: {replies[current.id]} <button style={{ ...btnGhost, marginLeft: 8 }} onClick={onOpenChats}><MessageSquare size={14} style={{ verticalAlign: '-2px' }} /> {t('social.open_chat_center')}</button></p>
              )}
              <p style={{ fontSize: '0.8rem', opacity: 0.8, margin: '0.5rem 0 0' }}>{t('social.reply_hint')}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
