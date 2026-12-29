import * as React from 'react'
import { sessionFeeds } from '../ui/feeds.ts'
import { Scope } from '../ui/Scope.tsx'
import { Launch } from '../ui/Launch.tsx'
import type { Navigate } from '../ui/gateway.ts'

type Slot =
  | 'conversation.composer'
  | 'conversation.view'
  | 'conversation.input.dock'
  | 'sidebar.footer.action'
type Options = { name: Slot; id: string; label?(): string; order: number }
type Slots = {
  inject(name: Slot, install: () => unknown): () => void
  register(
    options: {
      name: 'conversation.composer'
      priority: number
      select(props: { sessionId?: string; pendingInteraction?: unknown }): object | null
    },
    component: () => null,
  ): () => void
  register<T>(options: Options, component: (props: T) => React.ReactElement): unknown
}
type Client = {
  slots: Slots
  uiConversation: {
    views: {
      register(def: {
        target: string
        create(): { empty: boolean; replace(): boolean; apply(): boolean }
        isActive(snapshot: boolean): boolean
      }): () => void
    }
    binding(id: string): { activate(name: string): void }
  }
  uiWorkspace: { openSession(id: string): void }
  sessions: {
    using(
      id: string,
      meta: { source: string },
      callback: (ref: {
        binding: { session: { rename(text: string): Promise<{ ok: boolean }> } }
      }) => Promise<{ ok: boolean }>,
    ): Promise<{ ok: boolean }>
  }
}
type View = { sessionId: string; active?: boolean }
export function teamClient() {
  return {
    inject: ['slots', 'uiWorkspace', 'sessions', 'uiConversation'],
    apply(ctx: Client) {
      // Membership is verified by the server. Only activate this private view
      // target for a confirmed session; ordinary blank chats keep their hero.
      const presence = 'dsh-agent-team.presence'
      ctx.uiConversation.views.register({
        target: presence,
        create: () => ({ empty: false, replace: () => true, apply: () => true }),
        isActive: (ready) => ready,
      })
      const feeds = sessionFeeds((id) => ctx.uiConversation.binding(id).activate(presence))
      // Only while the native Team view is mounted. The host keeps the draft
      // alive and retains priority for outstanding native interactions.
      const occupy = (id: string) =>
        ctx.slots.inject('conversation.composer', () =>
          ctx.slots.register(
            {
              name: 'conversation.composer',
              priority: -20,
              select: ({ sessionId, pendingInteraction }) =>
                sessionId === id && pendingInteraction == null ? {} : null,
            },
            () => null,
          ),
        )
      const show = new Set<() => void>()
      const start = () => {
        for (const fn of show) fn()
      }
      const open: Navigate = async (id, title) => {
        if (title) {
          // A cosmetic failure must never turn a completed create into a retry.
          try {
            const result = await ctx.sessions.using(id, { source: 'dsh-agent-team' }, (ref) =>
              ref.binding.session.rename(title),
            )
            if (!result.ok) console.warn('Team title remains available in the Team panel.')
          } catch {
            console.warn('Team title remains available in the Team panel.')
          }
        }
        ctx.uiWorkspace.openSession(id)
      }
      const view = 'conversation.view',
        dock = 'conversation.input.dock',
        sidebar = 'sidebar.footer.action'
      ctx.slots.inject(view, () =>
        ctx.slots.register<View>({ name: view, id: 'team', label: () => '团队', order: 20 }, (props) =>
          props.active === false
            ? React.createElement(React.Fragment)
            : React.createElement(Scope, {
                ...props,
                key: props.sessionId,
                open,
                feeds,
                occupy,
                start,
              }),
        ),
      )
      ctx.slots.inject(dock, () =>
        ctx.slots.register<View>({ name: dock, id: 'team-dock', order: 20 }, (props) =>
          React.createElement(Scope, { ...props, key: props.sessionId, dock: true, open, feeds, start }),
        ),
      )
      ctx.slots.inject(sidebar, () =>
        ctx.slots.register<{ wide: boolean }>({ name: sidebar, id: 'team-new', order: 15 }, (props) =>
          React.createElement(Launch, { wide: props.wide, open, requests: show }),
        ),
      )
    },
  }
}
