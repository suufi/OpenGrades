// Routes that signed-out visitors can open. Pages listed here must strip
// review, grade and upload data from their props when there is no session.
const PUBLIC_PATHS = new Set(['/', '/app', '/classes', '/classes/[id]', '/unsubscribe', '/404'])
const PUBLIC_PREFIXES = ['/about', '/privacy']
const SITE_URL = 'https://opengrades.mit.edu'

export function isPublicPath(pathname: string): boolean {
    return PUBLIC_PATHS.has(pathname) || PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix))
}

export const absoluteUrl = (path: string) => (path === '/' ? SITE_URL : `${SITE_URL}${path}`)

/** The address a page gives search engines, unless the page sets its own. */
export function publicPageUrl(pathname: string, asPath: string): string {
    return absoluteUrl(isPublicPath(pathname) ? asPath.split(/[?#]/)[0] : '/')
}
