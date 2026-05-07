import { useState, useRef, useEffect, type FormEvent } from 'react';
import { useApp } from '../state/store';

export function Chat() {
  const { activeProject, sendChat } = useApp();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [activeProject.chat]);

  async function send(e?: FormEvent) {
    e?.preventDefault();
    if (!text.trim() || busy) return;
    const msg = text.trim();
    setText('');
    setBusy(true);
    try {
      await sendChat(msg);
    } finally {
      setBusy(false);
    }
  }

  const suggestions = [
    'Map my application end-to-end',
    'Focus on billing and checkout flows',
    'Where do I have coverage gaps?',
    'Why is the discount code flow broken?',
  ];

  return (
    <div className="content no-pad chat-shell">
      <div className="chat-stream" ref={scrollRef}>
        {activeProject.chat.length === 0 && (
          <div className="chat-empty">
            <div className="chat-mark"><span className="mark"><span /></span></div>
            <h2>How should I explore <strong>{activeProject.name}</strong>?</h2>
            <p>Tell me what to map. I'll spin up parallel sessions across web, iOS, and Android and report back.</p>
            <div className="chat-suggestions">
              {suggestions.map((s) => (
                <button key={s} className="chat-suggest" onClick={() => setText(s)}>{s}</button>
              ))}
            </div>
          </div>
        )}

        {activeProject.chat.map((m) => (
          <div key={m.id} className={`chat-msg ${m.role}`}>
            <div className="chat-avatar">{m.role === 'user' ? 'CC' : <span className="brand-mini" />}</div>
            <div className="chat-body">
              <div className="chat-meta">
                <strong>{m.role === 'user' ? 'You' : 'MrQA'}</strong>
                <span>{new Date(m.ts).toLocaleTimeString()}</span>
              </div>
              <div className="chat-text">{m.text || <span className="chat-typing"><span /><span /><span /></span>}</div>
              {m.attachments?.map((a) => (
                <div key={a.refId} className="chat-attach">
                  <span className="tag violet">{a.kind}</span> {a.label}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <form className="chat-composer" onSubmit={send}>
        <textarea
          className="textarea"
          rows={2}
          placeholder="Tell the agent what to do…"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
          }}
        />
        <button className="btn btn-primary" type="submit" disabled={busy || !text.trim()}>
          {busy ? 'Thinking…' : 'Send'} ↵
        </button>
      </form>

      <style>{`
        .chat-shell { display: flex; flex-direction: column; height: 100%; }
        .chat-stream { flex: 1; overflow-y: auto; padding: 24px 32px; display: flex; flex-direction: column; gap: 18px; }
        .chat-empty { max-width: 560px; margin: 80px auto; text-align: center; }
        .chat-mark .mark { display: inline-grid; place-items: center; width: 44px; height: 44px; border-radius: 12px; background: linear-gradient(135deg, var(--accent), var(--accent-2)); margin-bottom: 16px; box-shadow: 0 6px 20px -4px var(--accent-glow); }
        .chat-mark .mark span { width: 14px; height: 14px; border-radius: 4px; background: #fff; }
        .chat-empty h2 { font-size: 22px; font-weight: 600; margin-bottom: 8px; }
        .chat-empty p { color: var(--text-dim); font-size: 14.5px; }
        .chat-suggestions { display: flex; flex-direction: column; gap: 8px; max-width: 460px; margin: 24px auto 0; }
        .chat-suggest { background: var(--bg-card); border: 1px solid var(--border); border-radius: 8px; padding: 10px 14px; font-size: 13.5px; color: var(--text); text-align: left; }
        .chat-suggest:hover { border-color: var(--accent); background: var(--bg-hover); }
        .chat-msg { display: flex; gap: 12px; max-width: 800px; }
        .chat-avatar { width: 30px; height: 30px; flex-shrink: 0; border-radius: 8px; background: var(--bg-card); border: 1px solid var(--border); display: grid; place-items: center; font-size: 11px; font-weight: 700; color: var(--text-dim); }
        .chat-msg.user .chat-avatar { background: linear-gradient(135deg, #5b9eff, #7c5cff); color: #fff; border: none; }
        .brand-mini { width: 14px; height: 14px; border-radius: 4px; background: linear-gradient(135deg, var(--accent), var(--accent-2)); }
        .chat-body { flex: 1; min-width: 0; }
        .chat-meta { display: flex; gap: 8px; align-items: baseline; font-size: 12.5px; color: var(--text-faint); margin-bottom: 4px; }
        .chat-meta strong { color: var(--text); font-weight: 600; }
        .chat-text { background: var(--bg-card); border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px; font-size: 14px; line-height: 1.55; color: var(--text); white-space: pre-wrap; }
        .chat-msg.user .chat-text { background: rgba(124, 92, 255, 0.10); border-color: rgba(124, 92, 255, 0.3); }
        .chat-attach { margin-top: 8px; padding: 8px 12px; background: var(--bg-elev); border: 1px solid var(--border); border-radius: 8px; font-size: 13px; }
        .chat-typing { display: inline-flex; gap: 4px; }
        .chat-typing span { width: 5px; height: 5px; border-radius: 50%; background: var(--text-faint); animation: blink 1.2s infinite; }
        .chat-typing span:nth-child(2) { animation-delay: 0.2s; }
        .chat-typing span:nth-child(3) { animation-delay: 0.4s; }
        @keyframes blink { 0%,80%,100% { opacity: 0.3; } 40% { opacity: 1; } }
        .chat-composer { padding: 16px 32px 20px; border-top: 1px solid var(--border); display: flex; gap: 8px; align-items: flex-end; background: var(--bg); }
        .chat-composer .textarea { flex: 1; min-height: 60px; }
      `}</style>
    </div>
  );
}
