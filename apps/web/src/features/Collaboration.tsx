import { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api, knowledgeApi } from '@/client/runtime';
import { stamp } from '@/shared/model';
import { usePage, useRefresh, useWorkspace } from '@/shared/state';
import { Guard, More } from '@/shared/query-states';
import { Button, ErrorState, Field, SectionTitle } from '@/shared/ui';

type Entity = 'TASK' | 'PROJECT' | 'MEETING' | 'DOCUMENT';
const reactions = { like: '👍', celebrate: '🎉', heart: '❤️' };

export function Comments({ entityType, entityId }: { entityType: Entity; entityId: string }) {
  const { has, subscribe } = useWorkspace();
  const canRead = has('comment.read');
  const canWrite = has('comment.create');
  const refresh = useRefresh();
  useEffect(() => {
    if (canRead && entityType !== 'TASK')
      return subscribe('subscribe:comments', `${entityType}:${entityId}`);
    return undefined;
  }, [canRead, entityType, entityId, subscribe]);
  const [reply, setReply] = useState<{ id: string; author: string } | null>(null);
  const [text, setText] = useState('');
  const [mentions, setMentions] = useState<string[]>([]);
  const list = usePage(
    'discussion',
    (p, signal) =>
      knowledgeApi.comments(
        {
          entityType,
          entityId,
          limit: p.limit,
          cursor: p.cursor,
          sort: 'oldest',
        },
        signal,
      ),
    { entityType, entityId },
    canRead,
    15000,
  );
  const members = usePage(
    'discussion-members',
    api.members,
    {},
    canRead && canWrite && has('membership.read'),
  );
  const post = useMutation({
    mutationFn: () =>
      knowledgeApi.postComment({
        entityType,
        entityId,
        content: text.trim(),
        parentId: reply?.id,
        mentionedUserIds: mentions,
      }),
    onSuccess: async () => {
      setText('');
      setReply(null);
      setMentions([]);
      await refresh();
    },
  });
  const react = useMutation({
    mutationFn: ({ id, emoji, selected }: { id: string; emoji: string; selected: boolean }) =>
      knowledgeApi.react(id, emoji, selected),
    onSuccess: refresh,
  });
  if (!canRead) return null;

  const byId = new Map(list.items.map((item) => [item.id, item]));
  const children = new Map<string | null, typeof list.items>();
  for (const item of list.items) {
    const parent = item.parentId && byId.has(item.parentId) ? item.parentId : null;
    const group = children.get(parent) ?? [];
    group.push(item);
    children.set(parent, group);
  }
  const stack = [...(children.get(null) ?? [])].reverse();
  const ordered: typeof list.items = [];
  while (stack.length) {
    const row = stack.pop()!;
    ordered.push(row);
    stack.push(...[...(children.get(row.id) ?? [])].reverse());
  }

  return (
    <div className="mt-6">
      <SectionTitle title="Comments" />
      <Guard query={list}>
        {!ordered.length && <p className="text-muted">No comments yet.</p>}
        {ordered.map((item) => (
          <div
            id={`comment-${item.id}`}
            key={item.id}
            className={`comment ${item.parentId ? 'ml-5' : ''}`}
          >
            <strong>{item.author?.name}</strong>
            <span className="text-muted">{stamp(item.createdAt)}</span>
            {item.parentId && (
              <p className="text-muted">
                Reply to {byId.get(item.parentId)?.author?.name ?? 'a comment'}
              </p>
            )}
            <p>{item.content}</p>
            <div className="flex flex-wrap gap-2">
              {canWrite && (
                <Button
                  variant="ghost"
                  onClick={() =>
                    setReply({ id: item.id, author: item.author?.name ?? 'this comment' })
                  }
                >
                  Reply
                </Button>
              )}
              {Object.entries(reactions).map(([emoji, symbol]) => {
                const reaction = item.reactions.find((row) => row.emoji === emoji);
                if (!canWrite && !reaction) return null;
                return (
                  <Button
                    key={emoji}
                    variant="ghost"
                    aria-label={`${emoji} reaction`}
                    aria-pressed={Boolean(reaction?.selected)}
                    disabled={!canWrite || react.isPending}
                    onClick={() =>
                      react.mutate({ id: item.id, emoji, selected: !reaction?.selected })
                    }
                  >
                    {symbol} {reaction?.count ?? ''}
                  </Button>
                );
              })}
            </div>
          </div>
        ))}
        <More query={list} />
      </Guard>
      {react.isError && (
        <ErrorState
          error={react.error}
          retry={() => react.variables && react.mutate(react.variables)}
        />
      )}
      {canWrite && (
        <form
          className="form-stack mt-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (text.trim()) post.mutate();
          }}
        >
          {reply && (
            <div className="flex items-center gap-2">
              <span>Replying to {reply.author}</span>
              <Button variant="ghost" onClick={() => setReply(null)}>
                Cancel reply
              </Button>
            </div>
          )}
          <Field name={`message-${entityId}`} label="Write a comment">
            <textarea
              id={`message-${entityId}`}
              rows={2}
              maxLength={10000}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </Field>
          {has('membership.read') && (
            <Field name={`mentions-${entityId}`} label="Mention members">
              <select
                id={`mentions-${entityId}`}
                multiple
                value={mentions}
                onChange={(event) =>
                  setMentions(
                    Array.from(event.target.selectedOptions, (option) => option.value).slice(0, 10),
                  )
                }
              >
                {members.items.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
              </select>
              <More query={members} />
            </Field>
          )}
          {post.isError && <ErrorState error={post.error} retry={() => post.mutate()} />}
          <Button type="submit" disabled={!text.trim() || post.isPending}>
            {reply ? 'Post reply' : 'Post comment'}
          </Button>
        </form>
      )}
    </div>
  );
}
