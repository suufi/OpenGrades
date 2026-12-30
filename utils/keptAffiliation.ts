/**
 * MIT's directory lists a student as "affiliate" whenever they aren't registered. That
 * happens after graduating, but also during a gap year or a leave. We keep what we had 
 * on file and only call someone alumni once the last degrees of their class year are out.
 *
 * Returns the affiliation to keep, or null when the directory should be used as is.
 */
export function keptAffiliation({ reported, stored, classOf, now = new Date() }: {
    reported: string | null
    stored: string | null | undefined
    classOf: number | null | undefined
    now?: Date
}): 'student' | 'alumni' | null {
    if (reported !== 'affiliate') return null
    if (stored !== 'student' && stored !== 'alumni') return null
    if (!classOf) return stored

    // MIT awards degrees in February, May and September. Someone finishing over the summer
    // gets theirs in mid-September, so wait until October.
    const graduated = now.getFullYear() > classOf || (now.getFullYear() === classOf && now.getMonth() >= 9)
    return graduated ? 'alumni' : 'student'
}
