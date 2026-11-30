// Parity Wave I: member profile screen, used inside a chat group and
// inside a meeting. One panel, two mounts: the group mount passes the
// contact actions and the group admin actions, the meeting mount passes
// the meeting admin actions and the whisper action. Every button leads
// to its real flow; nothing here is a toast-only shortcut. Remove
// always asks twice before it runs.
import React, { useState } from 'react';
import {
  BellOff, FileText, MessageSquare, MicOff, Phone, Shield, User, Video, X,
} from 'lucide-react';
import { t } from '../i18n';
import type { SharedFileItem } from '../utils/chatSettings';

export interface MemberProfileAction {
  label: string;
  onClick: () => void;
}

interface MemberProfilePanelProps {
  contextLabel: string;
  memberName: string;
  memberAvatarUrl?: string | null;
  memberAvatarBg?: string;
  roleLabel: string;
  isSelf: boolean;
  email?: string;
  joinedLabel?: string;
  statusLines: { label: string; value: string }[];
  sharedFiles?: SharedFileItem[];
  onMessage?: () => void;
  onVoiceCall?: () => void;
  onVideoCall?: () => void;
  personMuted?: boolean;
  onToggleMutePerson?: () => void;
  canAdmin?: boolean;
  targetIsAdmin?: boolean;
  onMakeAdmin?: () => void;
  onRemoveAdmin?: () => void;
  onRemove?: () => void;
  removeConfirmLabel?: string;
  participantMuted?: boolean;
  onMuteParticipant?: () => void;
  onWhisper?: () => void;
  onSetRole?: (role: 'CoHost' | 'Moderator' | 'Participant') => void;
  onBlock?: () => void;
  busy?: boolean;
  notice?: string | null;
  onClose: () => void;
}

function initialsOf(name: string): string {
  return (name || '?')
    .split(' ')
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2) || '?';
}

