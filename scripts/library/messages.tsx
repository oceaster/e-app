/**
 * The app's Messages: e-server's own People list, conversation and details, over every server.
 * Built into desktop/vendor/library by scripts/sync-library.cjs, from an e-server checkout.
 */
import { useEffect, useState, useSyncExternalStore } from 'react'
import { messageModeration } from '@inbox/../../../ui-primitives/src/message-moderation.ts'
import { createRoot } from 'react-dom/client'
import '@theme/design-platform.css'
import '@theme/base.css'
import '@theme/scrollbar.css'
import '@household/harness.css'
import { en } from '@inbox/locales.ts'
import { en as common } from '@common'
import { createPeopleApi, PEOPLE_EXPIRY_PATH, routePeopleFiles } from '@inbox/people-api.ts'
import { PeopleController, selectedRowOf, type PeopleState } from '@inbox/people-controller.ts'
import { PeoplePanel } from '@inbox/PeoplePanel.tsx'
import { PeoplePage } from '@inbox/PeoplePage.tsx'
import { PeopleDetails } from '@inbox/PeopleDetails.tsx'
import './messages.css'

declare global { interface Window { easterLibrary: { file: (path: string) => string; manages: (thread: string) => boolean; reach: (thread: string) => Promise<void>; waiting: (thread: string) => { busy: boolean; words: string } | null; changed: (run: () => void) => void; back?: () => boolean } } }

routePeopleFiles(path => window.easterLibrary.file(path))
const words: Record<string, string> = { ...common, ...en }
const t = ((key: string, params?: Record<string, unknown>) =>
  (words[key] ?? key).replace(/\{(\w+)\}/g, (whole, name: string) => params?.[name] === undefined ? whole : String(params[name]))) as never
const people = new PeopleController(createPeopleApi(), () => document.visibilityState === 'visible')
const usePeople = (<T,>(pick: (state: PeopleState) => T): T =>
  pick(useSyncExternalStore(run => people.store.subscribe(run), () => people.store.getSnapshot()))) as never
/** How long messages are kept is one server's setting, so the chat it was chosen in goes along. */
const setExpiry = async (expiry: string): Promise<void> => {
  const thread = people.store.getSnapshot().selected
  const answer = await fetch(PEOPLE_EXPIRY_PATH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ thread, expiry }) })
  if (!answer.ok) throw new Error('unsaved')
  await people.refresh()
}
const read = (): void => { void people.load(); if (people.store.getSnapshot().selected !== null) void people.refresh() }

function Messages() {
  const state = useSyncExternalStore(run => people.store.subscribe(run), () => people.store.getSnapshot())
  const [view, setView] = useState<'list' | 'chat'>('list')
  const [details, setDetails] = useState(false)
  useEffect(() => {
    const close = (): void => { setDetails(false) }
    document.addEventListener('easter:rail-close', close)
    return () => { document.removeEventListener('easter:rail-close', close) }
  }, [])
  useEffect(() => {
    window.easterLibrary.back = () => {
      if (details) { setDetails(false); return true }
      if (view === 'chat' && matchMedia('(max-width: 680px)').matches) { setView('list'); return true }
      return false
    }
  }, [details, view])
  // A server falling asleep, waking or answering moves no message, so it is drawn on its own word.
  const [, redraw] = useState(0)
  useEffect(() => { window.easterLibrary.changed(() => { redraw(count => count + 1) }) }, [])
  const choose = (id: string): void => { setView('chat'); void people.select(id); void window.easterLibrary.reach(id).catch(() => {}) }
  const wait = state.selected === null ? null : window.easterLibrary.waiting(state.selected)
  const row = selectedRowOf(state)
  useEffect(() => { messageModeration.set({ mayDelete: state.selected !== null && window.easterLibrary.manages(state.selected) }) }, [state])
  const Panel = PeoplePanel as unknown as (props: Record<string, unknown>) => JSX.Element
  const Page = PeoplePage as unknown as (props: Record<string, unknown>) => JSX.Element
  const Details = PeopleDetails as unknown as (props: Record<string, unknown>) => JSX.Element
  return (
    <main className="app-messages" data-view={view} data-details={details || undefined}>
      <div className="app-messages-list">
        <Panel wide portrait={false} usePeople={usePeople} selectThread={choose} t={t}
          expandSidebar={() => {}} collapseSidebar={() => {}} />
      </div>
      <div className="app-messages-chat">
        <header>
          <button type="button" className="app-messages-back" aria-label="Back to conversations" onClick={() => { setView('list') }}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5" /></svg>
          </button>
          <h1>{row?.title ?? t('people.section' as never)}</h1>
          <button type="button" aria-label={t('people.detailsViews' as never)} title={t('people.detailsViews' as never)}
            aria-expanded={details} disabled={state.selected === null} onClick={() => { setDetails(open => !open) }}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.6" y="2.6" width="12.8" height="10.8" rx="2" /><path d="M10.4 2.6v10.8" /></svg>
          </button>
        </header>
        {wait !== null && <p className="app-messages-wait" role="status" data-busy={wait.busy || undefined}>{wait.busy && <i aria-hidden="true" />}{wait.words}</p>}
        <Page usePeople={usePeople} t={t}
          sendPeopleMessage={(body: string) => people.send(body)}
          sendPeopleVoice={(audio: Blob, signal: AbortSignal) => people.send(audio, signal)}
          sendPeopleFile={(file: File, caption: string) => people.send({ file, caption })}
          reactPeopleMessage={(thread: string, id: number, emoji: string | null) => people.react(thread, id, emoji)}
          deletePeopleMessage={(thread: string, id: number) => people.remove(thread, id)}
          savePeopleMessage={(thread: string, id: number, saved: boolean) => people.save(thread, id, saved)} />
      </div>
      {details && state.selected !== null && (
        <div className="app-messages-details"><Details usePeople={usePeople} selectThread={choose} t={t} calls={false}
          setMessageExpiry={setExpiry} savePeopleMessage={(thread: string, id: number, saved: boolean) => people.save(thread, id, saved)} /></div>
      )}
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<Messages />)
read()
window.easterLibrary.changed(read)
setInterval(() => { if (document.visibilityState === 'visible') read() }, 5000)
