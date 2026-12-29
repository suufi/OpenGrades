import { compareTermsSequential, formatTermSeasonYear } from './formatTerm.ts'

export interface UnmatchedGradeReportClass {
    subjectNumber: string
    term: string
    /** not_reviewable: in the catalog, but its term has not been opened for reviews. */
    reason: 'not_reviewable' | 'not_found'
}

export interface GradeReportSummary {
    title: string
    message: string
    color: 'green' | 'yellow'
}

function countOf(count: number, singular: string, plural: string): string {
    return `${count} ${count === 1 ? singular : plural}`
}

function joinTerms(classes: UnmatchedGradeReportClass[]): string {
    const terms = [...new Set(classes.map((c) => c.term))].sort(compareTermsSequential).map((t) => formatTermSeasonYear(t))
    if (terms.length <= 1) return terms[0] ?? ''
    return `${terms.slice(0, -1).join(', ')} and ${terms[terms.length - 1]}`
}

export function summarizeGradeReport({ matchedCount, unmatchedClasses, creditedCount, hiddenGradesOnly = false }: {
    matchedCount: number
    unmatchedClasses: UnmatchedGradeReportClass[]
    creditedCount: number
    hiddenGradesOnly?: boolean
}): GradeReportSummary {
    const parsedTitle = hiddenGradesOnly ? 'Hidden Grades parsed' : 'Grade report parsed'
    const notReviewable = unmatchedClasses.filter((c) => c.reason === 'not_reviewable')
    const skipped = `${countOf(notReviewable.length, 'class', 'classes')} from ${joinTerms(notReviewable)}`

    if (matchedCount > 0) {
        const found = `Found ${countOf(matchedCount, 'class', 'classes')}. Select "Add Classes" to save them to your profile.`
        if (notReviewable.length === 0) {
            return { title: parsedTitle, message: found, color: 'green' }
        }
        return {
            title: parsedTitle,
            message: `${found} Skipped ${skipped} because OpenGrades hasn't opened them for reviews yet.`,
            color: 'yellow',
        }
    }

    if (notReviewable.length > 0) {
        return {
            title: 'No classes to add yet',
            message: `We read ${skipped}, but OpenGrades hasn't opened them for reviews yet. Please ${hiddenGradesOnly ? 'paste your Hidden Grades' : 'upload your grade report'} again once they're open.`,
            color: 'yellow',
        }
    }

    if (unmatchedClasses.length > 0) {
        return {
            title: 'No classes found',
            message: `We read your ${hiddenGradesOnly ? 'Hidden Grades' : 'grade report'}, but couldn't find ${countOf(unmatchedClasses.length, 'class', 'classes')} from it in the OpenGrades catalog.`,
            color: 'yellow',
        }
    }

    if (creditedCount > 0) {
        return {
            title: 'No classes to add',
            message: `Saved ${countOf(creditedCount, 'credited subject', 'credited subjects')}, but found no graded classes to add.`,
            color: 'yellow',
        }
    }

    return {
        title: 'No classes found',
        message: "We couldn't read any classes from that. Please copy the entire grade report page and try again.",
        color: 'yellow',
    }
}
