import { compareTermsSequential, formatTermSeasonYear } from './formatTerm.ts'
import type { RegistrarCalendarEvent } from './icalParser.ts'
import { checkTerm, sameTermLastYear } from './termChecks.ts'
import type { TermCheck, TermSnapshot } from './termChecks.ts'
import { readTermDates } from './termSchedule.ts'
import type { TermDateProblem, TermDates } from './termSchedule.ts'

export type AutomationMode = 'off' | 'report' | 'on'
export type TermStatus = 'waiting' | 'open' | 'held'
export type EmailKind = 'opened' | 'would-open' | 'not-opened' | 'not-ready' | 'no-date'

export interface TermRecord {
    term: string
    status: TermStatus
    startsOn?: string
    endsOn?: string
    lastEmail?: { kind: EmailKind; on: string }
    openedClassIds: string[]
    pendingClassIds: string[]
    seenOpenClassIds: string[]
}

export interface OwnerEmail {
    key: string
    subject: string
    text: string
}

export interface TermStore {
    claimRun(today: string, now: Date): Promise<boolean>
    finishRun(today: string, now: Date, error?: string): Promise<void>

    saveDates(terms: TermDates[]): Promise<void>
    loadTerms(): Promise<TermRecord[]>
    snapshot(term: string): Promise<TermSnapshot>
    closedOfferedIds(term: string): Promise<string[]>
    setPending(term: string, ids: string[]): Promise<void>
    openPending(term: string, by: string): Promise<number>
    closeOpened(term: string): Promise<number>
    rememberOpen(term: string): Promise<void>
    setStatus(term: string, status: TermStatus): Promise<void>

    markEmailed(term: string, kind: EmailKind, today: string): Promise<void>
    queueOwnerEmail(email: OwnerEmail): Promise<void>
}

export const FIRST_AUTOMATED_TERM = '2027JA'
const RUN_AFTER_HOUR = 9
const WARN_DAYS_BEFORE_START = 14
const REPEAT_EMAIL_DAYS = 7
const ADMIN_URL = 'https://opengrades.mit.edu/settings?tab=classes'

export function getAutomationMode(value: string | undefined): AutomationMode {
    return value === 'on' || value === 'report' ? value : 'off'
}

export function isAutomatedTerm(term: string): boolean {
    return compareTermsSequential(term, FIRST_AUTOMATED_TERM) >= 0
}

export function easternNow(now: Date): { today: string; hour: number } {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        hourCycle: 'h23',
    }).formatToParts(now)
    const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)!.value
    return { today: `${part('year')}-${part('month')}-${part('day')}`, hour: Number(part('hour')) }
}

export function addDays(isoDate: string, days: number): string {
    const date = new Date(`${isoDate}T00:00:00Z`)
    date.setUTCDate(date.getUTCDate() + days)
    return date.toISOString().slice(0, 10)
}

function formatDay(isoDate: string): string {
    return new Date(`${isoDate}T00:00:00Z`).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
    })
}

/** Fall, IAP and spring of the academic year `today` falls in. */
export function currentTerms(today: string): string[] {
    const [year, month] = today.split('-').map(Number)
    const academicYear = month >= 8 ? year + 1 : year
    return ['FA', 'JA', 'SP'].map((suffix) => `${academicYear}${suffix}`)
}

function warnFrom({ term, startsOn }: TermRecord): string {
    if (startsOn) return addDays(startsOn, -WARN_DAYS_BEFORE_START)
    const academicYear = Number(term.slice(0, 4))
    if (term.endsWith('FA')) return `${academicYear - 1}-08-15`
    if (term.endsWith('JA')) return `${academicYear - 1}-12-15`
    return `${academicYear}-01-15`
}

const count = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'class' : 'classes'}`

function describeGaps(check: TermCheck): string[] {
    const missing = check.missingDepartments.map((d) => `${d.department} (${d.offered} last year)`)
    const lines = [
        missing.length > 0 ? `No classes this year from: ${missing.join(', ')}.` : 'No departments are missing.',
    ]
    if (check.noInstitution > 0) {
        lines.push(`${count(check.noInstitution)} offered without an institution, so the site hides them.`)
    }
    return lines
}

function describeCount(check: TermCheck): string {
    if (check.lastYear === 0) return `${count(check.offered)}, with none last year to compare to`
    const change = check.offered > 0 && check.changePct !== null
        ? `, ${check.changePct > 0 ? '+' : ''}${check.changePct}%`
        : ''
    return `${count(check.offered)} (${check.lastYear.toLocaleString('en-US')} last year${change})`
}

function writeEmail(
    kind: EmailKind,
    record: Pick<TermRecord, 'term' | 'startsOn' | 'endsOn'>,
    today: string,
    details: { check?: TermCheck; dateProblem?: TermDateProblem['reason'] } = {}
): OwnerEmail {
    const name = formatTermSeasonYear(record.term)
    const { check, dateProblem } = details
    const lastYear = check?.lastYear.toLocaleString('en-US')
    let subject: string
    let lines: string[]

    switch (kind) {
        case 'opened':
            subject = `Opened ${name} for reviews`
            lines = [`${count(check!.offered)} are open (${lastYear} last year).`, ...describeGaps(check!), '', `Undo: ${ADMIN_URL}`]
            break
        case 'would-open':
            subject = `Would have opened ${name} for reviews`
            lines = [
                `${count(check!.offered)} would be open (${lastYear} last year).`,
                ...describeGaps(check!),
                '',
                'Nothing changed, because opening terms is set to report only.',
            ]
            break
        case 'not-opened':
            subject = `${name} was not opened`
            lines = [
                `Its classes ended ${formatDay(record.endsOn!)}, but it has ${describeCount(check!)}.`,
                ...describeGaps(check!),
                '',
                `Import what's missing, or open it anyway: ${ADMIN_URL}`,
            ]
            break
        case 'not-ready': {
            subject = `${name} is not ready`
            const starts = record.startsOn
                ? `It ${record.startsOn < today ? 'started' : 'starts'} ${formatDay(record.startsOn)} and has`
                : 'It has'
            lines = [`${starts} ${describeCount(check!)}.`, '', `Import it from the Classes tab: ${ADMIN_URL}`]
            break
        }
        case 'no-date':
            subject = `Can't find when ${name} ends`
            lines = [
                dateProblem === 'ambiguous'
                    ? "The registrar's calendar lists more than one last day of classes."
                    : "The last day of classes wasn't found on the registrar's calendar.",
                "It won't open by itself until that is fixed.",
                '',
                `You can open it from the Classes tab: ${ADMIN_URL}`,
            ]
            break
    }

    return { key: `${kind}:${record.term}:${today}`, subject, text: lines.join('\n') }
}

