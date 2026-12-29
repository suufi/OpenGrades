import type { Types } from 'mongoose'

type Id = Types.ObjectId | string

export function reportedGradesFilter(classId: Id, viewerId: Id | null) {
    return viewerId
        ? { class: classId, $or: [{ demo: { $ne: true } }, { author: viewerId }] }
        : { class: classId, demo: { $ne: true } }
}

export function aggregateReviewsFilter(classIds: Id[]) {
    return {
        class: { $in: classIds },
        demo: { $ne: true },
        $or: [{ display: { $ne: false } }, { partial: true }]
    }
}

export function listedReviewsFilter(classIds: Id[]) {
    return {
        class: { $in: classIds },
        partial: false,
        display: { $ne: false },
        demo: { $ne: true }
    }
}
