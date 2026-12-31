import { parsePrerequisites, parseUnitsField } from './courseParser.ts'
import { decodeHtmlEntities } from './htmlEntities.ts'
import {
    catalogRowToClassFields,
    isRenumberedAway,
    normalizeSubjectId,
    offeredRowsToTermData,
    parseOldNumber,
    splitSubjectList,
    termDurationToQuarterInfo,
} from './warehouse.ts'
import type { WarehouseCatalogRow, WarehouseOfferedRow } from './warehouse.ts'

export interface WarehouseSubjectRow extends WarehouseCatalogRow {
    SUBJECT_DESCRIPTION?: string | null
    PREREQUISITES?: string | null
    GIR_ATTRIBUTE?: string | null
    COMM_REQ_ATTRIBUTE?: string | null
    HASS_ATTRIBUTE?: string | null
    FALL_INSTRUCTORS?: string | null
    SPRING_INSTRUCTORS?: string | null
}

export interface CatalogFields {
    subjectTitle: string
    description: string
    units: string
    unitHours: string | null
    communicationRequirement: string | null
    hassAttribute: string | null
    girAttribute: string[]
    prerequisites: string | null
    corequisites: string | null
}

export interface WarehouseClass {
    term: string
    subjectNumber: string
    aliases: string[]
    /** null when it is scheduled but the catalog doesn't list it as offered */
    offered: boolean | null
    fields: CatalogFields
    details: Record<string, unknown>
    instructors: string[]
}

const OFFERED_FLAG = {
    FA: 'IS_OFFERED_FALL_TERM',
    JA: 'IS_OFFERED_IAP',
    SP: 'IS_OFFERED_SPRING_TERM',
    SU: 'IS_OFFERED_SUMMER_TERM',
} as const


const GIR_UNITS: Record<string, string> = {
    PHY1: 'PHYSICS I',
    PHY2: 'PHYSICS II',
    CAL1: 'CALC I',
    CAL2: 'CALC II',
    CHEM: 'CHEMISTRY',
    BIOL: 'BIOLOGY',
    LAB: 'Institute LAB',
    LAB2: 'Partial Lab',
    REST: 'REST',
    RST2: 'REST/2',
}
const HASS_UNITS: Record<string, string> = { HA: 'HASS-A', HE: 'HASS-E', HH: 'HASS-H', HS: 'HASS-S' }
const COMMUNICATION_UNITS: Record<string, string> = { CIH: 'CI-H', CIHW: 'CI-HW' }

const GIR_PREREQUISITES: Record<string, string> = {
    PHY1: 'Physics I (GIR)',
    PHY2: 'Physics II (GIR)',
    CAL1: 'Calculus I (GIR)',
    CAL2: 'Calculus II (GIR)',
    CHEM: 'Chemistry (GIR)',
    BIOL: 'Biology (GIR)',
}


const NO_DETAILS = {
    level: null,
    gradeRule: null,
    gradeType: null,
    termDuration: null,
    notOfferedYear: null,
    catalogUrl: null,
    jointSubjects: [],
    equivalentSubjects: [],
    meetsWithSubjects: [],
}

const NOT_A_PERSON = /\b(staff|faculty|consult|information|tbd|tba|office|officer|headquarters|department|fall|spring|iap)\b/i

const LOOKS_LIKE_A_NAME = /^[A-ZÀ-Þ]\S*\.\s*\S|^[A-ZÀ-Þ]\S*\s+[A-ZÀ-Þ]/

const isPerson = (name: string) => LOOKS_LIKE_A_NAME.test(name) && !NOT_A_PERSON.test(name)

