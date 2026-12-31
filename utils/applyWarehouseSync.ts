import { Types } from 'mongoose'
import Class from '@/models/Class'
import TermOpening from '@/models/TermOpening'
import { decideOffered, saveOffered } from '@/utils/applyClassSync'
import classGroups from '@/utils/class-groups.json'
import { planOfferedChanges } from '@/utils/classSync'
import eecsRenumbering from '@/utils/eecs-renumbering.json'
import { sameTermLastYear } from '@/utils/termChecks'
import { normalizeSubjectId, type WarehouseOfferedRow } from '@/utils/warehouse'
import { readWarehouseClasses, type WarehouseSubjectRow } from '@/utils/warehouseClasses'
import {
    planWarehouseSync,
    scheduleIsIncomplete,
    tooFarFromLastYear,
    type SavedWarehouseClass,
    type WarehousePlan,
} from '@/utils/warehousePlan'
import type { TermSyncReport } from '@/utils/warehouseReport'

const notHarvard = { institution: { $ne: 'harvard' as const } }

const oldToNew: Record<string, string> = eecsRenumbering.oldToNew
const newToOld: Record<string, string> = eecsRenumbering.newToOld

function relatedNumbers(subjectNumber: string): string[] {
    const group = classGroups.groups.find((numbers) => numbers.includes(subjectNumber)) ?? []
    return [...group, oldToNew[subjectNumber], newToOld[subjectNumber]].filter(Boolean)
}

interface TermSync {
    report: TermSyncReport
    save: () => Promise<void>
}

export async function prepareTermSync({ term, catalog, offered, allowManyChanges, fillGaps }: {
    term: string
    catalog: WarehouseSubjectRow[]
    offered: WarehouseOfferedRow[]
    allowManyChanges: boolean
    fillGaps: boolean
}): Promise<TermSync> {
    const year = term.slice(0, 4)
    const lastYearTerm = sameTermLastYear(term)
    const [savedDocs, usualNumbers, lastYear] = await Promise.all([
        Class.find({ term, ...notHarvard }).lean(),
        Class.distinct('subjectNumber', { term: { $in: [lastYearTerm, `${year}FA`, `${year}JA`, `${year}SP`] }, ...notHarvard }),
        Class.countDocuments({ term: lastYearTerm, offered: true, ...notHarvard }),
    ])
    const saved = savedDocs.map((c) => ({ ...c, _id: String(c._id) })) as SavedWarehouseClass[]

    const entries = readWarehouseClasses(term, catalog, offered)
    const scheduled = new Set(offered.map((row) => normalizeSubjectId(row.SUBJECT_ID)))
    const plan = planWarehouseSync({ term, entries, saved, scheduled, relatedNumbers, usualNumbers: new Set(usualNumbers), fillGaps })
    const newOffered = plan.create.filter((c) => c.offered).map((c) => c.subjectNumber)
    const offeredBefore = saved.filter((c) => c.offered).length

    const all = planOfferedChanges(plan.offered, saved)
    const offeredInWarehouse = offeredBefore + all.turnOn.length - all.maybeTurnOff.length + newOffered.length
    const listed = entries.filter((entry) => entry.offered)
    const report: TermSyncReport = {
        term,
        firstImport: saved.length === 0,
        offeredBefore,
        offeredAfter: offeredInWarehouse,
        lastYear,
        listed: listed.length,
        scheduled: listed.filter((entry) => scheduled.has(entry.subjectNumber)).length,
        created: 0,
        updated: 0,
        newOffered: [],
        nowOffered: [],
        noLongerOffered: [],
        nowReviewable: [],
        ignoredOfferedChanges: 0,
        instructorChanges: [],
        refused: null,
    }
    // The first year we have can only be compared with itself
    if (tooFarFromLastYear(offeredInWarehouse, lastYear || offeredBefore)) report.refused = 'count'
    else if (scheduleIsIncomplete(report.listed, report.scheduled)) report.refused = 'schedule'
    if (report.refused) return { report, save: async () => {} }

    const { turnOn, turnOff, ignored } = await decideOffered(plan.offered, saved, { allowMany: allowManyChanges })
    const numberOf = new Map(saved.map((c) => [c._id, c.subjectNumber]))
    const numbers = (ids: string[]) => ids.map((id) => numberOf.get(id)!)
    return {
        report: {
            ...report,
            offeredAfter: offeredBefore + turnOn.length - turnOff.length + newOffered.length,
            created: plan.create.length,
            updated: plan.updates.length,
            newOffered,
            nowOffered: numbers(turnOn),
            noLongerOffered: numbers(turnOff),
            nowReviewable: plan.opened.map((c) => c.subjectNumber),
            ignoredOfferedChanges: ignored,
            instructorChanges: plan.instructorChanges,
        },
        save: () => saveTerm(term, plan, { turnOn, turnOff }),
    }
}

async function saveTerm(term: string, plan: WarehousePlan, { turnOn, turnOff }: { turnOn: string[]; turnOff: string[] }): Promise<void> {
    const warehouseSyncedAt = new Date()
    const created = plan.create.map((c) => ({ ...c, _id: new Types.ObjectId(), warehouseSyncedAt }))

    if (plan.termIsOpen) {
        const opened = [...turnOn, ...plan.opened.map((c) => c._id), ...created.filter((c) => c.reviewable).map((c) => c._id)]
        await TermOpening.updateOne({ _id: term, status: 'open' }, { $addToSet: { openedClassIds: { $each: opened } } })
    }
    if (created.length > 0) await Class.insertMany(created)
    if (plan.updates.length > 0) {
        await Class.bulkWrite(plan.updates.map(({ _id, set, aliases, departments }) => ({
            updateOne: {
                filter: { _id },
                update: {
                    $set: { ...set, warehouseSyncedAt },
                    $addToSet: { aliases: { $each: aliases }, crossListedDepartments: { $each: departments } },
                },
            },
        })))
    }
    await saveOffered({ turnOn, turnOff }, { reviewable: plan.termIsOpen })
}
