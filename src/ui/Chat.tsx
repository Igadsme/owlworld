import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { ChatMessage } from '../../shared/protocol/messages';
import { CHAT_LIMIT } from '../../shared/social/text';
import { get } from '../net/api';
import { getClient } from '../game/client/GameClient';
import { useGameStore, type GameStore } from '../state/store';
import { Icon } from './icons';

export type Channel = GameStore['chatChannel'];
export const keyOf = (channel: Channel): string =>
  channel.kind === 'dm' ? channel.id : channel.kind;

export function belongs(message: ChatMessage, channel: Channel, me: string): boolean {
  if (channel.kind === 'dm')
    return (
      message.channel === 'dm' &&
      (message.from.id === channel.id || (message.from.id === me && message.to === channel.id))
    );
  return message.channel === channel.kind;
}

/** Opens a conversation from anywhere in the interface. */
export function openChat(channel: Channel): void {
  const { unread, set } = useGameStore.getState();
  set({
    chatOpen: true,
    chatChannel: channel,
    panel: null,
    unread: { ...unread, [keyOf(channel)]: 0 },
  });
}

const loaded = new Set<string>();
/** Older messages come from the server the first time a conversation is opened in a visit. */
export function useHistory(channel: Channel, wanted: boolean): void {
  const online = useGameStore((state) => state.online);
  const session = useGameStore((state) => state.self?.entity);
  const groupId = useGameStore((state) => state.groups?.group?.id);
  useEffect(() => {
    if (!wanted || !online || channel.kind === 'local') return;
    const id = channel.kind === 'dm' ? channel.id : groupId;
    if (!id) return;
    const key = `${session}:${channel.kind}:${id}`;
    if (loaded.has(key)) return;
    loaded.add(key);
    get<ChatMessage[]>(`/api/messages/${channel.kind}/${id}`)
      .then((history) => {
        const current = useGameStore.getState().chat;
        const known = new Set(current.map((message) => message.id));
        const merged = [...history.filter((message) => !known.has(message.id)), ...current].sort(
          (a, b) => a.at - b.at,
        );
        useGameStore.setState({ chat: merged });
      })
      .catch(() => loaded.delete(key));
  }, [wanted, channel, groupId, online, session]);
}

/** Everyone the player has a conversation with, the group first. */
export function conversations(
  { chat, groups, self }: Pick<GameStore, 'chat' | 'groups' | 'self'>,
  current?: Channel,
): { channel: Channel; label: string }[] {
  const list: { channel: Channel; label: string }[] = [];
  const group = groups?.group;
  if (group) list.push({ channel: { kind: 'group' }, label: group.name });
  const people = new Map<string, string>();
  for (const message of chat)
    if (message.channel === 'dm' && message.from.id !== self?.id)
      people.set(message.from.id, message.from.name);
  if (current?.kind === 'dm') people.set(current.id, current.name);
  for (const [id, name] of people) list.push({ channel: { kind: 'dm', id, name }, label: name });
  return list;
}