function formatUnits(row: WarehouseSubjectRow): string {
    const hours = row.IS_VARIABLE_UNITS === 'Y'
        ? 'Units arranged'
        : [row.LECTURE_UNITS, row.LAB_UNITS, row.PREPARATION_UNITS].map((n) => n ?? 0).join('-')
    const hass = (row.HASS_ATTRIBUTE ?? '').split(',').map((code) => HASS_UNITS[code.trim()]).filter(Boolean).join(', ')
    const attributes = [GIR_UNITS[row.GIR_ATTRIBUTE ?? ''], hass, COMMUNICATION_UNITS[row.COMM_REQ_ATTRIBUTE ?? '']]
        .filter(Boolean)
        .join('; ')
    return [hours, attributes, row.GRADE_TYPE_DESC === 'P/D/F' ? '[P/D/F]' : ''].filter(Boolean).join(' ')
}

function readPrerequisites(text: string | null | undefined) {
    return parsePrerequisites(
        decodeHtmlEntities(text)
            .replace(/GIR:(\w+)/g, (code, name) => GIR_PREREQUISITES[name] ?? code)
            // The warehouse puts corequisites in brackets
            .replace(/\[([^\]]+)\]/g, '<I>Coreq: $1</I>')
    )
}

function readFields(row: WarehouseSubjectRow): CatalogFields {
    const units = formatUnits(row)
    const { unitHours, communicationRequirement, hassAttribute, girAttributes } = parseUnitsField(units)
    return {
        subjectTitle: decodeHtmlEntities(row.SUBJECT_TITLE).trim(),
        description: decodeHtmlEntities(row.SUBJECT_DESCRIPTION).trim(),
        units,
        unitHours,
        communicationRequirement,
        hassAttribute,
        girAttribute: girAttributes,
        ...readPrerequisites(row.PREREQUISITES),
    }
}

function readDetails(row: WarehouseSubjectRow, sections: WarehouseOfferedRow[]): Record<string, unknown> {
    const { schedule, quarterInfoDates, responsibleFaculty, enrollment } = offeredRowsToTermData(sections)
    return {
        ...NO_DETAILS,
        ...catalogRowToClassFields(row),
        quarterInformation: termDurationToQuarterInfo(row.TERM_DURATION, quarterInfoDates),
        schedule,
        responsibleFaculty,
        enrollment,
    }
}

function readOffered(term: string, row: WarehouseSubjectRow, sections: WarehouseOfferedRow[]): boolean | null {
    const flag = OFFERED_FLAG[term.slice(4) as keyof typeof OFFERED_FLAG]
    if (row.IS_OFFERED_THIS_YEAR === 'Y' && row[flag] === 'Y') return true
    if (sections.some((section) => (section.NUM_ENROLLED_STUDENTS ?? 0) > 0)) return true
    return sections.length > 0 ? null : false
}

