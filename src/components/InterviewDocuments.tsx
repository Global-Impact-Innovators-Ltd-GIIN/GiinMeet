// Live Interview Mode, interview documents viewer.
//
// Interviewer only: this component is mounted inside InterviewPanel,
// which the candidate never mounts, and the API route refuses the
// candidate server-side as well. Files open through a signed URL
// that lives 10 minutes, minted per tap.
import React, { useCallback, useEffect, useState } from 'react';
import { FileText, Loader2, Trash2 } from 'lucide-react';
import { giinApi } from '../supabaseClient';

export interface InterviewDocument {
  kind: 'questions' | 'rubric';
  name: string;
  path: string;
  size: number | null;
  contentType: string | null;
  uploadedAt: string | null;
}

export const INTERVIEW_DOCUMENT_ACCEPT =
  '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation';

export async function uploadInterviewDocument(
  interviewId: string,
  accessToken: string,
  kind: 'questions' | 'rubric',
  file: File,
): Promise<{ ok: boolean; error?: string }> {
  const form = new FormData();
  form.append('action', 'upload');
  form.append('interviewId', interviewId);
  form.append('accessToken', accessToken);
  form.append('kind', kind);
  form.append('file', file);
  const res = await fetch('/api/interviews/documents', { method: 'POST', body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, error: data.message || 'That file could not be uploaded.' };
  return { ok: true };
}

async function documentsPost(payload: Record<string, unknown>): Promise<any> {
  const res = await fetch('/api/interviews/documents', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || 'Interview documents could not be loaded.');
  return data;
}

function fmtSize(bytes: number | null): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const InterviewDocuments: React.FC<{
  interviewId: string;
  token?: string | null;
  myRole: 'lead' | 'interviewer';
}> = ({ interviewId, token, myRole }) => {
  const [documents, setDocuments] = useState<InterviewDocument[] | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [busyPath, setBusyPath] = useState('');

  const load = useCallback(async () => {
    try {
      const accessToken = await giinApi.interviewSessionToken();
      const data = await documentsPost({
        action: 'list',
        interviewId,
        accessToken: accessToken || undefined,
        token: token || undefined,
      });
      setDocuments(data.documents || []);
      setErrorMsg('');
    } catch (e: any) {
      setDocuments([]);
      setErrorMsg(e?.message || 'Interview documents could not be loaded.');
    }
  }, [interviewId, token]);

  useEffect(() => { void load(); }, [load]);

  const open = async (doc: InterviewDocument) => {
    setBusyPath(doc.path);
    try {
      const accessToken = await giinApi.interviewSessionToken();
      const data = await documentsPost({
        action: 'open',
        interviewId,
        accessToken: accessToken || undefined,
        token: token || undefined,
        path: doc.path,
      });
      window.open(data.url, '_blank', 'noopener,noreferrer');
    } catch (e: any) {
      setErrorMsg(e?.message || 'That document could not be opened.');
    } finally {
      setBusyPath('');
    }
  };

  const remove = async (doc: InterviewDocument) => {
    setBusyPath(doc.path);
    try {
      const accessToken = await giinApi.interviewSessionToken();
      const data = await documentsPost({
        action: 'delete',
        interviewId,
        accessToken: accessToken || undefined,
        path: doc.path,
      });
      setDocuments(data.documents || []);
    } catch (e: any) {
      setErrorMsg(e?.message || 'That document could not be removed.');
    } finally {
      setBusyPath('');
    }
  };

  if (documents === null) {
    return (
      <span style={{ display: 'inline-flex', gap: '0.4rem', alignItems: 'center', fontSize: '0.85rem', color: 'var(--text-muted)' }}>
        <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> Loading interview documents
      </span>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
      <span style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-main)' }}>
        Interview documents <span style={{ fontWeight: 600, color: 'var(--text-muted)', fontSize: '0.8rem' }}>interviewers only, the candidate cannot see these</span>
      </span>
      {errorMsg && <span style={{ fontSize: '0.85rem', color: '#EF4444' }}>{errorMsg}</span>}
      {documents.length === 0 && !errorMsg && (
        <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>
          No question or rubric files uploaded for this interview yet.
        </span>
      )}
      {documents.map((doc) => (
        <div key={doc.path} style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', padding: '0.65rem 0.8rem', borderRadius: '8px', border: '1px solid var(--border-color)', backgroundColor: 'var(--bg-app)' }}>
          <FileText size={18} style={{ flexShrink: 0, color: 'var(--color-secondary)' }} />
          <span style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: 'block', fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{doc.name}</span>
            <span style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              {doc.kind === 'questions' ? 'Questions' : 'Rubric'}{doc.size ? `, ${fmtSize(doc.size)}` : ''}
            </span>
          </span>
          <button
            type="button"
            onClick={() => void open(doc)}
            disabled={busyPath === doc.path}
            className="premium-btn premium-btn-primary"
            style={{ height: '36px', padding: '0 0.85rem', fontSize: '0.85rem', flexShrink: 0 }}
          >
            {busyPath === doc.path ? <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> : 'Open'}
          </button>
          {myRole === 'lead' && (
            <button
              type="button"
              onClick={() => void remove(doc)}
              disabled={busyPath === doc.path}
              className="premium-btn premium-btn-secondary"
              style={{ height: '36px', padding: '0 0.6rem', flexShrink: 0 }}
              aria-label={`Remove ${doc.name}`}
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
      ))}
    </div>
  );
};
