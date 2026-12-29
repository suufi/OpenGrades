/**
 * Reads the class numbers MIT lists together (such as 7.340-7.344) from the public
 * catalog into utils/class-groups.json. Run it once a year, when the new catalog is out.
 *
 *   npx tsx scripts/build-class-groups.ts --year 2027
 */
import * as fs from 'fs/promises'
import * as https from 'https'
import * as path from 'path'
import { parseClassGroups } from '../utils/classGroups'
import { compareDepartmentCodes, MIT_DEPARTMENT_CATALOG } from '../utils/departments'

const CATALOG_URL = 'https://student.mit.edu/catalog/'
const OUTPUT = path.resolve(process.cwd(), 'utils/class-groups.json')
const CONCURRENT_REQUESTS = 5

const agent = new https.Agent({ ciphers: 'DEFAULT@SECLEVEL=1', maxSockets: CONCURRENT_REQUESTS })

/** The page's HTML, or null if there is no such page. */
function fetchPage(page: string): Promise<string | null> {
    return new Promise((resolve, reject) => {
        https.get(CATALOG_URL + page, { agent, timeout: 20_000 }, (res) => {
            if (res.statusCode !== 200) {
                res.resume()
                if (res.statusCode === 404) resolve(null)
                else reject(new Error(`${page} returned ${res.statusCode}`))
                return
            }
            res.setEncoding('latin1')
            let html = ''
            res.on('data', (chunk) => { html += chunk })
            res.on('end', () => resolve(html))
            res.on('error', reject)
        })
            .on('timeout', function (this: { destroy(error: Error): void }) { this.destroy(new Error(`${page} timed out`)) })
            .on('error', reject)
    })
}

async function main() {
    const yearFlag = process.argv.indexOf('--year')
    const academicYear = Number(process.argv[yearFlag + 1])
    if (yearFlag === -1 || !Number.isInteger(academicYear)) throw new Error('Pass the academic year, such as --year 2027')

    const pages: string[] = []
    const withoutPages: string[] = []
    await Promise.all(MIT_DEPARTMENT_CATALOG.map(async ({ code }) => {
        const first = await fetchPage(`m${code}a.html`)
        if (first === null) {
            withoutPages.push(code)
            return
        }
        const linked = new Set([...first.matchAll(new RegExp(`href="?(m${code}[b-z]\\.html)`, 'g'))].map(([, page]) => page))
        const rest = await Promise.all([...linked].map(async (page) => {
            const html = await fetchPage(page)
            if (html === null) throw new Error(`${page} is linked but missing`)
            return html
        }))
        pages.push(first, ...rest)
    }))

    const expected = `${academicYear - 1}-${academicYear}`
    if (!pages.some((html) => html.toLowerCase().includes(`academic year ${expected}`))) {
        throw new Error(`The catalog doesn't mention ${expected}`)
    }

    const groups = [...new Map(pages.flatMap(parseClassGroups).map((group) => [group.join(), group])).values()]
        .sort((a, b) => compareDepartmentCodes(a[0].split('.')[0], b[0].split('.')[0]) || a[0].localeCompare(b[0]))

    const lines = groups.map((group) => `    ${JSON.stringify(group).replaceAll(',', ', ')}`)
    await fs.writeFile(OUTPUT, `{\n  "academicYear": ${academicYear},\n  "groups": [\n${lines.join(',\n')}\n  ]\n}\n`)
    console.log(`Saved ${groups.length} groups from ${pages.length} pages`)
    if (withoutPages.length > 0) console.log(`No catalog page for: ${withoutPages.join(', ')}`)
}

main().catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exit(1)
})
