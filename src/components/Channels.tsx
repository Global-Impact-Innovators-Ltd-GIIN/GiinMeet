// Wave C, New 10 - Channels: one-way broadcast channels.
// Prototype: scr-channels, scr-channel-home, scr-channel-create,
// scr-channel-create-audience, scr-channel-create-review,
// scr-channel-about, scr-channel-settings.
// A channel is one-way: the owner posts, followers read and react.
// Followers can never post. Until giinmeet_parity_social.sql runs,
// everything is saved on this device only and the banner says so.
import React, { useEffect, useRef, useState } from 'react';
import { Megaphone, Plus, ArrowLeft, Users, Eye, Settings, Info, Copy, Check, Search, Image, Send, BarChart3, X } from 'lucide-react';
import { t } from '../i18n';
import {
  SOCIAL_NOT_SET_UP_MESSAGE, SOCIAL_COLORS, SOCIAL_REACTIONS, initials,
  loadLocal, saveLocal, uid, timeAgo, readFileAsDataUrl,
  probeSocialSupport, socialGet, socialPost,
  type SocialChannel, type ChannelPost,
} from '../utils/social';

const LS_CHANNELS = 'giin_social_channels';
const LS_POSTS = 'giin_social_channel_posts';

interface ChannelsProps {
  user: { id: string; email: string; name: string } | null;
}

const btnPrimary: React.CSSProperties = { background: 'var(--color-primary, #2563EB)', color: '#fff', border: 'none', borderRadius: 8, padding: '0.6rem 1rem', cursor: 'pointer', fontSize: '0.9rem', fontWeight: 600 };
const btnGhost: React.CSSProperties = { background: 'transparent', color: 'var(--text-primary, #111)', border: '1px solid var(--border-color, #ddd)', borderRadius: 8, padding: '0.6rem 1rem', cursor: 'pointer', fontSize: '0.9rem' };
const cardStyle: React.CSSProperties = { background: 'var(--bg-card, #fff)', border: '1px solid var(--border-color, #e5e7eb)', borderRadius: 12, padding: '1rem' };
const inputStyle: React.CSSProperties = { width: '100%', padding: '0.6rem 0.75rem', borderRadius: 8, border: '1px solid var(--border-color, #ddd)', fontSize: '0.95rem', background: 'var(--bg-card, #fff)', color: 'var(--text-primary, #111)' };