export const MemberProfilePanel: React.FC<MemberProfilePanelProps> = ({
  contextLabel,
  memberName,
  memberAvatarUrl,
  memberAvatarBg,
  roleLabel,
  isSelf,
  email,
  joinedLabel,
  statusLines,
  sharedFiles,
  onMessage,
  onVoiceCall,
  onVideoCall,
  personMuted,
  onToggleMutePerson,
  canAdmin,
  targetIsAdmin,
  onMakeAdmin,
  onRemoveAdmin,
  onRemove,
  removeConfirmLabel,
  participantMuted,
  onMuteParticipant,
  onWhisper,
  onSetRole,
  onBlock,
  busy,
  notice,
  onClose,
}) => {
  const [confirmRemove, setConfirmRemove] = useState(false);
  const avatarBg = memberAvatarBg || 'var(--color-primary)';
  const showPhoto = !!memberAvatarUrl && (memberAvatarUrl.startsWith('http') || memberAvatarUrl.startsWith('data:image'));

  const actionBtn: React.CSSProperties = {
    flex: 1,
    padding: '0.6rem 0.5rem',
    fontSize: '0.8rem',
    borderRadius: 'var(--radius-md)',
    border: '1px solid var(--border-color)',
    backgroundColor: 'var(--bg-card)',
    color: 'var(--text-main)',
    cursor: 'pointer',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: '4px',
    fontWeight: 600,
  };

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
          width: '100%', maxWidth: '480px', maxHeight: '90vh', overflowY: 'auto',
          backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)',
          borderRadius: 'var(--radius-lg)', padding: '1.5rem',
          display: 'flex', flexDirection: 'column', gap: '1.25rem',
          animation: 'pop-in 0.25s ease',
        }}
      >
        <div className="flex-between">
          <h3 style={{ fontSize: '1.1rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <User size={18} color="var(--color-primary)" />
            <span>{t('memberprof.profile')}</span>
          </h3>
          <button
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '1.5rem' }}
            aria-label={t('memberprof.close')}
          >
            <X size={20} />
          </button>
        </div>

        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{contextLabel}</div>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.5rem', textAlign: 'center' }}>
          <div style={{
            width: '84px', height: '84px', borderRadius: '50%', backgroundColor: avatarBg,
            color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontWeight: 700, fontSize: '1.8rem', overflow: 'hidden', flexShrink: 0,
          }}>
            {showPhoto ? (
              <img src={memberAvatarUrl || ''} alt={memberName} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : (
              initialsOf(memberName)
            )}
          </div>
          <div style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-main)' }}>
            {memberName} {isSelf ? `(${t('memberprof.you')})` : ''}
          </div>
          <span style={{
            fontSize: '0.75rem', fontWeight: 700, padding: '0.2rem 0.6rem', borderRadius: '9999px',
            backgroundColor: 'rgba(var(--color-primary-rgb), 0.12)', color: 'var(--color-primary)',
          }}>
            {roleLabel}
          </span>
          {email ? <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{email}</div> : null}
          {joinedLabel ? <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{joinedLabel}</div> : null}
        </div>

        {statusLines.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', borderTop: '1px solid var(--border-color)', paddingTop: '1rem' }}>
            {statusLines.map((row) => (
              <div key={row.label} style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', fontSize: '0.85rem' }}>
                <span style={{ color: 'var(--text-muted)' }}>{row.label}</span>
                <span style={{ color: 'var(--text-main)', fontWeight: 600, textAlign: 'right' }}>{row.value}</span>
              </div>
            ))}
          </div>
        )}

        {!isSelf && (onMessage || onVoiceCall || onVideoCall || onWhisper) && (
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            {onMessage && (
              <button type="button" onClick={onMessage} disabled={busy} style={actionBtn}>
                <MessageSquare size={18} />
                <span>{t('memberprof.message')}</span>
              </button>
            )}
            {onWhisper && (
              <button type="button" onClick={onWhisper} disabled={busy} style={actionBtn}>
                <MessageSquare size={18} />
                <span>{t('memberprof.private_message')}</span>
              </button>
            )}
            {onVoiceCall && (
              <button type="button" onClick={onVoiceCall} disabled={busy} style={actionBtn}>
                <Phone size={18} />
                <span>{t('memberprof.voice_call')}</span>
              </button>
            )}
            {onVideoCall && (
              <button type="button" onClick={onVideoCall} disabled={busy} style={actionBtn}>
                <Video size={18} />
                <span>{t('memberprof.video_call')}</span>
              </button>
            )}
          </div>
        )}

        {sharedFiles !== undefined && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', borderTop: '1px solid var(--border-color)', paddingTop: '1rem' }}>
            <h4 style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <FileText size={13} />
              <span>{t('memberprof.shared_in_this_group')}</span>
            </h4>
            {sharedFiles.length === 0 ? (
              <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0 }}>{t('memberprof.no_files_shared_yet')}</p>
            ) : (
              sharedFiles.map((f) => (
                <a
                  key={f.id}
                  href={f.fileData}
                  download={f.fileName}
                  style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem',
                    padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid var(--border-color)',
                    fontSize: '0.8rem', color: 'var(--text-main)', textDecoration: 'none',
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.fileName}</span>
                  <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', flexShrink: 0 }}>{f.time}</span>
                </a>
              ))
            )}
          </div>
        )}

        {onToggleMutePerson && !isSelf && (
          <button
            type="button"
            onClick={onToggleMutePerson}
            disabled={busy}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem',
              padding: '0.75rem', borderRadius: 'var(--radius-md)', border: '1px solid var(--border-color)',
              backgroundColor: 'var(--bg-card)', color: 'var(--text-main)', cursor: 'pointer', fontSize: '0.85rem',
              fontWeight: 600, textAlign: 'left', width: '100%',
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <BellOff size={16} />
              <span>{t('memberprof.mute_notifications')}</span>
            </span>
            <span style={{ fontSize: '0.75rem', color: personMuted ? '#EF4444' : 'var(--text-muted)' }}>
              {personMuted ? t('memberprof.muted') : t('memberprof.not_muted')}
            </span>
          </button>
        )}

        {(onMuteParticipant || onSetRole) && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', borderTop: '1px solid var(--border-color)', paddingTop: '1rem' }}>
            <h4 style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <Shield size={13} />
              <span>{t('memberprof.meeting_actions')}</span>
            </h4>
            {onMuteParticipant && (
              <button
                type="button"
                onClick={onMuteParticipant}
                disabled={busy}
                className="premium-btn premium-btn-secondary"
                style={{ justifyContent: 'center' }}
              >
                <MicOff size={14} />
                <span>{participantMuted ? t('memberprof.muted_in_meeting') : t('memberprof.mute_in_meeting')}</span>
              </button>
            )}
            {onSetRole && (
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button type="button" onClick={() => onSetRole('CoHost')} disabled={busy} className="premium-btn premium-btn-secondary" style={{ flex: 1, justifyContent: 'center', fontSize: '0.8rem' }}>
                  {t('memberprof.make_co_host')}
                </button>
                <button type="button" onClick={() => onSetRole('Moderator')} disabled={busy} className="premium-btn premium-btn-secondary" style={{ flex: 1, justifyContent: 'center', fontSize: '0.8rem' }}>
                  {t('memberprof.make_moderator')}
                </button>
                <button type="button" onClick={() => onSetRole('Participant')} disabled={busy} className="premium-btn premium-btn-secondary" style={{ flex: 1, justifyContent: 'center', fontSize: '0.8rem' }}>
                  {t('memberprof.make_participant')}
                </button>
              </div>
            )}
          </div>
        )}

        {canAdmin && !isSelf && (onMakeAdmin || onRemoveAdmin || onRemove) && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', borderTop: '1px solid var(--border-color)', paddingTop: '1rem' }}>
            <h4 style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <Shield size={13} />
              <span>{t('memberprof.group_admin_actions')}</span>
            </h4>
            {targetIsAdmin && onRemoveAdmin && (
              <button type="button" onClick={onRemoveAdmin} disabled={busy} className="premium-btn premium-btn-secondary" style={{ justifyContent: 'center' }}>
                {t('memberprof.remove_admin')}
              </button>
            )}
            {!targetIsAdmin && onMakeAdmin && (
              <button type="button" onClick={onMakeAdmin} disabled={busy} className="premium-btn premium-btn-secondary" style={{ justifyContent: 'center' }}>
                {t('memberprof.make_group_admin')}
              </button>
            )}
            {onRemove && (
              <button
                type="button"
                onClick={() => {
                  if (confirmRemove) {
                    setConfirmRemove(false);
                    onRemove();
                  } else {
                    setConfirmRemove(true);
                  }
                }}
                disabled={busy}
                style={{
                  padding: '0.6rem 1rem', fontSize: '0.85rem', borderRadius: 'var(--radius-md)',
                  border: '1px solid rgba(239, 68, 68, 0.4)', backgroundColor: confirmRemove ? 'rgba(239, 68, 68, 0.15)' : 'transparent',
                  color: '#EF4444', cursor: 'pointer', fontWeight: 700,
                }}
              >
                {confirmRemove ? (removeConfirmLabel || t('memberprof.tap_again_to_remove')) : t('memberprof.remove_from_group')}
              </button>
            )}
          </div>
        )}

        {onBlock && !isSelf && (
          <button
            type="button"
            onClick={onBlock}
            disabled={busy}
            style={{
              padding: '0.6rem 1rem', fontSize: '0.85rem', borderRadius: 'var(--radius-md)',
              border: '1px solid rgba(239, 68, 68, 0.4)', backgroundColor: 'transparent',
              color: '#EF4444', cursor: 'pointer', fontWeight: 700,
            }}
          >
            {t('memberprof.block_person')}
          </button>
        )}

        {isSelf && (
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.5 }}>
            {t('memberprof.this_is_you')}
          </p>
        )}

        {notice && (
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', margin: 0, lineHeight: 1.5 }}>{notice}</p>
        )}
      </div>
    </div>
  );
};
