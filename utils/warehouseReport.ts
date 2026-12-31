import { formatTermSeasonYear } from './formatTerm.ts'
import type { InstructorChange } from './warehousePlan.ts'

export interface TermSyncReport {
    term: string
    firstImport: boolean
    offeredBefore: number
    offeredAfter: number
    lastYear: number
    /** Classes the warehouse lists as offered, and how many of them are on its schedule */
    listed: number
    scheduled: number
    created: number
    updated: number
    newOffered: string[]
    nowOffered: string[]
    noLongerOffered: string[]
    nowReviewable: string[]

    ignoredOfferedChanges: number
    instructorChanges: InstructorChange[]

    refused: 'count' | 'schedule' | null
}

const MAX_LISTED = 40

const number = (n: number) => n.toLocaleString('en-US')

function list(items: string[]): string {
    const more = items.length - MAX_LISTED
    return items.slice(0, MAX_LISTED).join(', ') + (more > 0 ? ` and ${number(more)} more` : '')
}

function describeTerm(report: TermSyncReport): string[] {
    const name = formatTermSeasonYear(report.term)
    if (report.refused === 'schedule') {
        return [`${name}: nothing was saved. Only ${number(report.scheduled)} of the ${number(report.listed)} classes offered are on the warehouse's schedule, so it is probably still being filled in.`]
    }
    if (report.refused === 'count') {
        return [`${name}: nothing was saved. The warehouse has ${number(report.offeredAfter)} classes offered, and last year had ${number(report.lastYear)}.`]
    }
    if (report.firstImport) {
        return [`${name}: first import, with ${number(report.offeredAfter)} classes offered (${number(report.lastYear)} last year).`]
    }

    const instructors = report.instructorChanges
        .filter((change) => change.offered)
        .map(({ subjectNumber, from, to }) => `${subjectNumber} (${from.join(', ') || 'none'} → ${to.join(', ')})`)
    const lines = [
        report.newOffered.length > 0 && `New: ${list(report.newOffered)}`,
        report.nowOffered.length > 0 && `Now offered: ${list(report.nowOffered)}`,
        report.noLongerOffered.length > 0 && `No longer offered: ${list(report.noLongerOffered)}`,
        report.nowReviewable.length > 0 && `Now open for reviews: ${list(report.nowReviewable)}`,
        report.ignoredOfferedChanges > 0
            && `The warehouse disagrees on whether ${number(report.ignoredOfferedChanges)} classes are offered. That is too many to be right, so none of those were changed. To save them anyway, run: warehouse-nightly.py --terms ${report.term} --allow-many-changes`,
        instructors.length > 0 && `New instructor: ${list(instructors)}`,
    ].filter((line): line is string => Boolean(line))
    if (lines.length === 0) return []

    return [
        `${name}: ${number(report.offeredAfter)} classes offered (${number(report.offeredBefore)} before)`,
        ...lines,
        ...(report.updated > 0 ? [`Details updated on ${number(report.updated)} classes.`] : []),
    ]
}

interface OwnerEmail {
    subject: string
    text: string
}

export function describeWarehouseSync(report: TermSyncReport, saved: boolean): OwnerEmail | null {
    const lines = describeTerm(report)
    if (lines.length === 0) return null

    const name = formatTermSeasonYear(report.term)
    let subject = `Class changes for ${name}`
    if (report.refused || report.ignoredOfferedChanges > 0) subject = `Class sync needs a look: ${name}`
    else if (!saved) subject = `Would change classes for ${name}`
    else if (report.firstImport) subject = `Imported ${name}`

    const text = lines.join('\n')
    return { subject, text: saved ? text : `${text}\n\nNothing was saved, because the warehouse sync is set to report only.` }
}

export function describeStoppedSync(report: TermSyncReport, error: string): OwnerEmail | null {
    const lines = describeTerm(report)
    if (lines.length === 0) return null
    return {
        subject: `Class sync stopped partway: ${formatTermSeasonYear(report.term)}`,
        text: `The sync stopped with an error (${error}), so some of these changes may be missing. The next run does the rest.\n\n${lines.join('\n')}`,
    }
}
