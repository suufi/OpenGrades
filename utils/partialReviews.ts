export interface IncomingPartialReview {
    class: string
    letterGrade: string
    droppedClass: boolean
    firstYear: boolean
    hidden?: boolean
}

interface SavedReview {
    _id: unknown
    class: { toString(): string }
    letterGrade?: string | null
}

export interface PartialReviewPlan {
    create: Omit<IncomingPartialReview, 'hidden'>[]
    update: { _id: unknown; set: { letterGrade: string; droppedClass?: boolean } }[]
    onlyHidden: boolean
    addsGrade: boolean
}


export function normalizeGrade(grade: string): string {
    if (grade === 'DR') return 'DR'
    return ['A', 'B', 'C', 'D', 'F'].includes(grade[0]) ? grade[0] : grade
}

export function planPartialReviews(saved: SavedReview[], incoming: IncomingPartialReview[]): PartialReviewPlan {
    const savedByClass = new Map(saved.map((review) => [review.class.toString(), review]))
    const seen = new Set<string>()
    const create: PartialReviewPlan['create'] = []
    const update: PartialReviewPlan['update'] = []
    let filled = 0

    for (const review of incoming) {
        if (seen.has(review.class)) continue
        seen.add(review.class)

        const letterGrade = normalizeGrade(review.letterGrade)
        const existing = savedByClass.get(review.class)

        if (!existing) {
            create.push({
                class: review.class,
                letterGrade,
                droppedClass: review.droppedClass,
                firstYear: review.firstYear,
            })
        } else if (!existing.letterGrade) {
            update.push({ _id: existing._id, set: { letterGrade, ...(letterGrade === 'DR' ? { droppedClass: true } : {}) } })
            filled++
        } else if (existing.letterGrade === 'D' && letterGrade === 'DR') {
            // Older uploads saved dropped classes as a D. This is just protection for those users when they re-upload.
            update.push({ _id: existing._id, set: { letterGrade: 'DR', droppedClass: true } })
        }
    }

    return {
        create,
        update,
        onlyHidden: incoming.length > 0 && incoming.every((review) => review.hidden),
        addsGrade: create.length + filled > 0,
    }
}

export function mergePartialReviews<T extends { class: string }>(previous: T[], next: T[]): T[] {
    return [...new Map([...previous, ...next].map((review) => [review.class, review])).values()]
}
