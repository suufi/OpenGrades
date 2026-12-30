import type { IClass } from '../types'
import { compareTermsSequential } from './formatTerm.ts'
import { absoluteUrl } from './publicRoutes.ts'
import { currentTerms } from './termAutomation.ts'

type ClassPageRef = Pick<IClass, 'subjectNumber' | 'term' | 'academicYear'> & { _id?: unknown }

export interface ClassIndexing {
    canonicalPath: string
    noindex: boolean
}

const LISTED = { institution: 'mit' as const, display: true, offered: true }

const classPath = (page: ClassPageRef) => `/classes/${page._id}`

const firstCurrentYear = (today: string) => Number(currentTerms(today)[0].slice(0, 4)) - 1

export function listedClassesFilter(subjectNumber: string) {
    return { ...LISTED, subjectNumber }
}

export function currentClassesFilter(today: string) {
    return { ...LISTED, academicYear: { $gte: firstCurrentYear(today) } }
}

function isNewer(a: ClassPageRef, b: ClassPageRef): boolean {
    const order = compareTermsSequential(a.term, b.term)
    return order === 0 ? String(a._id) > String(b._id) : order > 0
}

const newestPage = (pages: ClassPageRef[]) =>
    pages.reduce<ClassPageRef | null>((newest, page) => (!newest || isNewer(page, newest) ? page : newest), null)

export function classIndexing(
    page: ClassPageRef & Pick<IClass, 'institution'>,
    listed: ClassPageRef[],
    today: string
): ClassIndexing {
    const newest = page.institution === 'harvard' ? null : newestPage(listed)
    return {
        canonicalPath: classPath(newest ?? page),
        noindex: !newest || newest.academicYear < firstCurrentYear(today),
    }
}

export function sitemapPaths(pages: ClassPageRef[]): string[] {
    const newest = new Map<string, ClassPageRef>()
    for (const page of pages) {
        const other = newest.get(page.subjectNumber)
        if (!other || isNewer(page, other)) newest.set(page.subjectNumber, page)
    }
    return [...newest.values()].map(classPath)
}

export function buildSitemap(paths: string[]): string {
    return [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
        ...paths.map((path) => `<url><loc>${absoluteUrl(path)}</loc></url>`),
        '</urlset>',
        '',
    ].join('\n')
}

export function classPageTitle({ subjectNumber, subjectTitle }: Pick<IClass, 'subjectNumber' | 'subjectTitle'>): string {
    return `${subjectNumber} ${subjectTitle} | MIT OpenGrades`
}
