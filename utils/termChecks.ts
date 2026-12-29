export interface TermSnapshot {
    term: string
    offeredMit: number
    offeredNoInstitution: number
    departments: { department: string; offered: number }[]
}

export interface TermCheck {
    ok: boolean
    offered: number
    lastYear: number
    changePct: number | null
    missingDepartments: { department: string; offered: number }[]
    noInstitution: number
}

const MAX_CHANGE_PCT = 10
const MIN_CLASSES_TO_MISS = 5

export function sameTermLastYear(term: string): string {
    return `${Number(term.slice(0, 4)) - 1}${term.slice(4)}`
}

export function checkTerm(current: TermSnapshot, lastYear: TermSnapshot): TermCheck {
    const before = lastYear.offeredMit
    const difference = current.offeredMit - before
    const offeredNow = new Set(current.departments.filter((d) => d.offered > 0).map((d) => d.department))

    return {
        ok: before > 0 && Math.abs(difference) * 100 <= before * MAX_CHANGE_PCT,
        offered: current.offeredMit,
        lastYear: before,
        changePct: before > 0 ? Math.round((difference / before) * 1000) / 10 : null,
        missingDepartments: lastYear.departments.filter(
            (d) => d.offered >= MIN_CLASSES_TO_MISS && !offeredNow.has(d.department)
        ),
        noInstitution: current.offeredNoInstitution,
    }
}
