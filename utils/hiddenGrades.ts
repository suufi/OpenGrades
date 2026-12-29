export interface HiddenGradeRow {
    term: string
    academicYear: number
    subjectNumber: string
    subjectTitle: string
    units: number
    grade: string
}

export interface ParsedGradeReportClass {
    subjectNumber: string
    subjectTitle?: string
    units: number
    level?: string
    grade?: string
    academicYear: number
    term: string
    freshman: boolean
}

const GRADE = String.raw`(?:(?:OX|I)\/)?[A-Z]{1,3}[+-]?`
const UNITS = String.raw`\d[\d.-]*`

const ROW_START_RE = /^\d{4}(?:FA|JA|SP|SU)\b/
const ROW_RE = new RegExp(
    String.raw`^((\d{4})(?:FA|JA|SP|SU)) ([A-Z0-9]{1,4}\.[A-Z0-9]{1,8}) (.+) (${UNITS}) (${GRADE})$`
)
const LAST_CELL_RE = new RegExp(`^(?:${UNITS} )?${GRADE}$`)
const TABLE_HEADER_RE = /^Subject Subject Title Units Hidden Grade$/i

const MAX_CELLS = 5

const collapse = (line: string) => line.replace(/\s+/g, ' ').trim()

export function extractHiddenGrades(text: string): { rows: HiddenGradeRow[]; rest: string } {
    const lines = text
        .replace(/\\n/g, '\n').replace(/\\t/g, '\t')
        .split(/\r\n|\r|\n|\u2028|\u2029/)

    const rows: HiddenGradeRow[] = []
    const rest: string[] = []

    for (let i = 0; i < lines.length; i++) {
        const line = collapse(lines[i])
        if (TABLE_HEADER_RE.test(line)) continue
        if (!ROW_START_RE.test(line)) {
            rest.push(lines[i])
            continue
        }

        let match = line.match(ROW_RE)
        let end = i
        let joined = line
        for (let j = i + 1, cells = 1; !match && j < lines.length && cells < MAX_CELLS; j++) {
            const cell = collapse(lines[j])
            if (!cell) continue
            if (ROW_START_RE.test(cell)) break
            joined += ` ${cell}`
            cells++
            if (LAST_CELL_RE.test(cell)) {
                match = joined.match(ROW_RE)
                end = j
            }
        }
        if (!match) continue

        i = end
        const [, term, year, subjectNumber, subjectTitle, units, grade] = match
        
        if (subjectNumber.startsWith('HA')) continue
        rows.push({
            term,
            academicYear: parseInt(year, 10),
            subjectNumber,
            subjectTitle,
            units: parseInt(units, 10) || 0,
            grade: grade.replace(/^(?:OX|I)\//, ''),
        })
    }

    return { rows, rest: rest.length === lines.length ? text : rest.join('\n') }
}

const hasLetter = (grade?: string) => /^(?:[ABCDF]|DR$)/.test(grade ?? '')

export function mergeHiddenGrades(
    parsedClasses: ParsedGradeReportClass[],
    rows: HiddenGradeRow[],
    classOf?: number | null
): ParsedGradeReportClass[] {
    const merged = parsedClasses.map((cls) => ({ ...cls }))
    const firstYears = new Set(parsedClasses.filter((cls) => cls.freshman).map((cls) => cls.academicYear))
    if (classOf) firstYears.add(classOf - 3)

    for (const row of rows) {
        const listed = merged.find((cls) => cls.term === row.term && cls.subjectNumber === row.subjectNumber)
        if (listed) {
            if (!hasLetter(listed.grade)) listed.grade = row.grade
            continue
        }
        merged.push({ ...row, freshman: firstYears.has(row.academicYear) })
    }

    return merged
}
