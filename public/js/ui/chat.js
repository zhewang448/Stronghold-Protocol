// Text-only adaptation of RyantArgnisan/Stronghold-Protocol a649d92 (GPL-3.0-or-later); see NOTICE.md.
import { html, Icon } from './components.js';
import { useLayoutEffect, useRef } from '../../vendor/hooks.module.js';
import { store, useStore, shallowEqual } from '../store.js';
import { net } from '../net.js';
import { t } from '../../../shared/i18n.js';
import { CHAT_MAX_CHARS } from '../../../shared/constants.js';
import { chatMember } from './chatStore.js';
import { chatLength, normalizeChatText, validChatText } from '../../../shared/chat.js';
import { RoomChat } from './roomChat.js';
import { useChatPosition } from './chatPosition.js';
import { ChatPreview } from './chatPreview.js';
import { useSettings } from './settings.js';

export function chatFacts(state) {
  const member = state.chat?.code === state.room?.code && chatMember(state.room, state.me?.playerId);
  const seated = member && (state.room.seats || []).some((p) => p?.playerId === state.me.playerId && !p.isBot);
  const online = state.connection?.status === 'online';
  const reason = !online ? t('连接断开，聊天暂不可用') : !seated ? t('观战者只能阅读聊天') : null;
  return { member, canSend: !!seated && online && state.room?.textChat === true, reason };
}

let messageSeq = 0;
export async function sendChat({ store, net }) {
  const state = store.get(), code = state.chat?.code;
  if (!code || state.chat.sending || !chatFacts(state).canSend || net.status !== 'online') return false;
  const draft = state.chat.draft;
  const text = normalizeChatText(draft);
  if (!text) return false;
  if (chatLength(text) > CHAT_MAX_CHARS) {
    store.patch('chat', { error: { message: t('消息最多 {n} 字', { n: CHAT_MAX_CHARS }) } });
    return false;
  }
  if (!validChatText(text)) return false;
  const clientId = `chat-${Date.now().toString(36)}-${++messageSeq}`;
  const current = () => store.get().chat?.code === code && store.get().chat?.sendToken === clientId;
  store.patch('chat', { sending: true, sendToken: clientId, error: null });
  try {
    await net.request('room.chat', { text, clientId }, { queue: false });
    if (current() && store.get().chat.draft === draft) store.patch('chat', { draft: '' });
    return true;
  } catch (error) {
    if (current()) store.patch('chat', { error });
    return false;
  } finally {
    if (current()) store.patch('chat', { sending: false, sendToken: null });
  }
}

export function ChatPanel({ draft = false } = {}) {
  const settings = useSettings();
  const state = useStore((s) => ({ chat: s.chat, room: s.room, me: s.me, connection: s.connection }), shallowEqual);
  const chat = state.chat, facts = chatFacts(state);
  const toggle = useRef(null);
  const open = chat?.open, code = chat?.code;
  // When a match replaces an open waiting room, do not mark incoming chat as read behind a closed wheel.
  useLayoutEffect(() => () => {
    const current = store.get().chat;
    if (current?.code === code && current?.open) store.patch('chat', { open: false });
  }, [code]);
  const previews = settings.chatBubbles && !open ? (chat?.messages || []).filter(m => chat.previewIds?.includes(m.id)) : [];
  const placement = useChatPosition({ name: state.me?.name, playerId: state.me?.playerId, active: facts.member && state.room?.textChat, open, floating: !!previews.length });
  useLayoutEffect(() => {
    if (!settings.chatBubbles && chat?.previewIds?.length) store.patch('chat', { previewIds: [] });
  }, [settings.chatBubbles, chat?.previewIds]);
  if (!facts.member || !state.room?.textChat) return null;
  const setOpen = (value) => {
    store.patch('chat', { open: value, ...(value ? { unread: 0, previewIds: [] } : {}) });
  };
  const cls = `chat${state.room.inMatch ? ' chat--match' : ''}${draft ? ' chat--draft' : ''}`;
  return html`<aside ref=${placement.root} class=${cls} aria-label=${t('同盟聊天')}>
    <button ref=${toggle} type="button" class="chat__toggle" aria-expanded=${!!open} aria-controls="room-chat-body"
      title=${t('移动聊天位置（拖动或按方向键）')} ...${placement.events} onClick=${e => { if (!placement.draggedClick(e)) setOpen(!open); }}>
      <${Icon} name="message" /><span>${t('文字聊天')}</span>
      ${chat.unread ? html`<span class="chat__unread">${t('{n} 条未读', { n: chat.unread })}</span>` : null}
    </button>
    ${previews.length ? html`<${ChatPreview} key=${code} messages=${previews} body=${placement.body} onOpen=${() => setOpen(true)} />` : null}
    ${open ? html`<${RoomChat} key=${code} trigger=${toggle} placement=${placement} chat=${chat} facts=${facts}
      myId=${state.me?.playerId} onToggle=${setOpen} onChat=${() => sendChat({ store, net })} />` : null}
  </aside>`;
}
