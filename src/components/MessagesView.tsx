import { useCallback, useEffect, useRef, useState } from 'react';
import { MessageSquare, Send } from 'lucide-react';
import { apiRequest } from '../api/client.ts';
import {
  isRealtimeConnected,
  MESSAGE_NEW_EVENT,
  SOCKET_RECONNECTED_EVENT,
  SOCKET_STATUS_EVENT,
  useDataChanged,
} from '../utils/realtime.ts';
import { EmptyState, NoGroupState } from './EmptyState.tsx';
import { Modal } from './Modal.tsx';
import type { User } from '../types.ts';

interface Conversation {
  groupId: number;
  groupName: string;
  className: string;
  courseName: string;
  lecturerName: string;
  memberCount: number;
  unreadCount: number;
  lastBody: string;
  lastAt: string | null;
  lastSenderName: string;
}

interface ChatMessage {
  id: number;
  groupId: number;
  senderId: number;
  senderRole: string;
  senderName: string;
  senderStudentCode: string;
  audience: 'group' | 'lecturer';
  body: string;
  createdAt: string;
}

function formatTime(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
}

export function MessagesView({ user }: { user: User }) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [chatError, setChatError] = useState('');
  const [openGroup, setOpenGroup] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [connected, setConnected] = useState<boolean>(() => isRealtimeConnected());
  const openGroupRef = useRef<number | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const loadConversations = useCallback(async () => {
    try {
      const res = await apiRequest<{ conversations: Conversation[] }>('/api/messages/conversations');
      setConversations(res.conversations);
      setListError('');
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Không tải được danh sách nhóm.');
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchGroupMessages = useCallback(async (groupId: number) => {
    setLoadingMessages(true);
    try {
      const res = await apiRequest<{ messages: ChatMessage[] }>(`/api/messages/groups/${groupId}`);
      if (openGroupRef.current === groupId) {
        setMessages(res.messages);
        setChatError('');
      }
      setConversations((prev) => prev.map((c) => (c.groupId === groupId ? { ...c, unreadCount: 0 } : c)));
    } catch (err) {
      if (openGroupRef.current === groupId) {
        setChatError(err instanceof Error ? err.message : 'Không tải được tin nhắn.');
      }
    } finally {
      if (openGroupRef.current === groupId) {
        setLoadingMessages(false);
      }
    }
  }, []);

  useEffect(() => { void loadConversations(); }, [loadConversations, user.id]);

  useEffect(() => {
    openGroupRef.current = openGroup?.groupId ?? null;
  }, [openGroup]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, openGroup]);

  useDataChanged(() => { void loadConversations(); });

  useEffect(() => {
    const onStatus = (event: Event) => {
      const detail = (event as CustomEvent<{ connected?: boolean }>).detail;
      setConnected(Boolean(detail?.connected));
    };
    const onReconnected = () => {
      setConnected(true);
      void loadConversations();
      if (openGroupRef.current) {
        void fetchGroupMessages(openGroupRef.current);
      }
    };
    window.addEventListener(SOCKET_STATUS_EVENT, onStatus);
    window.addEventListener(SOCKET_RECONNECTED_EVENT, onReconnected);
    return () => {
      window.removeEventListener(SOCKET_STATUS_EVENT, onStatus);
      window.removeEventListener(SOCKET_RECONNECTED_EVENT, onReconnected);
    };
  }, [fetchGroupMessages, loadConversations]);

  useEffect(() => {
    const handler = (event: Event) => {
      const message = (event as CustomEvent<ChatMessage>).detail;
      const isOpen = openGroupRef.current === message.groupId;
      if (isOpen) {
        setMessages((prev) => (prev.some((m) => m.id === message.id) ? prev : [...prev, message]));
        if (message.senderId !== user.id) {
          void apiRequest(`/api/messages/groups/${message.groupId}/read`, {
            method: 'POST',
            body: JSON.stringify({}),
          }).catch(() => undefined);
        }
      }
      setConversations((prev) => {
        if (!prev.some((c) => c.groupId === message.groupId)) {
          void loadConversations();
          return prev;
        }
        return prev.map((c) => {
          if (c.groupId !== message.groupId) return c;
          return {
            ...c,
            lastBody: message.body,
            lastAt: message.createdAt,
            lastSenderName: message.senderName,
            unreadCount: isOpen || message.senderId === user.id ? 0 : c.unreadCount + 1,
          };
        });
      });
    };
    window.addEventListener(MESSAGE_NEW_EVENT, handler);
    return () => window.removeEventListener(MESSAGE_NEW_EVENT, handler);
  }, [loadConversations, user.id]);

  async function openConversation(conv: Conversation) {
    openGroupRef.current = conv.groupId;
    setOpenGroup(conv);
    setMessages([]);
    setChatError('');
    setDraft('');
    await fetchGroupMessages(conv.groupId);
  }

  async function send() {
    if (!openGroup || !draft.trim() || sending) return;
    setSending(true);
    setChatError('');
    try {
      const res = await apiRequest<{ message: ChatMessage }>(`/api/messages/groups/${openGroup.groupId}`, {
        method: 'POST',
        body: JSON.stringify({ body: draft.trim() }),
      });
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      setDraft('');
      setConversations((prev) =>
        prev.map((c) =>
          c.groupId === openGroup.groupId
            ? {
                ...c,
                lastBody: res.message.body,
                lastAt: res.message.createdAt,
                lastSenderName: res.message.senderName,
                unreadCount: 0,
              }
            : c,
        ),
      );
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Không gửi được tin nhắn.');
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-xl font-bold text-slate-900">Tin nhắn</h1>
        {!connected && (
          <span className="rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700">
            Đang kết nối lại...
          </span>
        )}
      </div>
      {listError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {listError}
        </div>
      )}
      {loading ? (
        <p className="text-sm text-slate-500">Đang tải...</p>
      ) : conversations.length === 0 ? (
        user.role === 'lecturer' ? (
          <EmptyState
            title="Chưa có nhóm nào để nhắn tin"
            hint="Khi trưởng nhóm tạo nhóm trong lớp của bạn, cuộc trò chuyện với nhóm sẽ hiện tại đây."
          />
        ) : (
          <NoGroupState role={user.role} />
        )
      ) : (
        <div className="space-y-3">
          {conversations.map((conv) => (
            <button
              key={conv.groupId}
              type="button"
              onClick={() => void openConversation(conv)}
              className="flex w-full items-center gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4 text-left hover:border-red-300 hover:bg-red-50/40"
            >
              <MessageSquare className="h-5 w-5 shrink-0 text-red-600" />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate font-semibold text-slate-900">{conv.groupName}</span>
                  {conv.unreadCount > 0 && (
                    <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white tabular-nums">
                      {conv.unreadCount}
                    </span>
                  )}
                </span>
                <span className="mt-0.5 block truncate text-sm text-slate-500">
                  {[conv.className, conv.courseName, conv.lecturerName ? `GV ${conv.lecturerName}` : '']
                    .filter(Boolean)
                    .join(' · ') || `${conv.memberCount} thành viên`}
                </span>
                {conv.lastBody && (
                  <span className="mt-0.5 block truncate text-sm text-slate-600">
                    {conv.lastSenderName}: {conv.lastBody}
                  </span>
                )}
              </span>
              {conv.lastAt && <span className="shrink-0 text-xs text-slate-400 tabular-nums">{formatTime(conv.lastAt)}</span>}
            </button>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(openGroup)}
        title={openGroup ? openGroup.groupName : ''}
        onClose={() => {
          openGroupRef.current = null;
          setOpenGroup(null);
          setChatError('');
        }}
        footer={
          openGroup ? (
            <div className="w-full space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span>
                  {user.role === 'lecturer'
                    ? 'Gửi tới: Cả nhóm'
                    : 'Gửi tới: Chỉ giảng viên phụ trách (thành viên khác không thấy)'}
                </span>
                {!connected && <span className="text-red-700 font-medium">Mất kết nối realtime - đang thử nối lại</span>}
              </div>
              <div className="flex items-end gap-3">
                <textarea
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                  rows={2}
                  placeholder={user.role === 'lecturer' ? 'Nhắn cho cả nhóm...' : 'Nhắn cho giảng viên...'}
                  className="flex-1 resize-none rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-red-600 focus:outline-none"
                />
                <button type="button" onClick={() => void send()} disabled={sending || !draft.trim()} className="btn-primary">
                  <Send className="h-4 w-4" /> {sending ? 'Đang gửi...' : 'Gửi'}
                </button>
              </div>
            </div>
          ) : undefined
        }
      >
        {openGroup && (
          <div className="flex h-full min-h-[300px] flex-col gap-4">
            <div className="text-sm text-slate-500 border-b border-slate-200 pb-3">
              {[openGroup.className, openGroup.courseName, openGroup.lecturerName ? `GV ${openGroup.lecturerName}` : '']
                .filter(Boolean)
                .join(' · ')}
            </div>
            {chatError && (
              <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
                {chatError}
              </div>
            )}
            <div ref={scrollRef} className="flex-1 space-y-4 overflow-y-auto pr-1">
              {loadingMessages && messages.length === 0 ? (
                <p className="text-sm text-slate-500">Đang tải tin nhắn...</p>
              ) : messages.length === 0 ? (
                <p className="text-sm text-slate-500">Chưa có tin nhắn.</p>
              ) : (
                messages.map((m) => {
                  const mine = m.senderId === user.id;
                  return (
                    <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[80%] rounded-2xl px-4 py-3 ${
                          mine ? 'bg-red-600 text-white' : 'bg-slate-100 text-slate-900'
                        }`}
                      >
                        <p className={`text-xs font-semibold ${mine ? 'text-red-100' : 'text-slate-500'}`}>
                          {m.senderName}
                          {m.senderStudentCode ? ` · ${m.senderStudentCode}` : ''}
                          {' · '}
                          {m.audience === 'group' ? 'Cả nhóm' : 'Chỉ giảng viên'}
                          {' · '}
                          {formatTime(m.createdAt)}
                        </p>
                        <p className="mt-1 whitespace-pre-wrap text-sm break-words">{m.body}</p>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}
