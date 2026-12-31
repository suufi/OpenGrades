import type { SavedClass, SyncedClass } from './classSync.ts'
import { nextInstructors } from './warehouseClasses.ts'
import type { CatalogFields, WarehouseClass } from './warehouseClasses.ts'

export interface SavedWarehouseClass extends SavedClass, Partial<CatalogFields> {
    reviewable?: boolean
    instructors?: string[]
    responsibleFaculty?: { name: string } | null
    /** Fields edited on the admin page */
    manualFields?: string[]
    [detail: string]: unknown
}

export type NewClass = CatalogFields & {
    term: string
    academicYear: number
    subjectNumber: string
    aliases: string[]
    department: string
    crossListedDepartments: string[]
    institution: 'mit'
    offered: boolean
    display: boolean
    reviewable: boolean
    instructors: string[]
    [detail: string]: unknown
}

export interface ClassUpdate {
    _id: string
    set: Record<string, unknown>
    /** Numbers to add, with the departments they list the class under */
    aliases: string[]
    departments: string[]
}

export interface InstructorChange {
    subjectNumber: string
    from: string[]
    to: string[]
    offered: boolean
}

export interface WarehousePlan {
    create: NewClass[]
    updates: ClassUpdate[]

    offered: SyncedClass[]
    instructorChanges: InstructorChange[]
    opened: { _id: string; subjectNumber: string }[]
    termIsOpen: boolean
}

const MAX_DIFFERENCE_FROM_LAST_YEAR = 0.25
const MIN_SCHEDULED_SHARE = 0.9
const REQUIREMENTS = ['unitHours', 'communicationRequirement', 'hassAttribute', 'girAttribute'] as const

const departmentOf = (subjectNumber: string) => subjectNumber.split('.')[0]

function otherDepartments(aliases: string[], own: string): string[] {
    return [...new Set(aliases.map(departmentOf))].filter((department) => department !== own)
}

function normalized(value: unknown): unknown {
    if (value === null || value === undefined) return ''
    if (typeof value === 'string') return value.replace(/\s+/g, ' ').trim()
    if (Array.isArray(value)) return JSON.stringify(value)
    if (typeof value === 'object') return JSON.stringify(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)))
    return value
}

const differs = (a: unknown, b: unknown) => normalized(a) !== normalized(b)

function changedFields(cls: SavedWarehouseClass, wanted: Record<string, unknown>): Record<string, unknown> {
    return Object.fromEntries(
        Object.entries(wanted).filter(([field, value]) => !cls.manualFields?.includes(field) && differs(cls[field], value))
    )
}

function fieldChanges(cls: SavedWarehouseClass, fields: CatalogFields): Record<string, unknown> {
    const changes = changedFields(cls, { ...fields })

    if (!('units' in changes)) for (const field of REQUIREMENTS) delete changes[field]
    return changes
}

export function tooFarFromLastYear(offered: number, lastYear: number): boolean {
    return lastYear === 0 || Math.abs(offered - lastYear) > lastYear * MAX_DIFFERENCE_FROM_LAST_YEAR
}

export function scheduleIsIncomplete(offered: number, scheduled: number): boolean {
    return scheduled < offered * MIN_SCHEDULED_SHARE
}