async function check(store: TermStore, term: string): Promise<TermCheck> {
    const [current, lastYear] = await Promise.all([store.snapshot(term), store.snapshot(sameTermLastYear(term))])
    return checkTerm(current, lastYear)
}

async function sendOpened(store: TermStore, record: Pick<TermRecord, 'term'>, today: string): Promise<void> {
    await store.queueOwnerEmail(writeEmail('opened', record, today, { check: await check(store, record.term) }))
    await store.markEmailed(record.term, 'opened', today)
}

export async function openTerm(store: TermStore, term: string, by: string, now: Date = new Date()): Promise<number> {
    await store.setPending(term, await store.closedOfferedIds(term))
    const opened = await store.openPending(term, by)
    await store.rememberOpen(term)
    await sendOpened(store, { term }, easternNow(now).today)
    return opened
}

export async function undoTerm(store: TermStore, term: string): Promise<number> {
    await store.setStatus(term, 'held')
    return store.closeOpened(term)
}

async function openLateClasses(store: TermStore, record: TermRecord): Promise<void> {
    const closedByOwner = new Set([...record.openedClassIds, ...record.seenOpenClassIds])
    const late = (await store.closedOfferedIds(record.term)).filter((id) => !closedByOwner.has(id))
    if (late.length > 0) {
        await store.setPending(record.term, late)
        await store.openPending(record.term, 'automation')
    }
    await store.rememberOpen(record.term)
}

async function processTerm(
    store: TermStore,
    record: TermRecord,
    endDateProblem: TermDateProblem['reason'] | undefined,
    { mode, now, today }: { mode: AutomationMode; now: Date; today: string }
): Promise<void> {
    if (record.status === 'held') return

    const email = async (kind: EmailKind, details: Parameters<typeof writeEmail>[3]) => {
        const last = record.lastEmail
        if (last?.kind === kind && today < addDays(last.on, REPEAT_EMAIL_DAYS)) return
        await store.queueOwnerEmail(writeEmail(kind, record, today, details))
        await store.markEmailed(record.term, kind, today)
    }

    if (record.status === 'open') {
        if (mode === 'on') {
            if (record.pendingClassIds.length > 0) await store.openPending(record.term, 'automation')
            await openLateClasses(store, record)
        }
        if (record.lastEmail?.kind !== 'opened') await sendOpened(store, record, today)
        return
    }

    const isClose = today >= warnFrom(record)
    if (!record.endsOn || endDateProblem === 'ambiguous') {
        if (isClose) await email('no-date', { dateProblem: endDateProblem })
        return
    }

    const hasEnded = today > record.endsOn
    if (!hasEnded && !isClose) return

    const result = await check(store, record.term)
    if (!hasEnded) {
        if (!result.ok) await email('not-ready', { check: result })
    } else if (!result.ok) {
        await email('not-opened', { check: result })
    } else if (mode === 'report') {
        await email('would-open', { check: result })
    } else {
        await openTerm(store, record.term, 'automation', now)
    }
}

export async function runTermAutomation({ mode, now, store, loadEvents }: {
    mode: AutomationMode
    now: Date
    store: TermStore
    loadEvents: () => Promise<RegistrarCalendarEvent[]>
}): Promise<'skipped' | 'done' | 'failed'> {
    if (mode === 'off') return 'skipped'
    const { today, hour } = easternNow(now)
    if (hour < RUN_AFTER_HOUR || !(await store.claimRun(today, now))) return 'skipped'

    const errors: string[] = []
    try {
        const events = await loadEvents().catch(() => [])
        const { terms, problems } = readTermDates(events)
        await store.saveDates(terms.filter(({ term }) => isAutomatedTerm(term)))

        const records = new Map((await store.loadTerms()).map((record) => [record.term, record]))
        for (const term of currentTerms(today)) {
            if (!records.has(term)) records.set(term, { term, status: 'waiting', openedClassIds: [], pendingClassIds: [], seenOpenClassIds: [] })
        }

        for (const record of records.values()) {
            if (!isAutomatedTerm(record.term)) continue
            const endDate = problems.find(({ term, field }) => term === record.term && field === 'endsOn')
            try {
                await processTerm(store, record, endDate?.reason, { mode, now, today })
            } catch (error) {
                errors.push(`${record.term}: ${error instanceof Error ? error.message : String(error)}`)
            }
        }
    } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error))
    }

    await store.finishRun(today, now, errors.length > 0 ? errors.join('; ') : undefined)
    return errors.length > 0 ? 'failed' : 'done'
}
