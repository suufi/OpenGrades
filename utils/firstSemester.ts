/**
 * First-years are graded P/NR in the fall and IAP, so a first-semester grade report
 * has no letter grades to contribute and would never count as a recent upload.
 *
 * `year` is only refreshed at sign-in and can be out of date, so the terms on record
 * must also be limited to the fall and IAP of the current academic year.
 */
export function isFirstSemesterFirstYear(
    year: string | null | undefined,
    terms: string[],
    now: Date = new Date()
): boolean {
    if (year !== '1' || terms.length === 0) return false

    // Academic years are named for the spring they end in and start in August.
    const academicYear = now.getMonth() >= 7 ? now.getFullYear() + 1 : now.getFullYear()
    return terms.every((term) => term === `${academicYear}FA` || term === `${academicYear}JA`)
}
