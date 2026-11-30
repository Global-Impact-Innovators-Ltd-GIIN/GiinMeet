import React, { useState, useEffect, useRef } from 'react';
import { 
  Send, Smile, Paperclip, Search, PlusCircle, MoreVertical, 
  Video, CheckCheck, ArrowLeft, MessageSquare, Globe, Languages, Copy, Check, Sparkles,
  Volume2, VolumeX, BarChart2, FolderOpen, Info, FileText, Image, File,
  ExternalLink, Minimize2, Paintbrush, Calendar, Phone, Users, Lock, Plus, ChevronDown, ClipboardList,
  Reply, Forward, Pin, Star, EyeOff, Pencil, Clock, MapPin, CalendarPlus, Link2, Eye, X,
  Settings, BellOff
} from 'lucide-react';
import { CallPeoplePicker } from './CallPeoplePicker';
import { giinApi, supabase, buildGoogleCalendarUrl, downloadICS } from '../supabaseClient';
import {
  ForwardModal, ThreadViewModal, StarredModal, PinnedModal, EditHistoryModal,
  ScheduleMessageModal, ScheduledListModal, StickerPicker, TaskCreateModal, TasksListModal,
  AiHelperPanel, LocationModal, ContactModal, EventModal, MeetingLinkModal, ChatVoiceNoteButton,
} from './ChatRichnessPanels';
import type { EventFields, MeetingLinkFields } from './ChatRichnessPanels';
import {
  loadRichStore, saveRichStore, richKey, newRichId, STICKER_PACKS,
  buildReplyPayload, parseReply, replyCount, threadReplies, buildForwardPayload, parseForward,
  buildStickerPayload, parseSticker, buildLocationPayload, parseLocation, buildContactPayload,
  parseContact, buildEventPayload, parseEvent, buildViewOncePayload, parseViewOnce, plainMessageText,
} from '../utils/chatRichness';
import type { RichStore, RichTask, RichFlag, RichScheduled } from '../utils/chatRichness';
import { ChatSettingsPanel } from './ChatSettingsPanel';
import { GroupSettingsPanel } from './GroupSettingsPanel';
import { MemberProfilePanel } from './MemberProfilePanel';
import {
  extractSharedFiles, getGroupDisplayOverride, groupRoleOf, isThreadMuted,
  mergeServerThreadSettings, setThreadNotifyMode,
  THREAD_SETTINGS_CHANGED_EVENT, type GroupRole,
} from '../utils/chatSettings';
import { useClickOutside, useClickOutsideMany } from '../hooks/useClickOutside';
import { getLocalBrandName } from '../utils/brand';
import { AssignmentsPanel } from './AssignmentsPanel';
import { encryptMessage, decryptMessage } from '../services/e2ee';
import { LANGUAGES, t } from '../i18n';
import { enqueueOfflineMessage, flushOutbox, isOnlineNow, listOutbox, reportRequestFailed, saveChatSnapshotForThread } from '../utils/offline';

export interface MessageReaction {
  emoji: string;
  count: number;
  users: string[];
}

export interface Message {
  id: string;
  sender: string;
  text: string;
  time: string;
  self: boolean;
  reactions?: MessageReaction[];
  translation?: string;
  whisperToId?: string | null;
  // Parity Wave K, New 43: a message written offline waits in the
  // outbox (queued) until it sends, or failed when a send after
  // reconnect did not go through.
  queued?: boolean;
  failed?: boolean;
}

// Parity Wave K, New 43: a send that fails because the network is
// gone (not a server refusal) is queued in the outbox instead of
// being dropped, so the message waits and sends on reconnect.
const isNetworkError = (err: any): boolean => {
  const msg = String(err?.message || err || '').toLowerCase();
  return msg.includes('failed to fetch') || msg.includes('networkerror') || msg.includes('network error') || msg.includes('network request failed') || msg.includes('load failed');
};

const CodeBlock: React.FC<{ code: string; language: string }> = ({ code, language }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div style={{
      backgroundColor: '#0F172A',
      border: '1px solid var(--border-color)',
      borderRadius: '6px',
      margin: '0.5rem 0',
      overflow: 'hidden',
      fontFamily: 'Consolas, Monaco, "Andale Mono", monospace',
      fontSize: '0.8rem',
      textAlign: 'left'
    }}>
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: '0.35rem 0.75rem',
        backgroundColor: '#1E293B',
        borderBottom: '1px solid rgba(255, 255, 255, 0.05)',
        color: '#94A3B8',
        fontSize: '0.7rem',
        textTransform: 'uppercase',
        fontWeight: 600
      }}>
        <span>{language}</span>
        <button
          type="button"
          onClick={handleCopy}
          style={{
            background: 'none',
            border: 'none',
            color: copied ? '#10B981' : '#94A3B8',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '3px',
            fontSize: '0.7rem'
          }}
        >
          {copied ? <Check size={11} /> : <Copy size={11} />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre style={{
        margin: 0,
        padding: '0.75rem',
        overflowX: 'auto',
        color: '#E2E8F0',
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-all'
      }}>
        <code>{code}</code>
      </pre>
    </div>
  );
};

const renderTextWithLinks = (text: string, baseKey: string) => {
  const urlRegex = /(https?:\/\/[^\s]+)/g;
  const parts = text.split(urlRegex);
  if (parts.length === 1) {
    return text;
  }
  return (
    <span key={baseKey}>
      {parts.map((part, idx) => {
        if (part.match(urlRegex)) {
          return (
            <a 
              key={idx} 
              href={part} 
              target="_blank" 
              rel="noopener noreferrer" 
              style={{ 
                color: 'inherit', 
                textDecoration: 'underline', 
                fontWeight: 600,
                wordBreak: 'break-all'
              }}
            >
              {part}
            </a>
          );
        }
        return part;
      })}
    </span>
  );
};

const renderItalicOnly = (text: string, baseKey: string) => {
  const italicParts = text.split(/(\*[^*]+\*)/g);
  return (
    <span key={baseKey}>
      {italicParts.map((italicPart, idx) => {
        if (italicPart.startsWith('*') && italicPart.endsWith('*')) {
          return (
            <em key={idx}>
              {renderTextWithLinks(italicPart.slice(1, -1), `${baseKey}-${idx}-em`)}
            </em>
          );
        } else {
          return renderTextWithLinks(italicPart, `${baseKey}-${idx}-txt`);
        }
      })}
    </span>
  );
};

const renderBoldItalic = (text: string, baseKey: string) => {
  const boldParts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <span key={baseKey}>
      {boldParts.map((boldPart, idx) => {
        if (boldPart.startsWith('**') && boldPart.endsWith('**')) {
          const content = boldPart.slice(2, -2);
          return (
            <strong key={idx}>
              {renderItalicOnly(content, `${baseKey}-${idx}-b`)}
            </strong>
          );
        } else {
          return renderItalicOnly(boldPart, `${baseKey}-${idx}-n`);
        }
      })}
    </span>
  );
};

