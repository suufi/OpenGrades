// MIT lists some classes together, such as "7.340-7.344 Advanced Undergraduate Seminar",
// but its import data only has one of the numbers.
const NUMBER = String.raw`(?:\d+[A-Z]*|[A-Z]+)\.[A-Z]*\d+[A-Z]*(?:\[J\])?`
const GROUP_HEADING = new RegExp(String.raw`<h3>\s*(${NUMBER}(?:\s*[-,]\s*${NUMBER})+)`, 'g')
const MAX_RANGE = 50

function expandRange(first: string, last: string): string[] {
    const [, prefix, start] = first.match(/^(.*?)(\d+)$/) ?? []
    const [, lastPrefix, end] = last.match(/^(.*?)(\d+)$/) ?? []
    const size = Number(end) - Number(start)
    if (prefix === undefined || prefix !== lastPrefix || !(size > 0 && size <= MAX_RANGE)) return [first, last]
    return Array.from({ length: size + 1 }, (_, i) => prefix + String(Number(start) + i).padStart(start.length, '0'))
}

export function parseClassGroups(html: string): string[][] {
    return [...html.matchAll(GROUP_HEADING)].map(([, heading]) => {
        const numbers = heading.replaceAll('[J]', '').split(',').flatMap((part) => {
            const [first, last] = part.trim().split(/\s*-\s*/)
            return last ? expandRange(first, last) : [first]
        })
        return [...new Set(numbers)]
    })
}

export function groupAliases(groups: string[][], saved: { subjectNumber: string; aliases?: string[] }[]): Map<string, string[]> {
    const savedNumbers = new Set(saved.map((c) => c.subjectNumber))
    const taken = new Set([...savedNumbers, ...saved.flatMap((c) => c.aliases ?? [])])
    const additions = new Map<string, string[]>()

    for (const group of groups) {
        const target = group.findLast((number) => savedNumbers.has(number))
        const missing = group.filter((number) => !taken.has(number))
        if (target && missing.length > 0) additions.set(target, missing)
    }

    return additions
}
