import { compareTermsLatest, formatTermSeasonYear } from './formatTerm.ts'
import type { RegistrarCalendarEvent } from './icalParser.ts'
import { addDays, currentTerms, easternNow, isAutomatedTerm } from './termAutomation.ts'
import type { TermRecord, TermStatus, TermStore } from './termAutomation.ts'
import { checkTerm, sameTermLastYear } from './termChecks.ts'
import type { TermCheck } from './termChecks.ts'
import { readTermDates } from './termSchedule.ts'

export type TermAction = 'open' | 'hold' | 'release' | 'undo'

export interface TermSummary {
    term: string
    label: string
    status: TermStatus
    /** False for terms from before automation, which can only be looked at */
    automated: boolean
    opensOn: string | null
    check: TermCheck
    openClasses: number
    closedClasses: number
    undoClasses: number
}

const LAST_MANUAL_TERM = '2027FA'
const MAX_TERMS = 6

const ACTIONS: Record<TermStatus, TermAction[]> = {
    waiting: ['open', 'hold'],
    held: ['open', 'release'],
    open: ['undo'],
}

export function allowedActions({ status, undoClasses }: Pick<TermSummary, 'status' | 'undoClasses'>): TermAction[] {
    const actions = ACTIONS[status]
    return undoClasses > 0 && !actions.includes('undo') ? [...actions, 'undo'] : actions
}

export function countUndoClasses(record?: TermRecord): number {
    return (record?.openedClassIds.length ?? 0) + (record?.pendingClassIds.length ?? 0)
}

export async function summarizeTerms(
    store: Pick<TermStore, 'loadTerms' | 'snapshot' | 'closedOfferedIds'>,
    now: Date,
    loadEvents: () => Promise<RegistrarCalendarEvent[]>
): Promise<TermSummary[]> {
    const [saved, events] = await Promise.all([store.loadTerms(), loadEvents().catch(() => [])])
    const records = new Map<string, TermRecord>(saved.map((record) => [record.term, record]))
    const calendarDates = new Map(readTermDates(events).terms.map((dates) => [dates.term, dates]))

    const terms = [...new Set([...records.keys(), ...currentTerms(easternNow(now).today)])].filter(isAutomatedTerm)
    const shown = [...terms, LAST_MANUAL_TERM].sort(compareTermsLatest).slice(0, MAX_TERMS)

    return Promise.all(shown.map(async (term) => {
        const [current, lastYear, closed] = await Promise.all([
            store.snapshot(term),
            store.snapshot(sameTermLastYear(term)),
            store.closedOfferedIds(term),
        ])
        const automated = isAutomatedTerm(term)
        const record = records.get(term)
        const endsOn = automated ? record?.endsOn ?? calendarDates.get(term)?.endsOn : undefined

        return {
            term,
            label: formatTermSeasonYear(term),
            status: automated ? record?.status ?? 'waiting' : 'open',
            automated,
            opensOn: endsOn ? addDays(endsOn, 1) : null,
            check: checkTerm(current, lastYear),
            openClasses: current.offeredMit - closed.length,
            closedClasses: closed.length,
            undoClasses: countUndoClasses(record),
        }
    }))
}
