import type { IClass } from '../types'
import type { ClassIndexing } from './classIndexing.ts'

const CLASS_FIELDS = [
    '_id',
    'subjectNumber',
    'subjectTitle',
    'aliases',
    'description',
    'instructors',
    'term',
    'institution',
    'offered',
    'display',
    'level',
    'units',
    'unitsBreakdown',
    'gradeType',
    'gradeRule',
    'girAttribute',
    'hassAttribute',
    'communicationRequirement',
    'seasonsOffered',
    'notOfferedYear',
    'termDuration',
    'schedule',
    'catalogUrl',
    'warehouseSyncedAt',
    'harvardSource',
] as const
const RELATED_FIELDS = ['_id', 'subjectNumber', 'subjectTitle', 'department', 'institution'] as const
const SIMILAR_FIELDS = [...RELATED_FIELDS, 'term', 'score'] as const
const REFERENCED_FIELDS = ['_id', 'subjectNumber', 'subjectTitle', 'description', 'term'] as const

type ClassData = Partial<IClass>
type SimilarClass = ClassData & { score?: number }

interface SignedOutClassData {
    classData: ClassData
    relatedClasses: { prerequisites: ClassData[]; corequisites: ClassData[]; requiredBy: ClassData[] }
    similarCourses: SimilarClass[]
    referencedClasses: ClassData[]
    indexing: ClassIndexing
}

// The JSON round trip turns ids and dates into strings and drops missing fields.
const pick = (source: object, fields: readonly string[]) =>
    JSON.parse(JSON.stringify(Object.fromEntries(fields.map((field) => [field, source[field]]))))

export function signedOutClassProps({ classData, relatedClasses, similarCourses, referencedClasses, indexing }: SignedOutClassData) {
    const pickRelated = (classes: ClassData[]) => classes.map((c) => pick(c, RELATED_FIELDS))
    return {
        session: null,
        userProp: null,
        classProp: pick(classData, CLASS_FIELDS),
        classReviewsProp: [],
        contentSubmissionProp: [],
        gradePointsProp: [],
        myReview: null,
        reportsProp: [],
        lastGradeReportUpload: false,
        embeddingStatus: null,
        relatedClasses: {
            prerequisites: pickRelated(relatedClasses.prerequisites),
            corequisites: pickRelated(relatedClasses.corequisites),
            requiredBy: pickRelated(relatedClasses.requiredBy),
        },
        similarCourses: similarCourses.map((c) => pick(c, SIMILAR_FIELDS)),
        favoriteClasses: [],
        referencedClasses: referencedClasses.map((c) => pick(c, REFERENCED_FIELDS)),
        indexing,
    }
}
