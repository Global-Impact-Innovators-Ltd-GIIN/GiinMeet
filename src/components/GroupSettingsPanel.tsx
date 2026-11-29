// Parity Wave I: full group settings screen. Rename the group, change
// the group photo, edit the description, add members from contacts,
// remove members with a confirm step, and make or remove group admins.
// Changes go to the server when the setup has run; until Suku runs
// giinmeet_parity_group_settings.sql a rename, photo or description is
// kept as an on-device override and the panel says so, adding a member
// still works through the existing group_members insert, and removing
// a member or changing a role honestly waits for the setup instead of
// pretending it worked.
import React, { useEffect, useRef, useState } from 'react';
import { Crown, ImagePlus, Search, Shield, UserPlus, Users, X } from 'lucide-react';
import { t } from '../i18n';
import { giinApi, supabase } from '../supabaseClient';
import {
  getGroupDisplayOverride, groupRoleOf, isGroupAdminOrCreator, setGroupDisplayOverride,
  type GroupRole,
} from '../utils/chatSettings';

export interface GroupMemberItem {
  id: string;
  name: string;
  email?: string;
  avatar_url?: string;
}

interface EnrichedMember extends GroupMemberItem {
  role: GroupRole;
  joinedAt?: string;
}

interface GroupSettingsPanelProps {
  threadId: string;
  groupId: string;
  threadName: string;
  members: GroupMemberItem[];
  user: { id: string; email: string; name: string } | null;
  onClose: () => void;
  onGroupChanged: (patch: { name?: string; photoUrl?: string; description?: string }) => void;
  onMembersChanged: () => void;
  onOpenMemberProfile: (member: EnrichedMember) => void;
}

const roleLabelKey = (role: GroupRole): string =>
  role === 'creator' ? 'groupset.role_creator' : role === 'admin' ? 'groupset.role_admin' : 'groupset.role_member';

const downscalePhoto = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const max = 256;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) { resolve(String(reader.result)); return; }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = () => reject(new Error('Could not read that image.'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('Could not read that image.'));
    reader.readAsDataURL(file);
  });

