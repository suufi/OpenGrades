import type { QueryFilter } from 'mongoose'
import type { IClass } from '@/types'
import AutomationRun from '@/models/AutomationRun'
import Class from '@/models/Class'
import TermOpening from '@/models/TermOpening'
import { queueEmail } from '@/utils/emailOutbox'
import type { TermStore } from '@/utils/termAutomation'

export const TERM_AUTOMATION_RUN = 'term-automation'
const RETRY_AFTER_MS = 60 * 60 * 1000

const offeredClasses = (term: string) => ({ term, offered: true, institution: 'mit' as const })

export const mongoTermStore: TermStore = {
    async claimRun(today, now) {
        try {
            await AutomationRun.findOneAndUpdate(
                {
                    _id: TERM_AUTOMATION_RUN,
                    finishedOn: { $ne: today },
                    $or: [
                        { lastAttemptAt: null },
                        { lastAttemptAt: { $lte: new Date(now.getTime() - RETRY_AFTER_MS) } },
                    ],
                },
                { $set: { lastAttemptAt: now } },
                { upsert: true }
            )
            return true
        } catch (error) {
            if ((error as { code?: number }).code === 11000) return false
            throw error
        }
    },

    async finishRun(today, now, error) {
        await AutomationRun.updateOne(
            { _id: TERM_AUTOMATION_RUN },
            { $set: error ? { lastError: error } : { finishedOn: today, lastSuccessAt: now, lastError: null } }
        )
    },

    async saveDates(terms) {
        for (const { term, ...dates } of terms) {
            await TermOpening.updateOne({ _id: term }, { $set: dates }, { upsert: true })
        }
    },

    async loadTerms() {
        const records = await TermOpening.find().lean()
        return records.map((record) => ({
            term: record._id,
            status: record.status,
            startsOn: record.startsOn,
            endsOn: record.endsOn,
            lastEmail: record.lastEmail,
            openedClassIds: record.openedClassIds.map(String),
            pendingClassIds: record.pendingClassIds.map(String),
            seenOpenClassIds: (record.seenOpenClassIds ?? []).map(String),
        }))
    },

    async snapshot(term) {
        const [departments, offeredNoInstitution] = await Promise.all([
            Class.aggregate<{ _id: string; offered: number }>([
                { $match: offeredClasses(term) },
                { $group: { _id: '$department', offered: { $sum: 1 } } },
            ]),
            Class.countDocuments({ term, offered: true, institution: null }),
        ])
        return {
            term,
            offeredMit: departments.reduce((sum, d) => sum + d.offered, 0),
            offeredNoInstitution,
            departments: departments.map((d) => ({ department: d._id, offered: d.offered })),
        }
    },

    async closedOfferedIds(term) {
        const closed = await Class.find({ ...offeredClasses(term), reviewable: { $ne: true } }).select('_id').lean()
        return closed.map(({ _id }) => String(_id))
    },

    async setPending(term, ids) {
        await TermOpening.updateOne({ _id: term }, { $addToSet: { pendingClassIds: { $each: ids } } }, { upsert: true })
    },

    async openPending(term, by) {
        const record = await TermOpening.findById(term).select('pendingClassIds').lean()
        const ids = record?.pendingClassIds ?? []
        const { modifiedCount } = await Class.updateMany({ _id: { $in: ids } } as unknown as QueryFilter<IClass>, { $set: { reviewable: true } })
        await TermOpening.updateOne(
            { _id: term },
            {
                $set: { status: 'open', openedAt: new Date(), openedBy: by },
                $addToSet: { openedClassIds: { $each: ids } },
                $pullAll: { pendingClassIds: ids },
            }
        )
        return modifiedCount
    },

    async closeOpened(term) {
        const record = await TermOpening.findById(term).select('openedClassIds pendingClassIds').lean()
        const ids = [...(record?.openedClassIds ?? []), ...(record?.pendingClassIds ?? [])]
        const { modifiedCount } = await Class.updateMany({ _id: { $in: ids } } as unknown as QueryFilter<IClass>, { $set: { reviewable: false } })
        await TermOpening.updateOne({ _id: term }, { $pullAll: { openedClassIds: ids, pendingClassIds: ids } })
        return modifiedCount
    },

    async rememberOpen(term) {
        const open = await Class.find({ ...offeredClasses(term), reviewable: true }).select('_id').lean()
        await TermOpening.updateOne(
            { _id: term },
            { $addToSet: { seenOpenClassIds: { $each: open.map(({ _id }) => _id) } } },
            { upsert: true }
        )
    },

    async setStatus(term, status) {
        await TermOpening.updateOne({ _id: term }, { $set: { status } }, { upsert: true })
    },

    async markEmailed(term, kind, today) {
        await TermOpening.updateOne({ _id: term }, { $set: { lastEmail: { kind, on: today } } }, { upsert: true })
    },

    async queueOwnerEmail(email) {
        const to = process.env.OWNER_EMAIL
        if (!to) throw new Error('OWNER_EMAIL is not set')
        await queueEmail({ ...email, to })
    },
}
