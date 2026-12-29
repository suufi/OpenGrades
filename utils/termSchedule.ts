import type { RegistrarCalendarEvent } from './icalParser.ts'

export interface TermDates {
    term: string
    startsOn?: string
    endsOn?: string
}

export interface TermDateProblem {
    term: string
    field: 'startsOn' | 'endsOn'
    reason: 'missing' | 'ambiguous'
}

interface DateRule {
    title: RegExp
    months: number[]
}

const FIRST_DAY = /^first day of classes\.?$/i
const LAST_DAY = /^last day of classes\.?$/i

const TERM_RULES: { suffix: string; startsOn: DateRule; endsOn: DateRule }[] = [
    {
        suffix: 'FA',
        startsOn: { title: FIRST_DAY, months: [8, 9] },
        endsOn: { title: LAST_DAY, months: [12] },
    },
    {
        suffix: 'JA',
        startsOn: { title: /^first day of january independent activities/i, months: [1] },
        endsOn: { title: /^last day of january independent activities/i, months: [1, 2] },
    },
    {
        suffix: 'SP',
        startsOn: { title: FIRST_DAY, months: [1, 2] },
        endsOn: { title: LAST_DAY, months: [5] },
    },
]

const monthOf = (isoDate: string) => Number(isoDate.slice(5, 7))

const academicYearOf = (isoDate: string) => Number(isoDate.slice(0, 4)) + (monthOf(isoDate) >= 8 ? 1 : 0)

function mainAcademicYear(events: RegistrarCalendarEvent[]): number {
    const counts = new Map<number, number>()
    for (const { date } of events) counts.set(academicYearOf(date), (counts.get(academicYearOf(date)) ?? 0) + 1)
    return [...counts].reduce((best, entry) => (entry[1] > best[1] ? entry : best))[0]
}

function matchingDates(events: RegistrarCalendarEvent[], rule: DateRule): string[] {
    const dates = events
        .filter(({ date, summary }) => rule.months.includes(monthOf(date)) && rule.title.test(summary.trim()))
        .map(({ date }) => date)
    return [...new Set(dates)]
}

export function readTermDates(calendar: RegistrarCalendarEvent[]): { terms: TermDates[]; problems: TermDateProblem[] } {
    if (calendar.length === 0) return { terms: [], problems: [] }

    const academicYear = mainAcademicYear(calendar)
    const events = calendar.filter(({ date }) => academicYearOf(date) === academicYear)
    const problems: TermDateProblem[] = []

    const terms = TERM_RULES.map((rules) => {
        const dates: TermDates = { term: `${academicYear}${rules.suffix}` }
        for (const field of ['startsOn', 'endsOn'] as const) {
            const found = matchingDates(events, rules[field])
            if (found.length === 1) dates[field] = found[0]
            else problems.push({ term: dates.term, field, reason: found.length === 0 ? 'missing' : 'ambiguous' })
        }
        return dates
    })

    return { terms, problems }
}
