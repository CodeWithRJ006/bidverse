import type { ChatMessage } from '@bidverse/shared';
import { MessageSquare, Send, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

interface ChatWidgetProps {
  messages: ChatMessage[];
  myId: string;
  stealthMode?: boolean;
  onSend: (text: string) => void;
}

export function ChatWidget({
  messages,
  myId,
  stealthMode = false,
  onSend,
}: ChatWidgetProps) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [seenCount, setSeenCount] = useState(0);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      setSeenCount(messages.length);
      if (listRef.current) {
        listRef.current.scrollTop = listRef.current.scrollHeight;
      }
    }
  }, [open, messages.length]);

  const unread = open ? 0 : Math.max(0, messages.length - seenCount);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed) return;
    onSend(trimmed);
    setText('');
  };

  return (
    <div className="fixed bottom-4 left-4 z-40">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={`inline-flex items-center gap-2 rounded-full border px-4 py-2.5 text-xs font-bold shadow-2xl transition cursor-pointer ${
            stealthMode
              ? 'border-[#30363d] bg-[#1a1a1a] text-slate-200 hover:bg-[#252525] font-mono'
              : 'border-white/15 bg-slate-900/95 text-white hover:bg-slate-800 backdrop-blur-md'
          }`}
        >
          <MessageSquare className="h-4 w-4 text-amber-400" />
          <span>{stealthMode ? 'Console Chat' : 'Chat'}</span>
          {unread > 0 && (
            <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[10px] font-black text-slate-950">
              {unread}
            </span>
          )}
        </button>
      ) : (
        <div
          className={`w-[calc(100vw-2rem)] max-w-sm rounded-2xl border shadow-2xl flex flex-col overflow-hidden ${
            stealthMode
              ? 'border-[#30363d] bg-[#161616] font-mono'
              : 'border-white/15 bg-slate-950/95 backdrop-blur-xl'
          }`}
        >
          <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-xs font-bold text-white">
              <MessageSquare className="h-3.5 w-3.5 text-amber-400" />
              <span>{stealthMode ? 'Peer Discussion' : 'Room Chat'}</span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-slate-400 hover:text-white cursor-pointer"
              aria-label="Close chat"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div
            ref={listRef}
            className="h-60 overflow-y-auto p-3 space-y-2 text-xs"
          >
            {messages.length === 0 ? (
              <div className="flex h-full items-center justify-center text-slate-500">
                No messages yet — say hi!
              </div>
            ) : (
              messages.map((m) => {
                const isMe = m.playerId === myId;
                return (
                  <div
                    key={m.id}
                    className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                  >
                    <span className="text-[10px] text-slate-400 mb-0.5">
                      {!stealthMode && `${m.avatar} `}
                      {m.nickname}
                    </span>
                    <div
                      className={`max-w-[85%] rounded-xl px-3 py-1.5 break-words ${
                        isMe
                          ? 'bg-amber-500 text-slate-950 font-medium'
                          : 'bg-slate-800/90 text-slate-100'
                      }`}
                    >
                      {m.text}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <form
            onSubmit={handleSubmit}
            className="flex items-center gap-1.5 border-t border-white/10 p-2"
          >
            <input
              type="text"
              maxLength={200}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Type a message..."
              className="flex-1 rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!text.trim()}
              className="rounded-xl bg-amber-500 p-2 text-slate-950 hover:bg-amber-400 transition cursor-pointer disabled:opacity-40"
              aria-label="Send message"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
