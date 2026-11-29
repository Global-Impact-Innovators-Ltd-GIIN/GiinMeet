// Wave C, New 11 - Communities: a school or organisation with all
// its groups inside. Prototype: scr-communities, scr-community-home,
// scr-community-create, scr-community-create-groups,
// scr-community-create-invite, scr-community-create-review,
// scr-community-members, scr-community-settings, scr-community-invite.
// A community is a shell that holds teams and groups. Teams stay as
// they are; tapping a group opens that group chat in the Chat Center
// (via onOpenGroupChat in App). Until giinmeet_parity_social.sql runs,
// everything is saved on this device only and the banner says so.
import React, { useEffect, useRef, useState } from 'react';
import { Users, Plus, ArrowLeft, Search, Copy, Check, Settings, UserPlus, Megaphone, MessageSquare, X, LogOut } from 'lucide-react';
import { t } from '../i18n';
import { giinApi } from '../supabaseClient';
import {
  SOCIAL_NOT_SET_UP_MESSAGE, SOCIAL_COLORS, initials,
  loadLocal, saveLocal, uid, readFileAsDataUrl,
  probeSocialSupport, socialGet, socialPost,
  type SocialCommunity,
} from '../utils/social';

const LS_COMMUNITIES = 'giin_social_communities';

interface CommunitiesProps {
  user: { id: string; email: string; name: string } | null;
  teams: { id: string; name: string }[];
  onOpenGroupChat: (groupName: string, teamId?: string | null) => void;
  onOpenTeams: () => void;
}

const btnPrimary: React.CSSProperties = { background: 'var(--color-primary, #2563EB)', color: '#fff', border: 'none', borderRadius: 8, padding: '0.6rem 1rem', cursor: 'pointer', fontSize: '0.9rem', fontWeight: 600 };
const btnGhost: React.CSSProperties = { background: 'transparent', color: 'var(--text-primary, #111)', border: '1px solid var(--border-color, #ddd)', borderRadius: 8, padding: '0.6rem 1rem', cursor: 'pointer', fontSize: '0.9rem' };
const cardStyle: React.CSSProperties = { background: 'var(--bg-card, #fff)', border: '1px solid var(--border-color, #e5e7eb)', borderRadius: 12, padding: '1rem' };
const inputStyle: React.CSSProperties = { width: '100%', padding: '0.6rem 0.75rem', borderRadius: 8, border: '1px solid var(--border-color, #ddd)', fontSize: '0.95rem', background: 'var(--bg-card, #fff)', color: 'var(--text-primary, #111)' };

