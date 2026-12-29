export interface SyncedClass {
    term: string
    subjectNumber: string
    aliases?: string[]
    offered: boolean
}

export interface SavedClass extends SyncedClass {
    _id: string
}

const MAX_CHANGED_SHARE = 0.05
const CHANGES_ALWAYS_ALLOWED = 10

const departmentOf = (subjectNumber: string) => subjectNumber.split('.')[0]

/**
 * Pairs each saved class with the synced entries
 */
function matchEntries(entries: SyncedClass[], saved: SavedClass[]): { cls: SavedClass; own?: SyncedClass; related: SyncedClass[] }[] {
    const keyOf = (term: string, subjectNumber: string) => `${term} ${subjectNumber}`
    const savedKeys = new Set(saved.map((c) => keyOf(c.term, c.subjectNumber)))
    const byNumber = new Map(entries.map((e) => [keyOf(e.term, e.subjectNumber), e]))
    const byAlias = new Map<string, SyncedClass[]>()
    for (const entry of entries) {
        for (const alias of entry.aliases ?? []) {
            const key = keyOf(entry.term, alias)
            byAlias.set(key, [...(byAlias.get(key) ?? []), entry])
        }
    }

    return saved.map((cls) => {
        const key = keyOf(cls.term, cls.subjectNumber)
        const viaAliases = (cls.aliases ?? []).flatMap((alias) => byNumber.get(keyOf(cls.term, alias)) ?? [])
        const related = new Set([...viaAliases, ...(byAlias.get(key) ?? [])])
        return {
            cls,
            own: byNumber.get(key),
            related: [...related].filter((e) => !savedKeys.has(keyOf(e.term, e.subjectNumber))),
        }
    })
}

/** Turning a class off is only a suggestion: check that nobody has added or reviewed it first. */
export function planOfferedChanges(entries: SyncedClass[], saved: SavedClass[]): { turnOn: string[]; maybeTurnOff: string[] } {
    const syncedDepartments = new Set(entries.map((e) => departmentOf(e.subjectNumber)))
    const turnOn: string[] = []
    const maybeTurnOff: string[] = []

    for (const { cls, own, related } of matchEntries(entries, saved)) {
        const offered = Boolean(own?.offered) || related.some((e) => e.offered)
        if (offered && !cls.offered) turnOn.push(cls._id)

        const heardFromAll = (cls.aliases ?? []).every((alias) => syncedDepartments.has(departmentOf(alias)))
        if (!offered && cls.offered && own && heardFromAll) maybeTurnOff.push(cls._id)
    }

    return { turnOn, maybeTurnOff }
}

export function tooManyChanges(changes: number, offeredClasses: number): boolean {
    return changes > Math.max(CHANGES_ALWAYS_ALLOWED, offeredClasses * MAX_CHANGED_SHARE)
}

export function syncedClassIds(entries: SyncedClass[], saved: SavedClass[]): string[] {
    return matchEntries(entries, saved)
        .filter(({ own, related }) => own || related.length > 0)
        .map(({ cls }) => cls._id)
}