const renderInlineMarkdown = (text: string, baseKey: number | string) => {
  const codeParts = text.split(/(`[^`\n]+`)/g);
  return (
    <span key={baseKey}>
      {codeParts.map((codePart, idx) => {
        if (codePart.startsWith('`') && codePart.endsWith('`')) {
          return (
            <code 
              key={idx}
              style={{
                backgroundColor: 'rgba(0, 0, 0, 0.2)',
                padding: '0.1rem 0.3rem',
                borderRadius: '4px',
                fontFamily: 'monospace',
                fontSize: '0.85em',
                color: '#EF4444',
                margin: '0 2px'
              }}
            >
              {codePart.slice(1, -1)}
            </code>
          );
        } else {
          return renderBoldItalic(codePart, `${baseKey}-${idx}`);
        }
      })}
    </span>
  );
};

const parseMarkdownText = (text: string) => {
  const parts = text.split(/(```[\s\S]*?```)/g);
  return parts.map((part, index) => {
    if (part.startsWith('```') && part.endsWith('```')) {
      const content = part.slice(3, -3);
      const lines = content.split('\n');
      let language = 'code';
      let code = content;
      if (lines.length > 0 && lines[0].trim().length > 0 && !lines[0].includes(' ') && !lines[0].includes(';') && !lines[0].includes('=')) {
        language = lines[0].trim();
        code = lines.slice(1).join('\n');
      }
      return <CodeBlock key={index} code={code} language={language} />;
    } else {
      return renderInlineMarkdown(part, index);
    }
  });
};

const DoodleSketchpad: React.FC<{ channelId: string; self: boolean }> = ({ channelId, self }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const lastPosRef = useRef({ x: 0, y: 0 });
  const channelRef = useRef<any>(null);
  const [brushColor, setBrushColor] = useState(self ? '#FABD02' : '#3B82F6');

  useEffect(() => {
    const channel = supabase.channel(`doodle-${channelId}`, {
      config: { broadcast: { self: false } }
    });

    channel
      .on('broadcast', { event: 'stroke' }, (payload: any) => {
        const { x0, y0, x1, y1, color } = payload.payload;
        drawStroke(x0, y0, x1, y1, color, false);
      })
      .on('broadcast', { event: 'clear' }, () => {
        clearLocalCanvas();
      })
      .subscribe();

    channelRef.current = channel;

    return () => {
      supabase.removeChannel(channel);
    };
  }, [channelId]);

  useEffect(() => {
    if (canvasRef.current) {
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = brushColor;
        ctx.lineWidth = 3;
      }
    }
  }, [brushColor]);

  const drawStroke = (x0: number, y0: number, x1: number, y1: number, color: string, broadcast = true) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    ctx.closePath();

    if (broadcast && channelRef.current) {
      channelRef.current.send({
        type: 'broadcast',
        event: 'stroke',
        payload: { x0, y0, x1, y1, color }
      });
    }
  };

  const clearLocalCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  };

  const handleClear = () => {
    clearLocalCanvas();
    if (channelRef.current) {
      channelRef.current.send({
        type: 'broadcast',
        event: 'clear'
      });
    }
  };

  const getCoords = (e: React.MouseEvent | React.TouchEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    let clientX, clientY;
    if ('touches' in e) {
      if (e.touches.length === 0) return lastPosRef.current;
      clientX = e.touches[0].clientX;
      clientY = e.touches[0].clientY;
    } else {
      clientX = e.clientX;
      clientY = e.clientY;
    }
    return {
      x: clientX - rect.left,
      y: clientY - rect.top
    };
  };

  const startDraw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const pos = getCoords(e);
    lastPosRef.current = pos;
    isDrawingRef.current = true;
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    e.preventDefault();
    const pos = getCoords(e);
    drawStroke(lastPosRef.current.x, lastPosRef.current.y, pos.x, pos.y, brushColor, true);
    lastPosRef.current = pos;
  };

  const stopDraw = () => {
    isDrawingRef.current = false;
  };

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      gap: '0.4rem',
      width: '240px',
      textAlign: 'left'
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: '0.75rem', fontWeight: 700, color: self ? 'white' : 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '3px' }}>
          <span>🎨</span>
          <span>{t('chat.collaborative_doodle')}</span>
        </span>
        <button
          type="button"
          onClick={handleClear}
          style={{
            background: 'none',
            border: 'none',
            color: '#EF4444',
            fontSize: '0.7rem',
            cursor: 'pointer',
            fontWeight: 700
          }}
        >
          {t('chat.clear')}
        </button>
      </div>

      <div style={{
        backgroundColor: '#0F172A',
        border: '1px solid var(--border-color)',
        borderRadius: '6px',
        overflow: 'hidden',
        height: '140px',
        position: 'relative'
      }}>
        <canvas
          ref={canvasRef}
          width={240}
          height={140}
          onMouseDown={startDraw}
          onMouseMove={draw}
          onMouseUp={stopDraw}
          onMouseLeave={stopDraw}
          onTouchStart={startDraw}
          onTouchMove={draw}
          onTouchEnd={stopDraw}
          style={{
            width: '100%',
            height: '100%',
            cursor: 'crosshair',
            touchAction: 'none'
          }}
        />
      </div>

      <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
        {['#FABD02', '#EF4444', '#3B82F6', '#10B981', '#FFFFFF'].map(c => (
          <button
            key={c}
            type="button"
            onClick={() => setBrushColor(c)}
            style={{
              width: '14px',
              height: '14px',
              borderRadius: '50%',
              backgroundColor: c,
              border: brushColor === c ? '2.5px solid #E2E8F0' : '1px solid rgba(255,255,255,0.2)',
              cursor: 'pointer'
            }}
          />
        ))}
      </div>
    </div>
  );
};

export interface ChatThread {
  id: string;
  name: string;
  avatar: string;
  avatarBg: string;
  isGroup: boolean;
  status: 'Online' | 'Offline' | 'typing...';
  messages: Message[];
  unreadCount?: number;
}

interface ChatsProps {
  initialTargetContactId?: string | null;
  onClearTargetContact?: () => void;
  onStartMeeting: (title: string, dmThreadId?: string, isVideo?: boolean) => void;
  onJoinCall?: (meetingId: string, passcode: string) => void;
  // Parity Wave B (Calls): group calls and the call menu. All optional
  // so older call sites keep working; the menu falls back to the
  // direct voice / video buttons when a handler is absent.
  onStartGroupCall?: (title: string, userIds: string[], names: string[], isVideo: boolean, threadId?: string) => void;
  onOpenCallLink?: (thread: ChatThread) => void;
  onScheduleCall?: (thread: ChatThread) => void;
  onJoinCallLink?: (code: string) => void;
  user: { id: string; email: string; name: string; workspaceName: string; domain: string } | null;
  threads: ChatThread[];
  setThreads: React.Dispatch<React.SetStateAction<ChatThread[]>>;
  activeThreadId: string;
  setActiveThreadId: React.Dispatch<React.SetStateAction<string>>;
  typingStatuses?: { [key: string]: { userName: string; timestamp: number } };
  onSendTypingStatus?: (threadId: string, isTyping: boolean) => void;
}

const getSmartReplies = (text: string): string[] => {
  if (!text) {
    return ["Hi! How are you?", "Let's catch up.", "Are we meeting today?"];
  }
  const txt = text.toLowerCase();
  
  if (txt.includes("[file:")) {
    return ["Thanks for sending the file!", "I'll review this now.", "Looks good!"];
  }
    if (txt.includes("call_invite:") || txt.includes("call_link:")) {
    return ["I'll join the video call now.", "Give me a minute.", "Can we do audio only?"];
  }
  return ["Got it, thanks!", "Perfect, I agree.", "Let me check and get back to you."];
};

export const Chats: React.FC<ChatsProps> = ({ 
  initialTargetContactId, 
  onClearTargetContact,
  onStartMeeting,
  onJoinCall,
  onStartGroupCall,
  onOpenCallLink,
  onScheduleCall,
  onJoinCallLink,
  user,
  threads,
  setThreads,
  activeThreadId,
  setActiveThreadId,
  typingStatuses = {},
  onSendTypingStatus
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  // Parity Wave B (Calls): the call menu in a conversation header.
  const [callMenuOpen, setCallMenuOpen] = useState(false);
  const [callPickerOpen, setCallPickerOpen] = useState(false);
  const [showAssignments, setShowAssignments] = useState(false);
  const [chatInput, setChatInput] = useState('');
  // Shown when a message could not be sent (for example no signed-in session
  // or the database is unreachable) so a failed message is never shown as sent.
  const [sendError, setSendError] = useState<string | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showConversationMobile, setShowConversationMobile] = useState(false);
  const [showPlusMenu, setShowPlusMenu] = useState(false);
  const [showWhisperPicker, setShowWhisperPicker] = useState(false);
  
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const typingTimeoutRef = useRef<any>(null);
  const isCurrentlyTypingRef = useRef(false);

  const handleTypingInputChange = () => {
    if (!onSendTypingStatus || !activeThreadId) return;

    if (!isCurrentlyTypingRef.current) {
      isCurrentlyTypingRef.current = true;
      onSendTypingStatus(activeThreadId, true);
    }

    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }

    typingTimeoutRef.current = setTimeout(() => {
      isCurrentlyTypingRef.current = false;
      onSendTypingStatus(activeThreadId, false);
    }, 3000);
  };

  const getTypingUsersInThread = (threadId: string) => {
    return Object.keys(typingStatuses)
      .filter(key => key.startsWith(`${threadId}_`))
      .map(key => typingStatuses[key].userName);
  };

  // Add Contact states
  const [showAddContactModal, setShowAddContactModal] = useState(false);
  const [queryAdd, setQueryAdd] = useState('');
  const [searchStatus, setSearchStatus] = useState<'idle' | 'searching' | 'found' | 'not_found'>('idle');
  const [foundContacts, setFoundContacts] = useState<any[]>([]);
  const [toastMessage, setToastMessage] = useState('');

  const [hoveredMessageId, setHoveredMessageId] = useState<string | null>(null);
  const [translatingMessageId, setTranslatingMessageId] = useState<string | null>(null);
  
  const [showRightPanel, setShowRightPanel] = useState(false);
  const [showCreatePollModal, setShowCreatePollModal] = useState(false);

  // Parity Wave H, chat richness state. The on-device store loads first
  // and every change saves there immediately, then syncs best-effort to
  // /api/chat-richness when the SQL has run.
  const [richStore, setRichStore] = useState<RichStore>(() => loadRichStore());
  const [richNotConfigured, setRichNotConfigured] = useState(false);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [menuMessageId, setMenuMessageId] = useState<string | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [forwardMessage, setForwardMessage] = useState<Message | null>(null);
  const [threadMessage, setThreadMessage] = useState<Message | null>(null);
  const [showStarred, setShowStarred] = useState(false);
  const [showPinned, setShowPinned] = useState(false);
  const [showScheduledList, setShowScheduledList] = useState(false);
  const [showScheduleComposer, setShowScheduleComposer] = useState(false);
  const [showStickers, setShowStickers] = useState(false);
  const [taskMessage, setTaskMessage] = useState<Message | null>(null);
  const [showTasksList, setShowTasksList] = useState(false);
  const [showAiHelper, setShowAiHelper] = useState(false);
  const [showLocation, setShowLocation] = useState(false);
  const [showContact, setShowContact] = useState(false);
  const [showEvent, setShowEvent] = useState(false);
  const [showMeetingLink, setShowMeetingLink] = useState(false);
  const [editHistoryMessage, setEditHistoryMessage] = useState<Message | null>(null);
  const [viewOnceOpenId, setViewOnceOpenId] = useState<string | null>(null);
  const viewOnceInputRef = useRef<HTMLInputElement | null>(null);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);

  const [isPoppedOut, setIsPoppedOut] = useState(false);
  const [hudPosition, setHudPosition] = useState({ x: 100, y: 100 });
  const [isHudMinimized, setIsHudMinimized] = useState(false);

  // Group creation & members state
  const [showCreateGroupModal, setShowCreateGroupModal] = useState(false);
  const [groupNameInput, setGroupNameInput] = useState('');
  const [selectedGroupMembers, setSelectedGroupMembers] = useState<string[]>([]);
  const [allProfilesList, setAllProfilesList] = useState<any[]>([]);

  // Whispering & Mentions states
  const [whisperTargetUserId, setWhisperTargetUserId] = useState<string>('');
  const [activeGroupMembers, setActiveGroupMembers] = useState<any[]>([]);
  // Parity Wave I: chat settings, group settings, member profiles.
  const [showChatSettings, setShowChatSettings] = useState(false);
  const [showGroupSettings, setShowGroupSettings] = useState(false);
  const [profileMember, setProfileMember] = useState<any | null>(null);
  const [groupCreatorId, setGroupCreatorId] = useState('');
  const [groupRoles, setGroupRoles] = useState<Record<string, GroupRole>>({});
  const [groupMembersVersion, setGroupMembersVersion] = useState(0);
  const [mutedThreads, setMutedThreads] = useState<Record<string, boolean>>({});
  const threadsRef = useRef(threads);
  threadsRef.current = threads;
  // Inside the thread list map the name `t` is the thread, so the muted
  // tooltip text is translated once here, outside the map.
  const mutedThreadTitle = t('chatset.notify_muted');
  const [showMentionDropdown, setShowMentionDropdown] = useState(false);
  // Click-outside-to-close for the composer popovers. The desktop input
  // tray holds the emoji picker and the mention list (and the plus and
  // whisper menus), so one boundary there covers them; the plus and
  // whisper menus also exist in the mobile composer, so they get both
  // wrappers as boundaries.
  const trayRef = useClickOutside<HTMLDivElement>(() => {
    setShowEmojiPicker(false);
    setShowMentionDropdown(false);
    setShowPlusMenu(false);
    setShowWhisperPicker(false);
  }, showEmojiPicker || showMentionDropdown || showPlusMenu || showWhisperPicker);
  const plusDesktopRef = useRef<HTMLDivElement | null>(null);
  const plusMobileRef = useRef<HTMLDivElement | null>(null);
  useClickOutsideMany([plusDesktopRef, plusMobileRef], () => setShowPlusMenu(false), showPlusMenu);
  const whisperDesktopRef = useRef<HTMLDivElement | null>(null);
  const whisperMobileRef = useRef<HTMLDivElement | null>(null);
  useClickOutsideMany([whisperDesktopRef, whisperMobileRef], () => setShowWhisperPicker(false), showWhisperPicker);
  const [mentionSearchText, setMentionSearchText] = useState('');
  const [mentionStartIndex, setMentionStartIndex] = useState(-1);

  const handleAddReaction = (messageId: string, emoji: string) => {
    setThreads(prev => 
      prev.map(t => {
        if (t.id === activeThreadId) {
          return {
            ...t,
            messages: t.messages.map(m => {
              if (m.id === messageId) {
                const currentReactions = m.reactions || [];
                const existingReaction = currentReactions.find(r => r.emoji === emoji);
                let updatedReactions;
                if (existingReaction) {
                  const userIdx = existingReaction.users.indexOf(user?.name || 'You');
                  if (userIdx > -1) {
                    const updatedUsers = existingReaction.users.filter(u => u !== (user?.name || 'You'));
                    if (updatedUsers.length === 0) {
                      updatedReactions = currentReactions.filter(r => r.emoji !== emoji);
                    } else {
                      updatedReactions = currentReactions.map(r => 
                        r.emoji === emoji ? { ...r, count: r.count - 1, users: updatedUsers } : r
                      );
                    }
                  } else {
                    updatedReactions = currentReactions.map(r => 
                      r.emoji === emoji ? { ...r, count: r.count + 1, users: [...r.users, user?.name || 'You'] } : r
                    );
                  }
                } else {
                  updatedReactions = [...currentReactions, { emoji, count: 1, users: [user?.name || 'You'] }];
                }
                return { ...m, reactions: updatedReactions };
              }
              return m;
            })
          };
        }
        return t;
      })
    );
  };

  const handleTranslateMessage = (messageId: string, originalText: string) => {
    const activeMsg = activeThread?.messages.find(m => m.id === messageId);
    if (activeMsg?.translation) {
      setThreads(prev => 
        prev.map(t => {
          if (t.id === activeThreadId) {
            return {
              ...t,
              messages: t.messages.map(m => m.id === messageId ? { ...m, translation: undefined } : m)
            };
          }
          return t;
        })
      );
      return;
    }

    setTranslatingMessageId(messageId);
    
    setTimeout(() => {
      let translationText = "This is a secure translation of the encrypted text.";
      
      const textLower = originalText.toLowerCase();
      if (textLower.includes("welcome") || textLower.includes("hello")) {
        translationText = "Bienvenido a GiinMeet. Espero que nuestra alineación de hoy sea exitosa.";
      } else if (textLower.includes("perfect") || textLower.includes("great")) {
        translationText = "Perfecto, los nuevos controles flotantes se sienten muy fluidos.";
      } else if (textLower.includes("whiteboard") || textLower.includes("canvas")) {
        translationText = "Dibujaré el esquema en la pizarra colaborativa ahora.";
      } else if (textLower.includes("hola") || textLower.includes("bienvenido")) {
        translationText = "Hello! Welcome to GIIN MEET. Let's start the meeting.";
      } else if (textLower.includes("perfecto") || textLower.includes("bien")) {
        translationText = "Perfect, the new canvas looks amazing on mobile devices.";
      } else {
        if (/[a-zA-Z]/.test(originalText)) {
          translationText = t('chat.translated_securely_decrypted_translati', { v1: originalText });
        } else {
          translationText = `[Translated]: Securely decrypted and translated message contents.`;
        }
      }

      setThreads(prev => 
        prev.map(t => {
          if (t.id === activeThreadId) {
            return {
              ...t,
              messages: t.messages.map(m => m.id === messageId ? { ...m, translation: translationText } : m)
            };
          }
          return t;
        })
      );
      setTranslatingMessageId(null);
    }, 600);
  };

  const handleSpeechMessage = (messageId: string, text: string) => {
    if (!('speechSynthesis' in window)) {
      alert(t('chat.text_to_speech_is_not'));
      return;
    }

    if (speakingMessageId === messageId) {
      window.speechSynthesis.cancel();
      setSpeakingMessageId(null);
      return;
    }

    window.speechSynthesis.cancel();
    
    const cleanedText = text
      .replace(/\[FILE:[^|]+\|[^|]+\|[^\]]+\]/g, "File shared.")
      .replace(/📞 CALL_INVITE:[^:]+:[^:]+:(.+)/g, "Video call invitation from $1")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/\*([^*]+)\*/g, "$1")
      .replace(/`([^`]+)`/g, "$1");

    const utterance = new SpeechSynthesisUtterance(cleanedText);
    
    utterance.onend = () => {
      setSpeakingMessageId(null);
    };

    utterance.onerror = () => {
      setSpeakingMessageId(null);
    };

    setSpeakingMessageId(messageId);
    window.speechSynthesis.speak(utterance);
  };

  useEffect(() => {
    return () => {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const dragStartOffsetRef = useRef({ x: 0, y: 0 });

  const handleHudDragStart = (e: React.MouseEvent | React.TouchEvent) => {
    let clientX, clientY;
    if ('touches' in e) {
      if (e.touches.length === 0) return;
      clientX = e.touches[0].clientX;
      clientY = e.touches[0].clientY;
    } else {
      clientX = e.clientX;
      clientY = e.clientY;
    }

    dragStartOffsetRef.current = {
      x: clientX - hudPosition.x,
      y: clientY - hudPosition.y
    };

    const handleDrag = (moveEvent: MouseEvent | TouchEvent) => {
      let currentX, currentY;
      if ('touches' in moveEvent) {
        if (moveEvent.touches.length === 0) return;
        currentX = moveEvent.touches[0].clientX;
        currentY = moveEvent.touches[0].clientY;
      } else {
        currentX = moveEvent.clientX;
        currentY = moveEvent.clientY;
      }

      setHudPosition({
        x: Math.max(10, Math.min(window.innerWidth - 380, currentX - dragStartOffsetRef.current.x)),
        y: Math.max(10, Math.min(window.innerHeight - 520, currentY - dragStartOffsetRef.current.y))
      });
    };

    const handleDragEnd = () => {
      document.removeEventListener('mousemove', handleDrag);
      document.removeEventListener('mouseup', handleDragEnd);
      document.removeEventListener('touchmove', handleDrag);
      document.removeEventListener('touchend', handleDragEnd);
    };

    document.addEventListener('mousemove', handleDrag);
    document.addEventListener('mouseup', handleDragEnd);
    document.addEventListener('touchmove', handleDrag, { passive: false });
    document.addEventListener('touchend', handleDragEnd);
  };

  const handleVotePoll = async (messageId: string, optionIndex: number) => {
    setThreads(prev => 
      prev.map(t => {
        if (t.id === activeThreadId) {
          return {
            ...t,
            messages: t.messages.map(m => {
              if (m.id === messageId) {
                const match = m.text.match(/^\[POLL:([^|]+)\|(.+)\]$/);
                if (match) {
                  const [, question, optionsRaw] = match;
                  const opts = optionsRaw.split('|').map((opt, idx) => {
                    const [name, countStr] = opt.split(',');
                    let count = parseInt(countStr, 10) || 0;
                    if (idx === optionIndex) {
                      count += 1;
                    }
                    return `${name},${count}`;
                  });
                  const updatedText = `[POLL:${question}|${opts.join('|')}]`;
                  
                  giinApi.sendMessage({
                    thread_id: activeThreadId,
                    sender_name: m.sender,
                    text: updatedText,
                    user_id: user?.id
                  }).catch((err: any) => {
                    console.error("Error updating poll database:", err);
                    setSendError(err?.message || 'Could not save your vote. Please try again.');
                  });
                  
                  return { ...m, text: updatedText };
                }
              }
              return m;
            })
          };
        }
        return t;
      })
    );
  };

  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOption1, setPollOption1] = useState('');
  const [pollOption2, setPollOption2] = useState('');
  const [pollOption3, setPollOption3] = useState('');
  const [pollOption4, setPollOption4] = useState('');

  const handleCreatePoll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pollQuestion.trim() || !pollOption1.trim() || !pollOption2.trim() || !activeThreadId) return;
    if (!user) {
      setSendError('Sign in to send messages. Guests can read, but messaging requires an account.');
      return;
    }
    setSendError(null);

    const options = [pollOption1.trim(), pollOption2.trim()];
    if (pollOption3.trim()) options.push(pollOption3.trim());
    if (pollOption4.trim()) options.push(pollOption4.trim());

    const optionsPayload = options.map(opt => `${opt},0`).join('|');
    const pollPayload = `[POLL:${pollQuestion.trim()}|${optionsPayload}]`;

    setPollQuestion('');
    setPollOption1('');
    setPollOption2('');
    setPollOption3('');
    setPollOption4('');
    setShowCreatePollModal(false);

    const localId = Math.random().toString(36).substr(2, 9);
    try {
      const newMsg: Message = {
        id: localId,
        sender: 'You',
        text: pollPayload,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        self: true
      };

      setThreads(prev => 
        prev.map(t => {
          if (t.id === activeThreadId) {
            return { ...t, messages: [...t.messages, newMsg] };
          }
          return t;
        })
      );

      let dbText = pollPayload;
      if (activeThreadId.startsWith('dm_')) {
        dbText = await encryptMessage(pollPayload, activeThreadId);
      }
      await giinApi.sendMessage({
        thread_id: activeThreadId,
        sender_name: user?.name || 'You',
        text: dbText,
        user_id: user?.id
      });
    } catch (err: any) {
      console.error('Failed to send poll message:', err);
      setThreads(prev =>
        prev.map(t => {
          if (t.id === activeThreadId) {
            return { ...t, messages: t.messages.filter(m => m.id !== localId) };
          }
          return t;
        })
      );
      setSendError(err?.message || 'Could not send the poll. Please check your connection and try again.');
    }
  };

  const handleLaunchDoodle = async () => {
    if (!activeThreadId) return;
    if (!user) {
      setSendError('Sign in to send messages. Guests can read, but messaging requires an account.');
      return;
    }
    setSendError(null);

    const doodleId = `doodle_${Math.random().toString(36).substr(2, 9)}`;
    const doodlePayload = `[DOODLE:${doodleId}]`;

    const localId = Math.random().toString(36).substr(2, 9);
    try {
      const newMsg: Message = {
        id: localId,
        sender: 'You',
        text: doodlePayload,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        self: true
      };

      setThreads(prev => 
        prev.map(t => {
          if (t.id === activeThreadId) {
            return { ...t, messages: [...t.messages, newMsg] };
          }
          return t;
        })
      );

      let dbText = doodlePayload;
      if (activeThreadId.startsWith('dm_')) {
        dbText = await encryptMessage(doodlePayload, activeThreadId);
      }
      await giinApi.sendMessage({
        thread_id: activeThreadId,
        sender_name: user?.name || 'You',
        text: dbText,
        user_id: user?.id
      });
    } catch (err: any) {
      console.error('Failed to send doodle message:', err);
      setThreads(prev =>
        prev.map(t => {
          if (t.id === activeThreadId) {
            return { ...t, messages: t.messages.filter(m => m.id !== localId) };
          }
          return t;
        })
      );
      setSendError(err?.message || 'Could not send the doodle. Please check your connection and try again.');
    }
  };




  // Parity Wave H helpers: store update, server sync, flags, edits,
  // plain-text send to any thread, view-once files, voice notes.
  const updateRichStore = (fn: (prev: RichStore) => RichStore) => {
    setRichStore((prev) => {
      const next = fn(prev);
      saveRichStore(next);
      return next;
    });
  };

  const syncRich = (payload: any) => {
    void giinApi.chatRichnessPost(payload).then((res: any) => {
      if (res?.error === 'NOT_CONFIGURED') setRichNotConfigured(true);
      else if (res?.ok) setRichNotConfigured(false);
    }).catch(() => { /* the on-device copy already saved */ });
  };

  const setFlagValue = (threadId: string, messageId: string, kind: 'pin' | 'star' | 'hide', value: boolean, snapshotText: string, snapshotSender: string, threadName: string, time: string) => {
    const key = richKey(threadId, messageId);
    updateRichStore((prev) => {
      const flags = { ...prev.flags };
      const base: RichFlag = flags[key] || { pinned: false, starred: false, hidden: false, snapshotText, snapshotSender, threadName, time };
      const updated: RichFlag = { ...base, snapshotText, snapshotSender, threadName, time };
      if (kind === 'pin') updated.pinned = value;
      if (kind === 'star') updated.starred = value;
      if (kind === 'hide') updated.hidden = value;
      if (!updated.pinned && !updated.starred && !updated.hidden) delete flags[key];
      else flags[key] = updated;
      return { ...prev, flags };
    });
    syncRich({ action: 'flag', threadId, messageId, kind, value, snapshotText, snapshotSender, threadName });
  };

  const toggleFlag = (m: Message, kind: 'pin' | 'star' | 'hide') => {
    const key = richKey(activeThreadId, m.id);
    const current = richStore.flags[key];
    const nextValue = kind === 'pin' ? !current?.pinned : kind === 'star' ? !current?.starred : !current?.hidden;
    setFlagValue(activeThreadId, m.id, kind, nextValue, plainMessageText(m.text), m.sender, activeThread?.name || '', m.time);
  };

  const postMessageToThread = async (threadId: string, payloadText: string): Promise<boolean> => {
    if (!user) {
      setSendError('Sign in to send messages. Guests can read, but messaging requires an account.');
      return false;
    }
    const localId = Math.random().toString(36).substr(2, 9);
    const newMsg: Message = {
      id: localId,
      sender: 'You',
      text: payloadText,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      self: true
    };
    setThreads(prev =>
      prev.map(t => {
        if (t.id === threadId) {
          return { ...t, messages: [...t.messages, newMsg] };
        }
        return t;
      })
    );
    try {
      let dbText = payloadText;
      if (threadId.startsWith('dm_')) {
        dbText = await encryptMessage(payloadText, threadId);
      }
      await giinApi.sendMessage({
        thread_id: threadId,
        sender_name: user?.name || 'You',
        text: dbText,
        user_id: user?.id
      });
      return true;
    } catch (err: any) {
      setThreads(prev =>
        prev.map(t => {
          if (t.id === threadId) {
            return { ...t, messages: t.messages.filter(m => m.id !== localId) };
          }
          return t;
        })
      );
      setSendError(err?.message || 'Could not send the message. Please check your connection and try again.');
      return false;
    }
  };

  const saveEdit = (m: Message) => {
    const nextText = editDraft.trim();
    if (!nextText) {
      setEditingMessageId(null);
      return;
    }
    const previousText = plainMessageText(m.text);
    const reply = parseReply(m.text);
    const fwd = parseForward(m.text);
    let storedText = nextText;
    if (reply) storedText = buildReplyPayload(reply.parentId, reply.parentSender, reply.parentText, nextText);
    else if (fwd) storedText = buildForwardPayload(fwd.fromSender, nextText);
    if (storedText === m.text) {
      setEditingMessageId(null);
      return;
    }
    const key = richKey(activeThreadId, m.id);
    updateRichStore((prev) => {
      const edits = { ...prev.edits };
      edits[key] = [...(edits[key] || []), { text: previousText, at: new Date().toLocaleString() }];
      return { ...prev, edits, editedText: { ...prev.editedText, [key]: storedText } };
    });
    syncRich({ action: 'edit', threadId: activeThreadId, messageId: m.id, previousText, newText: nextText });
    setThreads(prev =>
      prev.map(t => {
        if (t.id === activeThreadId) {
          return { ...t, messages: t.messages.map(x => x.id === m.id ? { ...x, text: storedText } : x) };
        }
        return t;
      })
    );
    if (/^[0-9a-f-]{36}$/i.test(m.id)) {
      void supabase.from('messages').update({ text: storedText }).eq('id', m.id).then(() => undefined);
    }
    setEditingMessageId(null);
    setEditDraft('');
  };

  const handleViewOnceFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (e.target) e.target.value = '';
    if (!file || !user || !activeThreadId) return;
    if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) {
      setSendError(t('chat.view_once_photo_only'));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      alert(t('chat.file_is_too_large_please'));
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const base64Data = reader.result as string;
      const filePayload = `[FILE:${file.name}|${file.type}|${base64Data}]`;
      await postMessageToThread(activeThreadId, buildViewOncePayload(filePayload));
    };
    reader.readAsDataURL(file);
  };

  const handleVoiceNoteAudio = (dataUrl: string, durationSeconds: number) => {
    if (!activeThreadId) return;
    const payload = `[FILE:voice-note-${durationSeconds}s.webm|audio/webm|${dataUrl}]`;
    void postMessageToThread(activeThreadId, payload);
  };

  // Load the server copy of flags, edits, tasks and scheduled messages
  // once, and merge it into the on-device store. A NOT_CONFIGURED
  // answer only raises the honest setup banner, it never breaks chat.
  useEffect(() => {
    let alive = true;
    void giinApi.chatRichnessList().then((res: any) => {
      if (!alive) return;
      if (res?.ok) {
        setRichNotConfigured(false);
        updateRichStore((prev) => {
          const next: RichStore = { ...prev, flags: { ...prev.flags }, edits: { ...prev.edits }, editedText: { ...prev.editedText }, tasks: [...prev.tasks], scheduled: [...prev.scheduled] };
          (res.flags || []).forEach((f: any) => {
            const key = richKey(f.threadId || '', f.messageId || '');
            const existing = next.flags[key] || { pinned: false, starred: false, hidden: false, snapshotText: f.snapshotText || '', snapshotSender: f.snapshotSender || '', threadName: f.threadName || '', time: '' };
            const updated: RichFlag = { ...existing };
            if (f.kind === 'pin') updated.pinned = true;
            if (f.kind === 'star') updated.starred = true;
            if (f.kind === 'hide') updated.hidden = true;
            updated.snapshotText = f.snapshotText || existing.snapshotText;
            updated.snapshotSender = f.snapshotSender || existing.snapshotSender;
            updated.threadName = f.threadName || existing.threadName;
            next.flags[key] = updated;
          });
          (res.edits || []).forEach((e: any) => {
            const key = richKey(e.threadId || '', e.messageId || '');
            const list = [...(next.edits[key] || [])];
            if (e.previousText && !list.some((x) => x.text === e.previousText)) list.push({ text: e.previousText, at: e.createdAt || '' });
            next.edits[key] = list;
            if (e.newText) next.editedText[key] = e.newText;
          });
          (res.tasks || []).forEach((tk: any) => {
            const mapped: RichTask = { id: tk.id, title: tk.title, assigneeId: tk.assigneeId, assigneeName: tk.assigneeName, threadId: tk.threadId, threadName: tk.threadName, sourceMessageId: tk.sourceMessageId, sourceText: tk.sourceText, sourceSender: tk.sourceSender, dueAt: tk.dueAt || '', status: tk.status === 'done' ? 'done' : 'open', createdAt: tk.createdAt || '', serverSaved: true };
            const idx = next.tasks.findIndex((x) => x.id === mapped.id);
            if (idx >= 0) next.tasks[idx] = mapped;
            else next.tasks.push(mapped);
          });
          (res.scheduled || []).forEach((sc: any) => {
            const mapped: RichScheduled = { id: sc.id, threadId: sc.threadId, threadName: sc.threadName, text: sc.text, sendAt: sc.sendAt, status: sc.status === 'sent' ? 'sent' : sc.status === 'cancelled' ? 'cancelled' : 'pending', createdAt: sc.createdAt || '', serverSaved: true };
            const idx = next.scheduled.findIndex((x) => x.id === mapped.id);
            if (idx >= 0) next.scheduled[idx] = mapped;
            else next.scheduled.push(mapped);
          });
          return next;
        });
      } else if (res?.error === 'NOT_CONFIGURED') {
        setRichNotConfigured(true);
      }
    }).catch(() => { /* the on-device copy already works */ });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Scheduled messages: every 20 seconds, send any that are due. The
  // send only happens while this device is open, the modal says so.
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      const due = richStore.scheduled.filter((item) => item.status === 'pending' && Date.parse(item.sendAt) <= now);
      if (due.length === 0) return;
      due.forEach((item) => {
        void postMessageToThread(item.threadId, item.text).then((sent) => {
          if (!sent) return;
          updateRichStore((prev) => ({ ...prev, scheduled: prev.scheduled.map((x) => x.id === item.id ? { ...x, status: 'sent' } : x) }));
          syncRich({ action: 'schedule-sent', scheduledId: item.id });
        });
      });
    }, 20000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [richStore.scheduled]);

  // Search profiles database for new contact
  const handleSearchContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!queryAdd.trim()) return;

    setSearchStatus('searching');
    try {
      const { data } = await giinApi.searchProfile(queryAdd);
      if (data && data.length > 0) {
        setFoundContacts(data);
        setSearchStatus('found');
      } else {
        setFoundContacts([]);
        setSearchStatus('not_found');
      }
    } catch (err) {
      console.error('Error searching contact:', err);
      setFoundContacts([]);
      setSearchStatus('not_found');
    }
  };

  const handleCreateGroupChat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupNameInput.trim() || !user) return;

    try {
      const { data: newGroup, error: groupErr } = await supabase
        .from('groups')
        .insert({
          name: groupNameInput.trim(),
          creator_id: user.id
        })
        .select()
        .single();

      if (groupErr || !newGroup) {
        throw new Error(groupErr?.message || 'Failed to create group record');
      }

      const membersToInsert = [
        { group_id: newGroup.id, user_id: user.id },
        ...selectedGroupMembers.map(userId => ({
          group_id: newGroup.id,
          user_id: userId
        }))
      ];

      const { error: membersErr } = await supabase
        .from('group_members')
        .insert(membersToInsert);

      if (membersErr) {
        throw membersErr;
      }

      const initials = newGroup.name ? newGroup.name.split(' ').map((n: string) => n[0]).join('').toUpperCase() : 'GP';
      const newThread: ChatThread = {
        id: `group_${newGroup.id}`,
        name: newGroup.name,
        avatar: initials,
        avatarBg: '#10B981',
        isGroup: true,
        status: 'Online',
        unreadCount: 0,
        messages: []
      };

      setThreads(prev => [newThread, ...prev]);
      setActiveThreadId(newThread.id);
      
      setShowCreateGroupModal(false);
      setGroupNameInput('');
      setSelectedGroupMembers([]);
      setToastMessage('Group created successfully!');
      setTimeout(() => setToastMessage(''), 3000);
      setShowConversationMobile(true);
    } catch (err: any) {
      console.error('Failed to create group chat:', err);
      alert(t('chat.failed_to_create_group_chat') + err.message);
    }
  };

  const handleStartChatWithContact = (contact: any) => {
    if (!user) return;
    const dmId = 'dm_' + [user.id, contact.id].sort().join('_');
    const existingThread = threads.find(t => t.id === dmId);
    if (existingThread) {
      setActiveThreadId(existingThread.id);
    } else {
      const initials = contact.name ? contact.name.split(' ').map((n: string) => n[0]).join('').toUpperCase() : 'U';
      let hash = 0;
      for (let i = 0; i < (contact.name || '').length; i++) {
        hash = (contact.name || '').charCodeAt(i) + ((hash << 5) - hash);
      }
      const hue = Math.abs(hash % 360);
      const avatarBg = `hsl(${hue}, 60%, 40%)`;

      const newThread: ChatThread = {
        id: dmId,
        name: contact.name || 'User',
        avatar: contact.avatar_url ? contact.avatar_url : initials,
        avatarBg: avatarBg,
        isGroup: false,
        status: 'Online',
        unreadCount: 0,
        messages: []
      };
      setThreads(prev => {
        if (prev.some(t => t.id === dmId)) return prev;
        return [newThread, ...prev];
      });
      setActiveThreadId(dmId);
    }
    setShowAddContactModal(false);
    setQueryAdd('');
    setSearchStatus('idle');
    setFoundContacts([]);
    setShowConversationMobile(true);
  };

  // Parity Wave I: open a group member's profile (from the member
  // list or from a message sender name). The role comes from the
  // group_members role column when the setup has run; until then the
  // creator is the only role the app can prove.
  const openMemberProfile = (member: any) => {
    const role = groupRoleOf(
      groupRoles[member.id] ? { role: groupRoles[member.id] } : null,
      groupCreatorId,
      member.id,
    );
    setProfileMember({ ...member, role });
  };

  const openMemberProfileByName = (senderName: string) => {
    const found = activeGroupMembers.find((m: any) => m.name === senderName);
    if (found) openMemberProfile(found);
  };

  const dmThreadIdFor = (memberId: string) => (user ? 'dm_' + [user.id, memberId].sort().join('_') : '');

  const myGroupRole: GroupRole = groupRoleOf(
    user && groupRoles[user.id] ? { role: groupRoles[user.id] } : null,
    groupCreatorId,
    user?.id,
  );

  // Generate invitation link for non-registered contacts
  const handleCopyInviteLink = () => {
    const inviteLink = `${window.location.origin}/#/join`;
    const inviteText = t('chat.hey_join_me_on_for', { v1: getLocalBrandName(), v2: inviteLink });
    navigator.clipboard.writeText(inviteText);
    setToastMessage('Invitation copied to clipboard!');
    setTimeout(() => setToastMessage(''), 3000);
  };

  // Handle redirect from Contacts click
  useEffect(() => {
    if (initialTargetContactId && user) {
      // Clear redirect target immediately to prevent race-condition re-triggers
      if (onClearTargetContact) {
        onClearTargetContact();
      }

      const loadRedirect = async () => {
        const dmId = 'dm_' + [user.id, initialTargetContactId].sort().join('_');
        const existingThread = threads.find(t => t.id === dmId);
        if (existingThread) {
          setActiveThreadId(existingThread.id);
          setShowConversationMobile(true);
        } else {
          // Fetch contact details directly by profile ID
          const { data: contact } = await giinApi.getProfile(initialTargetContactId);
          if (contact) {
            const initials = contact.name ? contact.name.split(' ').map((n: string) => n[0]).join('').toUpperCase() : 'U';
            let hash = 0;
            for (let i = 0; i < (contact.name || '').length; i++) {
              hash = (contact.name || '').charCodeAt(i) + ((hash << 5) - hash);
            }
            const avatarBg = `hsl(${Math.abs(hash % 360)}, 60%, 40%)`;

            const newThread: ChatThread = {
              id: dmId,
              name: contact.name || 'User',
              avatar: contact.avatar_url ? contact.avatar_url : initials,
              avatarBg: avatarBg,
              isGroup: false,
              status: 'Online',
              unreadCount: 0,
              messages: []
            };
            setThreads(prev => {
              if (prev.some(t => t.id === dmId)) return prev;
              return [newThread, ...prev];
            });
            setActiveThreadId(dmId);
            setShowConversationMobile(true);
          }
        }
      };
      loadRedirect();
    }
  }, [initialTargetContactId, threads, user, onClearTargetContact]);

  // Load all profiles for Create Group modal checklist
  useEffect(() => {
    const fetchAllProfiles = async () => {
      try {
        const { data } = await supabase
          .from('profiles')
          .select('id, name, email, avatar_url');
        if (data) {
          // Exclude the current user from checklist
          const filtered = data.filter(p => p.id !== user?.id);
          setAllProfilesList(filtered);
        }
      } catch (err) {
        console.error('Error fetching profiles for checklist:', err);
      }
    };
    if (user) {
      fetchAllProfiles();
    }
  }, [user]);

  // Load active group members when activeThreadId changes
  useEffect(() => {
    const fetchGroupMembers = async () => {
      if (!activeThreadId || !activeThreadId.startsWith('group_')) {
        setActiveGroupMembers([]);
        setWhisperTargetUserId('');
        setGroupCreatorId('');
        setGroupRoles({});
        return;
      }
      const groupId = activeThreadId.substring(6);
      try {
        // Query group_members for user IDs first (resilient to foreign key relationship issues)
        const { data: memberRows, error: memberErr } = await supabase
          .from('group_members')
          .select('user_id')
          .eq('group_id', groupId);

        if (memberErr) throw memberErr;

        const userIds = memberRows?.map((m: any) => m.user_id).filter(Boolean) || [];
        if (userIds.length > 0) {
          const { data: profiles, error: profileErr } = await supabase
            .from('profiles')
            .select('id, name, email, avatar_url')
            .in('id', userIds);
            
          if (profileErr) throw profileErr;
          setActiveGroupMembers(profiles || []);
          // Parity Wave I: group creator and admin roles for the member
          // profile and the group settings screen. The role column
          // arrives with giinmeet_parity_group_settings.sql; until then
          // the read fails quietly and everyone reads as a member.
          try {
            const { data: groupRow } = await supabase.from('groups').select('creator_id').eq('id', groupId).maybeSingle();
            if (groupRow?.creator_id) setGroupCreatorId(groupRow.creator_id);
            const { data: roleRows } = await supabase.from('group_members').select('user_id,role').eq('group_id', groupId);
            if (roleRows) {
              const roles: Record<string, GroupRole> = {};
              for (const r of roleRows as any[]) roles[r.user_id] = r.role === 'admin' ? 'admin' : 'member';
              setGroupRoles(roles);
            }
          } catch {
            // Roles stay empty; members still list, admin actions hide.
          }
        } else {
          setActiveGroupMembers([]);
        }
      } catch (err) {
        console.error('Error fetching group members:', err);
        setActiveGroupMembers([]);
      }
    };
    fetchGroupMembers();
  }, [activeThreadId, groupMembersVersion]);

  // Parity Wave I: keep the muted-thread map fresh (local copy plus
  // the server copy when the setup has run) so a muted thread shows
  // its muted marker and stays silent as soon as the setting changes.
  const refreshMuted = () => {
    const next: Record<string, boolean> = {};
    for (const th of threadsRef.current) next[th.id] = isThreadMuted(th.id);
    setMutedThreads(next);
  };

  useEffect(() => {
    refreshMuted();
  }, [threads]);

  useEffect(() => {
    const handler = () => refreshMuted();
    window.addEventListener(THREAD_SETTINGS_CHANGED_EVENT, handler);
    giinApi.listChatSettings().then((res: any) => {
      if (res?.ok && Array.isArray(res.settings)) {
        mergeServerThreadSettings(res.settings);
        refreshMuted();
      }
    }).catch(() => { /* local copy still applies */ });
    return () => window.removeEventListener(THREAD_SETTINGS_CHANGED_EVENT, handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto scroll to bottom
  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [threads]);



  // Load messages from Supabase when activeThreadId changes
  useEffect(() => {
    const loadMessages = async () => {
      if (!activeThreadId) return;
      try {
        const dbMessages = await giinApi.getMessages(activeThreadId);
        if (dbMessages) {
          const decryptedMessages = (await Promise.all(dbMessages.map(async (m: any) => {
            let text = m.text;
            let whisperToId: string | null = null;
            if (activeThreadId.startsWith('dm_')) {
              text = await decryptMessage(m.text, activeThreadId);
            } else if (activeThreadId.startsWith('group_')) {
              const match = text.match(/^\[WHISPER:([^:]+):([\s\S]*)\]$/);
              if (match) {
                const targetId = match[1];
                const whisperCipher = match[2];
                const isSender = m.user_id === user?.id;
                const isTarget = targetId === user?.id;
                if (!isSender && !isTarget) {
                  return null; // hide whisper from other users
                }
                const whisperSeed = [activeThreadId, m.user_id, targetId].sort().join('_');
                text = await decryptMessage(whisperCipher, whisperSeed);
                whisperToId = targetId;
              }
            }
            return {
              id: m.id,
              sender: m.sender_name,
              text: text,
              time: new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              self: m.sender_name === 'You' || !!(user && m.user_id === user.id),
              whisperToId
            };
          }))).filter(Boolean) as Message[];
          
          // Parity Wave K, New 43: save this thread for offline
          // reading, and re-attach any of its messages still
          // waiting in the outbox (they are not on the server yet).
          saveChatSnapshotForThread(activeThreadId, threads.find((th) => th.id === activeThreadId)?.name || activeThreadId, decryptedMessages);
          const waiting = listOutbox()
            .filter((item) => item.threadId === activeThreadId)
            .map((item): Message => ({
              id: item.id,
              sender: item.senderName,
              text: item.displayText,
              time: new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              self: true,
              queued: item.status !== 'failed',
              failed: item.status === 'failed',
            }));
          setThreads(prev =>
            prev.map(t => t.id === activeThreadId ? { ...t, messages: [...decryptedMessages, ...waiting] } : t)
          );
        }
      } catch (err) {
        console.error('Error fetching messages from database:', err);
      }
    };
    
    loadMessages();
  }, [activeThreadId, user]);

  const activeThreadRaw = threads.find(t => t.id === activeThreadId) || threads[0];
  // Parity Wave I: a renamed group or a new group photo saved on this
  // device (before the setup runs) shows here until the server copy loads.
  const activeThread = activeThreadRaw ? (() => {
    const o = getGroupDisplayOverride(activeThreadRaw.id);
    return { ...activeThreadRaw, name: o.name || activeThreadRaw.name, avatar: o.photoUrl || activeThreadRaw.avatar };
  })() : activeThreadRaw;

  // Parity Wave K, New 43: send messages that waited offline,
  // in the order they were written, when the connection comes
  // back. A sent message keeps its place in the thread with the
  // waiting mark cleared; a failed one is marked failed with its
  // reason kept in the outbox for the Offline panel.
  useEffect(() => {
    let cancelled = false;
    const flushQueued = async () => {
      if (!isOnlineNow()) return;
      const result = await flushOutbox(async (item) => {
        await giinApi.sendMessage({
          thread_id: item.threadId,
          sender_name: item.senderName,
          text: item.text,
          user_id: item.userId || undefined,
        });
      });
      if (cancelled) return;
      if (result.sentIds.length > 0) {
        setThreads(prev => prev.map(th => ({ ...th, messages: th.messages.map(m => result.sentIds.includes(m.id) ? { ...m, queued: false, failed: false } : m) })));
      }
      if (result.failedIds.length > 0) {
        setThreads(prev => prev.map(th => ({ ...th, messages: th.messages.map(m => result.failedIds.includes(m.id) ? { ...m, queued: false, failed: true } : m) })));
      }
    };
    flushQueued();
    window.addEventListener('online', flushQueued);
    return () => { cancelled = true; window.removeEventListener('online', flushQueued); };
  }, []);


  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim() || !activeThreadId) return;
    if (!user) {
      setSendError('Sign in to send messages. Guests can read, but messaging requires an account.');
      return;
    }
    setSendError(null);

    // Immediately clear typing status on send
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }
    isCurrentlyTypingRef.current = false;
    if (onSendTypingStatus && activeThreadId) {
      onSendTypingStatus(activeThreadId, false);
    }

    const currentText = chatInput;
    setChatInput('');
    const replyPayload = replyTo ? buildReplyPayload(replyTo.id, replyTo.sender, plainMessageText(replyTo.text), currentText) : currentText;

    let textToSend = replyPayload;
    let whisperToId: string | null = null;
    if (activeThreadId.startsWith('group_') && whisperTargetUserId) {
      const whisperSeed = [activeThreadId, user?.id, whisperTargetUserId].sort().join('_');
      const encryptedInner = await encryptMessage(currentText, whisperSeed);
      textToSend = `[WHISPER:${whisperTargetUserId}:${encryptedInner}]`;
      whisperToId = whisperTargetUserId;
    }

    // The exact text the server gets (encrypted for DMs and
    // whispers) is worked out before the optimistic copy, so the
    // outbox can replay the real send when the message is written
    // offline. Parity Wave K, New 43.
    let dbText = textToSend;
    if (activeThreadId.startsWith('dm_')) {
      dbText = await encryptMessage(textToSend, activeThreadId);
    }
    const offlineNow = !isOnlineNow();
    // Generate unique random string for message ID (used locally before database saves)
    const localId = Math.random().toString(36).substr(2, 9);
    const newMsg: Message = {
      id: localId,
      sender: 'You',
      text: textToSend,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      self: true,
      whisperToId,
      queued: offlineNow,
    };

    setThreads(prev => 
      prev.map(t => {
        if (t.id === activeThreadId) {
          return { ...t, messages: [...t.messages, newMsg] };
        }
        return t;
      })
    );

    // Offline: keep the message visible as waiting to send and
    // queue it in the outbox. It sends on reconnect, in order.
    if (offlineNow) {
      enqueueOfflineMessage({
        id: localId,
        threadId: activeThreadId,
        threadTitle: activeThread?.name || activeThreadId,
        text: dbText,
        displayText: currentText,
        senderName: user?.name || 'You',
        userId: user?.id || undefined,
        createdAt: new Date().toISOString(),
      });
      setWhisperTargetUserId('');
      return;
    }

    // Save user message to Supabase
    try {
      await giinApi.sendMessage({
        thread_id: activeThreadId,
        sender_name: user?.name || 'You',
        text: dbText,
        user_id: user?.id || undefined
      });
      setWhisperTargetUserId('');
      setReplyTo(null);
    } catch (err: any) {
      console.error('Failed to send user message to database:', err);
      // A network failure mid-send is queued, not dropped: the
      // message stays visible as waiting to send and the outbox
      // sends it on reconnect. Any other failure keeps the old
      // behaviour: remove the optimistic copy and say why.
      if (isNetworkError(err) || !isOnlineNow()) {
        reportRequestFailed();
        enqueueOfflineMessage({
          id: localId,
          threadId: activeThreadId,
          threadTitle: activeThread?.name || activeThreadId,
          text: dbText,
          displayText: currentText,
          senderName: user?.name || 'You',
          userId: user?.id || undefined,
          createdAt: new Date().toISOString(),
        });
        setThreads(prev =>
          prev.map(t => {
            if (t.id === activeThreadId) {
              return { ...t, messages: t.messages.map(m => m.id === localId ? { ...m, queued: true, failed: false } : m) };
            }
            return t;
          })
        );
        setSendError(t('offline.send_error_hint'));
        setWhisperTargetUserId('');
        return;
      }
      setThreads(prev =>
        prev.map(t => {
          if (t.id === activeThreadId) {
            return { ...t, messages: t.messages.filter(m => m.id !== localId) };
          }
          return t;
        })
      );
      setSendError(err?.message || 'Could not send the message. Please check your connection and try again.');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user || !activeThreadId) return;

    if (file.size > 5 * 1024 * 1024) {
      alert(t('chat.file_is_too_large_please'));
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const base64Data = reader.result as string;
      const filePayload = `[FILE:${file.name}|${file.type}|${base64Data}]`;

      // Save user message to Supabase
      const localId = Math.random().toString(36).substr(2, 9);
      try {
        let dbText = filePayload;
        if (activeThreadId.startsWith('dm_')) {
          dbText = await encryptMessage(filePayload, activeThreadId);
        }

        // Add locally first for instant feedback
        const newMsg: Message = {
          id: localId,
          sender: 'You',
          text: filePayload,
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          self: true
        };

        setThreads(prev => 
          prev.map(t => {
            if (t.id === activeThreadId) {
              return { ...t, messages: [...t.messages, newMsg] };
            }
            return t;
          })
        );

        await giinApi.sendMessage({
          thread_id: activeThreadId,
          sender_name: user.name || 'You',
          text: dbText,
          user_id: user.id
        });
      } catch (err: any) {
        console.error('Failed to send file attachment:', err);
        setThreads(prev =>
          prev.map(t => {
            if (t.id === activeThreadId) {
              return { ...t, messages: t.messages.filter(m => m.id !== localId) };
            }
            return t;
          })
        );
        setSendError(err?.message || 'Could not send the file. Please check your connection and try again.');
      }
    };
    reader.readAsDataURL(file);
  };

  const renderMessageContent = (text: string, self: boolean, mId: string) => {
    // Parity Wave H, card payloads (reply, forward, sticker, location,
    // contact, event, view-once). Each renders a real card, never a toast.
    const reply = parseReply(text);
    if (reply) {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', minWidth: '200px' }}>
          <button
            type="button"
            onClick={() => {
              const parent = activeThread?.messages.find((x) => x.id === reply.parentId);
              if (parent) setThreadMessage(parent);
            }}
            style={{ display: 'block', textAlign: 'left', padding: '0.4rem 0.6rem', borderRadius: '6px', border: 'none', borderLeft: `3px solid ${self ? 'rgba(255,255,255,0.6)' : 'var(--color-primary)'}`, backgroundColor: self ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.04)', color: 'inherit', cursor: 'pointer', fontSize: '0.75rem' }}
          >
            <span style={{ fontWeight: 700, display: 'block' }}>{reply.parentSender}</span>
            <span style={{ opacity: 0.85 }}>{reply.parentText}</span>
          </button>
          {parseMarkdownText(reply.body)}
        </div>
      );
    }
    const fwd = parseForward(text);
    if (fwd) {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', minWidth: '200px' }}>
          <span style={{ fontSize: '0.7rem', fontWeight: 700, opacity: 0.75 }}>{t('chat.forwarded_from', { v1: fwd.fromSender })}</span>
          {renderMessageContent(fwd.body, self, mId)}
        </div>
      );
    }
    const sticker = parseSticker(text);
    if (sticker) {
      const pack = STICKER_PACKS.find((p) => p.id === sticker.packId);
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', alignItems: 'flex-start' }}>
          <span style={{ padding: '0.75rem 1.1rem', borderRadius: '18px', border: '2px solid var(--color-accent)', backgroundColor: 'rgba(250, 189, 2, 0.12)', color: self ? 'white' : 'var(--text-main)', fontSize: '1.05rem', fontWeight: 800 }}>{sticker.label}</span>
          <span style={{ fontSize: '0.65rem', opacity: 0.7 }}>{pack ? pack.title : sticker.packId}</span>
        </div>
      );
    }
    const loc = parseLocation(text);
    if (loc) {
      const stopped = !!richStore.locationStopped[mId];
      const hasCoords = !Number.isNaN(loc.lat) && !Number.isNaN(loc.lng);
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', minWidth: '220px' }}>
          <span style={{ fontSize: '0.85rem', fontWeight: 700 }}>{loc.label}</span>
          {hasCoords && <span style={{ fontSize: '0.75rem', opacity: 0.8 }}>{loc.lat.toFixed(5)}, {loc.lng.toFixed(5)}</span>}
          <span style={{ fontSize: '0.75rem', opacity: 0.8 }}>{loc.duration === 'pin-once' ? t('chat.location_pin_once') : `${t('chat.share_location')} · ${loc.duration}`}</span>
          {hasCoords && (
            <a href={`https://www.google.com/maps?q=${loc.lat},${loc.lng}`} target="_blank" rel="noopener noreferrer" style={{ fontSize: '0.8rem', fontWeight: 700, color: self ? '#FABD02' : 'var(--color-primary)' }}>{t('chat.open_in_maps')}</a>
          )}
          {loc.duration !== 'pin-once' && !stopped && (
            <button type="button" onClick={() => updateRichStore((prev) => ({ ...prev, locationStopped: { ...prev.locationStopped, [mId]: true } }))} style={{ alignSelf: 'flex-start', background: 'none', border: '1px solid var(--border-color)', borderRadius: '9999px', padding: '0.25rem 0.75rem', fontSize: '0.75rem', cursor: 'pointer', color: 'inherit' }}>{t('chat.stop_sharing')}</button>
          )}
          {stopped && <span style={{ fontSize: '0.75rem', fontWeight: 700 }}>{t('chat.sharing_stopped')}</span>}
        </div>
      );
    }
    const contact = parseContact(text);
    if (contact) {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', minWidth: '220px' }}>
          <span style={{ fontSize: '0.9rem', fontWeight: 700 }}>{contact.name}</span>
          <span style={{ fontSize: '0.8rem', opacity: 0.85 }}>{contact.email}</span>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button type="button" onClick={() => handleStartChatWithContact({ id: contact.id, name: contact.name })} style={{ background: self ? 'white' : 'var(--color-primary)', color: self ? 'var(--color-primary)' : 'white', border: 'none', borderRadius: '9999px', padding: '0.35rem 0.9rem', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}>{t('chat.message_contact')}</button>
            <button type="button" onClick={() => { if (navigator.clipboard) void navigator.clipboard.writeText(contact.email); }} style={{ background: 'none', border: '1px solid var(--border-color)', borderRadius: '9999px', padding: '0.35rem 0.9rem', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer', color: 'inherit' }}>{t('chat.copy_email')}</button>
          </div>
        </div>
      );
    }
    const ev = parseEvent(text);
    if (ev) {
      const startIso = `${ev.date}T${ev.start}:00`;
      const mins = Math.max(15, Math.round((new Date(`${ev.date}T${ev.end}:00`).getTime() - new Date(startIso).getTime()) / 60000));
      const meetingLike = { id: ev.meetingId || 'event', title: ev.title, time: startIso, duration: `${mins} minutes`, passcode: ev.passcode || null };
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', minWidth: '240px' }}>
          <span style={{ fontSize: '0.85rem', fontWeight: 700 }}>{ev.title}</span>
          <span style={{ fontSize: '0.8rem' }}>{ev.date} · {ev.start} - {ev.end}</span>
          {ev.where && <span style={{ fontSize: '0.8rem', opacity: 0.85 }}>{ev.where}</span>}
          {ev.details && <span style={{ fontSize: '0.8rem', opacity: 0.85 }}>{ev.details}</span>}
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {ev.meetingId && (
              <button type="button" onClick={() => onJoinCall?.(ev.meetingId, ev.passcode)} style={{ background: self ? 'white' : 'var(--color-primary)', color: self ? 'var(--color-primary)' : 'white', border: 'none', borderRadius: '9999px', padding: '0.35rem 0.9rem', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}>{t('chat.join_meeting')}</button>
            )}
            <button type="button" onClick={() => window.open(buildGoogleCalendarUrl(meetingLike), '_blank')} style={{ background: 'none', border: '1px solid var(--border-color)', borderRadius: '9999px', padding: '0.35rem 0.9rem', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer', color: 'inherit' }}>{t('chat.add_to_calendar')}</button>
            <button type="button" onClick={() => downloadICS(meetingLike)} style={{ background: 'none', border: '1px solid var(--border-color)', borderRadius: '9999px', padding: '0.35rem 0.9rem', fontSize: '0.8rem', fontWeight: 600, cursor: 'pointer', color: 'inherit' }}>ICS</button>
          </div>
        </div>
      );
    }
    const vo = parseViewOnce(text);
    if (vo) {
      const viewed = !!richStore.viewedOnce[mId];
      const open = viewOnceOpenId === mId;
      if (self) {
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            {renderMessageContent(vo.filePayload, self, mId)}
            <span style={{ fontSize: '0.7rem', fontWeight: 700, opacity: 0.75 }}>{t('chat.view_once_sent')}</span>
          </div>
        );
      }
      if (viewed && !open) {
        return <span style={{ fontSize: '0.85rem', fontStyle: 'italic', opacity: 0.8 }}>{t('chat.view_once_viewed')}</span>;
      }
      if (!open) {
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', minWidth: '200px' }}>
            <span style={{ fontSize: '0.85rem', fontWeight: 700 }}>{t('chat.view_once_photo')}</span>
            <button
              type="button"
              onClick={() => {
                setViewOnceOpenId(mId);
                updateRichStore((prev) => ({ ...prev, viewedOnce: { ...prev.viewedOnce, [mId]: true } }));
                syncRich({ action: 'view-once', threadId: activeThreadId, messageId: mId });
              }}
              style={{ background: self ? 'white' : 'var(--color-primary)', color: self ? 'var(--color-primary)' : 'white', border: 'none', borderRadius: '9999px', padding: '0.45rem 1rem', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}
            >
              {t('chat.view_once_open')}
            </button>
            <span style={{ fontSize: '0.7rem', opacity: 0.75 }}>{t('chat.view_once_note')}</span>
          </div>
        );
      }
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {renderMessageContent(vo.filePayload, self, mId)}
          <button type="button" onClick={() => setViewOnceOpenId(null)} style={{ alignSelf: 'flex-start', background: 'none', border: '1px solid var(--border-color)', borderRadius: '9999px', padding: '0.25rem 0.75rem', fontSize: '0.75rem', cursor: 'pointer', color: 'inherit' }}>{t('chat.view_once_viewed')}</button>
        </div>
      );
    }
    // Check for call invite card log
    const callInviteRegex = /^📞 CALL_INVITE:([^:]+):([^:]+):(.+)$/;
    const inviteMatch = text.match(callInviteRegex);
    // Parity Wave B (Calls): a call link card, Join opens the link
    // gate (passcode and expiry enforced there), never the raw join.
    const callLinkRegex = /^📞 CALL_LINK:([^:]+):(.+)$/;
    const linkMatch = text.match(callLinkRegex);
    
    // Check for inline calendar meeting invite card
    const meetInviteRegex = /^\[MEET_INVITE:([^|]*)\|([^|]*)\|([^|]*)\|([^|]*)\|([^|]*)\]$/;
    const meetInviteMatch = text.match(meetInviteRegex);
    if (meetInviteMatch) {
      const [, agenda, date, time, meetingId, passcode] = meetInviteMatch;
      return (
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '0.75rem',
          padding: '0.5rem 0.25rem',
          minWidth: '260px',
          color: self ? 'white' : 'var(--text-main)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{
              width: '38px',
              height: '38px',
              borderRadius: '10px',
              backgroundColor: self ? 'rgba(255,255,255,0.15)' : 'rgba(var(--color-primary-rgb), 0.1)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: self ? 'white' : 'var(--color-primary)'
            }}>
              <Calendar size={20} />
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <span style={{ fontSize: '0.65rem', fontWeight: 700, color: self ? 'rgba(255,255,255,0.75)' : 'var(--color-primary)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                {t('chat.calendar_invitation')}
              </span>
              <h4 style={{ fontSize: '0.85rem', fontWeight: 700, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={agenda}>
                {agenda}
              </h4>
            </div>
          </div>

          <div style={{
            fontSize: '0.75rem',
            padding: '0.5rem',
            borderRadius: '6px',
            backgroundColor: self ? 'rgba(255,255,255,0.08)' : 'rgba(0, 0, 0, 0.03)',
            border: '1px solid var(--border-color)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.25rem'
          }}>
            <div><strong>Date:</strong> {date}</div>
            <div><strong>Time:</strong> {time}</div>
            <div style={{ fontSize: '0.65rem', color: self ? 'rgba(255,255,255,0.6)' : 'var(--text-muted)' }}>
              Meeting ID: {meetingId.substring(0, 8)}...
            </div>
          </div>

          <button
            type="button"
            onClick={() => onJoinCall?.(meetingId, passcode)}
            className="premium-btn premium-btn-primary"
            style={{
              width: '100%',
              height: '32px',
              justifyContent: 'center',
              fontSize: '0.75rem',
              fontWeight: 700,
              backgroundColor: self ? 'white' : 'var(--color-primary)',
              color: self ? 'var(--color-primary)' : 'white',
              border: 'none',
              borderRadius: '999px',
              cursor: 'pointer'
            }}
          >
            {t('chat.join_video_call')}
          </button>
        </div>
      );
    }
    
    // Check for inline sketch doodle card
    const doodleRegex = /^\[DOODLE:([^\]]+)\]$/;
    const doodleMatch = text.match(doodleRegex);
    if (doodleMatch) {
      const [, channelId] = doodleMatch;
      return <DoodleSketchpad channelId={channelId} self={self} />;
    }
    
    // Check for interactive poll card
    const pollRegex = /^\[POLL:([^|]+)\|(.+)\]$/;
    const pollMatch = text.match(pollRegex);
    if (pollMatch) {
      const [, question, optionsRaw] = pollMatch;
      const options = optionsRaw.split('|').map((opt, idx) => {
        const [name, countStr] = opt.split(',');
        return { name, count: parseInt(countStr, 10) || 0, index: idx };
      });
      const totalVotes = options.reduce((sum, o) => sum + o.count, 0);

      return (
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '0.75rem',
          padding: '0.5rem 0.25rem',
          minWidth: '260px',
          textAlign: 'left'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span style={{ fontSize: '1.25rem' }}>📊</span>
            <h4 style={{ fontSize: '0.9rem', fontWeight: 700, margin: 0, color: self ? 'white' : 'var(--text-main)' }}>
              {question}
            </h4>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {options.map((opt) => {
              const pct = totalVotes > 0 ? Math.round((opt.count / totalVotes) * 100) : 0;
              return (
                <button
                  key={opt.index}
                  type="button"
                  onClick={() => handleVotePoll(mId, opt.index)}
                  style={{
                    position: 'relative',
                    width: '100%',
                    padding: '0.5rem 0.75rem',
                    borderRadius: '6px',
                    border: '1px solid var(--border-color)',
                    background: self ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.02)',
                    color: self ? 'white' : 'var(--text-main)',
                    textAlign: 'left',
                    cursor: 'pointer',
                    overflow: 'hidden',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: '0.8rem',
                    transition: 'all 0.15s ease'
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.borderColor = 'var(--color-primary)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor = 'var(--border-color)';
                  }}
                >
                  <div style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    bottom: 0,
                    width: `${pct}%`,
                    backgroundColor: self ? 'rgba(255, 255, 255, 0.12)' : 'rgba(var(--color-secondary-rgb), 0.12)',
                    transition: 'width 0.3s ease',
                    zIndex: 0
                  }} />
                  <span style={{ zIndex: 1, fontWeight: 600 }}>{opt.name}</span>
                  <span style={{ zIndex: 1, color: self ? 'rgba(255,255,255,0.85)' : 'var(--text-muted)', fontSize: '0.75rem' }}>
                    {opt.count} votes ({pct}%)
                  </span>
                </button>
              );
            })}
          </div>
          <span style={{ fontSize: '0.7rem', color: self ? 'rgba(255,255,255,0.75)' : 'var(--text-muted)', textAlign: 'right' }}>
            Total votes: {totalVotes}
          </span>
        </div>
      );
    }
    if (inviteMatch) {
      const [, meetingId, passcode, callerName] = inviteMatch;
      return (
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '0.75rem',
          padding: '0.5rem 0.25rem',
          minWidth: '240px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{
              width: '38px',
              height: '38px',
              borderRadius: '50%',
              backgroundColor: self ? 'rgba(250, 189, 2, 0.2)' : 'rgba(16, 185, 129, 0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: self ? '#FABD02' : '#10B981',
              fontSize: '1.25rem',
              animation: 'pulse-ring 2s infinite'
            }}>
              📞
            </div>
            <div>
              <h4 style={{ fontSize: '0.85rem', fontWeight: 700, margin: 0, color: self ? 'white' : 'var(--text-main)' }}>
                {self ? 'Outgoing Video Call' : t('chat.incoming_call_from', { v1: callerName })}
              </h4>
              <span style={{ fontSize: '0.7rem', color: self ? 'rgba(255,255,255,0.7)' : 'var(--text-muted)' }}>
                {t('chat.video_call')}
              </span>
            </div>
          </div>
          <button 
            onClick={() => {
              if (onJoinCall) {
                onJoinCall(meetingId, passcode);
              }
            }}
            className="premium-btn premium-btn-accent"
            style={{
              padding: '0.4rem 1rem',
              fontSize: '0.8rem',
              width: '100%',
              justifyContent: 'center',
              fontWeight: 700,
              gap: '0.4rem'
            }}
          >
            <Video size={14} />
            <span>{t('chat.join_video_call')}</span>
          </button>
        </div>
      );
    }

    if (linkMatch) {
      const [, code, linkTitle] = linkMatch;
      return (
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '0.75rem',
          padding: '0.5rem 0.25rem',
          minWidth: '240px'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{
              width: '38px',
              height: '38px',
              borderRadius: '50%',
              backgroundColor: self ? 'rgba(250, 189, 2, 0.2)' : 'rgba(16, 185, 129, 0.15)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: self ? '#FABD02' : '#10B981',
              fontSize: '1.25rem'
            }}>
              📞
            </div>
            <div>
              <h4 style={{ fontSize: '0.85rem', fontWeight: 700, margin: 0, color: self ? 'white' : 'var(--text-main)' }}>
                {linkTitle}
              </h4>
              <span style={{ fontSize: '0.7rem', color: self ? 'rgba(255,255,255,0.7)' : 'var(--text-muted)' }}>
                {t('chat.call_link_card')}
              </span>
            </div>
          </div>
          <button
            onClick={() => { if (onJoinCallLink) onJoinCallLink(code); }}
            className="premium-btn premium-btn-accent"
            style={{
              padding: '0.4rem 1rem',
              fontSize: '0.8rem',
              width: '100%',
              justifyContent: 'center',
              fontWeight: 700,
              gap: '0.4rem'
            }}
          >
            <Video size={14} />
            <span>{t('chat.join_video_call')}</span>
          </button>
        </div>
      );
    }

    const fileRegex = /^\[FILE:([^|]+)\|([^|]+)\|(.+)\]$/;
    const match = text.match(fileRegex);

    if (match) {
      const [, fileName, fileType, fileData] = match;

      if (fileType.startsWith('image/')) {
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.25rem' }}>
            <div style={{ borderRadius: '8px', overflow: 'hidden', border: '1px solid var(--border-color)', maxHeight: '200px', maxWidth: '300px' }}>
              <img 
                src={fileData} 
                alt={fileName} 
                style={{ width: '100%', height: '100%', objectFit: 'cover', cursor: 'pointer', transition: 'transform 0.2s' }} 
                onClick={() => {
                  const w = window.open();
                  if (w) w.document.write(t('chat.img_src_style_max', { v1: fileData }));
                }}
                onMouseEnter={(e) => e.currentTarget.style.transform = 'scale(1.05)'}
                onMouseLeave={(e) => e.currentTarget.style.transform = 'scale(1)'}
              />
            </div>
            <a 
              href={fileData} 
              download={fileName} 
              style={{ fontSize: '0.75rem', color: self ? '#FABD02' : 'var(--color-primary)', textDecoration: 'underline', fontWeight: 600 }}
            >
              📥 Download {fileName}
            </a>
          </div>
        );
      } else if (fileType.startsWith('video/')) {
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.25rem' }}>
            <video 
              src={fileData} 
              controls 
              style={{ maxWidth: '300px', borderRadius: '8px', border: '1px solid var(--border-color)' }} 
            />
            <a 
              href={fileData} 
              download={fileName} 
              style={{ fontSize: '0.75rem', color: self ? '#FABD02' : 'var(--color-primary)', textDecoration: 'underline', fontWeight: 600 }}
            >
              📥 Download {fileName}
            </a>
          </div>
        );
      } else if (fileType.startsWith('audio/')) {
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.25rem' }}>
            <audio 
              src={fileData} 
              controls 
              style={{ maxWidth: '260px' }} 
            />
            <a 
              href={fileData} 
              download={fileName} 
              style={{ fontSize: '0.75rem', color: self ? '#FABD02' : 'var(--color-primary)', textDecoration: 'underline', fontWeight: 600 }}
            >
              📥 Download {fileName}
            </a>
          </div>
        );
      } else if (fileType === 'application/pdf' || fileName.toLowerCase().endsWith('.pdf')) {
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.25rem', width: '280px' }}>
            <div style={{ border: '1px solid var(--border-color)', borderRadius: '8px', overflow: 'hidden', height: '200px', backgroundColor: '#1E293B' }}>
              <object 
                data={fileData} 
                type="application/pdf" 
                style={{ width: '100%', height: '100%', border: 'none' }}
              >
                <div style={{ padding: '2rem', textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  {t('chat.pdf_preview_is_not_supported')}
                </div>
              </object>
            </div>
            <a 
              href={fileData} 
              download={fileName} 
              style={{ fontSize: '0.75rem', color: self ? '#FABD02' : 'var(--color-primary)', textDecoration: 'underline', fontWeight: 600 }}
            >
              📄 Open/Download {fileName}
            </a>
          </div>
        );
      } else {
        return (
          <div style={{ 
            display: 'flex', 
            alignItems: 'center', 
            gap: '0.75rem', 
            padding: '0.75rem', 
            borderRadius: '8px', 
            border: self ? '1px solid rgba(255,255,255,0.2)' : '1px solid var(--border-color)', 
            backgroundColor: self ? 'rgba(255,255,255,0.1)' : 'var(--bg-card)',
            marginTop: '0.25rem',
            minWidth: '220px'
          }}>
            <div style={{ 
              width: '40px', 
              height: '40px', 
              borderRadius: '6px', 
              backgroundColor: self ? 'rgba(250,189,2,0.2)' : 'rgba(0,32,91,0.1)', 
              color: self ? '#FABD02' : 'var(--color-primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '1.25rem',
              fontWeight: 700
            }}>
              📄
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ 
                fontSize: '0.8rem', 
                fontWeight: 600, 
                color: self ? 'white' : 'var(--text-main)', 
                margin: 0, 
                whiteSpace: 'nowrap', 
                overflow: 'hidden', 
                textOverflow: 'ellipsis' 
              }}>
                {fileName}
              </p>
              <a 
                href={fileData} 
                download={fileName} 
                style={{ 
                  fontSize: '0.7rem', 
                  color: self ? '#FABD02' : 'var(--color-secondary)', 
                  textDecoration: 'underline',
                  fontWeight: 600
                }}
              >
                {t('chat.download_document')}
              </a>
            </div>
          </div>
        );
      }
    }

    return parseMarkdownText(text);
  };

  const handleAddEmoji = (emoji: string) => {
    setChatInput(prev => prev + emoji);
    setShowEmojiPicker(false);
  };

  const pinnedInThread = Object.entries(richStore.flags).filter(([key, f]) => f.pinned && key.startsWith(`${activeThreadId}::`));

  const filteredThreads = threads.filter(t => 
    t.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns: showRightPanel && activeThread && !isPoppedOut ? '320px 1fr 280px' : isPoppedOut ? '320px' : '320px 1fr',
      gap: '1.5rem',
      height: 'calc(100vh - 120px)',
      animation: 'slide-in var(--transition-normal)',
      transition: 'grid-template-columns var(--transition-normal)'
    }} className="grid-2">
      
      {/* Sidebar List */}
      <div className={`glass-panel ${showConversationMobile ? 'mobile-hidden' : ''}`} style={{ padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem', height: '100%' }}>
        <div className="flex-between">
          <h2 style={{ fontSize: '1.4rem', fontFamily: 'var(--font-heading)' }}>{t('chat.conversations')}</h2>
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
            <button 
              onClick={() => {
                setGroupNameInput('');
                setSelectedGroupMembers([]);
                setShowCreateGroupModal(true);
              }}
              title={t('chat.create_group_chat')}
              style={{ background: 'none', border: 'none', color: 'var(--color-primary)', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
            >
              <Users size={20} />
            </button>
            <button 
              onClick={() => setShowAddContactModal(true)}
              title={t('chat.start_direct_chat')}
              style={{ background: 'none', border: 'none', color: 'var(--color-secondary)', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
            >
              <PlusCircle size={20} />
            </button>
            <button
              onClick={() => setShowStarred(true)}
              title={t('chat.starred_messages')}
              style={{ background: 'none', border: 'none', color: '#FABD02', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
            >
              <Star size={20} />
            </button>
            <button
              onClick={() => setShowTasksList(true)}
              title={t('chat.tasks_from_messages')}
              style={{ background: 'none', border: 'none', color: 'var(--color-primary)', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
            >
              <ClipboardList size={20} />
            </button>
            <button
              onClick={() => setShowScheduledList(true)}
              title={t('chat.scheduled_messages')}
              style={{ background: 'none', border: 'none', color: 'var(--color-secondary)', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
            >
              <Clock size={20} />
            </button>
          </div>
        </div>

        {/* Search */}
        <div style={{ position: 'relative' }}>
          <Search size={18} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
          <input 
            type="text" 
            placeholder={t('chat.search_conversations')} 
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="premium-input"
            style={{ paddingLeft: '2.5rem' }}
          />
        </div>

        {/* Chat Thread List */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.75rem 1rem 0.35rem' }}>
            <span style={{ fontSize: '0.7rem', fontWeight: 700, letterSpacing: '0.08em', color: 'var(--text-muted)' }}>RECENT</span>
            <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{threads.length} {threads.length === 1 ? 'chat' : 'chats'}</span>
          </div>
        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {filteredThreads.map(t => {
            const lastMsg = t.messages[t.messages.length - 1];
            const typingUsers = getTypingUsersInThread(t.id);
            const isTyping = typingUsers.length > 0;
            const displayOverride = getGroupDisplayOverride(t.id);
            const displayName = displayOverride.name || t.name;
            const displayAvatar = displayOverride.photoUrl || t.avatar;
            
            return (
              <div 
                key={t.id}
                onClick={() => {
                  setActiveThreadId(t.id);
                  setShowConversationMobile(true);
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  padding: '0.75rem',
                  borderRadius: 'var(--radius-md)',
                  backgroundColor: activeThreadId === t.id ? 'rgba(112, 130, 190, 0.12)' : 'transparent',
                  border: activeThreadId === t.id ? '1px solid var(--color-secondary)' : '1px solid transparent',
                  cursor: 'pointer',
                  transition: 'all var(--transition-fast)'
                }}
              >
                <div style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '50%',
                  backgroundColor: t.avatarBg,
                  color: 'white',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 600,
                  fontSize: '0.9rem',
                  marginRight: '0.75rem',
                  overflow: 'hidden',
                  flexShrink: 0
                }}>
                  {displayAvatar && (displayAvatar.startsWith('http') || displayAvatar.startsWith('data:image')) ? (
                    <img src={displayAvatar} alt={displayName} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    displayAvatar
                  )}
                </div>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="flex-between" style={{ marginBottom: '0.15rem' }}>
                    <span style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-main)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{displayName}</span>
                      {mutedThreads[t.id] ? <span title={mutedThreadTitle} style={{ display: 'flex' }}><BellOff size={13} color="var(--text-muted)" /></span> : null}
                    </span>
                    <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                      {lastMsg ? lastMsg.time : ''}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                    <p style={{ 
                      fontSize: '0.8rem', 
                      color: isTyping ? '#10B981' : 'var(--text-muted)', 
                      fontWeight: isTyping ? 600 : 400,
                      whiteSpace: 'nowrap', 
                      overflow: 'hidden', 
                      textOverflow: 'ellipsis',
                      flex: 1,
                      display: 'flex',
                      alignItems: 'center',
                      gap: '2px'
                    }}>
                      {isTyping ? (
                        <>
                          <span>typing</span>
                          <span className="typing-dots-slow">...</span>
                        </>
                      ) : (
                        lastMsg ? `${lastMsg.sender}: ${lastMsg.text}` : 'No messages'
                      )}
                    </p>
                    {t.unreadCount && t.unreadCount > 0 ? (
                      <span className="badge-pulse-red" style={{
                        backgroundColor: '#EF4444',
                        color: 'white',
                        fontSize: '0.7rem',
                        fontWeight: 'bold',
                        padding: '0.15rem 0.4rem',
                        borderRadius: '9999px',
                        minWidth: '18px',
                        height: '18px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        lineHeight: 1,
                        flexShrink: 0
                      }}>
                        {t.unreadCount}
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Main Conversation Window */}
      {!isPoppedOut && (
        <div className={`glass-panel ${!showConversationMobile ? 'mobile-hidden' : ''}`} style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
        {activeThread ? (
          <>
            {/* Chat Room Header */}
            <div style={{
              padding: '1.25rem 2rem',
              borderBottom: '1px solid var(--border-color)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              backgroundColor: 'rgba(var(--color-primary-rgb), 0.02)',
              boxShadow: '0 1px 8px rgba(0,0,0,0.04)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <button
                  className="mobile-only-back"
                  onClick={() => setShowConversationMobile(false)}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--text-main)',
                    cursor: 'pointer',
                    display: 'none',
                    alignItems: 'center',
                    padding: '0.25rem'
                  }}
                >
                  <ArrowLeft size={20} />
                </button>
                <div style={{
                  width: '44px',
                  height: '44px',
                  borderRadius: '50%',
                  backgroundColor: activeThread.avatarBg,
                  color: 'white',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 700,
                  overflow: 'hidden',
                  flexShrink: 0
                }}>
                  {activeThread.avatar && (activeThread.avatar.startsWith('http') || activeThread.avatar.startsWith('data:image')) ? (
                    <img src={activeThread.avatar} alt={activeThread.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    activeThread.avatar
                  )}
                </div>
                <div>
                  <h3 style={{ fontSize: '1.05rem', fontFamily: 'var(--font-heading)', display: 'flex', alignItems: 'center', gap: '6px' }}>{activeThread.name} {mutedThreads[activeThread.id] ? <span title={mutedThreadTitle} style={{ display: 'flex' }}><BellOff size={15} color="var(--text-muted)" /></span> : null}</h3>
                  <span style={{ fontSize: '0.75rem', color: '#10B981', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                    <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#10B981' }} />
                    <span>{activeThread.isGroup ? 'Group Active' : 'Online'}</span>
                  </span>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <div style={{ position: 'relative' }}>
                  <button
                    onClick={() => setCallMenuOpen((open) => !open)}
                    aria-haspopup="true"
                    aria-expanded={callMenuOpen}
                    className="premium-btn premium-btn-primary"
                    style={{ padding: '0.45rem 1rem', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '4px' }}
                  >
                    <Video size={16} />
                    <span className="room-header-btn-text">{t('chat.call_menu')}</span>
                    <ChevronDown size={14} />
                  </button>
                  {callMenuOpen && (
                    <>
                      <div onClick={() => setCallMenuOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 40 }} />
                      <div style={{
                        position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 50, minWidth: '230px',
                        backgroundColor: 'var(--bg-card)', border: '1px solid var(--border-color)', borderRadius: '12px',
                        boxShadow: 'var(--shadow-premium)', padding: '0.35rem', display: 'flex', flexDirection: 'column'
                      }}>
                        <button onClick={() => { setCallMenuOpen(false); onStartMeeting(t('chat.voice_call', { v1: activeThread.name }), activeThread.id, false); }} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', width: '100%', textAlign: 'left', background: 'none', border: 'none', borderRadius: '8px', padding: '0.6rem 0.75rem', cursor: 'pointer', color: 'var(--text-main)', fontSize: '0.9rem' }}>
                          <Phone size={16} /> {t('chat.call_menu_voice_call')}
                        </button>
                        <button onClick={() => { setCallMenuOpen(false); onStartMeeting(t('chat.video_meet', { v1: activeThread.name }), activeThread.id, true); }} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', width: '100%', textAlign: 'left', background: 'none', border: 'none', borderRadius: '8px', padding: '0.6rem 0.75rem', cursor: 'pointer', color: 'var(--text-main)', fontSize: '0.9rem' }}>
                          <Video size={16} /> {t('chat.call_menu_video_call')}
                        </button>
                        <button onClick={() => { setCallMenuOpen(false); setCallPickerOpen(true); }} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', width: '100%', textAlign: 'left', background: 'none', border: 'none', borderRadius: '8px', padding: '0.6rem 0.75rem', cursor: 'pointer', color: 'var(--text-main)', fontSize: '0.9rem' }}>
                          <Users size={16} /> {t('chat.call_menu_select_people')}
                        </button>
                        <button onClick={() => { setCallMenuOpen(false); if (onOpenCallLink) onOpenCallLink(activeThread); }} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', width: '100%', textAlign: 'left', background: 'none', border: 'none', borderRadius: '8px', padding: '0.6rem 0.75rem', cursor: 'pointer', color: 'var(--text-main)', fontSize: '0.9rem' }}>
                          <ExternalLink size={16} /> {t('chat.call_menu_send_link')}
                        </button>
                        <button onClick={() => { setCallMenuOpen(false); if (onScheduleCall) onScheduleCall(activeThread); }} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', width: '100%', textAlign: 'left', background: 'none', border: 'none', borderRadius: '8px', padding: '0.6rem 0.75rem', cursor: 'pointer', color: 'var(--text-main)', fontSize: '0.9rem' }}>
                          <Calendar size={16} /> {t('chat.call_menu_schedule')}
                        </button>
                      </div>
                    </>
                  )}
                </div>
                {callPickerOpen && user && (
                  <CallPeoplePicker
                    userId={user.id}
                    domain={user.domain}
                    title={t('calls.select_people_to_call')}
                    onClose={() => setCallPickerOpen(false)}
                    onConfirm={(people, isVideo) => {
                      setCallPickerOpen(false);
                      const names = people.map((p) => p.name);
                      const title = names.length === 1 ? t('chat.video_meet', { v1: names[0] }) : t('calls.group_call_with', { v1: names.join(', ') });
                      if (onStartGroupCall) onStartGroupCall(title, people.map((p) => p.id), names, isVideo, activeThread.id);
                      else onStartMeeting(title, activeThread.id, isVideo);
                    }}
                  />
                )}
                <button
                  onClick={() => setShowAiHelper(true)}
                  title={t('chat.ai_helper')}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--color-accent)',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center'
                  }}
                >
                  <Sparkles size={18} />
                </button>
                <button 
                  onClick={() => setIsPoppedOut(!isPoppedOut)}
                  title={isPoppedOut ? "Dock Conversation" : "Pop Out Floating HUD"}
                  style={{ 
                    background: 'none', 
                    border: 'none', 
                    color: isPoppedOut ? 'var(--color-accent)' : 'var(--text-muted)', 
                    cursor: 'pointer',
                    transition: 'all 0.2s',
                    display: 'flex',
                    alignItems: 'center'
                  }}
                >
                  {isPoppedOut ? <Minimize2 size={18} /> : <ExternalLink size={18} />}
                </button>
                <button
                  onClick={() => setShowChatSettings(true)}
                  title={t('chatset.title')}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: showChatSettings ? 'var(--color-primary)' : 'var(--text-muted)',
                    cursor: 'pointer',
                    transition: 'color 0.2s',
                    display: 'flex',
                    alignItems: 'center'
                  }}
                >
                  <Settings size={20} />
                </button>
                <button 
                  onClick={() => setShowRightPanel(!showRightPanel)}
                  title={t('chat.conversation_details_shared_files')}
                  style={{ 
                    background: 'none', 
                    border: 'none', 
                    color: showRightPanel ? 'var(--color-primary)' : 'var(--text-muted)', 
                    cursor: 'pointer',
                    transition: 'color 0.2s',
                    display: 'flex',
                    alignItems: 'center'
                  }}
                >
                  <MoreVertical size={20} />
                </button>
              </div>
            </div>

            {/* Messaging Logs Area */}
            <div style={{ flex: 1, padding: '1.5rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              
              <div style={{ textAlign: 'center', margin: '0.5rem 0' }}>
                <span style={{ 
                  fontSize: '0.75rem', 
                  color: 'var(--text-muted)', 
                  backgroundColor: 'rgba(var(--color-secondary-rgb), 0.1)', 
                  padding: '0.25rem 0.75rem',
                  borderRadius: '9999px',
                  border: '1px solid var(--border-color)'
                }}>
                  {t('chat.messages_are_encrypted_in_transit')}
                </span>
              </div>

              {richNotConfigured && (
                <div style={{ textAlign: 'center', margin: '0.25rem 0' }}>
                  <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', backgroundColor: 'rgba(250, 189, 2, 0.08)', padding: '0.25rem 0.75rem', borderRadius: '9999px', border: '1px solid rgba(250, 189, 2, 0.35)' }}>
                    {t('chat.richness_setup_note')}
                  </span>
                </div>
              )}

              {pinnedInThread.length > 0 && (
                <div style={{ textAlign: 'center', margin: '0.25rem 0' }}>
                  <button
                    type="button"
                    onClick={() => setShowPinned(true)}
                    style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--color-primary)', backgroundColor: 'rgba(var(--color-primary-rgb), 0.08)', padding: '0.35rem 0.9rem', borderRadius: '9999px', border: '1px solid var(--border-color)', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                  >
                    <Pin size={12} />
                    <span>{t('chat.pinned_messages')} · {pinnedInThread.length}</span>
                  </button>
                </div>
              )}

              {activeThread.messages.map((m) => {
                const flagKey = richKey(activeThreadId, m.id);
                const meta = richStore.flags[flagKey];
                const msgEdits = richStore.edits[flagKey] || [];
                const shownText = richStore.editedText[flagKey] || m.text;
                const replyTotal = replyCount(activeThread.messages, m.id);
                return (
                <div
                  key={m.id}
                  onMouseEnter={() => setHoveredMessageId(m.id)}
                  onMouseLeave={() => setHoveredMessageId(null)}
                  style={{
                    alignSelf: m.self ? 'flex-end' : 'flex-start',
                    maxWidth: '65%',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: m.self ? 'flex-end' : 'flex-start',
                    position: 'relative',
                    padding: '0.25rem 0'
                  }}
                >
                  {meta?.hidden ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', padding: '0.75rem 1rem', borderRadius: '16px', border: '1px dashed var(--border-color)', backgroundColor: 'var(--bg-app)', fontSize: '0.85rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                      <span>{t('chat.message_hidden')}</span>
                      <span style={{ fontSize: '0.75rem', fontStyle: 'normal' }}>{t('chat.message_hidden_note')}</span>
                      <button type="button" onClick={() => toggleFlag(m, 'hide')} style={{ alignSelf: 'flex-start', background: 'none', border: '1px solid var(--border-color)', borderRadius: '9999px', padding: '0.25rem 0.75rem', fontSize: '0.75rem', cursor: 'pointer', color: 'var(--text-main)', fontStyle: 'normal' }}>{t('chat.unhide_message')}</button>
                    </div>
                  ) : (
                  <>
                  {menuMessageId === m.id && (
                    <div style={{
                      position: 'absolute',
                      top: '18px',
                      left: m.self ? 'auto' : '10px',
                      right: m.self ? '10px' : 'auto',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.15rem',
                      backgroundColor: 'var(--bg-card)',
                      border: '1px solid var(--border-color)',
                      borderRadius: '10px',
                      padding: '0.4rem',
                      boxShadow: 'var(--shadow-lg)',
                      zIndex: 30,
                      minWidth: '170px'
                    }}>
                      <button type="button" onClick={() => { setReplyTo(m); setMenuMessageId(null); }} className="plus-menu-item"><Reply size={14} /><span>{t('chat.reply')}</span></button>
                      <button type="button" onClick={() => { setForwardMessage(m); setMenuMessageId(null); }} className="plus-menu-item"><Forward size={14} /><span>{t('chat.forward')}</span></button>
                      <button type="button" onClick={() => { setThreadMessage(m); setMenuMessageId(null); }} className="plus-menu-item"><MessageSquare size={14} /><span>{t('chat.view_thread')}</span></button>
                      <button type="button" onClick={() => { toggleFlag(m, 'pin'); setMenuMessageId(null); }} className="plus-menu-item"><Pin size={14} /><span>{meta?.pinned ? t('chat.unpin_message') : t('chat.pin_message')}</span></button>
                      <button type="button" onClick={() => { toggleFlag(m, 'star'); setMenuMessageId(null); }} className="plus-menu-item"><Star size={14} /><span>{meta?.starred ? t('chat.unstar_message') : t('chat.star_message')}</span></button>
                      <button type="button" onClick={() => { toggleFlag(m, 'hide'); setMenuMessageId(null); }} className="plus-menu-item"><EyeOff size={14} /><span>{t('chat.hide_message')}</span></button>
                      {m.self && (
                        <button type="button" onClick={() => { setEditingMessageId(m.id); setEditDraft(plainMessageText(m.text)); setMenuMessageId(null); }} className="plus-menu-item"><Pencil size={14} /><span>{t('chat.edit_message')}</span></button>
                      )}
                      <button type="button" onClick={() => { setTaskMessage(m); setMenuMessageId(null); }} className="plus-menu-item"><ClipboardList size={14} /><span>{t('chat.make_a_task')}</span></button>
                      {msgEdits.length > 0 && (
                        <button type="button" onClick={() => { setEditHistoryMessage(m); setMenuMessageId(null); }} className="plus-menu-item"><Clock size={14} /><span>{t('chat.edit_history')}</span></button>
                      )}
                    </div>
                  )}
                  {/* Floating Action Popover on Hover */}
                  {hoveredMessageId === m.id && (
                    <div style={{
                      position: 'absolute',
                      top: '-15px',
                      left: m.self ? 'auto' : '10px',
                      right: m.self ? '10px' : 'auto',
                      display: 'flex',
                      gap: '0.35rem',
                      backgroundColor: 'var(--bg-card)',
                      border: '1px solid var(--border-color)',
                      borderRadius: '9999px',
                      padding: '0.2rem 0.5rem',
                      boxShadow: 'var(--shadow-md)',
                      zIndex: 20,
                      animation: 'pop-in 0.1s ease',
                      alignItems: 'center'
                    }}>
                      {['👍', '❤️', '😂', '🎉', '😮', '💡'].map(emoji => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => handleAddReaction(m.id, emoji)}
                          style={{
                            background: 'none',
                            border: 'none',
                            fontSize: '0.9rem',
                            cursor: 'pointer',
                            padding: '0.1rem',
                            transition: 'transform 0.1s ease'
                          }}
                          onMouseEnter={(e) => e.currentTarget.style.transform = 'scale(1.25)'}
                          onMouseLeave={(e) => e.currentTarget.style.transform = 'scale(1)'}
                        >
                          {emoji}
                        </button>
                      ))}

                      <div style={{ width: '1px', height: '14px', backgroundColor: 'var(--border-color)', margin: '0 0.15rem' }} />

                      <button
                        type="button"
                        onClick={() => handleTranslateMessage(m.id, shownText)}
                        title={t('chat.translate_message')}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: m.translation ? 'var(--color-primary)' : 'var(--text-muted)',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          padding: '0.15rem',
                          transition: 'transform 0.1s ease'
                        }}
                        onMouseEnter={(e) => e.currentTarget.style.transform = 'scale(1.2)'}
                        onMouseLeave={(e) => e.currentTarget.style.transform = 'scale(1)'}
                      >
                        <Globe size={11} />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleSpeechMessage(m.id, shownText)}
                        title={speakingMessageId === m.id ? "Stop Reading" : "Read Aloud"}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: speakingMessageId === m.id ? '#10B981' : 'var(--text-muted)',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          padding: '0.15rem',
                          transition: 'transform 0.1s ease'
                        }}
                        onMouseEnter={(e) => e.currentTarget.style.transform = 'scale(1.2)'}
                        onMouseLeave={(e) => e.currentTarget.style.transform = 'scale(1)'}
                      >
                        {speakingMessageId === m.id ? <VolumeX size={11} /> : <Volume2 size={11} />}
                      </button>

                      <div style={{ width: '1px', height: '14px', backgroundColor: 'var(--border-color)', margin: '0 0.15rem' }} />

                      <button
                        type="button"
                        onClick={() => setMenuMessageId(menuMessageId === m.id ? null : m.id)}
                        title={t('chat.more_options')}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: menuMessageId === m.id ? 'var(--color-primary)' : 'var(--text-muted)',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          padding: '0.15rem',
                          transition: 'transform 0.1s ease'
                        }}
                        onMouseEnter={(e) => e.currentTarget.style.transform = 'scale(1.2)'}
                        onMouseLeave={(e) => e.currentTarget.style.transform = 'scale(1)'}
                      >
                        <MoreVertical size={11} />
                      </button>
                    </div>
                  )}

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.2rem' }}>
                    {activeThread.isGroup && !m.self ? (
                      <button
                        type="button"
                        onClick={() => openMemberProfileByName(m.sender)}
                        title={t('memberprof.profile')}
                        style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-main)' }}
                      >
                        {m.sender}
                      </button>
                    ) : (
                      <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-main)' }}>
                        {m.sender}
                      </span>
                    )}
                    {meta?.pinned && <Pin size={11} style={{ color: 'var(--color-primary)' }} />}
                    {meta?.starred && <Star size={11} style={{ color: '#FABD02' }} />}
                    <span style={{ fontSize: '0.65rem', color: 'var(--text-muted)' }}>
                      {m.time}
                    </span>
                  </div>

                  <div style={{
                    padding: '0.75rem 1rem',
                    borderRadius: m.self ? '16px 16px 2px 16px' : '16px 16px 16px 2px',
                    background: !!m.whisperToId 
                      ? (m.self ? 'linear-gradient(135deg, var(--color-primary) 0%, #4F46E5 100%)' : 'rgba(99, 102, 241, 0.12)')
                      : (user && shownText.toLowerCase().includes(`@${user.name.toLowerCase()}`) && !m.self
                        ? 'rgba(250, 189, 2, 0.12)' 
                        : (m.self ? 'var(--color-primary)' : 'var(--bg-app)')),
                    color: m.self ? 'white' : 'var(--text-main)',
                    fontSize: '0.9rem',
                    lineHeight: 1.45,
                    border: !!m.whisperToId
                      ? (m.self ? '1px dashed rgba(255,255,255,0.4)' : '1.5px dashed #6366F1')
                      : (user && shownText.toLowerCase().includes(`@${user.name.toLowerCase()}`) && !m.self
                        ? '1.5px solid #FABD02'
                        : (m.self ? 'none' : '1px solid var(--border-color)')),
                    boxShadow: 'var(--shadow-sm)'
                  }}>
                    {m.whisperToId && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.7rem', fontWeight: 700, color: m.self ? '#FABD02' : '#6366F1', marginBottom: '4px' }}>
                        <Lock size={11} />
                        <span>
                          {m.self ? `Whisper to ${activeGroupMembers.find(member => member.id === m.whisperToId)?.name || 'Member'}` : 'Whisper to You'}
                        </span>
                      </div>
                    )}
                    {editingMessageId === m.id ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', minWidth: '220px' }}>
                        <textarea
                          value={editDraft}
                          onChange={(e) => setEditDraft(e.target.value)}
                          rows={3}
                          style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-app)', color: 'var(--text-main)', fontSize: '0.85rem', resize: 'vertical' }}
                        />
                        <div style={{ display: 'flex', gap: '0.5rem' }}>
                          <button type="button" onClick={() => saveEdit(m)} style={{ padding: '0.35rem 0.9rem', borderRadius: '9999px', border: 'none', backgroundColor: 'var(--color-primary)', color: 'white', fontWeight: 700, fontSize: '0.8rem', cursor: 'pointer' }}>{t('chat.save')}</button>
                          <button type="button" onClick={() => { setEditingMessageId(null); setEditDraft(''); }} style={{ padding: '0.35rem 0.9rem', borderRadius: '9999px', border: '1px solid var(--border-color)', background: 'none', color: 'inherit', fontWeight: 600, fontSize: '0.8rem', cursor: 'pointer' }}>{t('chat.cancel')}</button>
                        </div>
                      </div>
                    ) : (
                      renderMessageContent(shownText, m.self, m.id)
                    )}

                    {/* Translating loader status */}
                    {translatingMessageId === m.id && (
                      <div style={{
                        marginTop: '0.4rem',
                        fontSize: '0.75rem',
                        color: m.self ? 'rgba(255,255,255,0.7)' : 'var(--text-muted)',
                        fontStyle: 'italic',
                        borderTop: m.self ? '1px solid rgba(255,255,255,0.15)' : '1px solid var(--border-color)',
                        paddingTop: '0.35rem',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '4px'
                      }}>
                        <Languages size={10} className="animate-spin" />
                        <span>Translating...</span>
                      </div>
                    )}

                    {/* Translated body display */}
                    {m.translation && (
                      <div style={{
                        marginTop: '0.4rem',
                        fontSize: '0.75rem',
                        color: m.self ? 'rgba(255,255,255,0.9)' : 'var(--text-muted)',
                        backgroundColor: m.self ? 'rgba(255,255,255,0.08)' : 'rgba(var(--color-secondary-rgb), 0.05)',
                        borderLeft: '2px solid var(--color-accent)',
                        padding: '0.25rem 0.5rem',
                        borderRadius: '2px',
                        borderTop: m.self ? '1px solid rgba(255,255,255,0.15)' : '1px solid var(--border-color)',
                        paddingTop: '0.35rem',
                        textAlign: 'left'
                      }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '3px', fontWeight: 700, fontSize: '0.65rem', marginBottom: '2px', color: '#FABD02' }}>
                          <Languages size={9} />
                          <span>{t('chat.secure_translation')}</span>
                        </div>
                        {m.translation}
                      </div>
                    )}
                  </div>

                  {/* Parity Wave K, New 43: waiting to send. */}
                  {(m.queued || m.failed) && (
                    <span style={{
                      marginTop: '0.25rem',
                      fontSize: '0.65rem',
                      fontWeight: 700,
                      padding: '2px 8px',
                      borderRadius: '9999px',
                      backgroundColor: m.failed ? 'rgba(239,68,68,0.12)' : 'rgba(250,189,2,0.15)',
                      color: m.failed ? '#B91C1C' : '#92400E',
                      border: m.failed ? '1px solid rgba(239,68,68,0.35)' : '1px solid rgba(250,189,2,0.45)',
                      alignSelf: m.self ? 'flex-end' : 'flex-start',
                    }}>
                      {m.failed ? t('offline.send_failed') : t('offline.waiting_to_send')}
                    </span>
                  )}

                  {/* Reaction Count Badges */}
                  {m.reactions && m.reactions.length > 0 && (
                    <div style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '0.25rem',
                      marginTop: '0.25rem',
                      alignSelf: m.self ? 'flex-end' : 'flex-start'
                    }}>
                      {m.reactions.map((r, rIdx) => {
                        const hasReacted = r.users.includes(user?.name || 'You');
                        return (
                          <button
                            key={rIdx}
                            type="button"
                            onClick={() => handleAddReaction(m.id, r.emoji)}
                            title={`Reacted by: ${r.users.join(', ')}`}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '2px',
                              backgroundColor: hasReacted ? 'rgba(var(--color-secondary-rgb), 0.15)' : 'rgba(0, 0, 0, 0.03)',
                              border: hasReacted ? '1px solid var(--color-secondary)' : '1px solid var(--border-color)',
                              borderRadius: '9999px',
                              padding: '0.1rem 0.35rem',
                              fontSize: '0.7rem',
                              color: 'var(--text-main)',
                              cursor: 'pointer',
                              fontWeight: 600,
                              transition: 'all 0.1s ease'
                            }}
                          >
                            <span>{r.emoji}</span>
                            <span>{r.count}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {replyTotal > 0 && (
                    <button
                      type="button"
                      onClick={() => setThreadMessage(m)}
                      style={{ display: 'flex', alignItems: 'center', gap: '3px', background: 'none', border: 'none', color: 'var(--color-primary)', fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer', marginTop: '0.25rem', padding: 0 }}
                    >
                      <Reply size={11} />
                      <span>{t('chat.view_thread')} · {t('chat.replies_count', { v1: replyTotal })}</span>
                    </button>
                  )}

                  {msgEdits.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setEditHistoryMessage(m)}
                      style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '0.65rem', fontStyle: 'italic', cursor: 'pointer', marginTop: '0.15rem', padding: 0, alignSelf: m.self ? 'flex-end' : 'flex-start' }}
                    >
                      {t('chat.edited_label')}
                    </button>
                  )}

                  {m.self && (
                    <span style={{ display: 'flex', alignItems: 'center', gap: '2px', color: 'var(--color-secondary)', fontSize: '0.65rem', marginTop: '0.15rem' }}>
                      <CheckCheck size={12} />
                      <span>{t('chat.delivered')}</span>
                    </span>
                  )}
                  </>)}
                </div>
              );
            })}

              {/* Animated Typing Indicator */}
              {(() => {
                const activeTypingUsers = getTypingUsersInThread(activeThread.id);
                if (activeTypingUsers.length === 0) return null;
                return (
                  <div style={{
                    alignSelf: 'flex-start',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    padding: '0.5rem 0.85rem',
                    borderRadius: '16px 16px 16px 2px',
                    backgroundColor: 'var(--bg-app)',
                    border: '1px solid var(--border-color)',
                    boxShadow: 'var(--shadow-sm)',
                    fontSize: '0.8rem',
                    color: 'var(--text-muted)',
                    animation: 'fadeIn 0.25s ease',
                    marginTop: '0.25rem',
                    marginBottom: '0.25rem'
                  }}>
                    <span style={{ fontWeight: 600, color: 'var(--color-secondary)' }}>
                      {activeTypingUsers.join(', ')} {activeTypingUsers.length === 1 ? 'is' : 'are'} typing
                    </span>
                    <div style={{ display: 'flex', gap: '3px', alignItems: 'center', height: '8px' }}>
                      <span className="typing-dot-bounce" style={{ width: '4px', height: '4px', backgroundColor: 'var(--color-secondary)', borderRadius: '50%', display: 'inline-block' }}></span>
                      <span className="typing-dot-bounce" style={{ width: '4px', height: '4px', backgroundColor: 'var(--color-secondary)', borderRadius: '50%', display: 'inline-block', animationDelay: '0.2s' }}></span>
                      <span className="typing-dot-bounce" style={{ width: '4px', height: '4px', backgroundColor: 'var(--color-secondary)', borderRadius: '50%', display: 'inline-block', animationDelay: '0.4s' }}></span>
                    </div>
                  </div>
                );
              })()}
              
              <div ref={messagesEndRef} />
            </div>

            {/* Input Tray */}
            <div ref={trayRef} style={{ padding: '1.25rem 2rem', borderTop: '1px solid var(--border-color)', position: 'relative' }}>
              
              {/* Emoji Picker Tray (Simulated) */}
              {showEmojiPicker && (
                <div className="glass-panel" style={{
                  position: 'absolute',
                  bottom: '80px',
                  left: '20px',
                  width: '260px',
                  padding: '1rem',
                  backgroundColor: 'var(--bg-card)',
                  zIndex: 100,
                  display: 'grid',
                  gridTemplateColumns: 'repeat(6, 1fr)',
                  gap: '0.5rem',
                  animation: 'pop-in 0.15s ease'
                }}>
                  {['😀', '😃', '😄', '😁', '😆', '😅', '😂', '🤣', '😊', '😇', '🙂', '🙃', '😉', '😌', '😍', '🥰', '😘', '😗', '😙', '😚', '😋', '😛', '😝', '😜'].map((emoji, index) => (
                    <button 
                      key={index} 
                      onClick={() => handleAddEmoji(emoji)}
                      style={{ background: 'none', border: 'none', fontSize: '1.3rem', cursor: 'pointer', transition: 'transform 0.1s' }}
                      onMouseEnter={(e) => e.currentTarget.style.transform = 'scale(1.2)'}
                      onMouseLeave={(e) => e.currentTarget.style.transform = 'scale(1)'}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}

              {/* AI Smart Replies suggestions */}
              {activeThread && activeThread.messages.length > 0 && !activeThread.messages[activeThread.messages.length - 1].self && (
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                  marginBottom: '0.75rem',
                  flexWrap: 'wrap',
                  animation: 'slide-in var(--transition-normal)'
                }}>
                  <span style={{
                    fontSize: '0.7rem',
                    color: 'var(--color-primary)',
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '3px',
                    marginRight: '0.25rem'
                  }}>
                    <Sparkles size={11} style={{ color: 'var(--color-accent)' }} />
                    <span>{t('chat.ai_suggestions')}</span>
                  </span>
                  {getSmartReplies(activeThread.messages[activeThread.messages.length - 1].text).map((suggestion, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setChatInput(suggestion)}
                      style={{
                        padding: '0.25rem 0.75rem',
                        fontSize: '0.75rem',
                        borderRadius: '9999px',
                        border: '1px solid var(--border-color)',
                        backgroundColor: 'rgba(var(--color-secondary-rgb), 0.05)',
                        color: 'var(--text-main)',
                        cursor: 'pointer',
                        fontWeight: 500,
                        transition: 'all 0.15s ease'
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.backgroundColor = 'rgba(var(--color-secondary-rgb), 0.12)';
                        e.currentTarget.style.transform = 'translateY(-1px)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.backgroundColor = 'rgba(var(--color-secondary-rgb), 0.05)';
                        e.currentTarget.style.transform = 'none';
                      }}
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              )}

              {/* Mentions Autocomplete Popup */}
              {showMentionDropdown && activeThread.isGroup && (
                <div className="glass-panel" style={{
                  position: 'absolute',
                  bottom: '75px',
                  left: '120px',
                  width: '240px',
                  maxHeight: '160px',
                  overflowY: 'auto',
                  backgroundColor: 'var(--bg-card)',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-md)',
                  boxShadow: 'var(--shadow-lg)',
                  zIndex: 200,
                  display: 'flex',
                  flexDirection: 'column',
                  padding: '0.25rem',
                  animation: 'pop-in 0.15s ease'
                }}>
                  <div style={{ padding: '0.35rem 0.5rem', fontSize: '0.65rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', borderBottom: '1px solid var(--border-color)' }}>
                    {t('chat.mention_group_member')}
                  </div>
                  {activeGroupMembers
                    .filter(member => member.name.toLowerCase().includes(mentionSearchText.toLowerCase()))
                    .map(member => (
                      <button
                        key={member.id}
                        type="button"
                        onClick={() => {
                          const textBeforeAt = chatInput.slice(0, mentionStartIndex);
                          const textAfterCursor = chatInput.slice(mentionStartIndex + 1 + mentionSearchText.length);
                          setChatInput(`${textBeforeAt}@${member.name} ${textAfterCursor}`);
                          setShowMentionDropdown(false);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.5rem',
                          padding: '0.5rem',
                          background: 'none',
                          border: 'none',
                          color: 'var(--text-main)',
                          textAlign: 'left',
                          cursor: 'pointer',
                          fontSize: '0.8rem',
                          borderRadius: '4px',
                          transition: 'background-color 0.15s'
                        }}
                        onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'rgba(var(--color-primary-rgb), 0.08)'}
                        onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                      >
                        <div style={{
                          width: '20px',
                          height: '20px',
                          borderRadius: '50%',
                          backgroundColor: 'var(--color-secondary)',
                          color: 'white',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: 700,
                          fontSize: '0.6rem'
                        }}>
                          {member.avatar_url ? (
                            <img src={member.avatar_url} alt={member.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          ) : (
                            member.name.split(' ').map((n: string) => n[0]).join('').toUpperCase()
                          )}
                        </div>
                        <span style={{ fontWeight: 600 }}>{member.name}</span>
                      </button>
                    ))}
                  {activeGroupMembers.filter(member => member.name.toLowerCase().includes(mentionSearchText.toLowerCase())).length === 0 && (
                    <div style={{ padding: '0.5rem', fontSize: '0.75rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                      {t('chat.no_members_match')}
                    </div>
                  )}
                </div>
              )}

              {whisperTargetUserId && activeThread.isGroup && (
                <div style={{
                  position: 'absolute',
                  top: '-32px',
                  left: '20px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  backgroundColor: 'rgba(99, 102, 241, 0.12)',
                  border: '1.5px dashed #6366F1',
                  borderRadius: '9999px',
                  padding: '0.2rem 0.75rem',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  color: '#6366F1',
                  animation: 'pop-in 0.15s ease',
                  zIndex: 10
                }}>
                  <Lock size={11} />
                  <span>Whispering to {activeGroupMembers.find(m => m.id === whisperTargetUserId)?.name}</span>
                  <button
                    type="button"
                    onClick={() => setWhisperTargetUserId('')}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#6366F1',
                      cursor: 'pointer',
                      fontWeight: 'bold',
                      fontSize: '0.75rem',
                      padding: '0 2px',
                      display: 'flex',
                      alignItems: 'center'
                    }}
                  >
                    &times;
                  </button>
                </div>
              )}

              {/* Rich Markdown Editor Toolbar */}
              <div style={{
                display: 'flex',
                gap: '0.5rem',
                padding: '0.35rem 0.75rem',
                borderBottom: '1px solid var(--border-color)',
                backgroundColor: 'rgba(255,255,255,0.02)',
                alignItems: 'center',
                marginBottom: '0.4rem',
                borderRadius: '8px'
              }}>
                {[
                  { label: 'B', style: { fontWeight: 'bold' }, syntax: '**', title: 'Bold' },
                  { label: 'I', style: { fontStyle: 'italic' }, syntax: '*', title: 'Italic' },
                  { label: 'S', style: { textDecoration: 'line-through' }, syntax: '~~', title: 'Strikethrough' },
                  { label: '</>', style: { fontFamily: 'monospace' }, syntax: '`', title: t('chat.code_block') },
                  { label: 'H1', style: { fontWeight: 900 }, syntax: '# ', title: t('chat.header_1') },
                  { label: 'Quote', style: {}, syntax: '> ', title: 'Blockquote' }
                ].map(tool => (
                  <button
                    key={tool.title}
                    type="button"
                    title={tool.title}
                    onClick={() => {
                      setChatInput(prev => prev + tool.syntax);
                    }}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--text-muted)',
                      cursor: 'pointer',
                      fontSize: '0.75rem',
                      padding: '2px 6px',
                      borderRadius: '3px',
                      ...tool.style
                    }}
                    onMouseEnter={e => e.currentTarget.style.color = 'var(--color-primary)'}
                    onMouseLeave={e => e.currentTarget.style.color = 'var(--text-muted)'}
                  >
                    {tool.label}
                  </button>
                ))}
              </div>

                            {sendError && (
                <div style={{ marginBottom: '0.5rem', padding: '0.6rem 0.85rem', borderRadius: '8px', backgroundColor: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.4)', color: '#FCA5A5', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span>{sendError}</span>
                  <button onClick={() => setSendError(null)} style={{ marginLeft: 'auto', background: 'none', border: 'none', color: '#FCA5A5', cursor: 'pointer', fontSize: '1rem' }}>&times;</button>
                </div>
              )}

              {replyTo && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem', padding: '0.5rem 0.75rem', borderRadius: '8px', backgroundColor: 'rgba(var(--color-primary-rgb), 0.06)', border: '1px solid var(--border-color)', fontSize: '0.8rem' }}>
                  <Reply size={14} style={{ color: 'var(--color-primary)', flexShrink: 0 }} />
                  <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    <strong>{replyTo.sender}:</strong> {plainMessageText(replyTo.text).slice(0, 120)}
                  </span>
                  <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply" style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex' }}>
                    <X size={16} />
                  </button>
                </div>
              )}

              <form onSubmit={handleSendMessage} style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <input 
                  type="file" 
                  ref={fileInputRef} 
                  onChange={handleFileChange} 
                  style={{ display: 'none' }} 
                />
                <input
                  type="file"
                  ref={viewOnceInputRef}
                  accept="image/*,video/*"
                  onChange={handleViewOnceFileChange}
                  style={{ display: 'none' }}
                />
                
                {/* Plus Menu Button & Popover */}
                <div ref={plusDesktopRef} style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <button
                    type="button"
                    onClick={() => {
                      setShowPlusMenu(!showPlusMenu);
                      setShowWhisperPicker(false);
                    }}
                    title={t('chat.add_media_options')}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: showPlusMenu ? 'var(--color-primary)' : 'var(--text-muted)',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      padding: '0.25rem',
                      transition: 'transform 0.2s ease',
                      transform: showPlusMenu ? 'rotate(45deg)' : 'none'
                    }}
                  >
                    <Plus size={24} />
                  </button>

                  {showPlusMenu && (
                    <div 
                      className="glass-panel"
                      style={{
                        position: 'absolute',
                        bottom: '45px',
                        left: '0',
                        width: '200px',
                        backgroundColor: 'var(--bg-card)',
                        border: '1px solid var(--border-color)',
                        borderRadius: 'var(--radius-md)',
                        boxShadow: 'var(--shadow-lg)',
                        padding: '0.5rem',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.25rem',
                        zIndex: 150,
                        animation: 'pop-in 0.15s ease'
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setShowPlusMenu(false);
                          setShowEmojiPicker(!showEmojiPicker);
                        }}
                        className="plus-menu-item"
                      >
                        <Smile size={16} />
                        <span>{t('chat.emojis')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowPlusMenu(false);
                          fileInputRef.current?.click();
                        }}
                        className="plus-menu-item"
                      >
                        <Paperclip size={16} />
                        <span>{t('chat.attachment')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowPlusMenu(false);
                          setShowCreatePollModal(true);
                        }}
                        className="plus-menu-item"
                      >
                        <BarChart2 size={16} />
                        <span>{t('chat.create_poll')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowPlusMenu(false);
                          handleLaunchDoodle();
                        }}
                        className="plus-menu-item"
                      >
                        <Paintbrush size={16} />
                        <span>{t('chat.doodle_board')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowPlusMenu(false);
                          setShowLocation(true);
                        }}
                        className="plus-menu-item"
                      >
                        <MapPin size={16} />
                        <span>{t('chat.share_location')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowPlusMenu(false);
                          setShowContact(true);
                        }}
                        className="plus-menu-item"
                      >
                        <Users size={16} />
                        <span>{t('chat.share_contact')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowPlusMenu(false);
                          setShowEvent(true);
                        }}
                        className="plus-menu-item"
                      >
                        <CalendarPlus size={16} />
                        <span>{t('chat.create_event')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowPlusMenu(false);
                          setShowMeetingLink(true);
                        }}
                        className="plus-menu-item"
                      >
                        <Link2 size={16} />
                        <span>{t('chat.create_meeting_link')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowPlusMenu(false);
                          viewOnceInputRef.current?.click();
                        }}
                        className="plus-menu-item"
                      >
                        <Eye size={16} />
                        <span>{t('chat.view_once_photo')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowPlusMenu(false);
                          setShowStickers(true);
                        }}
                        className="plus-menu-item"
                      >
                        <Image size={16} />
                        <span>{t('chat.stickers')}</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Globe & Lock Icons for Public/Whisper modes */}
                {activeThread.isGroup && (
                  <div ref={whisperDesktopRef} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', position: 'relative' }}>
                    <button
                      type="button"
                      onClick={() => {
                        setWhisperTargetUserId('');
                        setShowWhisperPicker(false);
                        setShowPlusMenu(false);
                      }}
                      title={t('chat.send_public_message')}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: !whisperTargetUserId ? 'var(--color-primary)' : 'var(--text-muted)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        padding: '0.35rem',
                        borderRadius: '50%',
                        backgroundColor: !whisperTargetUserId ? 'rgba(var(--color-primary-rgb), 0.08)' : 'transparent',
                        transition: 'all 0.2s'
                      }}
                    >
                      <Globe size={20} />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowWhisperPicker(!showWhisperPicker);
                        setShowPlusMenu(false);
                      }}
                      title={t('chat.send_private_whisper')}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: whisperTargetUserId ? '#6366F1' : 'var(--text-muted)',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        padding: '0.35rem',
                        borderRadius: '50%',
                        backgroundColor: whisperTargetUserId ? 'rgba(99, 102, 241, 0.08)' : 'transparent',
                        transition: 'all 0.2s'
                      }}
                    >
                      <Lock size={20} />
                    </button>

                    {showWhisperPicker && (
                      <div 
                        className="glass-panel"
                        style={{
                          position: 'absolute',
                          bottom: '45px',
                          left: '0',
                          width: '240px',
                          maxHeight: '200px',
                          overflowY: 'auto',
                          backgroundColor: 'var(--bg-card)',
                          border: '1px solid var(--border-color)',
                          borderRadius: 'var(--radius-md)',
                          boxShadow: 'var(--shadow-lg)',
                          padding: '0.5rem',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.25rem',
                          zIndex: 150,
                          animation: 'pop-in 0.15s ease'
                        }}
                      >
                        <div style={{ 
                          padding: '0.35rem 0.5rem', 
                          fontSize: '0.7rem', 
                          fontWeight: 700, 
                          color: 'var(--text-muted)', 
                          textTransform: 'uppercase', 
                          borderBottom: '1px solid var(--border-color)',
                          marginBottom: '0.25rem'
                        }}>
                          {t('chat.whisper_private_to')}
                        </div>
                        {activeGroupMembers
                          .filter(member => member.id !== user?.id)
                          .map(member => (
                            <button
                              key={member.id}
                              type="button"
                              onClick={() => {
                                setWhisperTargetUserId(member.id);
                                setShowWhisperPicker(false);
                              }}
                              className="plus-menu-item"
                              style={{
                                color: whisperTargetUserId === member.id ? '#6366F1' : 'var(--text-main)',
                                backgroundColor: whisperTargetUserId === member.id ? 'rgba(99, 102, 241, 0.08)' : 'transparent'
                              }}
                            >
                              <div style={{
                                width: '18px',
                                height: '18px',
                                borderRadius: '50%',
                                backgroundColor: 'var(--color-secondary)',
                                color: 'white',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontWeight: 700,
                                fontSize: '0.65rem',
                                overflow: 'hidden'
                              }}>
                                {member.avatar_url ? (
                                  <img src={member.avatar_url} alt={member.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                ) : (
                                  member.name.split(' ').map((n: string) => n[0]).join('').toUpperCase()
                                )}
                              </div>
                              <span style={{ fontSize: '0.8rem' }}>{member.name}</span>
                            </button>
                          ))}
                        {activeGroupMembers.filter(member => member.id !== user?.id).length === 0 && (
                          <div style={{ padding: '0.5rem', fontSize: '0.75rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                            {t('chat.no_other_members')}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <input 
                  type="text" 
                  placeholder={whisperTargetUserId 
                    ? t('chat.whisper_secretly_to', { v1: activeGroupMembers.find(m => m.id === whisperTargetUserId)?.name }) 
                    : t('chat.write_your_message_to', { v1: activeThread.name })}
                  value={chatInput}
                  onChange={(e) => {
                    setChatInput(e.target.value);
                    handleTypingInputChange();
                    if (activeThread.isGroup) {
                      const selectionStart = e.target.selectionStart || 0;
                      const textBeforeCursor = e.target.value.slice(0, selectionStart);
                      const lastAtIdx = textBeforeCursor.lastIndexOf('@');
                      if (lastAtIdx !== -1 && !textBeforeCursor.slice(lastAtIdx).includes(' ')) {
                        const search = textBeforeCursor.slice(lastAtIdx + 1);
                        setMentionSearchText(search);
                        setMentionStartIndex(lastAtIdx);
                        setShowMentionDropdown(true);
                      } else {
                        setShowMentionDropdown(false);
                      }
                    }
                  }}
                  className="premium-input"
                  style={{ flex: 1, borderRadius: '9999px', padding: '0.75rem 1.5rem', border: whisperTargetUserId ? '1.5px dashed #6366F1' : '1px solid var(--border-color)' }}
                />

                <button
                  type="button"
                  onClick={() => setShowScheduleComposer(true)}
                  title={t('chat.schedule_message')}
                  style={{ background: 'none', border: 'none', color: chatInput.trim() ? 'var(--color-primary)' : 'var(--text-muted)', cursor: 'pointer', display: 'flex', alignItems: 'center', padding: '0.25rem' }}
                >
                  <Clock size={20} />
                </button>

                <ChatVoiceNoteButton onAudio={handleVoiceNoteAudio} />

                <button 
                  type="submit" 
                  className="premium-btn premium-btn-primary" 
                  style={{ borderRadius: '50%', width: '46px', height: '46px', padding: 0, justifyContent: 'center' }}
                >
                  <Send size={18} />
                </button>
              </form>
            </div>
          </>
        ) : (
          <div style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            height: '100%',
            color: 'var(--text-muted)',
            padding: '2rem',
            textAlign: 'center',
            gap: '1rem'
          }}>
            <div style={{
              width: '64px',
              height: '64px',
              borderRadius: '50%',
              backgroundColor: 'rgba(112, 130, 190, 0.1)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--color-secondary)'
            }}>
              <MessageSquare size={32} />
            </div>
            <div>
              <h3 style={{ fontSize: '1.25rem', color: 'var(--text-main)', marginBottom: '0.25rem', fontFamily: 'var(--font-heading)' }}>{t('chat.no_active_chat')}</h3>
              <p style={{ fontSize: '0.85rem', maxWidth: '300px', margin: '0 auto' }}>{t('chat.select_a_contact_from_the')}</p>
              <div style={{ marginTop: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.7rem', fontWeight: 600, color: 'var(--color-accent)', backgroundColor: 'rgba(250,189,2,0.1)', border: '1px solid rgba(250,189,2,0.35)', padding: '0.3rem 0.7rem', borderRadius: '9999px' }}>
                {t('chat.end_to_end_encrypted')}
              </div>
            </div>
          </div>
        )}
      </div>
      )}

      {/* Slide-out Details Side Drawer */}
      {!isPoppedOut && showRightPanel && activeThread && (
        <div className="glass-panel conversation-details-panel" style={{
          padding: '1.5rem',
          display: 'flex',
          flexDirection: 'column',
          gap: '1.25rem',
          height: '100%',
          overflowY: 'auto',
          borderLeft: '1px solid var(--border-color)',
          animation: 'slide-in var(--transition-normal)'
        }}>
          <div className="flex-between">
            <h3 style={{ fontSize: '1.1rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Info size={16} />
              <span>{t('chat.conversation_info')}</span>
            </h3>
            <button 
              onClick={() => setShowRightPanel(false)}
              style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '1.2rem' }}
            >
              &times;
            </button>
          </div>

          {/* User profile detail card */}
          <div style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            padding: '1rem',
            borderRadius: 'var(--radius-md)',
            backgroundColor: 'rgba(var(--color-secondary-rgb), 0.04)',
            border: '1px solid var(--border-color)',
            gap: '0.5rem'
          }}>
            <div style={{
              width: '60px',
              height: '60px',
              borderRadius: '50%',
              backgroundColor: activeThread.avatarBg,
              color: 'white',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 700,
              fontSize: '1.4rem',
              overflow: 'hidden'
            }}>
              {activeThread.avatar && (activeThread.avatar.startsWith('http') || activeThread.avatar.startsWith('data:image')) ? (
                <img src={activeThread.avatar} alt={activeThread.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                activeThread.avatar
              )}
            </div>
            <div>
              <h4 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-main)', marginBottom: '0.1rem' }}>{activeThread.name}</h4>
              <span style={{ fontSize: '0.75rem', color: '#10B981', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: '#10B981' }} />
                <span>{activeThread.isGroup ? 'Group Member' : 'Online'}</span>
              </span>
            </div>
            
            <button 
              onClick={() => onStartMeeting(t('chat.meeting_with', { v1: activeThread.name }), activeThread.id)}
              className="premium-btn premium-btn-secondary"
              style={{ width: '100%', padding: '0.35rem 0.75rem', fontSize: '0.75rem', marginTop: '0.25rem', justifyContent: 'center' }}
            >
              <Video size={12} />
              <span>{t('chat.start_meet')}</span>
            </button>
            <div style={{ display: 'flex', gap: '0.5rem', width: '100%', marginTop: '0.25rem' }}>
              <button
                onClick={() => setShowChatSettings(true)}
                className="premium-btn premium-btn-secondary"
                style={{ flex: 1, padding: '0.35rem 0.5rem', fontSize: '0.75rem', justifyContent: 'center' }}
              >
                <Settings size={12} />
                <span>{t('chatset.title')}</span>
              </button>
              {activeThread.isGroup && (
                <button
                  onClick={() => setShowGroupSettings(true)}
                  className="premium-btn premium-btn-secondary"
                  style={{ flex: 1, padding: '0.35rem 0.5rem', fontSize: '0.75rem', justifyContent: 'center' }}
                >
                  <Users size={12} />
                  <span>{t('groupset.title')}</span>
                </button>
              )}
            </div>
          </div>

          {activeThread.isGroup && (
            <button
              type="button"
              onClick={() => setShowAssignments(true)}
              className="premium-btn premium-btn-secondary"
              style={{ width: '100%', padding: '0.35rem 0.75rem', fontSize: '0.75rem', marginTop: '0.25rem', justifyContent: 'center' }}
            >
              <ClipboardList size={12} />
              <span>{t('assign.title')}</span>
            </button>
          )}
          {showAssignments && activeThread.isGroup && (
            <div style={{ position: 'fixed', inset: 0, zIndex: 300, background: 'var(--bg-main)', overflowY: 'auto' }}>
              <AssignmentsPanel initialClass={activeThread.name} onClose={() => setShowAssignments(false)} />
            </div>
          )}

          {/* Group Members List (For Group Chats only) */}
          {activeThread.isGroup && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <h4 style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <Users size={13} />
                <span>Group Members ({activeGroupMembers.length})</span>
              </h4>
              <div style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
                maxHeight: '180px',
                overflowY: 'auto',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--radius-md)',
                padding: '0.5rem',
                backgroundColor: 'rgba(0,0,0,0.01)'
              }}>
                {activeGroupMembers.map(member => (
                  <div key={member.id} style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '0.25rem 0.5rem',
                    borderRadius: '4px'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
                      <div style={{
                        width: '24px',
                        height: '24px',
                        borderRadius: '50%',
                        backgroundColor: 'var(--color-primary)',
                        color: 'white',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontWeight: 700,
                        fontSize: '0.7rem',
                        overflow: 'hidden',
                        flexShrink: 0
                      }}>
                        {member.avatar_url ? (
                          <img src={member.avatar_url} alt={member.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          member.name.split(' ').map((n: string) => n[0]).join('').toUpperCase()
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => openMemberProfile(member)}
                        title={t('memberprof.profile')}
                        style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: '0.8rem', fontWeight: 500, color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textAlign: 'left' }}
                      >
                        {member.name} {member.id === user?.id ? '(You)' : ''}
                      </button>
                    </div>

                    {member.id !== user?.id && (
                      <div style={{ display: 'flex', gap: '0.25rem' }}>
                        <button
                          type="button"
                          onClick={() => setWhisperTargetUserId(member.id)}
                          title={t('chat.whisper_secretly')}
                          style={{
                            background: 'none',
                            border: 'none',
                            color: '#6366F1',
                            cursor: 'pointer',
                            fontSize: '0.7rem',
                            fontWeight: 700
                          }}
                        >
                          {t('room.whisper')}
                        </button>
                        <span style={{ color: 'var(--text-muted)', fontSize: '0.7rem' }}>|</span>
                        <button
                          type="button"
                          onClick={() => {
                            setChatInput(prev => `${prev}@${member.name} `);
                          }}
                          title={t('chat.mention_in_chat')}
                          style={{
                            background: 'none',
                            border: 'none',
                            color: 'var(--color-secondary)',
                            cursor: 'pointer',
                            fontSize: '0.7rem',
                            fontWeight: 700
                          }}
                        >
                          {t('chat.mention')}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Shared Files List */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', flex: 1 }}>
            <h4 style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <FolderOpen size={13} />
              <span>{t('chat.shared_workspace_files')}</span>
            </h4>
            
            {(() => {
              const fileMessages = activeThread.messages.filter(m => m.text.includes('[FILE:'));
              if (fileMessages.length === 0) {
                return (
                  <div style={{
                    padding: '1.5rem 1rem',
                    textAlign: 'center',
                    border: '1px dashed var(--border-color)',
                    borderRadius: 'var(--radius-md)',
                    color: 'var(--text-muted)',
                    fontSize: '0.75rem'
                  }}>
                    {t('chat.no_documents_or_media_shared')}
                  </div>
                );
              }
              
              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', overflowY: 'auto', maxHeight: '320px', paddingRight: '2px' }}>
                  {fileMessages.map((m) => {
                    const match = m.text.match(/^\[FILE:([^|]+)\|([^|]+)\|(.+)\]$/);
                    if (!match) return null;
                    const [, fileName, fileType, fileData] = match;
                    
                    let FileIcon = File;
                    if (fileType.startsWith('image/')) FileIcon = Image;
                    else if (fileType.startsWith('text/')) FileIcon = FileText;
                    else if (fileType.startsWith('audio/')) FileIcon = Volume2;
                    else if (fileType.startsWith('video/')) FileIcon = Video;
                    
                    return (
                      <div key={m.id} style={{
                        padding: '0.5rem 0.75rem',
                        borderRadius: '6px',
                        border: '1px solid var(--border-color)',
                        backgroundColor: 'rgba(255,255,255,0.01)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.5rem',
                        transition: 'background-color 0.15s ease'
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'rgba(var(--color-secondary-rgb), 0.04)'}
                      onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'rgba(255,255,255,0.01)'}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0, flex: 1 }}>
                          <div style={{ color: 'var(--color-primary)', display: 'flex', alignItems: 'center' }}>
                            <FileIcon size={16} />
                          </div>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <p style={{
                              fontSize: '0.75rem',
                              fontWeight: 600,
                              margin: 0,
                              color: 'var(--text-main)',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis'
                            }} title={fileName}>
                              {fileName}
                            </p>
                            <span style={{ fontSize: '0.65rem', color: 'var(--text-muted)' }}>{m.time}</span>
                          </div>
                        </div>
                        <a 
                          href={fileData} 
                          download={fileName}
                          title={t('common.download')}
                          style={{
                            fontSize: '0.65rem',
                            color: 'var(--color-primary)',
                            fontWeight: 700,
                            textDecoration: 'underline',
                            flexShrink: 0
                          }}
                        >
                          {t('chat.get')}
                        </a>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* Create Group Modal */}
      {showCreateGroupModal && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.6)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '1rem'
        }}
          onClick={(e) => { if (e.target === e.currentTarget) setShowCreateGroupModal(false); }}>
          <div className="glass-panel" style={{
            width: '100%',
            maxWidth: '480px',
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-lg)',
            padding: '2rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '1.5rem',
            position: 'relative',
            animation: 'pop-in 0.25s ease'
          }}>
            <div className="flex-between">
              <h3 style={{ fontSize: '1.25rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Users size={20} color="var(--color-primary)" />
                <span>{t('chat.create_group_chat')}</span>
              </h3>
              <button 
                onClick={() => {
                  setShowCreateGroupModal(false);
                  setGroupNameInput('');
                  setSelectedGroupMembers([]);
                }}
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '1.5rem' }}
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleCreateGroupChat} style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '0.5rem', fontWeight: 600 }}>
                  {t('chat.group_chat_name')}
                </label>
                <input 
                  type="text" 
                  placeholder={t('chat.e_g_giin_marketing_design')} 
                  value={groupNameInput}
                  onChange={(e) => setGroupNameInput(e.target.value)}
                  className="premium-input"
                  required
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '0.5rem', fontWeight: 600 }}>
                  {t('chat.select_members')}
                </label>
                <div style={{
                  maxHeight: '200px',
                  overflowY: 'auto',
                  border: '1px solid var(--border-color)',
                  borderRadius: 'var(--radius-md)',
                  padding: '0.75rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.5rem',
                  backgroundColor: 'rgba(0,0,0,0.02)'
                }}>
                  {allProfilesList.map(profile => (
                    <label 
                      key={profile.id} 
                      style={{ 
                        display: 'flex', 
                        alignItems: 'center', 
                        gap: '0.75rem', 
                        padding: '0.35rem 0.5rem', 
                        borderRadius: '4px',
                        cursor: 'pointer',
                        transition: 'background-color 0.15s'
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.backgroundColor = 'rgba(var(--color-secondary-rgb), 0.05)'}
                      onMouseLeave={(e) => e.currentTarget.style.backgroundColor = 'transparent'}
                    >
                      <input 
                        type="checkbox" 
                        checked={selectedGroupMembers.includes(profile.id)}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedGroupMembers(prev => [...prev, profile.id]);
                          } else {
                            setSelectedGroupMembers(prev => prev.filter(id => id !== profile.id));
                          }
                        }}
                        style={{ width: '16px', height: '16px', accentColor: 'var(--color-primary)' }}
                      />
                      <div style={{
                        width: '28px',
                        height: '28px',
                        borderRadius: '50%',
                        backgroundColor: 'var(--color-secondary)',
                        color: 'white',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontWeight: 600,
                        fontSize: '0.75rem',
                        overflow: 'hidden'
                      }}>
                        {profile.avatar_url ? (
                          <img src={profile.avatar_url} alt={profile.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          (profile.name || 'User').split(' ').map((n: string) => n[0]).join('').toUpperCase()
                        )}
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <span style={{ fontSize: '0.8rem', fontWeight: 600, display: 'block', color: 'var(--text-main)' }}>{profile.name}</span>
                        <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {profile.email || 'Workspace Member'}
                        </span>
                      </div>
                    </label>
                  ))}
                  {allProfilesList.length === 0 && (
                    <div style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.8rem', padding: '1rem 0' }}>
                      {t('chat.no_workspace_profiles_found')}
                    </div>
                  )}
                </div>
              </div>

              <button 
                type="submit" 
                className="premium-btn premium-btn-primary" 
                style={{ justifyContent: 'center', marginTop: '0.5rem', fontWeight: 700 }}
              >
                Create Group ({selectedGroupMembers.length} selected)
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Add Contact Modal */}
      {showAddContactModal && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.6)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '1rem'
        }}
          onClick={(e) => { if (e.target === e.currentTarget) setShowAddContactModal(false); }}>
          <div className="glass-panel" style={{
            width: '100%',
            maxWidth: '440px',
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-lg)',
            padding: '2rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '1.5rem',
            position: 'relative',
            animation: 'pop-in 0.25s ease'
          }}>
            <div className="flex-between">
              <h3 style={{ fontSize: '1.25rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)' }}>{t('chat.start_a_chat')}</h3>
              <button 
                onClick={() => {
                  setShowAddContactModal(false);
                  setQueryAdd('');
                  setSearchStatus('idle');
                  setFoundContacts([]);
                }}
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '1.5rem' }}
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleSearchContact} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                  {t('chat.search_by_name_email_or')}
                </label>
                <input 
                  type="text" 
                  placeholder={t('chat.e_g_sofia_brant_sofia')} 
                  value={queryAdd}
                  onChange={(e) => setQueryAdd(e.target.value)}
                  className="premium-input"
                  required
                />
              </div>

              <button type="submit" className="premium-btn premium-btn-primary" style={{ justifyContent: 'center' }}>
                {t('common.search')}
              </button>
            </form>

            {searchStatus === 'searching' && (
              <div style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
                {t('chat.searching_profiles_directory')}
              </div>
            )}

            {searchStatus === 'found' && foundContacts.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', maxHeight: '200px', overflowY: 'auto' }}>
                {foundContacts.map(contact => (
                  <div key={contact.id} style={{ 
                    padding: '0.75rem 1rem', 
                    borderRadius: 'var(--radius-md)', 
                    border: '1px solid var(--border-color)', 
                    backgroundColor: 'rgba(255,255,255,0.02)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '1rem'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
                      <div style={{
                        width: '38px',
                        height: '38px',
                        borderRadius: '50%',
                        backgroundColor: 'var(--color-primary)',
                        color: 'white',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontWeight: 700,
                        overflow: 'hidden',
                        flexShrink: 0
                      }}>
                        {contact.avatar_url ? (
                          <img src={contact.avatar_url} alt={contact.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          (contact.name || 'User').split(' ').map((n: string) => n[0]).join('').toUpperCase()
                        )}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <h4 style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-main)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{contact.name || 'Phone User'}</h4>
                        <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)', display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {contact.email || contact.phone || 'GiinMeet Member'}
                        </span>
                      </div>
                    </div>
                    <button 
                      onClick={() => handleStartChatWithContact(contact)}
                      className="premium-btn premium-btn-accent" 
                      style={{ padding: '0.35rem 0.75rem', fontSize: '0.75rem', height: '28px' }}
                    >
                      {t('room.chat')}
                    </button>
                  </div>
                ))}
              </div>
            )}

            {searchStatus === 'not_found' && (
              <div style={{ 
                padding: '1rem', 
                borderRadius: 'var(--radius-md)', 
                border: '1px solid var(--border-color)', 
                backgroundColor: 'rgba(239,68,68,0.02)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.75rem',
                textAlign: 'center'
              }}>
                <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
                  {t('chat.this_contact_is_not_currently')}
                </p>
                <button 
                  onClick={handleCopyInviteLink}
                  className="premium-btn premium-btn-secondary" 
                  style={{ justifyContent: 'center', width: '100%' }}
                >
                  {t('chat.copy_invitation_link')}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create Poll Modal */}
      {showCreatePollModal && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.6)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          padding: '1rem'
        }}
          onClick={(e) => { if (e.target === e.currentTarget) setShowCreatePollModal(false); }}>
          <div className="glass-panel" style={{
            width: '100%',
            maxWidth: '440px',
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-lg)',
            padding: '2rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '1.5rem',
            position: 'relative',
            animation: 'pop-in 0.25s ease'
          }}>
            <div className="flex-between">
              <h3 style={{ fontSize: '1.25rem', fontFamily: 'var(--font-heading)', color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <span>📊</span>
                <span>{t('chat.create_a_quick_poll')}</span>
              </h3>
              <button 
                onClick={() => {
                  setShowCreatePollModal(false);
                  setPollQuestion('');
                  setPollOption1('');
                  setPollOption2('');
                  setPollOption3('');
                  setPollOption4('');
                }}
                style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '1.5rem' }}
              >
                &times;
              </button>
            </div>

            <form onSubmit={handleCreatePoll} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '0.3rem', fontWeight: 600 }}>
                  {t('chat.poll_question')}
                </label>
                <input 
                  type="text" 
                  placeholder={t('chat.e_g_which_timeline_works')} 
                  value={pollQuestion}
                  onChange={(e) => setPollQuestion(e.target.value)}
                  className="premium-input"
                  required
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '0.3rem', fontWeight: 600 }}>
                  {t('chat.option_1')}
                </label>
                <input 
                  type="text" 
                  placeholder={t('chat.e_g_monday_next_week')} 
                  value={pollOption1}
                  onChange={(e) => setPollOption1(e.target.value)}
                  className="premium-input"
                  required
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '0.3rem', fontWeight: 600 }}>
                  {t('chat.option_2')}
                </label>
                <input 
                  type="text" 
                  placeholder={t('chat.e_g_wednesday_next_week')} 
                  value={pollOption2}
                  onChange={(e) => setPollOption2(e.target.value)}
                  className="premium-input"
                  required
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '0.3rem', fontWeight: 600 }}>
                  {t('chat.option_3_optional')}
                </label>
                <input 
                  type="text" 
                  placeholder={t('chat.e_g_friday_next_week')} 
                  value={pollOption3}
                  onChange={(e) => setPollOption3(e.target.value)}
                  className="premium-input"
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '0.3rem', fontWeight: 600 }}>
                  {t('chat.option_4_optional')}
                </label>
                <input 
                  type="text" 
                  placeholder={t('chat.e_g_hold_off_on')} 
                  value={pollOption4}
                  onChange={(e) => setPollOption4(e.target.value)}
                  className="premium-input"
                />
              </div>

              <button type="submit" className="premium-btn premium-btn-primary" style={{ justifyContent: 'center', marginTop: '0.5rem', fontWeight: 700 }}>
                {t('chat.launch_poll')}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Floating HUD Chat Window overlay */}
      {isPoppedOut && activeThread && (
        <>
          {isHudMinimized ? (
            /* Pulsing Chat Head Bubble */
            <div 
              onClick={() => setIsHudMinimized(false)}
              title={t('chat.expand_chat_with', { v1: activeThread.name })}
              style={{
                position: 'fixed',
                left: `${hudPosition.x + 300}px`,
                top: `${hudPosition.y}px`,
                width: '56px',
                height: '56px',
                borderRadius: '50%',
                backgroundColor: activeThread.avatarBg,
                color: 'white',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                boxShadow: 'var(--shadow-premium)',
                zIndex: 99999,
                fontWeight: 700,
                fontSize: '1.2rem',
                border: '3px solid var(--color-primary)',
                animation: 'pulse-ring 2s infinite, float 3s ease-in-out infinite',
                overflow: 'hidden'
              }}
            >
              {activeThread.avatar && (activeThread.avatar.startsWith('http') || activeThread.avatar.startsWith('data:image')) ? (
                <img src={activeThread.avatar} alt={activeThread.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                activeThread.avatar
              )}
              <span style={{
                position: 'absolute',
                top: '2px',
                right: '2px',
                width: '12px',
                height: '12px',
                borderRadius: '50%',
                backgroundColor: '#EF4444',
                border: '2px solid white'
              }} />
            </div>
          ) : (
            /* Full Floating Draggable HUD Card */
            <div 
              style={{
                position: 'fixed',
                left: `${hudPosition.x}px`,
                top: `${hudPosition.y}px`,
                width: '360px',
                height: '520px',
                backgroundColor: 'var(--bg-card)',
                border: '2.5px solid var(--color-primary)',
                borderRadius: 'var(--radius-lg)',
                boxShadow: '0 25px 50px -12px rgba(0,0,0,0.5), var(--shadow-premium)',
                display: 'flex',
                flexDirection: 'column',
                zIndex: 99998,
                overflow: 'hidden',
                animation: 'pop-in 0.2s ease-out'
              }}
            >
              {/* Draggable HUD Header */}
              <div 
                onMouseDown={handleHudDragStart}
                onTouchStart={handleHudDragStart}
                style={{
                  padding: '0.75rem 1rem',
                  borderBottom: '1px solid var(--border-color)',
                  backgroundColor: 'var(--color-primary)',
                  color: 'white',
                  cursor: 'grab',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  userSelect: 'none',
                  flexShrink: 0
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <div style={{
                    width: '28px',
                    height: '28px',
                    borderRadius: '50%',
                    backgroundColor: activeThread.avatarBg,
                    color: 'white',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 700,
                    fontSize: '0.75rem',
                    border: '1.5px solid white',
                    overflow: 'hidden'
                  }}>
                    {activeThread.avatar && (activeThread.avatar.startsWith('http') || activeThread.avatar.startsWith('data:image')) ? (
                      <img src={activeThread.avatar} alt={activeThread.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      activeThread.avatar
                    )}
                  </div>
                  <div>
                    <h4 style={{ fontSize: '0.85rem', fontWeight: 700, color: 'white', margin: 0 }}>{activeThread.name}</h4>
                    <span style={{ fontSize: '0.65rem', color: 'rgba(255,255,255,0.75)', display: 'block', lineHeight: 1 }}>{t('chat.floating_hud')}</span>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                  <button 
                    onClick={() => setIsHudMinimized(true)}
                    title={t('chat.minimize_to_chat_head')}
                    style={{ background: 'none', border: 'none', color: 'white', cursor: 'pointer', fontSize: '1rem', fontWeight: 'bold', padding: '0.15rem' }}
                  >
                    &ndash;
                  </button>
                  <button 
                    onClick={() => setIsPoppedOut(false)}
                    title={t('chat.dock_chat_back_to_layout')}
                    style={{ background: 'none', border: 'none', color: 'white', cursor: 'pointer', padding: '0.15rem', display: 'flex', alignItems: 'center' }}
                  >
                    <Minimize2 size={12} />
                  </button>
                  <button 
                    onClick={() => setIsPoppedOut(false)}
                    style={{ background: 'none', border: 'none', color: 'white', cursor: 'pointer', fontSize: '1.1rem', padding: '0.15rem', display: 'flex', alignItems: 'center' }}
                  >
                    &times;
                  </button>
                </div>
              </div>

              {/* HUD Chat Content Area */}
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
                <div style={{ flex: 1, padding: '1rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  
                  <div style={{ textAlign: 'center', margin: '0.25rem 0' }}>
                    <span style={{ 
                      fontSize: '0.7rem', 
                      color: 'var(--text-muted)', 
                      backgroundColor: 'rgba(var(--color-secondary-rgb), 0.08)', 
                      padding: '0.2rem 0.5rem',
                      borderRadius: '9999px',
                      border: '1px solid var(--border-color)'
                    }}>
                      {t('chat.messages_are_encrypted_in_transit')}
                    </span>
                  </div>

                  {activeThread.messages.map((m) => (
                    <div 
                      key={m.id}
                      onMouseEnter={() => setHoveredMessageId(m.id)}
                      onMouseLeave={() => setHoveredMessageId(null)}
                      style={{
                        alignSelf: m.self ? 'flex-end' : 'flex-start',
                        maxWidth: '75%',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: m.self ? 'flex-end' : 'flex-start',
                        position: 'relative',
                        padding: '0.2rem 0'
                      }}
                    >
                      {hoveredMessageId === m.id && (
                        <div style={{
                          position: 'absolute',
                          top: '-15px',
                          left: m.self ? 'auto' : '10px',
                          right: m.self ? '10px' : 'auto',
                          display: 'flex',
                          gap: '0.3rem',
                          backgroundColor: 'var(--bg-card)',
                          border: '1px solid var(--border-color)',
                          borderRadius: '9999px',
                          padding: '0.15rem 0.4rem',
                          boxShadow: 'var(--shadow-md)',
                          zIndex: 20,
                          animation: 'pop-in 0.1s ease',
                          alignItems: 'center'
                        }}>
                          {['👍', '❤️', '😂', '🎉', '😮', '💡'].map(emoji => (
                            <button
                              key={emoji}
                              type="button"
                              onClick={() => handleAddReaction(m.id, emoji)}
                              style={{ background: 'none', border: 'none', fontSize: '0.8rem', cursor: 'pointer', padding: '0.05rem' }}
                            >
                              {emoji}
                            </button>
                          ))}
                          <div style={{ width: '1px', height: '12px', backgroundColor: 'var(--border-color)', margin: '0 0.1rem' }} />
                          <button
                            type="button"
                            onClick={() => handleTranslateMessage(m.id, m.text)}
                            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
                          >
                            <Globe size={10} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSpeechMessage(m.id, m.text)}
                            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
                          >
                            <Volume2 size={10} />
                          </button>
                        </div>
                      )}

                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', marginBottom: '0.1rem' }}>
                        <span style={{ fontSize: '0.7rem', fontWeight: 600 }}>{m.sender}</span>
                        <span style={{ fontSize: '0.6rem', color: 'var(--text-muted)' }}>{m.time}</span>
                      </div>

                      <div style={{
                        padding: '0.5rem 0.75rem',
                        borderRadius: m.self ? '12px 12px 2px 12px' : '12px 12px 12px 2px',
                        background: !!m.whisperToId 
                          ? (m.self ? 'linear-gradient(135deg, var(--color-primary) 0%, #4F46E5 100%)' : 'rgba(99, 102, 241, 0.12)')
                          : (user && m.text.toLowerCase().includes(`@${user.name.toLowerCase()}`) && !m.self
                            ? 'rgba(250, 189, 2, 0.12)' 
                            : (m.self ? 'var(--color-primary)' : 'var(--bg-app)')),
                        color: m.self ? 'white' : 'var(--text-main)',
                        fontSize: '0.85rem',
                        lineHeight: 1.4,
                        border: !!m.whisperToId
                          ? (m.self ? '1px dashed rgba(255,255,255,0.4)' : '1.5px dashed #6366F1')
                          : (user && m.text.toLowerCase().includes(`@${user.name.toLowerCase()}`) && !m.self
                            ? '1.5px solid #FABD02'
                            : (m.self ? 'none' : '1px solid var(--border-color)')),
                      }}>
                        {m.whisperToId && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '3px', fontSize: '0.65rem', fontWeight: 700, color: m.self ? '#FABD02' : '#6366F1', marginBottom: '3px' }}>
                            <Lock size={9} />
                            <span>
                              {m.self ? `Whisper to ${activeGroupMembers.find(member => member.id === m.whisperToId)?.name || 'Member'}` : 'Whisper to You'}
                            </span>
                          </div>
                        )}
                        {renderMessageContent(m.text, m.self, m.id)}

                        {translatingMessageId === m.id && (
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>Translating...</div>
                        )}
                        {m.translation && (
                          <div style={{ fontSize: '0.7rem', color: 'var(--color-accent)', marginTop: '0.25rem', borderTop: '1px solid var(--border-color)' }}>
                            {m.translation}
                          </div>
                        )}
                      </div>

                      {/* Parity Wave K, New 43: waiting to send. */}
                      {(m.queued || m.failed) && (
                        <span style={{
                          marginTop: '0.2rem',
                          fontSize: '0.65rem',
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: '9999px',
                          backgroundColor: m.failed ? 'rgba(239,68,68,0.12)' : 'rgba(250,189,2,0.15)',
                          color: m.failed ? '#B91C1C' : '#92400E',
                          border: m.failed ? '1px solid rgba(239,68,68,0.35)' : '1px solid rgba(250,189,2,0.45)',
                          alignSelf: m.self ? 'flex-end' : 'flex-start',
                        }}>
                          {m.failed ? t('offline.send_failed') : t('offline.waiting_to_send')}
                        </span>
                      )}

                      {m.reactions && m.reactions.length > 0 && (
                        <div style={{ display: 'flex', gap: '0.2rem', marginTop: '0.2rem' }}>
                          {m.reactions.map((r, rIdx) => (
                            <span key={rIdx} style={{ fontSize: '0.65rem', padding: '0.05rem 0.25rem', backgroundColor: 'rgba(0,0,0,0.05)', borderRadius: '99px' }}>
                              {r.emoji} {r.count}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                  
                  {/* Animated Typing Indicator (Mobile) */}
                  {(() => {
                    const activeTypingUsers = getTypingUsersInThread(activeThread.id);
                    if (activeTypingUsers.length === 0) return null;
                    return (
                      <div style={{
                        alignSelf: 'flex-start',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.4rem',
                        padding: '0.4rem 0.75rem',
                        borderRadius: '12px 12px 12px 2px',
                        backgroundColor: 'var(--bg-app)',
                        border: '1px solid var(--border-color)',
                        fontSize: '0.75rem',
                        color: 'var(--text-muted)',
                        animation: 'fadeIn 0.25s ease',
                        marginTop: '0.2rem',
                        marginBottom: '0.2rem'
                      }}>
                        <span style={{ fontWeight: 600, color: 'var(--color-secondary)' }}>
                          {activeTypingUsers.join(', ')} typing
                        </span>
                        <div style={{ display: 'flex', gap: '3px', alignItems: 'center', height: '6px' }}>
                          <span className="typing-dot-bounce" style={{ width: '3px', height: '3px', backgroundColor: 'var(--color-secondary)', borderRadius: '50%', display: 'inline-block' }}></span>
                          <span className="typing-dot-bounce" style={{ width: '3px', height: '3px', backgroundColor: 'var(--color-secondary)', borderRadius: '50%', display: 'inline-block', animationDelay: '0.2s' }}></span>
                          <span className="typing-dot-bounce" style={{ width: '3px', height: '3px', backgroundColor: 'var(--color-secondary)', borderRadius: '50%', display: 'inline-block', animationDelay: '0.4s' }}></span>
                        </div>
                      </div>
                    );
                  })()}
                  
                  <div ref={messagesEndRef} />
                </div>

                <div style={{ padding: '0.75rem 1rem', borderTop: '1px solid var(--border-color)', backgroundColor: 'rgba(0,0,0,0.01)' }}>
                  {activeThread.messages.length > 0 && !activeThread.messages[activeThread.messages.length - 1].self && (
                    <div style={{ display: 'flex', gap: '0.35rem', marginBottom: '0.4rem', flexWrap: 'wrap' }}>
                      {getSmartReplies(activeThread.messages[activeThread.messages.length - 1].text).map((suggestion, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setChatInput(suggestion)}
                          style={{
                            padding: '0.15rem 0.5rem',
                            fontSize: '0.7rem',
                            borderRadius: '999px',
                            border: '1px solid var(--border-color)',
                            backgroundColor: 'rgba(var(--color-secondary-rgb), 0.05)',
                            color: 'var(--text-main)',
                            cursor: 'pointer'
                          }}
                        >
                          {suggestion}
                        </button>
                      ))}
                    </div>
                  )}

                                    {sendError && (
                    <div style={{ marginBottom: '0.5rem', padding: '0.6rem 0.85rem', borderRadius: '8px', backgroundColor: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.4)', color: '#FCA5A5', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <span>{sendError}</span>
                      <button onClick={() => setSendError(null)} style={{ marginLeft: 'auto', background: 'none', border: 'none', color: '#FCA5A5', cursor: 'pointer', fontSize: '1rem' }}>&times;</button>
                    </div>
                  )}

                  {replyTo && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.5rem', padding: '0.4rem 0.6rem', borderRadius: '8px', backgroundColor: 'rgba(var(--color-primary-rgb), 0.06)', border: '1px solid var(--border-color)', fontSize: '0.75rem' }}>
                      <Reply size={12} style={{ color: 'var(--color-primary)', flexShrink: 0 }} />
                      <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        <strong>{replyTo.sender}:</strong> {plainMessageText(replyTo.text).slice(0, 80)}
                      </span>
                      <button type="button" onClick={() => setReplyTo(null)} aria-label="Cancel reply" style={{ background: 'none', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex' }}>
                        <X size={14} />
                      </button>
                    </div>
                  )}

                  <form onSubmit={handleSendMessage} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', position: 'relative' }}>
                    {/* Plus Menu Button & Popover */}
                    <div ref={plusMobileRef} style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                      <button
                        type="button"
                        onClick={() => {
                          setShowPlusMenu(!showPlusMenu);
                          setShowWhisperPicker(false);
                        }}
                        title={t('chat.add_media_options')}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: showPlusMenu ? 'var(--color-primary)' : 'var(--text-muted)',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          padding: '0.25rem',
                          transition: 'transform 0.2s ease',
                          transform: showPlusMenu ? 'rotate(45deg)' : 'none'
                        }}
                      >
                        <Plus size={20} />
                      </button>

                      {showPlusMenu && (
                        <div 
                          className="glass-panel"
                          style={{
                            position: 'absolute',
                            bottom: '40px',
                            left: '0',
                            width: '180px',
                            backgroundColor: 'var(--bg-card)',
                            border: '1px solid var(--border-color)',
                            borderRadius: 'var(--radius-md)',
                            boxShadow: 'var(--shadow-lg)',
                            padding: '0.4rem',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '0.2rem',
                            zIndex: 150,
                            animation: 'pop-in 0.15s ease'
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setShowPlusMenu(false);
                              setShowEmojiPicker(!showEmojiPicker);
                            }}
                            className="plus-menu-item"
                          >
                            <Smile size={14} />
                            <span>{t('chat.emojis')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowPlusMenu(false);
                              fileInputRef.current?.click();
                            }}
                            className="plus-menu-item"
                          >
                            <Paperclip size={14} />
                            <span>{t('chat.attachment')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowPlusMenu(false);
                              setShowCreatePollModal(true);
                            }}
                            className="plus-menu-item"
                          >
                            <BarChart2 size={14} />
                            <span>{t('chat.create_poll')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowPlusMenu(false);
                              handleLaunchDoodle();
                            }}
                            className="plus-menu-item"
                          >
                            <Paintbrush size={14} />
                            <span>{t('chat.doodle_board')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowPlusMenu(false);
                              setShowLocation(true);
                            }}
                            className="plus-menu-item"
                          >
                            <MapPin size={14} />
                            <span>{t('chat.share_location')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowPlusMenu(false);
                              setShowContact(true);
                            }}
                            className="plus-menu-item"
                          >
                            <Users size={14} />
                            <span>{t('chat.share_contact')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowPlusMenu(false);
                              setShowEvent(true);
                            }}
                            className="plus-menu-item"
                          >
                            <CalendarPlus size={14} />
                            <span>{t('chat.create_event')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowPlusMenu(false);
                              setShowMeetingLink(true);
                            }}
                            className="plus-menu-item"
                          >
                            <Link2 size={14} />
                            <span>{t('chat.create_meeting_link')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowPlusMenu(false);
                              viewOnceInputRef.current?.click();
                            }}
                            className="plus-menu-item"
                          >
                            <Eye size={14} />
                            <span>{t('chat.view_once_photo')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowPlusMenu(false);
                              setShowStickers(true);
                            }}
                            className="plus-menu-item"
                          >
                            <Image size={14} />
                            <span>{t('chat.stickers')}</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Globe & Lock Icons for Public/Whisper modes */}
                    {activeThread.isGroup && (
                      <div ref={whisperMobileRef} style={{ display: 'flex', alignItems: 'center', gap: '0.2rem', position: 'relative' }}>
                        <button
                          type="button"
                          onClick={() => {
                            setWhisperTargetUserId('');
                            setShowWhisperPicker(false);
                            setShowPlusMenu(false);
                          }}
                          title={t('chat.send_public_message')}
                          style={{
                            background: 'none',
                            border: 'none',
                            color: !whisperTargetUserId ? 'var(--color-primary)' : 'var(--text-muted)',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            padding: '0.25rem',
                            borderRadius: '50%',
                            backgroundColor: !whisperTargetUserId ? 'rgba(var(--color-primary-rgb), 0.08)' : 'transparent',
                            transition: 'all 0.2s'
                          }}
                        >
                          <Globe size={18} />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setShowWhisperPicker(!showWhisperPicker);
                            setShowPlusMenu(false);
                          }}
                          title={t('chat.send_private_whisper')}
                          style={{
                            background: 'none',
                            border: 'none',
                            color: whisperTargetUserId ? '#6366F1' : 'var(--text-muted)',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            padding: '0.25rem',
                            borderRadius: '50%',
                            backgroundColor: whisperTargetUserId ? 'rgba(99, 102, 241, 0.08)' : 'transparent',
                            transition: 'all 0.2s'
                          }}
                        >
                          <Lock size={18} />
                        </button>

                        {showWhisperPicker && (
                          <div 
                            className="glass-panel"
                            style={{
                              position: 'absolute',
                              bottom: '40px',
                              left: '0',
                              width: '200px',
                              maxHeight: '180px',
                              overflowY: 'auto',
                              backgroundColor: 'var(--bg-card)',
                              border: '1px solid var(--border-color)',
                              borderRadius: 'var(--radius-md)',
                              boxShadow: 'var(--shadow-lg)',
                              padding: '0.4rem',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '0.2rem',
                              zIndex: 150,
                              animation: 'pop-in 0.15s ease'
                            }}
                          >
                            <div style={{ 
                              padding: '0.25rem 0.4rem', 
                              fontSize: '0.65rem', 
                              fontWeight: 700, 
                              color: 'var(--text-muted)', 
                              textTransform: 'uppercase', 
                              borderBottom: '1px solid var(--border-color)',
                              marginBottom: '0.2rem'
                            }}>
                              {t('chat.whisper_private_to')}
                            </div>
                            {activeGroupMembers
                              .filter(member => member.id !== user?.id)
                              .map(member => (
                                <button
                                  key={member.id}
                                  type="button"
                                  onClick={() => {
                                    setWhisperTargetUserId(member.id);
                                    setShowWhisperPicker(false);
                                  }}
                                  className="plus-menu-item"
                                  style={{
                                    color: whisperTargetUserId === member.id ? '#6366F1' : 'var(--text-main)',
                                    backgroundColor: whisperTargetUserId === member.id ? 'rgba(99, 102, 241, 0.08)' : 'transparent',
                                    padding: '0.4rem'
                                  }}
                                >
                                  <div style={{
                                    width: '16px',
                                    height: '16px',
                                    borderRadius: '50%',
                                    backgroundColor: 'var(--color-secondary)',
                                    color: 'white',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    fontWeight: 700,
                                    fontSize: '0.6rem',
                                    overflow: 'hidden'
                                  }}>
                                    {member.avatar_url ? (
                                      <img src={member.avatar_url} alt={member.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                    ) : (
                                      member.name.split(' ').map((n: string) => n[0]).join('').toUpperCase()
                                    )}
                                  </div>
                                  <span style={{ fontSize: '0.75rem' }}>{member.name}</span>
                                </button>
                              ))}
                            {activeGroupMembers.filter(member => member.id !== user?.id).length === 0 && (
                              <div style={{ padding: '0.4rem', fontSize: '0.7rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                                {t('chat.no_other_members')}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    <input 
                      type="text" 
                      placeholder={whisperTargetUserId 
                        ? t('chat.whisper_secretly_to', { v1: activeGroupMembers.find(m => m.id === whisperTargetUserId)?.name }) 
                        : `Write message...`}
                      value={chatInput}
                      onChange={(e) => {
                        setChatInput(e.target.value);
                        handleTypingInputChange();
                      }}
                      className="premium-input"
                      style={{ flex: 1, padding: '0.5rem 1rem', fontSize: '0.8rem', borderRadius: '9999px', border: whisperTargetUserId ? '1.5px dashed #6366F1' : '1px solid var(--border-color)' }}
                    />

                    <button
                      type="button"
                      onClick={() => setShowScheduleComposer(true)}
                      title={t('chat.schedule_message')}
                      style={{ background: 'none', border: 'none', color: chatInput.trim() ? 'var(--color-primary)' : 'var(--text-muted)', cursor: 'pointer', display: 'flex', alignItems: 'center', padding: '0.2rem' }}
                    >
                      <Clock size={18} />
                    </button>

                    <ChatVoiceNoteButton onAudio={handleVoiceNoteAudio} />

                    <button type="submit" className="premium-btn premium-btn-primary" style={{ borderRadius: '50%', width: '32px', height: '32px', padding: 0, justifyContent: 'center' }}>
                      <Send size={12} />
                    </button>
                  </form>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Parity Wave H, chat richness panels */}
      {forwardMessage && (
        <ForwardModal
          threads={threads}
          fromSender={forwardMessage.sender}
          onPick={(threadId) => {
            const body = parseReply(forwardMessage.text)?.body || forwardMessage.text;
            void postMessageToThread(threadId, buildForwardPayload(forwardMessage.sender, body));
            setForwardMessage(null);
          }}
          onClose={() => setForwardMessage(null)}
        />
      )}
      {threadMessage && activeThread && (
        <ThreadViewModal
          parent={threadMessage}
          replies={threadReplies(activeThread.messages, threadMessage.id)}
          onReply={(replyText) => {
            void postMessageToThread(activeThreadId, buildReplyPayload(threadMessage.id, threadMessage.sender, plainMessageText(threadMessage.text), replyText));
          }}
          onClose={() => setThreadMessage(null)}
        />
      )}
      {showStarred && (
        <StarredModal
          store={richStore}
          onOpenThread={(threadId) => setActiveThreadId(threadId)}
          onUnstar={(threadId, messageId) => setFlagValue(threadId, messageId, 'star', false, '', '', '', '')}
          onClose={() => setShowStarred(false)}
        />
      )}
      {showPinned && activeThread && (
        <PinnedModal
          store={richStore}
          threadId={activeThreadId}
          onUnpin={(messageId) => setFlagValue(activeThreadId, messageId, 'pin', false, '', '', '', '')}
          onClose={() => setShowPinned(false)}
        />
      )}
      {editHistoryMessage && (
        <EditHistoryModal
          edits={richStore.edits[richKey(activeThreadId, editHistoryMessage.id)] || []}
          currentText={plainMessageText(editHistoryMessage.text)}
          onClose={() => setEditHistoryMessage(null)}
        />
      )}
      {showScheduleComposer && activeThread && (
        <ScheduleMessageModal
          draft={chatInput}
          onSave={(text, sendAt) => {
            const item: RichScheduled = { id: newRichId(), threadId: activeThreadId, threadName: activeThread?.name || '', text, sendAt, status: 'pending', createdAt: new Date().toISOString(), serverSaved: false };
            updateRichStore((prev) => ({ ...prev, scheduled: [...prev.scheduled, item] }));
            syncRich({ action: 'schedule', scheduled: item });
            setShowScheduleComposer(false);
            setChatInput('');
          }}
          onClose={() => setShowScheduleComposer(false)}
        />
      )}
      {showScheduledList && (
        <ScheduledListModal
          scheduled={richStore.scheduled}
          onCancel={(id) => {
            updateRichStore((prev) => ({ ...prev, scheduled: prev.scheduled.map((x) => x.id === id ? { ...x, status: 'cancelled' } : x) }));
            syncRich({ action: 'schedule-cancel', scheduledId: id });
          }}
          onClose={() => setShowScheduledList(false)}
        />
      )}
      {showStickers && (
        <StickerPicker
          enabledPacks={richStore.stickerPacks}
          onTogglePack={(packId) => {
            updateRichStore((prev) => {
              const packs = prev.stickerPacks.includes(packId)
                ? prev.stickerPacks.filter((p) => p !== packId)
                : [...prev.stickerPacks, packId];
              return { ...prev, stickerPacks: packs.length > 0 ? packs : prev.stickerPacks };
            });
          }}
          onPick={(packId, label) => {
            void postMessageToThread(activeThreadId, buildStickerPayload(packId, label));
            setShowStickers(false);
          }}
          onClose={() => setShowStickers(false)}
        />
      )}
      {taskMessage && (
        <TaskCreateModal
          sourceText={taskMessage.text}
          sourceSender={taskMessage.sender}
          assignees={[{ id: user?.id || '', name: user?.name || 'You' }, ...(activeThread?.isGroup ? activeGroupMembers : allProfilesList).filter((p: any) => p.id !== user?.id).map((p: any) => ({ id: p.id as string, name: p.name as string }))]}
          onSave={(title, assigneeId, assigneeName, dueAt) => {
            const task: RichTask = { id: newRichId(), title, assigneeId, assigneeName, threadId: activeThreadId, threadName: activeThread?.name || '', sourceMessageId: taskMessage.id, sourceText: plainMessageText(taskMessage.text), sourceSender: taskMessage.sender, dueAt, status: 'open', createdAt: new Date().toISOString(), serverSaved: false };
            updateRichStore((prev) => ({ ...prev, tasks: [...prev.tasks, task] }));
            syncRich({ action: 'task', task });
            setTaskMessage(null);
          }}
          onClose={() => setTaskMessage(null)}
        />
      )}
      {showTasksList && (
        <TasksListModal
          tasks={richStore.tasks}
          onToggle={(id, done) => {
            updateRichStore((prev) => ({ ...prev, tasks: prev.tasks.map((x) => x.id === id ? { ...x, status: done ? 'done' : 'open' } : x) }));
            syncRich({ action: 'task-toggle', taskId: id, done });
          }}
          onDelete={(id) => {
            updateRichStore((prev) => ({ ...prev, tasks: prev.tasks.filter((x) => x.id !== id) }));
            syncRich({ action: 'task-delete', taskId: id });
          }}
          onOpenThread={(threadId) => setActiveThreadId(threadId)}
          onClose={() => setShowTasksList(false)}
        />
      )}
      {showAiHelper && activeThread && (
        <AiHelperPanel
          threadName={activeThread.name}
          messageCount={activeThread.messages.length}
          onCopyThread={() => {
            const lines = activeThread.messages.map((mm) => `${mm.sender} (${mm.time}): ${plainMessageText(mm.text)}`).join('\n');
            if (navigator.clipboard) void navigator.clipboard.writeText(lines);
          }}
          onClose={() => setShowAiHelper(false)}
        />
      )}
      {showLocation && (
        <LocationModal
          onSend={(lat, lng, label, duration) => {
            void postMessageToThread(activeThreadId, buildLocationPayload(lat, lng, label, duration));
            setShowLocation(false);
          }}
          onClose={() => setShowLocation(false)}
        />
      )}
      {showContact && (
        <ContactModal
          contacts={allProfilesList.map((p: any) => ({ id: p.id as string, name: p.name as string, email: (p.email as string) || '' }))}
          onSend={(contact) => {
            void postMessageToThread(activeThreadId, buildContactPayload(contact.name, contact.email, contact.id));
            setShowContact(false);
          }}
          onClose={() => setShowContact(false)}
        />
      )}
      {showEvent && (
        <EventModal
          onCreate={(fields: EventFields) => {
            setShowEvent(false);
            if (!user) {
              setSendError('Sign in to send messages. Guests can read, but messaging requires an account.');
              return;
            }
            const startIso = new Date(`${fields.date}T${fields.start}:00`).toISOString();
            const endIso = new Date(`${fields.date}T${fields.end}:00`).toISOString();
            const mins = Math.max(15, Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 60000));
            void giinApi.createMeeting({
              user_id: user.id,
              title: fields.title,
              time: startIso,
              duration: `${mins} minutes`,
              status: 'scheduled',
              host: user.name || 'You',
              require_waiting_room: false,
              passcode: null,
            }).then((saved: any) => {
              const meetingId = saved?.id || '';
              if (fields.addToCalendar && meetingId) {
                void giinApi.syncMeetingToCalendar(meetingId).catch(() => undefined);
              }
              void postMessageToThread(activeThreadId, buildEventPayload(fields.title, fields.date, fields.start, fields.end, fields.where, fields.details, meetingId, saved?.passcode || ''));
            }).catch((err: any) => {
              setSendError(err?.message || 'Could not create the event. Please try again.');
            });
          }}
          onClose={() => setShowEvent(false)}
        />
      )}
      {showMeetingLink && (
        <MeetingLinkModal
          defaultTitle={activeThread ? `Meeting with ${activeThread.name}` : 'GiinMeet meeting'}
          onCreate={(fields: MeetingLinkFields) => {
            setShowMeetingLink(false);
            if (!user) {
              setSendError('Sign in to send messages. Guests can read, but messaging requires an account.');
              return;
            }
            const durationMap: Record<string, string> = { '1h': '60 minutes', '24h': '24 hours', '7d': '7 days' };
            void giinApi.createMeeting({
              user_id: user.id,
              title: fields.title,
              time: new Date().toISOString(),
              duration: durationMap[fields.expiry] || '24 hours',
              status: 'scheduled',
              host: user.name || 'You',
              require_waiting_room: fields.waitingRoom,
              passcode: fields.requirePasscode ? fields.passcode : null,
            }).then((saved: any) => {
              const meetingId = saved?.id || '';
              const passcode = fields.requirePasscode ? fields.passcode : '';
              const now = new Date();
              const date = now.toLocaleDateString();
              const time = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
              void postMessageToThread(activeThreadId, `[MEET_INVITE:${fields.title}|${date}|${time}|${meetingId}|${passcode}]`);
            }).catch((err: any) => {
              setSendError(err?.message || 'Could not create the meeting link. Please try again.');
            });
          }}
          onClose={() => setShowMeetingLink(false)}
        />
      )}

      {/* Floating success toast */}
      {toastMessage && (
        <div style={{
          position: 'fixed',
          bottom: '24px',
          right: '24px',
          backgroundColor: '#10B981',
          color: 'white',
          padding: '0.75rem 1.5rem',
          borderRadius: 'var(--radius-md)',
          boxShadow: 'var(--shadow-lg)',
          zIndex: 99999,
          fontWeight: 600,
          animation: 'slide-in 0.2s ease'
        }}>
          {toastMessage}
        </div>
      )}

      {/* Parity Wave I: chat settings, group settings, member profile. */}
      {showChatSettings && activeThread && (
        <ChatSettingsPanel
          threadId={activeThread.id}
          threadName={activeThread.name}
          isGroup={activeThread.isGroup}
          onClose={() => setShowChatSettings(false)}
          onOpenGroupSettings={activeThread.isGroup ? () => { setShowChatSettings(false); setShowGroupSettings(true); } : undefined}
          onChanged={() => refreshMuted()}
        />
      )}
      {showGroupSettings && activeThread && activeThread.isGroup && (
        <GroupSettingsPanel
          threadId={activeThread.id}
          groupId={activeThread.id.substring(6)}
          threadName={activeThread.name}
          members={activeGroupMembers}
          user={user}
          onClose={() => setShowGroupSettings(false)}
          onGroupChanged={(patch) => {
            setThreads(prev => prev.map(th => th.id === activeThread.id ? { ...th, name: patch.name || th.name, avatar: patch.photoUrl || th.avatar } : th));
          }}
          onMembersChanged={() => setGroupMembersVersion(v => v + 1)}
          onOpenMemberProfile={(m) => { setShowGroupSettings(false); setProfileMember(m); }}
        />
      )}
      {profileMember && activeThread && (
        <MemberProfilePanel
          contextLabel={activeThread.name}
          memberName={profileMember.name}
          memberAvatarUrl={profileMember.avatar_url || ''}
          roleLabel={t(profileMember.role === 'creator' ? 'groupset.role_creator' : profileMember.role === 'admin' ? 'groupset.role_admin' : 'groupset.role_member')}
          isSelf={profileMember.id === user?.id}
          email={profileMember.email}
          joinedLabel={profileMember.joinedAt ? t('memberprof.member_since', { v1: new Date(profileMember.joinedAt).toLocaleDateString() }) : undefined}
          statusLines={[]}
          sharedFiles={extractSharedFiles(activeThread.messages).filter(f => f.sender === profileMember.name)}
          onMessage={() => { const m = profileMember; setProfileMember(null); handleStartChatWithContact(m); }}
          onVoiceCall={() => { const m = profileMember; const dmId = dmThreadIdFor(m.id); setProfileMember(null); handleStartChatWithContact(m); if (dmId) onStartMeeting(t('chat.voice_call', { v1: m.name }), dmId, false); }}
          onVideoCall={() => { const m = profileMember; const dmId = dmThreadIdFor(m.id); setProfileMember(null); handleStartChatWithContact(m); if (dmId) onStartMeeting(t('chat.video_meet', { v1: m.name }), dmId, true); }}
          personMuted={dmThreadIdFor(profileMember.id) ? isThreadMuted(dmThreadIdFor(profileMember.id)) : false}
          onToggleMutePerson={() => {
            const dmId = dmThreadIdFor(profileMember.id);
            if (!dmId) return;
            const next = isThreadMuted(dmId) ? 'all' : 'muted';
            setThreadNotifyMode(dmId, next, false);
            giinApi.saveChatSettings(dmId, next).then((res: any) => {
              if (res?.ok) setThreadNotifyMode(dmId, next, true);
            }).catch(() => { /* local copy still applies */ });
            refreshMuted();
          }}
          canAdmin={myGroupRole === 'admin' || myGroupRole === 'creator'}
          targetIsAdmin={profileMember.role === 'admin'}
          onMakeAdmin={async () => {
            const res: any = await giinApi.groupSettingsAction(activeThread.id.substring(6), 'set-role', { userId: profileMember.id, role: 'admin' });
            if (res?.ok) { setProfileMember({ ...profileMember, role: 'admin' }); setGroupMembersVersion(v => v + 1); }
            else { setToastMessage(res?.message || t('groupset.could_not_change_role')); setTimeout(() => setToastMessage(''), 3000); }
          }}
          onRemoveAdmin={async () => {
            const res: any = await giinApi.groupSettingsAction(activeThread.id.substring(6), 'set-role', { userId: profileMember.id, role: 'member' });
            if (res?.ok) { setProfileMember({ ...profileMember, role: 'member' }); setGroupMembersVersion(v => v + 1); }
            else { setToastMessage(res?.message || t('groupset.could_not_change_role')); setTimeout(() => setToastMessage(''), 3000); }
          }}
          onRemove={async () => {
            const res: any = await giinApi.groupSettingsAction(activeThread.id.substring(6), 'remove-member', { userId: profileMember.id });
            if (res?.ok) { setProfileMember(null); setGroupMembersVersion(v => v + 1); setToastMessage(t('groupset.member_removed')); setTimeout(() => setToastMessage(''), 3000); }
            else { setToastMessage(res?.message || t('groupset.could_not_remove_member')); setTimeout(() => setToastMessage(''), 3000); }
          }}
          onClose={() => setProfileMember(null)}
        />
      )}

      {/* Slide-down In-App Notification Banner */}

    </div>
  );
};
