// Shared floating UI for the room and the match. The room owns the draft and the moderated message stream.
import { useLayoutEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { t } from '../../../shared/i18n.js';
import { CHAT_MAX_CHARS } from '../../../shared/constants.js';
import { chatLength, normalizeChatText, validChatText } from '../../../shared/chat.js';
import { store } from '../store.js';
import { html, Icon } from './components.js';
import { GIcon } from './gameComponents.js';
import { ChatWindow } from './chatWindow.js';
import { EmoteWheel, ensureEmoteCss } from './emotes.js';
import { describeError } from './toasts.js';

const cx = (...parts) => parts.filter(Boolean).join(' ');

export function RoomChat({ trigger, placement, chat, facts, myId, onToggle, onChat, onSend, disabled }) {
  const [pinned, setPinned] = useState(false);
  const [emotes, setEmotes] = useState(() => !!onSend && !chat.unread);
  const dialog = useRef(null);
  useLayoutEffect(() => { ensureEmoteCss(); }, []);
  // Only the visible history acknowledges live messages. A room's toggle already drives chat.open.
  useLayoutEffect(() => {
    if (placement) return;
    if (store.get().chat.code === chat.code) store.patch('chat', { open: !emotes, ...(!emotes ? { unread: 0, previewIds: [] } : {}) });
    return () => {
      if (store.get().chat.code === chat.code) store.patch('chat', { open: false });
    };
  }, [chat.code, emotes]);
  useLayoutEffect(() => {
    if (pinned) return;
    const outside = e => {
      if (!trigger.current?.contains(e.target) && !dialog.current?.contains(e.target)) onToggle(false);
    };
    window.addEventListener('pointerdown', outside, true);
    return () => window.removeEventListener('pointerdown', outside, true);
  }, [pinned, onToggle]);
  const close = () => { onToggle(false); queueMicrotask(() => trigger.current?.focus({ preventScroll: true })); };
  const tabs = html`
    <button type="button" class=${cx('echat__tab', !emotes && 'is-on', chat.unread && 'is-unread')}
      aria-label=${t('聊天历史')} title=${t('聊天历史')} aria-pressed=${!emotes} onClick=${() => setEmotes(false)}>
      <${Icon} name="message" />
    </button>
    ${onSend ? html`<button type="button" class=${cx('echat__tab', emotes && 'is-on')}
      aria-label=${t('表情')} title=${t('表情')} aria-pressed=${emotes} onClick=${() => setEmotes(true)}>
      <${GIcon} name="emote" />
    </button>` : null}`;
  const pinControl = html`<button type="button" class=${cx('echat__tab', 'echat__pin', pinned && 'is-on')}
    aria-label=${pinned ? t('取消固定交流框') : t('固定交流框')} title=${pinned ? t('取消固定交流框') : t('固定交流框')}
    aria-pressed=${pinned} onClick=${() => setPinned(!pinned)}><${Icon} name="pin" /></button>`;
  return html`<${ChatWindow} trigger=${trigger} placement=${placement} panelRef=${dialog} tabs=${tabs} pinControl=${pinControl} onClose=${close}>
    <div class=${cx('ewheel__compose', emotes && 'is-emotes')}>
      ${emotes
        ? html`<${EmoteWheel} embedded open onSend=${onSend} onToggle=${() => { if (!pinned) close(); }} disabled=${disabled || chat.sending} />`
        : html`<section class="echat__history-pane" aria-label=${t('聊天历史')}>
            <${ChatHistory} history=${chat.messages} myId=${myId} />
          </section>`}
    </div>
    <${Composer} chat=${chat} facts=${facts} onChat=${onChat} focus=${!!placement} />
  <//>`;
}

function Composer({ chat, facts, onChat, focus }) {
  const composing = useRef(false), input = useRef(null);
  const setDraft = draft => store.patch('chat', { draft, error: null });
  const { draft, sending, error } = chat;
  const count = chatLength(draft);
  const valid = count <= CHAT_MAX_CHARS && validChatText(normalizeChatText(draft));
  useLayoutEffect(() => { if (focus && facts.canSend) input.current?.focus({ preventScroll: true }); }, []);
  const submit = e => {
    e.preventDefault();
    if (composing.current || !facts.canSend) return;
    input.current?.focus({ preventScroll: true });
    if (!sending && valid) onChat();
  };
  return html`<div class="echat">
    ${facts.reason ? html`<p class="echat__notice" role="status">${facts.reason}</p>` : null}
    ${error ? html`<p class="echat__error chat__error" role="alert">${describeError(error)}</p>` : null}
    <form class="echat__form" onSubmit=${submit}>
      <div class="echat__field">
        <input type="text" class="echat__input chat__input" ref=${input} value=${draft} placeholder=${t('聊天消息')}
          aria-label=${t('聊天消息')} disabled=${!facts.canSend} aria-invalid=${!!draft && !valid}
          onCompositionStart=${() => { composing.current = true; }}
          onCompositionEnd=${e => { composing.current = false; setDraft(e.currentTarget.value); }}
          onInput=${e => setDraft(e.currentTarget.value)}
          onKeyDown=${e => {
            const ime = composing.current || e.isComposing || e.keyCode === 229;
            if (e.key === 'Escape' && !ime) return;
            if (e.key === 'Enter' && (ime || e.shiftKey)) e.preventDefault();
            e.stopPropagation();
          }} />
        <span class="echat__count">${count}/${CHAT_MAX_CHARS}</span>
      </div>
      <button type="submit" class="echat__send" disabled=${!facts.canSend} aria-disabled=${sending || !valid ? 'true' : 'false'}
        onPointerDown=${e => e.preventDefault()}>${sending ? t('发送中…') : t('发送')}</button>
    </form>
  </div>`;
}

/** Keep the scroll position when reading older messages. New history mounts at the bottom. */
function ChatHistory({ history, myId }) {
  const list = useRef(null), follow = useRef(true);
  useLayoutEffect(() => {
    if (follow.current && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [history]);
  return html`<div class="echat__history chat__log" ref=${list} role="log" aria-label=${t('聊天历史')} aria-live="polite"
    onScroll=${e => { const el = e.currentTarget; follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; }}>
    ${history.length ? history.map(m => html`<div key=${m.id} class=${cx('echat__entry', m.playerId === myId && 'is-self', m.role === 'system' && 'chat__message--system')}>
      <div class="echat__meta"><span>${m.role === 'system' ? t('主机消息') : m.name}${m.playerId === myId ? ` (${t('你')})` : ''}</span>
        ${Number.isFinite(m.at) ? html`<time>${new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time>` : null}</div>
      <div class="echat__text chat__text" dir="auto">${m.text}</div>
    </div>`) : html`<div class="echat__empty">${t('暂无聊天记录')}</div>`}
  </div>`;
}