export const GroupSettingsPanel: React.FC<GroupSettingsPanelProps> = ({
  threadId,
  groupId,
  threadName,
  members,
  user,
  onClose,
  onGroupChanged,
  onMembersChanged,
  onOpenMemberProfile,
}) => {
  const [loading, setLoading] = useState(true);
  const [myRole, setMyRole] = useState<GroupRole>('member');
  const [enriched, setEnriched] = useState<EnrichedMember[]>(() =>
    members.map((m) => ({ ...m, role: 'member' as GroupRole })),
  );
  const [nameInput, setNameInput] = useState(threadName);
  const [descInput, setDescInput] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [setupNeeded, setSetupNeeded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [addSearch, setAddSearch] = useState('');
  const [allProfiles, setAllProfiles] = useState<any[]>([]);
  const [selectedToAdd, setSelectedToAdd] = useState<string[]>([]);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const isAdmin = isGroupAdminOrCreator(myRole);
  const isCreator = myRole === 'creator';

  const loadMembers = async () => {
    try {
      const { data: groupRow } = await supabase.from('groups').select('id,name,creator_id,photo_url,description').eq('id', groupId).maybeSingle();
      let row = groupRow;
      if (!row) {
        const fallback = await supabase.from('groups').select('id,name,creator_id').eq('id', groupId).maybeSingle();
        row = fallback.data ? { ...fallback.data, photo_url: '', description: '' } : null;
        if (fallback.data) setSetupNeeded(true);
      }
      if (row) {
        if (row.photo_url) setPhotoUrl(row.photo_url);
        if (row.description) setDescInput(row.description);
      }
      const { data: memberRows, error: memberErr } = await supabase.from('group_members').select('user_id,role,joined_at').eq('group_id', groupId);
      let rows: any[] = memberRows || [];
      if (memberErr) {
        // The role column arrives with giinmeet_parity_group_settings.sql;
        // until then read members without it and treat everyone as a member.
        const fallback = await supabase.from('group_members').select('user_id,joined_at').eq('group_id', groupId);
        rows = (fallback.data || []).map((r: any) => ({ ...r, role: 'member' }));
        setSetupNeeded(true);
      }
      const roleById: Record<string, { role: string; joinedAt: string }> = {};
      for (const r of rows as any[]) {
        roleById[r.user_id] = { role: String(r.role || 'member'), joinedAt: String(r.joined_at || '') };
      }
      const creator = row?.creator_id || '';
      setEnriched(
        members.map((m) => ({
          ...m,
          role: groupRoleOf(roleById[m.id] ? { role: roleById[m.id].role } : null, creator, m.id),
          joinedAt: roleById[m.id]?.joinedAt,
        })),
      );
      setMyRole(groupRoleOf(roleById[user?.id || ''] ? { role: roleById[user?.id || ''].role } : null, creator, user?.id));
    } catch {
      // Client read failed: the props member list still renders, every
      // member reads as a plain member and admin actions stay hidden.
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const override = getGroupDisplayOverride(threadId);
    if (override.photoUrl) setPhotoUrl(override.photoUrl);
    if (override.description !== undefined) setDescInput(override.description);
    if (override.name) setNameInput(override.name);
    giinApi.getGroupSettings(groupId).then((res: any) => {
      if (res?.ok && res.group) {
        setSetupNeeded(res.setupNeeded === true);
        if (res.group.photoUrl) setPhotoUrl(res.group.photoUrl);
        if (res.group.description) setDescInput(res.group.description);
        if (Array.isArray(res.members) && res.members.length > 0) {
          setEnriched(
            res.members.map((m: any) => ({
              id: m.userId,
              name: m.name || '',
              email: m.email || '',
              avatar_url: m.avatarUrl || '',
              role: (m.role === 'creator' || m.role === 'admin' ? m.role : 'member') as GroupRole,
              joinedAt: m.joinedAt || '',
            })),
          );
        }
        setMyRole((res.myRole === 'creator' || res.myRole === 'admin' ? res.myRole : 'member') as GroupRole);
        setLoading(false);
      } else {
        if (res?.error === 'NOT_CONFIGURED') setSetupNeeded(true);
        loadMembers();
      }
    }).catch(() => loadMembers());
    supabase.from('profiles').select('id, name, email, avatar_url').then(({ data }: any) => {
      if (data) setAllProfiles(data.filter((p: any) => p.id !== user?.id));
    }, () => { /* add-member list stays empty */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId]);

  useEffect(() => {
    setEnriched((prev) => {
      const byId: Record<string, EnrichedMember> = {};
      for (const m of prev) byId[m.id] = m;
      return members.map((m) => byId[m.id] || { ...m, role: 'member' as GroupRole });
    });
  }, [members]);

  const note = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 5000);
  };

  const saveInfo = async () => {
    if (!isAdmin || saving) return;
    const name = nameInput.trim();
    if (!name) { note(t('groupset.name_needed')); return; }
    setSaving(true);
    try {
      const res: any = await giinApi.groupSettingsAction(groupId, 'rename', { name });
      if (res?.ok) {
        clearLocalName();
        onGroupChanged({ name });
        note(t('groupset.saved'));
      } else if (res?.error === 'NOT_CONFIGURED') {
        setSetupNeeded(true);
        setGroupDisplayOverride(threadId, { name });
        onGroupChanged({ name });
        note(t('groupset.saved_on_this_device_only'));
      } else {
        note(res?.message || t('groupset.could_not_save'));
      }
      const descRes: any = await giinApi.groupSettingsAction(groupId, 'set-description', { description: descInput.trim() });
      if (descRes?.ok) {
        onGroupChanged({ description: descInput.trim() });
      } else if (descRes?.error === 'NOT_CONFIGURED') {
        setGroupDisplayOverride(threadId, { description: descInput.trim() });
        onGroupChanged({ description: descInput.trim() });
      }
    } finally {
      setSaving(false);
    }
  };

  const clearLocalName = () => {
    const current = getGroupDisplayOverride(threadId);
    if (current.name) setGroupDisplayOverride(threadId, { name: undefined });
  };

  const savePhoto = async (nextPhoto: string) => {
    if (!isAdmin || saving) return;
    setSaving(true);
    try {
      const res: any = await giinApi.groupSettingsAction(groupId, 'set-photo', { photoUrl: nextPhoto });
      if (res?.ok) {
        setPhotoUrl(nextPhoto);
        onGroupChanged({ photoUrl: nextPhoto });
        note(t('groupset.saved'));
      } else if (res?.error === 'NOT_CONFIGURED') {
        setSetupNeeded(true);
        setGroupDisplayOverride(threadId, { photoUrl: nextPhoto });
        setPhotoUrl(nextPhoto);
        onGroupChanged({ photoUrl: nextPhoto });
        note(t('groupset.saved_on_this_device_only'));
      } else {
        note(res?.message || t('groupset.could_not_save'));
      }
    } finally {
      setSaving(false);
    }
  };

  const handlePhotoFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) { note(t('groupset.photo_must_be_image')); return; }
    try {
      const dataUrl = await downscalePhoto(file);
      await savePhoto(dataUrl);
    } catch {
      note(t('groupset.could_not_read_photo'));
    }
  };

  const handleAddMembers = async () => {
    if (!isAdmin || saving || selectedToAdd.length === 0) return;
    setSaving(true);
    try {
      let added = 0;
      let needsSetup = false;
      for (const userId of selectedToAdd) {
        const res: any = await giinApi.groupSettingsAction(groupId, 'add-member', { userId });
        if (res?.ok) {
          added += 1;
        } else if (res?.error === 'NOT_CONFIGURED') {
          needsSetup = true;
          const { error } = await supabase.from('group_members').insert({ group_id: groupId, user_id: userId });
          if (!error) added += 1;
        } else {
          note(res?.message || t('groupset.could_not_add_member'));
        }
      }
      if (needsSetup) setSetupNeeded(true);
      if (added > 0) {
        setSelectedToAdd([]);
        setAddSearch('');
        onMembersChanged();
        note(t('groupset.members_added', { v1: added }));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    if (!isAdmin || saving) return;
    if (confirmRemoveId !== memberId) {
      setConfirmRemoveId(memberId);
      return;
    }
    setConfirmRemoveId(null);
    setSaving(true);
    try {
      const res: any = await giinApi.groupSettingsAction(groupId, 'remove-member', { userId: memberId });
      if (res?.ok) {
        onMembersChanged();
        note(t('groupset.member_removed'));
      } else if (res?.error === 'NOT_CONFIGURED') {
        setSetupNeeded(true);
        note(t('groupset.remove_needs_setup'));
      } else {
        note(res?.message || t('groupset.could_not_remove_member'));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSetRole = async (memberId: string, role: 'admin' | 'member') => {
    if (!isAdmin || saving) return;
    setSaving(true);
    try {
      const res: any = await giinApi.groupSettingsAction(groupId, 'set-role', { userId: memberId, role });
      if (res?.ok) {
        onMembersChanged();
        note(role === 'admin' ? t('groupset.now_an_admin') : t('groupset.now_a_member'));
      } else if (res?.error === 'NOT_CONFIGURED') {
        setSetupNeeded(true);
        note(t('groupset.roles_need_setup'));
      } else {
        note(res?.message || t('groupset.could_not_change_role'));
      }
    } finally {
      setSaving(false);
    }
  };

  const existingIds = new Set(enriched.map((m) => m.id));
  const addCandidates = allProfiles
    .filter((p) => !existingIds.has(p.id))
    .filter((p) => !addSearch.trim() || (p.name || '').toLowerCase().includes(addSearch.trim().toLowerCase()) || (p.email || '').toLowerCase().includes(addSearch.trim().toLowerCase()))
    .slice(0, 20);

  const showPhoto = !!photoUrl && (photoUrl.startsWith('http') || photoUrl.startsWith('data:image'));
  const initials = threadName ? threadName.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2) : 'GP';

  return (
    <div
      style={{
        position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.6)', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        zIndex: 9999, padding: '1rem',
      }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="glass-panel"
        style={{
          width: '100%', maxWidth: '560px', maxHeight: '90vh', overflowY: 'auto',
          backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-lg)', padding: '1.5rem',
          display: 'flex', flexDirection: 'column', gap: '1.25rem',
          animation: 'pop-in 0.25s ease',
        }}
      >
        <div className="flex-between">
          <h3 style={{ fontSize: '1.1rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Users size={18} color="var(--color-primary)" />
            <span>{t('groupset.title')}</span>
          </h3>
          <button
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '1.5rem' }}
            aria-label={t('groupset.close')}
          >
            <X size={20} />
          </button>
        </div>

        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
          {t('groupset.member_count', { v1: enriched.length })}
          {myRole === 'creator' ? `, ${t('groupset.you_are_creator')}` : myRole === 'admin' ? `, ${t('groupset.you_are_admin')}` : `, ${t('groupset.you_are_member')}`}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <div style={{
            width: '72px', height: '72px', borderRadius: '50%', backgroundColor: '#10B981',
            color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontWeight: 700, fontSize: '1.5rem', overflow: 'hidden', flexShrink: 0,
          }}>
            {showPhoto ? (
              <img src={photoUrl} alt={threadName} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : (
              initials
            )}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <button
              type="button"
              onClick={() => photoInputRef.current?.click()}
              disabled={!isAdmin || saving}
              className="premium-btn premium-btn-secondary"
              style={{ fontSize: '0.8rem' }}
            >
              <ImagePlus size={14} />
              <span>{t('groupset.change_group_photo')}</span>
            </button>
            {showPhoto && isAdmin && (
              <button
                type="button"
                onClick={() => savePhoto('')}
                disabled={saving}
                style={{ background: 'none', border: 'none', color: '#EF4444', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600, textAlign: 'left' }}
              >
                {t('groupset.remove_photo')}
              </button>
            )}
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={(e) => { handlePhotoFile(e.target.files?.[0]); e.target.value = ''; }}
            />
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-muted)' }}>{t('groupset.group_name')}</label>
          <input
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            disabled={!isAdmin || saving}
            maxLength={200}
            style={{
              padding: '0.6rem 0.75rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)',
              backgroundColor: 'var(--bg-card)', color: 'var(--text-main)', fontSize: '0.9rem',
            }}
          />
          <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-muted)' }}>{t('groupset.group_description')}</label>
          <textarea
            value={descInput}
            onChange={(e) => setDescInput(e.target.value)}
            disabled={!isAdmin || saving}
            maxLength={2000}
            rows={2}
            style={{
              padding: '0.6rem 0.75rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)',
              backgroundColor: 'var(--bg-card)', color: 'var(--text-main)', fontSize: '0.9rem', resize: 'vertical',
            }}
          />
          {isAdmin && (
            <button type="button" onClick={saveInfo} disabled={saving} className="premium-btn premium-btn-primary" style={{ justifyContent: 'center' }}>
              {saving ? t('groupset.saving') : t('groupset.save_group_info')}
            </button>
          )}
          {!isAdmin && (
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.5 }}>{t('groupset.only_admins_change')}</p>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', borderTop: '1px solid var(--border-color)', paddingTop: '1rem' }}>
          <h4 style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <Shield size={13} />
            <span>{t('groupset.members')}</span>
          </h4>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.5 }}>{t('groupset.tap_member_profile')}</p>
          {loading ? (
            <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{t('groupset.loading_members')}</p>
          ) : (
            enriched.map((m) => (
              <div
                key={m.id}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem',
                  padding: '0.5rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)',
                }}
              >
                <button
                  type="button"
                  onClick={() => onOpenMemberProfile(m)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0, flex: 1,
                    background: 'none', border: 'none', cursor: 'pointer', padding: 0, textAlign: 'left',
                  }}
                >
                  <span style={{
                    width: '32px', height: '32px', borderRadius: '50%', backgroundColor: 'var(--color-primary)',
                    color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontWeight: 700, fontSize: '0.8rem', overflow: 'hidden', flexShrink: 0,
                  }}>
                    {m.avatar_url ? (
                      <img src={m.avatar_url} alt={m.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      (m.name || '?').split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2)
                    )}
                  </span>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-main)' }}>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {m.name} {m.id === user?.id ? `(${t('groupset.you')})` : ''}
                      </span>
                      {m.role === 'creator' && <Crown size={13} color="#F59E0B" />}
                    </span>
                    <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)' }}>{t(roleLabelKey(m.role))}</span>
                  </span>
                </button>
                {isAdmin && m.id !== user?.id && m.role !== 'creator' && (
                  <span style={{ display: 'flex', gap: '0.35rem', flexShrink: 0 }}>
                    {m.role === 'admin' ? (
                      isCreator && (
                        <button type="button" onClick={() => handleSetRole(m.id, 'member')} disabled={saving} style={{ background: 'none', border: 'none', color: 'var(--color-primary)', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 700 }}>
                          {t('groupset.remove_admin')}
                        </button>
                      )
                    ) : (
                      <button type="button" onClick={() => handleSetRole(m.id, 'admin')} disabled={saving} style={{ background: 'none', border: 'none', color: 'var(--color-primary)', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 700 }}>
                        {t('groupset.make_admin')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRemoveMember(m.id)}
                      disabled={saving}
                      style={{
                        background: confirmRemoveId === m.id ? 'rgba(239, 68, 68, 0.15)' : 'none', border: 'none',
                        color: '#EF4444', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 700,
                      }}
                    >
                      {confirmRemoveId === m.id ? t('groupset.tap_again_to_remove') : t('groupset.remove')}
                    </button>
                  </span>
                )}
              </div>
            ))
          )}
        </div>

        {isAdmin && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', borderTop: '1px solid var(--border-color)', paddingTop: '1rem' }}>
            <h4 style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <UserPlus size={13} />
              <span>{t('groupset.add_members')}</span>
            </h4>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', border: '1px solid var(--border-color)', borderRadius: 'var(--radius-md)', padding: '0.4rem 0.6rem' }}>
              <Search size={14} color="var(--text-muted)" />
              <input
                value={addSearch}
                onChange={(e) => setAddSearch(e.target.value)}
                placeholder={t('groupset.search_contacts')}
                style={{ flex: 1, border: 'none', outline: 'none', background: 'none', color: 'var(--text-main)', fontSize: '0.85rem', minWidth: 0 }}
              />
            </div>
            {addCandidates.length === 0 ? (
              <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('groupset.no_contacts_to_add')}</p>
            ) : (
              addCandidates.map((p) => (
                <label key={p.id} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', color: 'var(--text-main)', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={selectedToAdd.includes(p.id)}
                    onChange={() => setSelectedToAdd((prev) => prev.includes(p.id) ? prev.filter((x) => x !== p.id) : [...prev, p.id])}
                  />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name || p.email}</span>
                </label>
              ))
            )}
            <button
              type="button"
              onClick={handleAddMembers}
              disabled={saving || selectedToAdd.length === 0}
              className="premium-btn premium-btn-primary"
              style={{ justifyContent: 'center', opacity: selectedToAdd.length === 0 ? 0.5 : 1 }}
            >
              {t('groupset.add_selected', { v1: selectedToAdd.length })}
            </button>
          </div>
        )}

        {setupNeeded && (
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.5 }}>
            {t('groupset.needs_setup_note')}
          </p>
        )}
        {notice && (
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.5 }}>{notice}</p>
        )}
      </div>
    </div>
  );
};