export const Channels: React.FC<ChannelsProps> = ({ user }) => {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [channels, setChannels] = useState<SocialChannel[]>(() => loadLocal<SocialChannel[]>(LS_CHANNELS, []));
  const [posts, setPosts] = useState<ChannelPost[]>(() => loadLocal<ChannelPost[]>(LS_POSTS, []));
  const [screen, setScreen] = useState<'list' | 'detail' | 'create' | 'about' | 'settings'>('list');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  // Create flow, step 1 basics, step 2 first followers, step 3 review.
  const [createStep, setCreateStep] = useState(1);
  const [cName, setCName] = useState('');
  const [cDesc, setCDesc] = useState('');
  const [cColor, setCColor] = useState(SOCIAL_COLORS[0]);
  const [cPicture, setCPicture] = useState<string | null>(null);
  const [cVisibility, setCVisibility] = useState<'public' | 'private'>('public');
  const [cInvite, setCInvite] = useState('');
  const [cInvites, setCInvites] = useState<string[]>([]);

  // Composer on your own channel.
  const [postText, setPostText] = useState('');
  const [postImage, setPostImage] = useState<string | null>(null);
  const [pollOpen, setPollOpen] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState(['', '']);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const pictureRef = useRef<HTMLInputElement | null>(null);
  const settingsPictureRef = useRef<HTMLInputElement | null>(null);

  // Settings form.
  const [sName, setSName] = useState('');
  const [sDesc, setSDesc] = useState('');
  const [sVisibility, setSVisibility] = useState<'public' | 'private'>('public');
  const [sPicture, setSPicture] = useState<string | null>(null);

  const selected = channels.find((c) => c.id === selectedId) || null;
  const isOwner = !!selected && !!user && selected.ownerId === user.id;
  const selectedPosts = posts.filter((p) => p.channelId === selectedId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const myName = user?.name || 'You';

  useEffect(() => {
    let alive = true;
    (async () => {
      const ok = await probeSocialSupport();
      if (!alive) return;
      setSupported(ok);
      if (ok) {
        const res = await socialGet('/api/channels');
        if (alive && res.ok && res.data && Array.isArray(res.data.channels)) {
          setChannels(res.data.channels);
          const pres = await socialGet('/api/channels?kind=posts');
          if (pres.ok && pres.data && Array.isArray(pres.data.posts)) setPosts(pres.data.posts);
        }
      }
    })();
    return () => { alive = false; };
  }, []);

  useEffect(() => { saveLocal(LS_CHANNELS, channels); }, [channels]);
  useEffect(() => { saveLocal(LS_POSTS, posts); }, [posts]);

  const persistChannels = (next: SocialChannel[]) => setChannels(next);

  const openChannel = async (ch: SocialChannel) => {
    setSelectedId(ch.id);
    setScreen('detail');
    setNotice(null);
    // A view counts once per open.
    const updated = posts.map((p) => p.channelId === ch.id ? { ...p, views: p.views + 1 } : p);
    setPosts(updated);
    if (supported) await socialPost('/api/channels', { action: 'view', channelId: ch.id });
  };

  const toggleFollow = async (ch: SocialChannel) => {
    const following = !ch.following;
    const next = channels.map((c) => c.id === ch.id ? { ...c, following, followers: Math.max(0, c.followers + (following ? 1 : -1)) } : c);
    persistChannels(next);
    if (supported) {
      const res = await socialPost('/api/channels', { action: following ? 'follow' : 'unfollow', channelId: ch.id });
      if (!res.ok) setNotice({ kind: 'error', text: t('social.follow_failed') });
    } else if (following) {
      setNotice({ kind: 'ok', text: t('social.saved_on_device') });
    }
  };

  const createChannel = async () => {
    const name = cName.trim();
    if (!name) { setNotice({ kind: 'error', text: t('social.channel_name_needed') }); return; }
    if (!user) { setNotice({ kind: 'error', text: t('social.sign_in_first') }); return; }
    setBusy(true);
    const local: SocialChannel = {
      id: uid('ch'), name, description: cDesc.trim(), color: cColor, picture: cPicture,
      visibility: cVisibility, ownerId: user.id, ownerName: myName,
      followers: 1, following: true, muted: false, createdAt: new Date().toISOString(),
      savedOnDevice: !supported,
    };
    if (supported) {
      const res = await socialPost('/api/channels', { action: 'create', name, description: cDesc.trim(), color: cColor, visibility: cVisibility, picture: cPicture, invites: cInvites });
      setBusy(false);
      if (!res.ok || !res.data?.channel) { setNotice({ kind: 'error', text: t('social.create_failed') }); return; }
      setChannels((prev) => [res.data.channel, ...prev]);
      setSelectedId(res.data.channel.id);
    } else {
      setBusy(false);
      setChannels((prev) => [local, ...prev]);
      setSelectedId(local.id);
      setNotice({ kind: 'ok', text: t('social.saved_on_device') });
    }
    setScreen('detail');
    setCreateStep(1);
    setCName(''); setCDesc(''); setCInvite(''); setCInvites([]); setCPicture(null);
  };

  const publishPost = async () => {
    if (!selected || !isOwner || !user) return;
    const text = postText.trim();
    if (!text && !postImage && !pollOpen) return;
    if (pollOpen && (!pollQuestion.trim() || pollOptions.filter((o) => o.trim()).length < 2)) {
      setNotice({ kind: 'error', text: t('social.poll_needs_options') });
      return;
    }
    setBusy(true);
    const local: ChannelPost = {
      id: uid('post'), channelId: selected.id, authorName: myName, text,
      kind: pollOpen ? 'poll' : postImage ? 'photo' : 'text',
      imageData: postImage,
      pollQuestion: pollOpen ? pollQuestion.trim() : undefined,
      pollOptions: pollOpen ? pollOptions.filter((o) => o.trim()).map((o) => ({ label: o.trim(), votes: 0 })) : undefined,
      views: 0, reactions: {}, myReaction: null, createdAt: new Date().toISOString(),
      savedOnDevice: !supported,
    };
    if (supported) {
      const res = await socialPost('/api/channels', {
        action: 'post', channelId: selected.id, text,
        kind: local.kind, imageData: postImage, pollQuestion: local.pollQuestion, pollOptions: local.pollOptions,
      });
      setBusy(false);
      if (!res.ok || !res.data?.post) { setNotice({ kind: 'error', text: t('social.post_failed') }); return; }
      setPosts((prev) => [res.data.post, ...prev]);
    } else {
      setBusy(false);
      setPosts((prev) => [local, ...prev]);
      setNotice({ kind: 'ok', text: t('social.saved_on_device') });
    }
    setPostText(''); setPostImage(null); setPollOpen(false); setPollQuestion(''); setPollOptions(['', '']);
  };

  const react = async (post: ChannelPost, emoji: string) => {
    const mine = post.myReaction === emoji ? null : emoji;
    const next = posts.map((p) => {
      if (p.id !== post.id) return p;
      const reactions = { ...p.reactions };
      if (post.myReaction) reactions[post.myReaction] = Math.max(0, (reactions[post.myReaction] || 1) - 1);
      if (mine) reactions[mine] = (reactions[mine] || 0) + 1;
      return { ...p, reactions, myReaction: mine };
    });
    setPosts(next);
    if (supported) await socialPost('/api/channels', { action: 'react', postId: post.id, emoji: mine || '' });
  };

  const vote = async (post: ChannelPost, idx: number) => {
    if (!post.pollOptions) return;
    const next = posts.map((p) => p.id === post.id ? { ...p, pollOptions: p.pollOptions!.map((o, i) => i === idx ? { ...o, votes: o.votes + 1 } : o) } : p);
    setPosts(next);
    if (supported) await socialPost('/api/channels', { action: 'vote', postId: post.id, optionIndex: idx });
  };

  const saveSettings = async () => {
    if (!selected || !isOwner) return;
    const name = sName.trim();
    if (!name) { setNotice({ kind: 'error', text: t('social.channel_name_needed') }); return; }
    const next = channels.map((c) => c.id === selected.id ? { ...c, name, description: sDesc.trim(), visibility: sVisibility, picture: sPicture } : c);
    persistChannels(next);
    if (supported) {
      const res = await socialPost('/api/channels', { action: 'update', channelId: selected.id, name, description: sDesc.trim(), visibility: sVisibility, picture: sPicture });
      if (!res.ok) setNotice({ kind: 'error', text: t('social.save_failed') });
    } else {
      setNotice({ kind: 'ok', text: t('social.saved_on_device') });
    }
    setScreen('detail');
  };

  const copyLink = async (id: string) => {
    const link = `giinmeet.app/ch/${id}`;
    try { await navigator.clipboard.writeText(link); } catch { /* clipboard blocked, the link is shown */ }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const filtered = channels.filter((c) => c.name.toLowerCase().includes(search.toLowerCase()));

  const openSettings = () => {
    if (!selected) return;
    setSName(selected.name); setSDesc(selected.description); setSVisibility(selected.visibility); setSPicture(selected.picture || null);
    setScreen('settings');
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

      {screen === 'list' && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}><Megaphone size={22} /> {t('nav.channels')}</h2>
            <span style={{ color: 'var(--text-muted, #666)', fontSize: '0.9rem' }}>{t('social.channels_hint')}</span>
            <button style={{ ...btnPrimary, marginLeft: 'auto' }} onClick={() => { setCreateStep(1); setScreen('create'); }}>
              <Plus size={16} style={{ verticalAlign: '-3px', marginRight: 4 }} />{t('social.create_channel')}
            </button>
          </div>
          <div style={{ position: 'relative' }}>
            <Search size={16} style={{ position: 'absolute', left: 10, top: 12, color: 'var(--text-muted, #666)' }} />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('social.search_channels')} style={{ ...inputStyle, paddingLeft: '2.2rem' }} />
          </div>
          {filtered.length === 0 ? (
            <div style={cardStyle}>
              <p style={{ margin: 0 }}>{t('social.no_channels_yet')}</p>
              <p style={{ color: 'var(--text-muted, #666)', fontSize: '0.9rem' }}>{t('social.no_channels_hint')}</p>
              <button style={btnPrimary} onClick={() => { setCreateStep(1); setScreen('create'); }}>{t('social.create_channel')}</button>
            </div>
          ) : filtered.map((ch) => (
            <div key={ch.id} style={{ ...cardStyle, display: 'flex', alignItems: 'center', gap: '0.75rem', cursor: 'pointer' }} onClick={() => openChannel(ch)}>
              {ch.picture ? (
                <img src={ch.picture} alt="" style={{ width: 48, height: 48, borderRadius: '50%', objectFit: 'cover' }} />
              ) : (
                <span style={{ width: 48, height: 48, borderRadius: '50%', background: ch.color, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '1.1rem' }}>{initials(ch.name)}</span>
              )}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{ch.name} {ch.savedOnDevice && <span style={{ fontSize: '0.75rem', color: '#D97706' }}>({t('social.on_device_only')})</span>}</div>
                <div style={{ fontSize: '0.85rem', color: 'var(--text-muted, #666)' }}>{ch.description || t('social.no_description')}</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted, #666)', display: 'flex', gap: 8, marginTop: 2 }}>
                  <span><Users size={12} style={{ verticalAlign: '-1px' }} /> {ch.followers} {t('social.followers')}</span>
                  <span>{ch.visibility === 'private' ? t('social.private_link_only') : t('social.public')}</span>
                </div>
              </div>
              <button
                style={ch.following ? btnGhost : btnPrimary}
                onClick={(e) => { e.stopPropagation(); toggleFollow(ch); }}
              >
                {ch.following ? t('social.following') : t('social.follow')}
              </button>
            </div>
          ))}
        </>
      )}

      {screen === 'create' && (
        <div style={cardStyle}>
          <button style={{ ...btnGhost, marginBottom: '1rem' }} onClick={() => setScreen('list')}><ArrowLeft size={14} style={{ verticalAlign: '-2px' }} /> {t('social.back')}</button>
          <h2 style={{ marginTop: 0 }}>{t('social.create_channel')}, {t('social.step_of', { step: createStep, total: 3 })}</h2>
          <p style={{ color: 'var(--text-muted, #666)' }}>{t('social.channel_create_hint')}</p>
          {createStep === 1 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <label>{t('social.channel_name')}<input value={cName} onChange={(e) => setCName(e.target.value)} placeholder={t('social.channel_name_placeholder')} style={inputStyle} /></label>
              <label>{t('social.description')}<textarea value={cDesc} onChange={(e) => setCDesc(e.target.value)} placeholder={t('social.channel_desc_placeholder')} style={{ ...inputStyle, minHeight: 70 }} /></label>
              <div>
                <div style={{ fontSize: '0.9rem', marginBottom: 6 }}>{t('social.picture_optional')}</div>
                <input type="file" accept="image/*" ref={pictureRef} style={{ display: 'none' }} onChange={async (e) => { const f = e.target.files?.[0]; if (f) setCPicture(await readFileAsDataUrl(f)); }} />
                <button style={btnGhost} onClick={() => pictureRef.current?.click()}>{cPicture ? t('social.change_picture') : t('social.upload_picture')}</button>
                {cPicture && <img src={cPicture} alt="" style={{ width: 56, height: 56, borderRadius: '50%', objectFit: 'cover', marginLeft: 10, verticalAlign: 'middle' }} />}
              </div>
              <div>
                <div style={{ fontSize: '0.9rem', marginBottom: 6 }}>{t('social.icon_colour')}</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  {SOCIAL_COLORS.map((col) => (
                    <button key={col} aria-label={col} onClick={() => setCColor(col)} style={{ width: 32, height: 32, borderRadius: '50%', background: col, border: cColor === col ? '3px solid #111' : '2px solid transparent', cursor: 'pointer' }} />
                  ))}
                </div>
              </div>
              <label>{t('social.visibility')}
                <select value={cVisibility} onChange={(e) => setCVisibility(e.target.value as 'public' | 'private')} style={inputStyle}>
                  <option value="public">{t('social.public')}</option>
                  <option value="private">{t('social.private_link_only')}</option>
                </select>
              </label>
              <button style={btnPrimary} onClick={() => setCreateStep(2)} disabled={!cName.trim()}>{t('social.continue')}</button>
            </div>
          )}
          {createStep === 2 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <p style={{ margin: 0 }}>{t('social.first_followers_hint')}</p>
              <div style={{ display: 'flex', gap: 8 }}>
                <input value={cInvite} onChange={(e) => setCInvite(e.target.value)} placeholder={t('social.invite_email_placeholder')} style={inputStyle} onKeyDown={(e) => { if (e.key === 'Enter' && cInvite.trim()) { setCInvites((p) => [...p, cInvite.trim()]); setCInvite(''); } }} />
                <button style={btnGhost} onClick={() => { if (cInvite.trim()) { setCInvites((p) => [...p, cInvite.trim()]); setCInvite(''); } }}>{t('social.add')}</button>
              </div>
              {cInvites.length > 0 && <ul style={{ margin: 0 }}>{cInvites.map((e) => <li key={e}>{e} <button style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#EF4444' }} onClick={() => setCInvites((p) => p.filter((x) => x !== e))}><X size={14} /></button></li>)}</ul>}
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted, #666)' }}>{t('social.first_followers_note')}</p>
              <div style={{ display: 'flex', gap: 8 }}>
                <button style={btnGhost} onClick={() => setCreateStep(1)}>{t('social.back')}</button>
                <button style={btnPrimary} onClick={() => setCreateStep(3)}>{t('social.continue')}</button>
              </div>
            </div>
          )}
          {createStep === 3 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <p><strong>{cName}</strong>: {cDesc || t('social.no_description')}</p>
              <p>{t('social.visibility')}: {cVisibility === 'private' ? t('social.private_link_only') : t('social.public')}</p>
              <p>{t('social.first_followers')}: {cInvites.length === 0 ? t('social.none_yet') : cInvites.join(', ')}</p>
              <div style={{ display: 'flex', gap: 8 }}>
                <button style={btnGhost} onClick={() => setCreateStep(2)}>{t('social.back')}</button>
                <button style={btnPrimary} onClick={createChannel} disabled={busy}>{busy ? t('social.creating') : t('social.create_and_open')}</button>
              </div>
            </div>
          )}
        </div>
      )}

      {screen === 'detail' && selected && (
        <>
          <div style={{ ...cardStyle, borderTop: `6px solid ${selected.color}` }}>
            <button style={{ ...btnGhost, marginBottom: '0.75rem' }} onClick={() => setScreen('list')}><ArrowLeft size={14} style={{ verticalAlign: '-2px' }} /> {t('social.back_to_channels')}</button>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
              {selected.picture ? (
                <img src={selected.picture} alt="" style={{ width: 56, height: 56, borderRadius: '50%', objectFit: 'cover' }} />
              ) : (
                <span style={{ width: 56, height: 56, borderRadius: '50%', background: selected.color, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '1.3rem' }}>{initials(selected.name)}</span>
              )}
              <div style={{ flex: 1 }}>
                <h2 style={{ margin: 0 }}>{selected.name}</h2>
                <div style={{ fontSize: '0.9rem', color: 'var(--text-muted, #666)' }}>{selected.followers} {t('social.followers')} · {selectedPosts.length} {t('social.posts')} · {selected.visibility === 'private' ? t('social.private_link_only') : t('social.public')}</div>
              </div>
              <button style={selected.following ? btnGhost : btnPrimary} onClick={() => toggleFollow(selected)}>
                {selected.following ? t('social.following') : t('social.follow')}
              </button>
              <button style={btnGhost} onClick={() => setScreen('about')}><Info size={16} style={{ verticalAlign: '-3px' }} /> {t('social.about')}</button>
              {isOwner && <button style={btnGhost} onClick={openSettings}><Settings size={16} style={{ verticalAlign: '-3px' }} /> {t('social.settings')}</button>}
            </div>
            <p style={{ margin: '0.75rem 0 0' }}>{selected.description || t('social.no_description')}</p>
          </div>

          {isOwner ? (
            <div style={cardStyle}>
              <div style={{ display: 'flex', gap: 8 }}>
                <input value={postText} onChange={(e) => setPostText(e.target.value)} placeholder={t('social.post_placeholder')} style={inputStyle} onKeyDown={(e) => { if (e.key === 'Enter') publishPost(); }} />
                <input type="file" accept="image/*" ref={fileRef} style={{ display: 'none' }} onChange={async (e) => { const f = e.target.files?.[0]; if (f) setPostImage(await readFileAsDataUrl(f)); }} />
                <button style={btnGhost} title={t('social.attach_photo')} onClick={() => fileRef.current?.click()}><Image size={18} /></button>
                <button style={btnGhost} title={t('social.add_poll')} onClick={() => setPollOpen((v) => !v)}><BarChart3 size={18} /></button>
                <button style={btnPrimary} onClick={publishPost} disabled={busy || (!postText.trim() && !postImage && !pollOpen)}><Send size={16} /></button>
              </div>
              {postImage && <div style={{ marginTop: 8 }}><img src={postImage} alt="" style={{ maxWidth: 220, borderRadius: 8 }} /> <button style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#EF4444' }} onClick={() => setPostImage(null)}>{t('social.remove')}</button></div>}
              {pollOpen && (
                <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <input value={pollQuestion} onChange={(e) => setPollQuestion(e.target.value)} placeholder={t('social.poll_question')} style={inputStyle} />
                  {pollOptions.map((o, i) => (
                    <input key={i} value={o} onChange={(e) => setPollOptions((p) => p.map((x, j) => j === i ? e.target.value : x))} placeholder={`${t('social.option')} ${i + 1}`} style={inputStyle} />
                  ))}
                  <button style={{ ...btnGhost, alignSelf: 'flex-start' }} onClick={() => setPollOptions((p) => [...p, ''])}>{t('social.add_option')}</button>
                </div>
              )}
            </div>
          ) : (
            <div style={cardStyle}><p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-muted, #666)' }}>{t('social.followers_read_only')}</p></div>
          )}

          {selectedPosts.length === 0 ? (
            <div style={cardStyle}><p style={{ margin: 0 }}>{t('social.no_posts_yet')}</p></div>
          ) : selectedPosts.map((p) => (
            <div key={p.id} style={cardStyle}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <strong>{p.authorName}</strong>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted, #666)' }}>{timeAgo(p.createdAt)}</span>
                <span style={{ marginLeft: 'auto', fontSize: '0.8rem', color: 'var(--text-muted, #666)' }}><Eye size={12} style={{ verticalAlign: '-1px' }} /> {p.views} {t('social.views')}</span>
              </div>
              {p.text && <p style={{ margin: '0.5rem 0' }}>{p.text}</p>}
              {p.imageData && <img src={p.imageData} alt="" style={{ maxWidth: '100%', borderRadius: 8 }} />}
              {p.kind === 'poll' && p.pollOptions && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
                  <strong style={{ fontSize: '0.9rem' }}>{p.pollQuestion}</strong>
                  {p.pollOptions.map((o, i) => (
                    <button key={i} style={{ ...btnGhost, textAlign: 'left', display: 'flex', justifyContent: 'space-between' }} onClick={() => vote(p, i)}>
                      <span>{o.label}</span><span>{o.votes}</span>
                    </button>
                  ))}
                </div>
              )}
              <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                {SOCIAL_REACTIONS.map((e) => (
                  <button key={e} onClick={() => react(p, e)} style={{ background: p.myReaction === e ? 'rgba(37, 99, 235, 0.15)' : 'transparent', border: '1px solid var(--border-color, #ddd)', borderRadius: 999, padding: '0.25rem 0.6rem', cursor: 'pointer', fontSize: '0.9rem' }}>
                    {e} {(p.reactions[e] || 0) > 0 ? p.reactions[e] : ''}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </>
      )}

      {screen === 'about' && selected && (
        <div style={cardStyle}>
          <button style={{ ...btnGhost, marginBottom: '1rem' }} onClick={() => setScreen('detail')}><ArrowLeft size={14} style={{ verticalAlign: '-2px' }} /> {t('social.back')}</button>
          <h2 style={{ marginTop: 0 }}>{t('social.about_channel')}</h2>
          <p><strong>{selected.name}</strong></p>
          <p>{selected.description || t('social.no_description')}</p>
          <p>{selected.followers} {t('social.followers')} · {t('social.created')} {timeAgo(selected.createdAt)} · {t('social.admin')}: {selected.ownerName}</p>
          <p>{t('social.channel_link')}: giinmeet.app/ch/{selected.id}</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button style={btnGhost} onClick={() => copyLink(selected.id)}>{copied ? <><Check size={14} /> {t('social.copied')}</> : <><Copy size={14} /> {t('social.copy_link')}</>}</button>
            <button style={btnGhost} onClick={() => { const next = channels.map((c) => c.id === selected.id ? { ...c, muted: !c.muted } : c); persistChannels(next); }}>
              {selected.muted ? t('social.unmute_channel') : t('social.mute_channel')}
            </button>
            {selected.following && <button style={{ ...btnGhost, color: '#EF4444', borderColor: '#EF4444' }} onClick={() => { toggleFollow(selected); setScreen('detail'); }}>{t('social.unfollow_channel')}</button>}
          </div>
        </div>
      )}

      {screen === 'settings' && selected && isOwner && (
        <div style={cardStyle}>
          <button style={{ ...btnGhost, marginBottom: '1rem' }} onClick={() => setScreen('detail')}><ArrowLeft size={14} style={{ verticalAlign: '-2px' }} /> {t('social.back')}</button>
          <h2 style={{ marginTop: 0 }}>{t('social.channel_settings')}</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <div>
              <div style={{ fontSize: '0.9rem', marginBottom: 6 }}>{t('social.picture_optional')}</div>
              <input type="file" accept="image/*" ref={settingsPictureRef} style={{ display: 'none' }} onChange={async (e) => { const f = e.target.files?.[0]; if (f) setSPicture(await readFileAsDataUrl(f)); }} />
              <button style={btnGhost} onClick={() => settingsPictureRef.current?.click()}>{t('social.upload_picture')}</button>
              {sPicture && <img src={sPicture} alt="" style={{ width: 56, height: 56, borderRadius: '50%', objectFit: 'cover', marginLeft: 10, verticalAlign: 'middle' }} />}
            </div>
            <label>{t('social.channel_name')}<input value={sName} onChange={(e) => setSName(e.target.value)} style={inputStyle} /></label>
            <label>{t('social.description')}<textarea value={sDesc} onChange={(e) => setSDesc(e.target.value)} style={{ ...inputStyle, minHeight: 70 }} /></label>
            <label>{t('social.visibility')}
              <select value={sVisibility} onChange={(e) => setSVisibility(e.target.value as 'public' | 'private')} style={inputStyle}>
                <option value="public">{t('social.public')}</option>
                <option value="private">{t('social.private_link_only')}</option>
              </select>
            </label>
            <button style={btnPrimary} onClick={saveSettings}>{t('social.save_channel')}</button>
          </div>
        </div>
      )}
    </div>
  );
};
