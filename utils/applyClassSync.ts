import Class from '@/models/Class'
import ClassReview from '@/models/ClassReview'
import User from '@/models/User'
import classGroups from '@/utils/class-groups.json'
import { groupAliases } from '@/utils/classGroups'
import { planOfferedChanges, syncedClassIds, tooManyChanges, type SavedClass, type SyncedClass } from '@/utils/classSync'

async function withoutUsersOrReviews(ids: string[]): Promise<string[]> {
    if (ids.length === 0) return []
    const [taken, reviewed] = await Promise.all([
        User.distinct('classesTaken', { classesTaken: { $in: ids } }),
        ClassReview.distinct('class', { class: { $in: ids } }),
    ])
    const inUse = new Set([...taken, ...reviewed].map(String))
    return ids.filter((id) => !inUse.has(id))
}

interface OfferedChanges {
    nowOffered: number
    noLongerOffered: number

    ignoredOfferedChanges: number
}

export async function decideOffered(
    entries: SyncedClass[],
    saved: SavedClass[],
    { allowMany = false } = {}
): Promise<{ turnOn: string[]; turnOff: string[]; ignored: number }> {
    const { turnOn, maybeTurnOff } = planOfferedChanges(entries, saved)
    const turnOff = await withoutUsersOrReviews(maybeTurnOff)
    const changes = turnOn.length + turnOff.length
    if (!allowMany && tooManyChanges(changes, saved.filter((c) => c.offered).length)) {
        return { turnOn: [], turnOff: [], ignored: changes }
    }
    return { turnOn, turnOff, ignored: 0 }
}

export async function saveOffered({ turnOn, turnOff }: { turnOn: string[]; turnOff: string[] }, { reviewable = false } = {}): Promise<void> {
    if (turnOn.length + turnOff.length === 0) return
    console.log('Class sync changed offered classes:', JSON.stringify({ turnOn, turnOff }))
    await Promise.all([
        Class.updateMany({ _id: { $in: turnOn } }, { $set: { offered: true, display: true, ...(reviewable && { reviewable }) } }),
        Class.updateMany({ _id: { $in: turnOff } }, { $set: { offered: false } }),
    ])
}

export async function applyClassSync(
    entries: SyncedClass[],
    { reviewable }: { reviewable: boolean }
): Promise<OfferedChanges> {
    if (entries.length === 0) return { nowOffered: 0, noLongerOffered: 0, ignoredOfferedChanges: 0 }

    const terms = [...new Set(entries.map((entry) => entry.term))]
    const saved = (await Class.find({ term: { $in: terms }, institution: { $ne: 'harvard' } })
        .select('term subjectNumber aliases offered')
        .lean()).map((c) => ({ ...c, _id: String(c._id) }))

    const { turnOn, turnOff, ignored } = await decideOffered(entries, saved)
    await saveOffered({ turnOn, turnOff })

    if (reviewable) {
        await Class.updateMany(
            { _id: { $in: syncedClassIds(entries, saved) }, offered: true },
            { $set: { reviewable: true } }
        )
    }

    const aliasUpdates = terms.flatMap((term) => {
        const additions = groupAliases(classGroups.groups, saved.filter((c) => c.term === term))
        return [...additions].map(([subjectNumber, aliases]) => ({
            updateOne: {
                filter: { term, subjectNumber, institution: { $ne: 'harvard' as const } },
                update: { $addToSet: { aliases: { $each: aliases } } },
            },
        }))
    })
    if (aliasUpdates.length > 0) await Class.bulkWrite(aliasUpdates)

    return { nowOffered: turnOn.length, noLongerOffered: turnOff.length, ignoredOfferedChanges: ignored }
}