const withoutCapsLock = (name: string) =>
    name === name.toUpperCase() ? name.toLowerCase().replace(/(^|[\s'-])\S/g, (start) => start.toUpperCase()) : name

export function facultyName(name: string): string {
    const [last, first] = withoutCapsLock(name).split(',').map((part) => part.trim())
    return first ? `${first[0]}. ${last}` : last
}

function readInstructors(term: string, row: WarehouseSubjectRow, sections: WarehouseOfferedRow[]): string[] {
    const masterFirst = [...sections].sort((a, b) => Number(b.IS_MASTER_SECTION === 'Y') - Number(a.IS_MASTER_SECTION === 'Y'))
    const faculty = masterFirst.flatMap((section) => section.RESPONSIBLE_FACULTY_NAME || []).map(facultyName)
    if (faculty.length > 0) return [...new Set(faculty)]

    // The catalog has no names of its own for IAP
    const listed = { FA: row.FALL_INSTRUCTORS, SP: row.SPRING_INSTRUCTORS }[term.slice(4)]
    if (!listed || NOT_A_PERSON.test(listed)) return []
    return decodeHtmlEntities(listed).split(',').map((name) => name.trim()).filter(isPerson)
}

const withoutAccents = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

function editDistance(a: string, b: string): number {
    let row = Array.from({ length: b.length + 1 }, (_, j) => j)
    for (let i = 1; i <= a.length; i++) {
        const next = [i]
        for (let j = 1; j <= b.length; j++) {
            next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + Number(a[i - 1] !== b[j - 1])))
        }
        row = next
    }
    return row[b.length]
}

function isSpelledAlike(a: string, b: string): boolean {
    const [x, y] = [a, b].map((surname) => surname.replace(/[^a-z]/g, '').replace(/([aou])e/g, '$1'))
    const length = Math.min(x.length, y.length)
    const allowed = length >= 6 ? 2 : length >= 4 ? 1 : 0
    return x[0] === y[0] && editDistance(x, y) <= allowed
}

function isSamePerson(name: string, faculty: string): boolean {
    const [last, first = ''] = faculty.split(',').map(withoutAccents)
    const surname = withoutAccents(name).replace(/^(\S+\.\s*)+/, '')
    const initial = withoutAccents(name)[0]
    const words = (text: string) => ` ${text.split(/[\s-]+/).join(' ')} `
    if (words(surname) === words(last)) return true
    // The warehouse has a few first and last names the wrong way round
    if (surname === first && initial === last[0]) return true

    return initial === first[0]
        && (words(last).includes(words(surname)) || words(surname).includes(words(last)) || isSpelledAlike(surname, last))
}

const HTML_TAG = /<[^>]*>/g

function withoutTags(names: string[]): string[] {
    if (names.every((name) => name.search(HTML_TAG) === -1)) return names
    const cleaned = names.map((name) => name.replace(HTML_TAG, ' ').replace(/\s+/g, ' ').trim())
    return [...new Set(cleaned)].filter(Boolean)
}


export function nextInstructors(
    saved: string[],
    before: string | null | undefined,
    now: string | null | undefined,
    { addMissing = false } = {}
): string[] {
    const names = withoutTags(saved)
    if (!now || (now === before && !addMissing) || names.some((name) => isSamePerson(name, now))) return names

    const others = names.filter((name) => isPerson(name) && !(before && isSamePerson(name, before)))
    return [facultyName(now), ...others]
}

function bySubject<T extends { SUBJECT_ID: string }>(rows: T[]): Map<string, T[]> {
    const map = new Map<string, T[]>()
    for (const row of rows) {
        const key = normalizeSubjectId(row.SUBJECT_ID)
        const list = map.get(key)
        if (list) list.push(row)
        else map.set(key, [row])
    }
    return map
}

/** Some descriptions only say "See description under subject 15.501. Assignments differ." */
function fillDescriptions(classes: WarehouseClass[]): void {
    const bySubjectNumber = new Map(classes.map((c) => [c.subjectNumber, c]))
    for (const { fields } of classes) {
        const [reference, number] = fields.description.match(/^See description under (?:subject )?([A-Z0-9]+\.[A-Z0-9]+)\./) ?? []
        const other = number && bySubjectNumber.get(normalizeSubjectId(number))
        if (reference && other) fields.description = other.fields.description + fields.description.slice(reference.length)
    }
}

export function readWarehouseClasses(term: string, catalog: WarehouseSubjectRow[], offered: WarehouseOfferedRow[]): WarehouseClass[] {
    const sectionsBySubject = bySubject(offered)

    const classes = [...bySubject(catalog)].map(([subjectNumber, rows]): WarehouseClass => {
        const row = rows.find((r) => !isRenumberedAway(r.STATUS_CHANGE)) ?? rows[0]
        const sections = sectionsBySubject.get(subjectNumber) ?? []
        const related = [
            ...splitSubjectList(row.JOINT_SUBJECTS),
            ...splitSubjectList(row.MEETS_WITH_SUBJECTS),
            parseOldNumber(row.STATUS_CHANGE),
        ]
        return {
            term,
            subjectNumber,
            aliases: [...new Set(related)].filter((number): number is string => Boolean(number) && number !== subjectNumber),
            offered: readOffered(term, row, sections),
            fields: readFields(row),
            details: readDetails(row, sections),
            instructors: readInstructors(term, row, sections),
        }
    })
    fillDescriptions(classes)
    return classes
}