export function Chat() {
  const { chat, chatOpen, chatChannel, unread, self, groups, online, mutedPlayers, set } =
    useGameStore();
  const [text, setText] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const input = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLOListElement>(null);
  const me = self?.id ?? '';
  const group = groups?.group ?? null;

  const channels = useMemo(
    () => [
      { channel: { kind: 'local' } as const, label: 'Nearby' },
      ...conversations({ chat, groups, self }, chatChannel),
    ],
    [chat, chatChannel, groups, self],
  );

  const messages = chat.filter(
    (message) => belongs(message, chatChannel, me) && !mutedPlayers[message.from.id],
  );

  useHistory(chatChannel, chatOpen);
  useEffect(() => {
    if (chatOpen) input.current?.focus();
  }, [chatOpen, chatChannel]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages.length, chatOpen, chatChannel]);
  useEffect(() => {
    if (chatOpen || chat.length === 0) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [chatOpen, chat.length]);

  const close = (): void => {
    set({ chatOpen: false });
    document.querySelector<HTMLElement>('canvas.campus')?.focus({ preventScroll: true });
  };
  const send = (event: FormEvent): void => {
    event.preventDefault();
    const clean = text.trim();
    if (clean)
      getClient()?.send({
        t: 'chat',
        channel: chatChannel.kind,
        text: clean,
        ...(chatChannel.kind === 'dm' ? { to: chatChannel.id } : {}),
      });
    setText('');
    close();
  };
  const select = (channel: Channel): void =>
    set({ chatChannel: channel, unread: { ...unread, [keyOf(channel)]: 0 } });
  const waiting = Object.values(unread).reduce((total, count) => total + count, 0);
  // While walking, only fresh messages show, and they fade on their own.
  const recent = chatOpen
    ? []
    : chat.filter((message) => now - message.at < 9000 && !mutedPlayers[message.from.id]).slice(-4);

  if (!chatOpen)
    return (
      <div className="chat">
        <ol className="chat-log is-recent" aria-live="polite" aria-label="Recent messages">
          {recent.map((message) => (
            <Line
              key={message.id}
              message={message}
              me={me}
              tag={
                message.channel === 'local'
                  ? undefined
                  : message.channel === 'dm'
                    ? 'private'
                    : 'group'
              }
            />
          ))}
        </ol>
        <button
          type="button"
          className="chat-open"
          onClick={() => set({ chatOpen: true, unread: { ...unread, [keyOf(chatChannel)]: 0 } })}
        >
          <Icon name="chat" size={18} /> Say something <kbd className="key">Enter</kbd>
          {waiting > 0 && <span className="badge">{waiting}</span>}
        </button>
      </div>
    );
  return (
    <section className="chat is-open" aria-label="Chat">
      <div className="chat-channels" role="group" aria-label="Conversations">
        {channels.map(({ channel, label }) => (
          <button
            key={keyOf(channel)}
            type="button"
            aria-pressed={keyOf(channel) === keyOf(chatChannel)}
            onClick={() => select(channel)}
          >
            {label}
            {unread[keyOf(channel)] ? (
              <span className="count">{unread[keyOf(channel)]}</span>
            ) : null}
          </button>
        ))}
        <button type="button" className="icon-button small" aria-label="Close chat" onClick={close}>
          <Icon name="close" size={16} />
        </button>
      </div>
      <ol className="chat-log" ref={log} aria-live="polite" aria-label="Messages" tabIndex={0}>
        {messages.map((message) => (
          <Line key={message.id} message={message} me={me} />
        ))}
        {messages.length === 0 && (
          <li className="empty">
            {chatChannel.kind === 'local'
              ? online
                ? 'People within earshot will see this.'
                : 'Nobody else is here, but you can talk to yourself.'
              : 'No messages yet.'}
          </li>
        )}
      </ol>
      <form onSubmit={send}>
        <input
          ref={input}
          value={text}
          maxLength={CHAT_LIMIT}
          aria-label="Message"
          placeholder={
            chatChannel.kind === 'local'
              ? 'Say something nearby'
              : chatChannel.kind === 'group'
                ? `Message ${group?.name ?? 'your group'}`
                : `Message ${chatChannel.name}`
          }
          onChange={(event) => setText(event.target.value)}
        />
        <button type="submit" className="icon-button" aria-label="Send">
          <Icon name="next" />
        </button>
      </form>
    </section>
  );
}

function Line({ message, me, tag }: { message: ChatMessage; me: string; tag?: string }) {
  const mine = message.from.id === me;
  return (
    <li>
      {mine ? (
        <strong>{message.from.name}</strong>
      ) : (
        <button
          type="button"
          className="chat-name"
          onClick={() => useGameStore.getState().openPanel('profile', message.from)}
        >
          {message.from.name}
        </button>
      )}
      {tag && <span className="tag">{tag}</span>} <span>{message.text}</span>
    </li>
  );
}
