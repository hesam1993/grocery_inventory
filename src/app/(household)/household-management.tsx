'use client'

import { ArrowLeft, ArrowRight, Bell, ChevronRight, House, UserRound, Users } from 'lucide-react'
import { useActionState, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

import {
  HouseholdMembers,
  type Member,
} from '@/src/features/households/components/household-members'
import { changeMembership } from '@/src/features/households/actions'
import { PanelError } from '@/src/features/households/components/panel-error'
import { PantryDialog } from '@/src/features/households/components/pantry-dialog'
import styles from './dashboard.module.css'

const sections = {
  members: { label: 'Members', icon: Users },
  reminders: { label: 'Reminders', icon: Bell },
  householdName: { label: 'Household name', icon: House },
  account: { label: 'Account', icon: UserRound },
}
type Section = keyof typeof sections
type Screen = Section | 'menu'

export type ManagementPanels = Record<Exclude<Section, 'members'> | 'invitations', ReactNode>
type Removal = Pick<Member, 'membership_id' | 'name'>

export function HouseholdManagement({
  summary,
  panels,
  members,
  canManage,
}: {
  members: Member[] | null
  canManage: boolean
  summary: ReactNode
  panels: ManagementPanels
}) {
  const [screens, setScreens] = useState<Screen[]>([])
  const [removal, setRemoval] = useState<Removal | null>(null)
  const screen = screens.at(-1)
  const [failure, remove, pending] = useActionState(
    async (_: { member: Removal; message?: string } | null, form: FormData) => {
      if (!removal) return null
      const result = await changeMembership({}, form)
      if (result.error) return { member: removal, message: result.message }
      setRemoval((current) => (current === removal ? null : current))
      return null
    },
    null,
  )
  const removable =
    canManage &&
    members?.some(
      (member) => member.membership_id === removal?.membership_id && member.role === 'member',
    )
  const unavailable = <PanelError label="household members" />
  const menu = useRef<HTMLDivElement>(null)
  const returning = useRef<Screen | number | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    function openLink() {
      const target = new Map<string, Screen>([
        ['#manage', 'menu'],
        ['#household-members', 'members'],
        ['#reminder-time-zone', 'reminders'],
      ]).get(location.hash)
      if (!target) return
      history.replaceState(null, '', location.pathname + location.search)
      if (
        !(document.activeElement instanceof HTMLElement) ||
        document.activeElement === document.body
      ) {
        trigger.current?.focus()
      }
      setRemoval(null)
      setScreens([target])
    }
    openLink()
    window.addEventListener('hashchange', openLink)

    return () => window.removeEventListener('hashchange', openLink)
  }, [])

  useLayoutEffect(() => {
    if (!screen) return
    const panel = menu.current
    if (!panel) return
    const target =
      returning.current &&
      panel.querySelector<HTMLElement>(`[data-section="${returning.current}"]:enabled`)
    returning.current = null
    const focus =
      target ||
      panel.querySelector<HTMLElement>(
        ':is(input:not([type="hidden"]),button):not([hidden] *):enabled',
      )
    focus?.focus()
    if (!target) panel.closest('dialog')?.scrollTo(0, 0)
  }, [screen, removal])

  function back() {
    if (removal) {
      returning.current = removal.membership_id
      setRemoval(null)
    } else if (screen) {
      returning.current = screen
      setScreens(screens.slice(0, -1))
    }
  }

  function content() {
    if (!screen) return null
    if (screen === 'menu')
      return (Object.keys(sections) as Section[]).map((key) => {
        const { label, icon: Icon } = sections[key]
        return (
          <button
            key={key}
            className={styles.option}
            data-section={key}
            onClick={() => setScreens(['menu', key])}
          >
            <Icon size={20} aria-hidden />
            {label}
            <ChevronRight className="ml-auto" size={18} aria-hidden />
          </button>
        )
      })
    if (screen !== 'members') return panels[screen]
    if (!removal) return null
    if (!removable)
      return <p role="alert">Access has changed. Go back to Members to review household roles.</p>
    return (
      <form action={remove} className="space-y-4">
        <p>{removal.name} will lose access to this household and its inventory.</p>
        <input type="hidden" name="membershipId" value={removal.membership_id} />
        <button type="submit" name="change" value="remove" disabled={pending}>
          {pending ? 'Removing…' : 'Confirm removal'}
        </button>
        {failure?.member === removal && <p role="alert">{failure.message}</p>}
      </form>
    )
  }

  const title = screen && screen !== 'menu' ? sections[screen].label : 'Manage household'
  return (
    <>
      <div className={styles.title}>
        <h2 id="overview-household">
          <Users aria-hidden />
          Household
        </h2>
        <button
          className={styles.manage}
          ref={trigger}
          aria-haspopup="dialog"
          onClick={() => setScreens(['menu'])}
        >
          Manage <ArrowRight size={17} aria-hidden />
        </button>
      </div>
      {summary ? (
        <button
          className={styles.people}
          aria-haspopup="dialog"
          onClick={() => setScreens(['members'])}
        >
          {summary}
          <ChevronRight className="ml-auto" size={18} aria-hidden />
        </button>
      ) : (
        unavailable
      )}
      <PantryDialog
        open={!!screen}
        fallbackFocus={trigger}
        title={removal ? `Remove ${removal.name}?` : title}
        headingId="manage-heading"
        dismiss={() => {
          setRemoval(null)
          setScreens([])
        }}
      >
        <div className={styles.panel} ref={menu}>
          {(removal || screens.length > 1) && (
            <button className={styles.back} onClick={back}>
              <ArrowLeft size={18} aria-hidden />
              Back to {removal ? 'Members' : 'Manage household'}
            </button>
          )}
          {content()}
          {/* Keep invitation links and pending member actions across Back and Close. */}
          <div key="members" hidden={screen !== 'members' || !!removal}>
            {members ? (
              <HouseholdMembers members={members} canManage={canManage} onRemove={setRemoval} />
            ) : (
              unavailable
            )}
            {panels.invitations}
          </div>
        </div>
      </PantryDialog>
    </>
  )
}