export function planWarehouseSync({ term, entries, saved, scheduled, relatedNumbers, usualNumbers, fillGaps = false }: {
    term: string
    entries: WarehouseClass[]
    saved: SavedWarehouseClass[]
    /** Numbers on the term's schedule, some of which aren't in the catalog */
    scheduled: Set<string>
    /** Other numbers for the same class, such as the rest of its group */
    relatedNumbers: (subjectNumber: string) => string[]
    /** Numbers that name a class in other terms, preferred when several could */
    usualNumbers: Set<string>
    /** For past terms: also adds missing teachers and opens classes that were left closed */
    fillGaps?: boolean
}): WarehousePlan {
    const openClasses = saved.filter((c) => c.offered && c.reviewable).length
    const termIsOpen = openClasses > saved.filter((c) => c.offered).length / 2

    const savedByNumber = new Map(saved.map((c) => [c.subjectNumber, c]))
    const wasSeparatedByHand = (subjectNumber: string, alias: string) => {
        const cls = savedByNumber.get(alias)
        return Boolean(cls?.manualFields?.includes('aliases')) && !cls?.aliases?.includes(subjectNumber)
    }
    const withRelated = entries.map((entry) => ({
        ...entry,
        aliases: [...new Set([...entry.aliases, ...relatedNumbers(entry.subjectNumber)])]
            .filter((n) => n !== entry.subjectNumber && !wasSeparatedByHand(entry.subjectNumber, n)),
    }))
    const entryByNumber = new Map(withRelated.map((entry) => [entry.subjectNumber, entry]))
    const savedByAlias = new Map(saved.flatMap((c) => (c.aliases ?? []).map((alias) => [alias, c] as const)))

    const newAliases = new Map<string, string[]>()
    const created = new Map<string, NewClass>()
    const createdByAlias = new Map<string, NewClass>()

    const usualFirst = [...withRelated].sort(
        (a, b) => Number(usualNumbers.has(b.subjectNumber)) - Number(usualNumbers.has(a.subjectNumber))
    )
    for (const entry of usualFirst) {
        const { subjectNumber, aliases } = entry
        if (savedByNumber.has(subjectNumber) || savedByAlias.has(subjectNumber)) continue

        const savedMatch = aliases.map((alias) => savedByNumber.get(alias)).find(Boolean)
        if (savedMatch) {
            newAliases.set(savedMatch._id, [...(newAliases.get(savedMatch._id) ?? []), subjectNumber])
            continue
        }

        const newMatch = createdByAlias.get(subjectNumber) ?? aliases.map((alias) => created.get(alias)).find(Boolean)
        if (newMatch) {
            if (!newMatch.aliases.includes(subjectNumber)) newMatch.aliases.push(subjectNumber)
            if (entry.offered) newMatch.offered = true
            continue
        }

        const cls: NewClass = {
            ...entry.details,
            ...entry.fields,
            term,
            academicYear: Number(term.slice(0, 4)),
            subjectNumber,
            aliases: [...aliases],
            department: departmentOf(subjectNumber),
            crossListedDepartments: [],
            institution: 'mit',
            offered: entry.offered === true,
            display: false,
            reviewable: false,
            instructors: entry.instructors,
        }
        created.set(subjectNumber, cls)
        for (const alias of aliases) if (!createdByAlias.has(alias)) createdByAlias.set(alias, cls)
    }

    const create = [...created.values()].map((cls) => ({
        ...cls,
        crossListedDepartments: otherDepartments(cls.aliases, cls.department),
        display: cls.offered,
        reviewable: cls.offered && termIsOpen,
    }))

    const updates: ClassUpdate[] = []
    const instructorChanges: InstructorChange[] = []
    const opened: WarehousePlan['opened'] = []
    const gone: SyncedClass[] = []
    for (const cls of saved) {
        const own = entryByNumber.get(cls.subjectNumber)
        const entry = own ?? (cls.aliases ?? []).map((alias) => entryByNumber.get(alias)).find(Boolean)
        const set: Record<string, unknown> = {}

        if (entry) {
            const { responsibleFaculty, ...details } = entry.details as { responsibleFaculty?: { name: string } | null }
            // Without a name now, the saved one is still needed to notice when the person changes
            Object.assign(set, changedFields(cls, { ...details, ...(responsibleFaculty && { responsibleFaculty }) }))
            const faculty = responsibleFaculty?.name
            const from = cls.instructors ?? []
            const to = nextInstructors(from, cls.responsibleFaculty?.name, faculty, { addMissing: fillGaps })
            if (to !== from && !cls.manualFields?.includes('instructors')) {
                set.instructors = to
                instructorChanges.push({ subjectNumber: cls.subjectNumber, from, to, offered: cls.offered })
            }
        } else if (!scheduled.has(cls.subjectNumber)) {
            gone.push({ term, subjectNumber: cls.subjectNumber, offered: false })
        }
        if (own) Object.assign(set, fieldChanges(cls, own.fields))

        if (fillGaps && termIsOpen && cls.offered && !cls.reviewable && entry?.offered) {
            set.reviewable = true
            // One with other numbers may have been hidden because it is a duplicate
            if (cls.display === false && !cls.aliases?.length) set.display = true
            opened.push({ _id: cls._id, subjectNumber: cls.subjectNumber })
        }

        const aliases = newAliases.get(cls._id) ?? []
        if (Object.keys(set).length > 0 || aliases.length > 0) {
            updates.push({ _id: cls._id, set, aliases, departments: otherDepartments(aliases, departmentOf(cls.subjectNumber)) })
        }
    }

    const offered = withRelated.map(({ subjectNumber, aliases, offered: isOffered }) => ({
        term,
        subjectNumber,
        aliases,
        offered: isOffered ?? (savedByNumber.get(subjectNumber) ?? savedByAlias.get(subjectNumber))?.offered ?? false,
    }))

    return { create, updates, offered: [...offered, ...gone], instructorChanges, opened, termIsOpen }
}