export const Communities: React.FC<CommunitiesProps> = ({ user, teams, onOpenGroupChat, onOpenTeams }) => {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [communities, setCommunities] = useState<SocialCommunity[]>(() => loadLocal<SocialCommunity[]>(LS_COMMUNITIES, []));
  const [screen, setScreen] = useState<'list' | 'detail' | 'create' | 'members' | 'invite' | 'settings'>('list');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [memberSearch, setMemberSearch] = useState('');
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  // Create flow: 1 basics, 2 groups inside, 3 invite people, 4 review.
  const [step, setStep] = useState(1);
  const [cName, setCName] = useState('');
  const [cAbout, setCAbout] = useState('');
  const [cType, setCType] = useState<'School' | 'Company' | 'Church' | 'Other'>('School');
  const [cColor, setCColor] = useState(SOCIAL_COLORS[1]);
  const [cPicture, setCPicture] = useState<string | null>(null);
  const [pickedTeams, setPickedTeams] = useState<string[]>([]);
  const [newGroup, setNewGroup] = useState('');
  const [newGroups, setNewGroups] = useState<string[]>([]);
  const [cInvite, setCInvite] = useState('');
  const [cInvites, setCInvites] = useState<string[]>([]);

  // Announcement composer (admins only).
  const [announceText, setAnnounceText] = useState('');

  // Settings form.
  const [sName, setSName] = useState('');
  const [sAbout, setSAbout] = useState('');
  const [sAllowLink, setSAllowLink] = useState(true);
  const [sMembersCreate, setSMembersCreate] = useState(true);
  const [sAdminAnnounce, setSAdminAnnounce] = useState(true);
  const [sPicture, setSPicture] = useState<string | null>(null);

  const pictureRef = useRef<HTMLInputElement | null>(null);
  const settingsPictureRef = useRef<HTMLInputElement | null>(null);

  const selected = communities.find((c) => c.id === selectedId) || null;
  const isAdmin = !!selected && !!user && selected.ownerId === user.id;
  const isMember = !!selected && !!user && selected.members.some((m) => m.id === user.id);
  const myName = user?.name || 'You';

  // Teams live in the Teams view; load them here too so the create
  // flow can offer the real teams as groups inside a community.
  const [loadedTeams, setLoadedTeams] = useState<{ id: string; name: string }[]>(teams);
  const allTeams = loadedTeams.length > 0 ? loadedTeams : teams;
  useEffect(() => {
    let alive = true;
    giinApi.getMyTeams().then((list: any[]) => {
      if (!alive || !Array.isArray(list)) return;
      const mine = list.map((tm: any) => ({ id: String(tm.id), name: String(tm.name) }));
      setLoadedTeams((prev) => {
        const merged = [...prev];
        mine.forEach((m) => { if (!merged.some((x) => x.id === m.id)) merged.push(m); });
        return merged;
      });
    }).catch(() => { /* teams stay as passed in */ });
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      const ok = await probeSocialSupport();
      if (!alive) return;
      setSupported(ok);
      if (ok) {
        const res = await socialGet('/api/communities');
        if (alive && res.ok && res.data && Array.isArray(res.data.communities)) setCommunities(res.data.communities);
      }
    })();
    return () => { alive = false; };
  }, []);

  useEffect(() => { saveLocal(LS_COMMUNITIES, communities); }, [communities]);

  const updateSelected = (patch: Partial<SocialCommunity>) => {
    if (!selected) return;
    setCommunities((prev) => prev.map((c) => c.id === selected.id ? { ...c, ...patch } : c));
  };

  const createCommunity = async () => {
    const name = cName.trim();
    if (!name) { setNotice({ kind: 'error', text: t('social.community_name_needed') }); return; }
    if (!user) { setNotice({ kind: 'error', text: t('social.sign_in_first') }); return; }
    setBusy(true);
    const groups = [
      ...pickedTeams.map((id) => ({ name: allTeams.find((tm) => tm.id === id)?.name || id, teamId: id })),
      ...newGroups.map((g) => ({ name: g, teamId: null })),
    ];
    const local: SocialCommunity = {
      id: uid('com'), name, about: cAbout.trim(), type: cType, color: cColor, picture: cPicture,
      ownerId: user.id, ownerName: myName, memberCount: 1, groups,
      members: [{ id: user.id, name: myName, email: user.email, role: 'admin' }],
      invites: cInvites, allowLinkJoin: true, membersCanCreateGroups: true,
      announcementsAdminOnly: true, announcement: '', createdAt: new Date().toISOString(),
      savedOnDevice: !supported,
    };
    if (supported) {
      const res = await socialPost('/api/communities', { action: 'create', name, about: cAbout.trim(), type: cType, color: cColor, picture: cPicture, groups, invites: cInvites });
      setBusy(false);
      if (!res.ok || !res.data?.community) { setNotice({ kind: 'error', text: t('social.create_failed') }); return; }
      setCommunities((prev) => [res.data.community, ...prev]);
      setSelectedId(res.data.community.id);
    } else {
      setBusy(false);
      setCommunities((prev) => [local, ...prev]);
      setSelectedId(local.id);
      setNotice({ kind: 'ok', text: t('social.saved_on_device') });
    }
    setScreen('detail');
    setStep(1); setCName(''); setCAbout(''); setCInvite(''); setCInvites([]); setCPicture(null); setPickedTeams([]); setNewGroups([]);
  };

  const postAnnouncement = async () => {
    if (!selected || !announceText.trim()) return;
    if (selected.announcementsAdminOnly && !isAdmin) return;
    updateSelected({ announcement: announceText.trim() });
    if (supported) {
      await socialPost('/api/communities', { action: 'announce', communityId: selected.id, text: announceText.trim() });
    } else {
      setNotice({ kind: 'ok', text: t('social.saved_on_device') });
    }
    setAnnounceText('');
  };

  const leaveCommunity = async () => {
    if (!selected || !user) return;
    if (supported) await socialPost('/api/communities', { action: 'leave', communityId: selected.id });
    setCommunities((prev) => prev.map((c) => c.id === selected.id ? { ...c, members: c.members.filter((m) => m.id !== user.id), memberCount: Math.max(0, c.memberCount - 1) } : c));
    setScreen('list');
    setSelectedId(null);
  };

  const saveSettings = async () => {
    if (!selected) return;
    const name = sName.trim();
    if (!name) { setNotice({ kind: 'error', text: t('social.community_name_needed') }); return; }
    updateSelected({ name, about: sAbout.trim(), allowLinkJoin: sAllowLink, membersCanCreateGroups: sMembersCreate, announcementsAdminOnly: sAdminAnnounce, picture: sPicture });
    if (supported) {
      const res = await socialPost('/api/communities', { action: 'update', communityId: selected.id, name, about: sAbout.trim(), allowLinkJoin: sAllowLink, membersCanCreateGroups: sMembersCreate, announcementsAdminOnly: sAdminAnnounce, picture: sPicture });
      if (!res.ok) setNotice({ kind: 'error', text: t('social.save_failed') });
    } else {
      setNotice({ kind: 'ok', text: t('social.saved_on_device') });
    }
    setScreen('detail');
  };

  const copyLink = async (id: string) => {
    const link = `giinmeet.app/c/${id}`;
    try { await navigator.clipboard.writeText(link); } catch { /* clipboard blocked, the link is shown */ }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const openSettings = () => {
    if (!selected) return;
    setSName(selected.name); setSAbout(selected.about); setSAllowLink(selected.allowLinkJoin);
    setSMembersCreate(selected.membersCanCreateGroups); setSAdminAnnounce(selected.announcementsAdminOnly); setSPicture(selected.picture || null);
    setScreen('settings');
  };

  const filtered = communities.filter((c) => c.name.toLowerCase().includes(search.toLowerCase()));
  const filteredMembers = (selected?.members || []).filter((m) => (m.name + ' ' + m.email).toLowerCase().includes(memberSearch.toLowerCase()));
  const selectedMember = selected?.members.find((m) => m.id === selectedMemberId) || null;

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
            <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}><Users size={22} /> {t('nav.communities')}</h2>
            <span style={{ color: 'var(--text-muted, #666)', fontSize: '0.9rem' }}>{t('social.communities_hint')}</span>
            <button style={{ ...btnPrimary, marginLeft: 'auto' }} onClick={() => { setStep(1); setScreen('create'); }}>
              <Plus size={16} style={{ verticalAlign: '-3px', marginRight: 4 }} />{t('social.create_community')}
            </button>
          </div>
          <div style={{ position: 'relative' }}>
            <Search size={16} style={{ position: 'absolute', left: 10, top: 12, color: 'var(--text-muted, #666)' }} />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('social.search_communities')} style={{ ...inputStyle, paddingLeft: '2.2rem' }} />
          </div>
          {filtered.length === 0 ? (
            <div style={cardStyle}>
              <p style={{ margin: 0 }}>{t('social.no_communities_yet')}</p>
              <p style={{ color: 'var(--text-muted, #666)', fontSize: '0.9rem' }}>{t('social.no_communities_hint')}</p>
              <button style={btnPrimary} onClick={() => { setStep(1); setScreen('create'); }}>{t('social.create_community')}</button>
            </div>
          ) : filtered.map((c) => (
            <div key={c.id} style={{ ...cardStyle, display: 'flex', alignItems: 'center', gap: '0.75rem', cursor: 'pointer' }} onClick={() => { setSelectedId(c.id); setScreen('detail'); }}>
              {c.picture ? (
                <img src={c.picture} alt="" style={{ width: 48, height: 48, borderRadius: '50%', objectFit: 'cover' }} />
              ) : (
                <span style={{ width: 48, height: 48, borderRadius: '50%', background: c.color, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '1.1rem' }}>{initials(c.name)}</span>
              )}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{c.name} {c.savedOnDevice && <span style={{ fontSize: '0.75rem', color: '#D97706' }}>({t('social.on_device_only')})</span>}</div>
                <div style={{ fontSize: '0.85rem', color: 'var(--text-muted, #666)' }}>{c.about || c.type}</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted, #666)' }}>{c.groups.length} {t('social.groups_inside')} · {c.memberCount} {t('social.members')}</div>
              </div>
              <span style={{ fontSize: '0.9rem', color: 'var(--color-primary, #2563EB)' }}>{t('social.open')}</span>
            </div>
          ))}
        </>
      )}

      {screen === 'create' && (
        <div style={cardStyle}>
          <button style={{ ...btnGhost, marginBottom: '1rem' }} onClick={() => setScreen('list')}><ArrowLeft size={14} style={{ verticalAlign: '-2px' }} /> {t('social.back')}</button>
          <h2 style={{ marginTop: 0 }}>{t('social.create_community')}, {t('social.step_of', { step, total: 4 })}</h2>
          {step === 1 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <p style={{ margin: 0, color: 'var(--text-muted, #666)' }}>{t('social.community_create_hint')}</p>
              <label>{t('social.community_name')}<input value={cName} onChange={(e) => setCName(e.target.value)} placeholder={t('social.community_name_placeholder')} style={inputStyle} /></label>
              <label>{t('social.about')}<textarea value={cAbout} onChange={(e) => setCAbout(e.target.value)} placeholder={t('social.community_about_placeholder')} style={{ ...inputStyle, minHeight: 70 }} /></label>
              <div>
                <div style={{ fontSize: '0.9rem', marginBottom: 6 }}>{t('social.picture_optional')}</div>
                <input type="file" accept="image/*" ref={pictureRef} style={{ display: 'none' }} onChange={async (e) => { const f = e.target.files?.[0]; if (f) setCPicture(await readFileAsDataUrl(f)); }} />
                <button style={btnGhost} onClick={() => pictureRef.current?.click()}>{cPicture ? t('social.change_picture') : t('social.upload_picture')}</button>
                {cPicture && <img src={cPicture} alt="" style={{ width: 56, height: 56, borderRadius: '50%', objectFit: 'cover', marginLeft: 10, verticalAlign: 'middle' }} />}
              </div>
              <label>{t('social.community_type')}
                <select value={cType} onChange={(e) => setCType(e.target.value as 'School' | 'Company' | 'Church' | 'Other')} style={inputStyle}>
                  <option value="School">{t('social.type_school')}</option>
                  <option value="Company">{t('social.type_company')}</option>
                  <option value="Church">{t('social.type_church')}</option>
                  <option value="Other">{t('social.type_other')}</option>
                </select>
              </label>
              <div>
                <div style={{ fontSize: '0.9rem', marginBottom: 6 }}>{t('social.icon_colour')}</div>
                <div style={{ display: 'flex', gap: 8 }}>
                  {SOCIAL_COLORS.map((col) => (
                    <button key={col} aria-label={col} onClick={() => setCColor(col)} style={{ width: 32, height: 32, borderRadius: '50%', background: col, border: cColor === col ? '3px solid #111' : '2px solid transparent', cursor: 'pointer' }} />
                  ))}
                </div>
              </div>
              <button style={btnPrimary} onClick={() => setStep(2)} disabled={!cName.trim()}>{t('social.continue')}</button>
            </div>
          )}
          {step === 2 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <p style={{ margin: 0 }}>{t('social.groups_inside_hint')}</p>
              {allTeams.length === 0 ? (
                <p style={{ fontSize: '0.9rem', color: 'var(--text-muted, #666)' }}>{t('social.no_teams_yet_hint')}</p>
              ) : allTeams.map((tm) => (
                <label key={tm.id} style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}>
                  <input type="checkbox" checked={pickedTeams.includes(tm.id)} onChange={() => setPickedTeams((p) => p.includes(tm.id) ? p.filter((x) => x !== tm.id) : [...p, tm.id])} />
                  {tm.name}
                </label>
              ))}
              <div style={{ display: 'flex', gap: 8 }}>
                <input value={newGroup} onChange={(e) => setNewGroup(e.target.value)} placeholder={t('social.new_group_placeholder')} style={inputStyle} onKeyDown={(e) => { if (e.key === 'Enter' && newGroup.trim()) { setNewGroups((p) => [...p, newGroup.trim()]); setNewGroup(''); } }} />
                <button style={btnGhost} onClick={() => { if (newGroup.trim()) { setNewGroups((p) => [...p, newGroup.trim()]); setNewGroup(''); } }}>{t('social.add')}</button>
              </div>
              {newGroups.map((g) => <div key={g}>{g} <button style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#EF4444' }} onClick={() => setNewGroups((p) => p.filter((x) => x !== g))}><X size={14} /></button></div>)}
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted, #666)' }}>{t('social.groups_inside_note')}</p>
              <div style={{ display: 'flex', gap: 8 }}>
                <button style={btnGhost} onClick={() => setStep(1)}>{t('social.back')}</button>
                <button style={btnPrimary} onClick={() => setStep(3)}>{t('social.continue')}</button>
              </div>
            </div>
          )}
          {step === 3 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <p style={{ margin: 0 }}>{t('social.invite_hint')}</p>
              <div style={{ display: 'flex', gap: 8 }}>
                <input value={cInvite} onChange={(e) => setCInvite(e.target.value)} placeholder={t('social.invite_email_placeholder')} style={inputStyle} onKeyDown={(e) => { if (e.key === 'Enter' && cInvite.trim()) { setCInvites((p) => [...p, cInvite.trim()]); setCInvite(''); } }} />
                <button style={btnGhost} onClick={() => { if (cInvite.trim()) { setCInvites((p) => [...p, cInvite.trim()]); setCInvite(''); } }}>{t('social.add')}</button>
              </div>
              {cInvites.map((e) => <div key={e}>{e} <button style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#EF4444' }} onClick={() => setCInvites((p) => p.filter((x) => x !== e))}><X size={14} /></button></div>)}
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted, #666)' }}>{t('social.invite_note')}</p>
              <div style={{ display: 'flex', gap: 8 }}>
                <button style={btnGhost} onClick={() => setStep(2)}>{t('social.back')}</button>
                <button style={btnPrimary} onClick={() => setStep(4)}>{t('social.continue')}</button>
              </div>
            </div>
          )}
          {step === 4 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <p><strong>{cName}</strong> ({cType}): {cAbout || t('social.no_description')}</p>
              <p>{t('social.groups_inside')}: {pickedTeams.length + newGroups.length === 0 ? t('social.none_yet') : [...pickedTeams.map((id) => allTeams.find((tm) => tm.id === id)?.name || id), ...newGroups].join(', ')}</p>
              <p>{t('social.invites')}: {cInvites.length === 0 ? t('social.none_yet') : cInvites.join(', ')}</p>
              <div style={{ display: 'flex', gap: 8 }}>
                <button style={btnGhost} onClick={() => setStep(3)}>{t('social.back')}</button>
                <button style={btnPrimary} onClick={createCommunity} disabled={busy}>{busy ? t('social.creating') : t('social.create_and_open')}</button>
              </div>
            </div>
          )}
        </div>
      )}

      {screen === 'detail' && selected && (
        <>
          <div style={{ ...cardStyle, borderTop: `6px solid ${selected.color}` }}>
            <button style={{ ...btnGhost, marginBottom: '0.75rem' }} onClick={() => setScreen('list')}><ArrowLeft size={14} style={{ verticalAlign: '-2px' }} /> {t('social.back_to_communities')}</button>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
              {selected.picture ? (
                <img src={selected.picture} alt="" style={{ width: 56, height: 56, borderRadius: '50%', objectFit: 'cover' }} />
              ) : (
                <span style={{ width: 56, height: 56, borderRadius: '50%', background: selected.color, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '1.3rem' }}>{initials(selected.name)}</span>
              )}
              <div style={{ flex: 1 }}>
                <h2 style={{ margin: 0 }}>{selected.name}</h2>
                <div style={{ fontSize: '0.9rem', color: 'var(--text-muted, #666)' }}>{selected.memberCount} {t('social.members')} · {selected.groups.length} {t('social.groups')} · {selected.type}</div>
              </div>
              <button style={btnGhost} onClick={() => setScreen('invite')}><UserPlus size={16} style={{ verticalAlign: '-3px' }} /> {t('social.invite_people')}</button>
              <button style={btnGhost} onClick={openSettings}><Settings size={16} style={{ verticalAlign: '-3px' }} /> {t('social.settings')}</button>
            </div>
            <p style={{ margin: '0.75rem 0 0' }}>{selected.about || t('social.no_description')}</p>
          </div>

          <div style={cardStyle}>
            <h3 style={{ margin: '0 0 0.5rem', display: 'flex', gap: 6, alignItems: 'center' }}><Megaphone size={18} /> {t('social.announcement_channel')}</h3>
            <p style={{ margin: '0 0 0.5rem', fontSize: '0.9rem', color: 'var(--text-muted, #666)' }}>{t('social.announcement_hint')}</p>
            {selected.announcement ? <p style={{ margin: '0 0 0.75rem' }}>{selected.announcement}</p> : <p style={{ margin: '0 0 0.75rem', color: 'var(--text-muted, #666)' }}>{t('social.no_announcement_yet')}</p>}
            {(!selected.announcementsAdminOnly || isAdmin) && (
              <div style={{ display: 'flex', gap: 8 }}>
                <input value={announceText} onChange={(e) => setAnnounceText(e.target.value)} placeholder={t('social.announcement_placeholder')} style={inputStyle} onKeyDown={(e) => { if (e.key === 'Enter') postAnnouncement(); }} />
                <button style={btnPrimary} onClick={postAnnouncement} disabled={!announceText.trim()}>{t('social.post')}</button>
              </div>
            )}
          </div>

          <div style={cardStyle}>
            <h3 style={{ margin: '0 0 0.5rem' }}>{t('social.groups_inside')}</h3>
            {selected.groups.length === 0 ? (
              <p style={{ margin: 0, color: 'var(--text-muted, #666)' }}>{t('social.no_groups_yet')}</p>
            ) : selected.groups.map((g, i) => (
              <button key={`${g.name}-${i}`} style={{ ...btnGhost, display: 'flex', width: '100%', justifyContent: 'space-between', marginBottom: 6 }} onClick={() => onOpenGroupChat(g.name, g.teamId || null)}>
                <span><MessageSquare size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} />{g.name}{g.teamId ? '' : ` (${t('social.not_a_team_yet')})`}</span>
                <span>›</span>
              </button>
            ))}
            <button style={{ ...btnGhost, marginTop: 4 }} onClick={onOpenTeams}>{t('social.open_teams')}</button>
          </div>

          <div style={cardStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <h3 style={{ margin: 0, flex: 1 }}>{t('social.members')} ({selected.memberCount})</h3>
              <button style={btnGhost} onClick={() => { setMemberSearch(''); setSelectedMemberId(null); setScreen('members'); }}>{t('social.see_all_members')}</button>
            </div>
            <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
              {selected.members.slice(0, 8).map((m) => (
                <span key={m.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, border: '1px solid var(--border-color, #ddd)', borderRadius: 999, padding: '0.25rem 0.6rem 0.25rem 0.25rem', fontSize: '0.85rem' }}>
                  <span style={{ width: 24, height: 24, borderRadius: '50%', background: selected.color, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.7rem', fontWeight: 700 }}>{initials(m.name)}</span>
                  {m.name}{m.role === 'admin' ? ` (${t('social.admin')})` : ''}
                </span>
              ))}
            </div>
            {!isMember && <p style={{ fontSize: '0.85rem', color: 'var(--text-muted, #666)' }}>{t('social.not_a_member_note')}</p>}
          </div>
        </>
      )}

      {screen === 'members' && selected && (
        <div style={cardStyle}>
          <button style={{ ...btnGhost, marginBottom: '1rem' }} onClick={() => setScreen('detail')}><ArrowLeft size={14} style={{ verticalAlign: '-2px' }} /> {t('social.back')}</button>
          <h2 style={{ marginTop: 0 }}>{t('social.all_members')} ({selected.members.length})</h2>
          <div style={{ position: 'relative', marginBottom: '0.75rem' }}>
            <Search size={16} style={{ position: 'absolute', left: 10, top: 12, color: 'var(--text-muted, #666)' }} />
            <input value={memberSearch} onChange={(e) => setMemberSearch(e.target.value)} placeholder={t('social.search_members')} style={{ ...inputStyle, paddingLeft: '2.2rem' }} />
          </div>
          {filteredMembers.map((m) => (
            <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0.5rem 0', borderBottom: '1px solid var(--border-color, #eee)', cursor: 'pointer' }} onClick={() => setSelectedMemberId(selectedMemberId === m.id ? null : m.id)}>
              <span style={{ width: 36, height: 36, borderRadius: '50%', background: selected.color, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700 }}>{initials(m.name)}</span>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600 }}>{m.name}</div>
                <div style={{ fontSize: '0.85rem', color: 'var(--text-muted, #666)' }}>{m.email} · {m.role === 'admin' ? t('social.admin') : t('social.member')}</div>
              </div>
            </div>
          ))}
          {selectedMember && (
            <div style={{ marginTop: '1rem', padding: '0.75rem', border: '1px solid var(--border-color, #ddd)', borderRadius: 8 }}>
              <strong>{t('social.member_profile')}</strong>
              <p style={{ margin: '0.5rem 0' }}>{selectedMember.name}</p>
              <p style={{ margin: '0.25rem 0', fontSize: '0.9rem' }}>{selectedMember.email}</p>
              <p style={{ margin: '0.25rem 0', fontSize: '0.9rem' }}>{t('social.role')}: {selectedMember.role === 'admin' ? t('social.admin') : t('social.member')} · {t('social.community')}: {selected.name}</p>
              {isAdmin && selectedMember.id !== user?.id && (
                <button style={{ ...btnGhost, color: '#EF4444', borderColor: '#EF4444' }} onClick={() => {
                  updateSelected({ members: selected.members.filter((m) => m.id !== selectedMember.id), memberCount: Math.max(0, selected.memberCount - 1) });
                  setSelectedMemberId(null);
                }}>{t('social.remove_member')}</button>
              )}
            </div>
          )}
        </div>
      )}

      {screen === 'invite' && selected && (
        <div style={cardStyle}>
          <button style={{ ...btnGhost, marginBottom: '1rem' }} onClick={() => setScreen('detail')}><ArrowLeft size={14} style={{ verticalAlign: '-2px' }} /> {t('social.back')}</button>
          <h2 style={{ marginTop: 0 }}>{t('social.invite_people')}</h2>
          <p>{t('social.invite_hint')}</p>
          <p>{t('social.community_link')}: giinmeet.app/c/{selected.id}</p>
          <div style={{ display: 'flex', gap: 8, marginBottom: '1rem' }}>
            <button style={btnGhost} onClick={() => copyLink(selected.id)}>{copied ? <><Check size={14} /> {t('social.copied')}</> : <><Copy size={14} /> {t('social.copy_link')}</>}</button>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <input value={cInvite} onChange={(e) => setCInvite(e.target.value)} placeholder={t('social.invite_email_placeholder')} style={inputStyle} onKeyDown={(e) => { if (e.key === 'Enter' && cInvite.trim()) { setCInvites((p) => [...p, cInvite.trim()]); setCInvite(''); } }} />
            <button style={btnGhost} onClick={() => { if (cInvite.trim()) { setCInvites((p) => [...p, cInvite.trim()]); setCInvite(''); } }}>{t('social.add')}</button>
          </div>
          {cInvites.map((e) => <div key={e} style={{ marginTop: 6 }}>{e} <button style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#EF4444' }} onClick={() => setCInvites((p) => p.filter((x) => x !== e))}><X size={14} /></button></div>)}
          <button style={{ ...btnPrimary, marginTop: '1rem' }} disabled={cInvites.length === 0} onClick={async () => {
            const next = [...selected.invites, ...cInvites];
            updateSelected({ invites: next });
            if (supported) await socialPost('/api/communities', { action: 'invite', communityId: selected.id, invites: cInvites });
            setCInvites([]);
            setNotice({ kind: 'ok', text: supported ? t('social.invites_sent') : t('social.saved_on_device') });
          }}>{t('social.send_invites')}</button>
          {selected.invites.length > 0 && <p style={{ fontSize: '0.85rem', color: 'var(--text-muted, #666)' }}>{t('social.invited')}: {selected.invites.join(', ')}</p>}
        </div>
      )}

      {screen === 'settings' && selected && (
        <div style={cardStyle}>
          <button style={{ ...btnGhost, marginBottom: '1rem' }} onClick={() => setScreen('detail')}><ArrowLeft size={14} style={{ verticalAlign: '-2px' }} /> {t('social.back')}</button>
          <h2 style={{ marginTop: 0 }}>{t('social.community_settings')}</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <div>
              <div style={{ fontSize: '0.9rem', marginBottom: 6 }}>{t('social.picture_optional')}</div>
              <input type="file" accept="image/*" ref={settingsPictureRef} style={{ display: 'none' }} onChange={async (e) => { const f = e.target.files?.[0]; if (f) setSPicture(await readFileAsDataUrl(f)); }} />
              <button style={btnGhost} onClick={() => settingsPictureRef.current?.click()}>{t('social.upload_picture')}</button>
              {sPicture && <img src={sPicture} alt="" style={{ width: 56, height: 56, borderRadius: '50%', objectFit: 'cover', marginLeft: 10, verticalAlign: 'middle' }} />}
            </div>
            <label>{t('social.community_name')}<input value={sName} onChange={(e) => setSName(e.target.value)} style={inputStyle} /></label>
            <label>{t('social.about')}<textarea value={sAbout} onChange={(e) => setSAbout(e.target.value)} style={{ ...inputStyle, minHeight: 70 }} /></label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="checkbox" checked={sAllowLink} onChange={(e) => setSAllowLink(e.target.checked)} /> {t('social.allow_link_join')}
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="checkbox" checked={sMembersCreate} onChange={(e) => setSMembersCreate(e.target.checked)} /> {t('social.members_can_create_groups')}
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="checkbox" checked={sAdminAnnounce} onChange={(e) => setSAdminAnnounce(e.target.checked)} /> {t('social.announcements_admin_only')}
            </label>
            <button style={btnPrimary} onClick={saveSettings}>{t('social.save_changes')}</button>
            {isMember && !isAdmin && (
              <button style={{ ...btnGhost, color: '#EF4444', borderColor: '#EF4444' }} onClick={leaveCommunity}><LogOut size={14} style={{ verticalAlign: '-2px' }} /> {t('social.leave_community')}</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
