import AutomationRun from '@/models/AutomationRun'
import { prepareTermSync } from '@/utils/applyWarehouseSync'
import { queueEmail } from '@/utils/emailOutbox'
import type { WarehouseOfferedRow } from '@/utils/warehouse'
import type { WarehouseSubjectRow } from '@/utils/warehouseClasses'
import { describeStoppedSync, describeWarehouseSync, type TermSyncReport } from '@/utils/warehouseReport'

export type WarehouseMode = 'off' | 'report' | 'on'

export const WAREHOUSE_RUN = 'warehouse-sync'
const STALE_RUN_MS = 30 * 60 * 1000
const WEEK_MS = 7 * 24 * 60 * 60 * 1000

const MIN_SUBJECTS = 1000

export interface WarehousePayload {
    /** Empty when no term is on or coming up, which only records that the run worked */
    terms: string[]
    /** Catalog rows by academic year */
    catalogs: Record<string, WarehouseSubjectRow[]>
    /** Schedule rows by term */
    offered: Record<string, WarehouseOfferedRow[]>
    dryRun?: boolean
    allowManyChanges?: boolean
    fillGaps?: boolean
}

export function getWarehouseMode(value: string | undefined): WarehouseMode {
    return value === 'on' || value === 'report' ? value : 'off'
}

export function findPayloadProblem(payload: WarehousePayload | null): string | null {
    const terms = payload?.terms
    if (!Array.isArray(terms)) return 'No terms were given.'
    for (const term of terms) {
        if (typeof term !== 'string' || !/^\d{4}(FA|JA|SP)$/.test(term)) return `${term} is not a term.`
        const catalog = payload?.catalogs?.[term.slice(0, 4)]
        const offered = payload?.offered?.[term]
        if (!Array.isArray(catalog) || catalog.length < MIN_SUBJECTS || !Array.isArray(offered) || offered.length === 0) {
            return `The warehouse data for ${term} is incomplete.`
        }
    }
    return null
}

async function claimRun(now: Date): Promise<boolean> {
    try {
        await AutomationRun.findOneAndUpdate(
            { _id: WAREHOUSE_RUN, $or: [{ runningSince: null }, { runningSince: { $lt: new Date(now.getTime() - STALE_RUN_MS) } }] },
            { $set: { runningSince: now, lastAttemptAt: now } },
            { upsert: true }
        )
        return true
    } catch (error) {
        // The record exists but didn't match: another run is working
        if ((error as { code?: number }).code === 11000) return false
        throw error
    }
}

function prepare(payload: WarehousePayload, term: string) {
    return prepareTermSync({
        term,
        catalog: payload.catalogs[term.slice(0, 4)],
        offered: payload.offered[term],
        allowManyChanges: payload.allowManyChanges === true,
        fillGaps: payload.fillGaps === true,
    })
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

async function syncTerm(payload: WarehousePayload, term: string, mode: 'report' | 'on', now: Date, to: string): Promise<TermSyncReport> {
    const { report, save } = await prepare(payload, term)
    const key = `${WAREHOUSE_RUN}:${term}`

    if (mode === 'on') {
        try {
            await save()
        } catch (error) {
            const email = describeStoppedSync(report, messageOf(error))
            const day = now.toISOString().slice(0, 10)
            if (email) await queueEmail({ key: `${key}:stopped:${day}`, to, ...email }).catch(() => {})
            throw error
        }
    }

    const email = describeWarehouseSync(report, mode === 'on')
    const run = report.refused ? `refused:${Math.floor(now.getTime() / WEEK_MS)}` : now.toISOString()
    if (email) await queueEmail({ key: `${key}:${run}`, to, ...email })
    return report
}

/** Returns null when another run is working. */
export async function runWarehouseSync(payload: WarehousePayload, mode: 'report' | 'on'): Promise<TermSyncReport[] | null> {
    const to = process.env.OWNER_EMAIL
    if (!to) throw new Error('OWNER_EMAIL is not set')

    const now = new Date()
    if (!(await claimRun(now))) return null

    try {
        const reports: TermSyncReport[] = []
        for (const term of payload.terms) reports.push(await syncTerm(payload, term, mode, now, to))
        await AutomationRun.updateOne({ _id: WAREHOUSE_RUN }, { $set: { runningSince: null, lastSuccessAt: new Date(), lastError: null } })
        return reports
    } catch (error) {
        await AutomationRun.updateOne({ _id: WAREHOUSE_RUN }, { $set: { runningSince: null, lastError: messageOf(error) } })
        throw error
    }
}

export async function previewWarehouseSync(payload: WarehousePayload): Promise<TermSyncReport[]> {
    const reports: TermSyncReport[] = []
    for (const term of payload.terms) reports.push((await prepare(payload, term)).report)
    return reports
}
