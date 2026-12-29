import { createHmac, timingSafeEqual } from 'node:crypto'

const SITE_URL = 'https://opengrades.mit.edu'

function sign(userId: string, secret: string): string {
    return createHmac('sha256', secret).update(`unsubscribe:${userId}`).digest('hex')
}

/** Only good for unsubscribing. utils/jwt.ts tokens would also sign the person in. */
export function createUnsubscribeToken(userId: string, secret: string): string {
    return `${userId}.${sign(userId, secret)}`
}

export function readUnsubscribeToken(token: string, secret: string): string | null {
    const separator = token.indexOf('.')
    if (separator < 1) return null

    const userId = token.slice(0, separator)
    const encoder = new TextEncoder()
    const given = encoder.encode(token.slice(separator + 1))
    const expected = encoder.encode(sign(userId, secret))
    return given.length === expected.length && timingSafeEqual(given, expected) ? userId : null
}

export function unsubscribeUrls(userId: string, secret: string): { page: string; oneClick: string } {
    // Not "token", the mobile app signs in with any link parameter that has that name
    const query = `?u=${createUnsubscribeToken(userId, secret)}`
    return {
        page: `${SITE_URL}/unsubscribe${query}`,
        oneClick: `${SITE_URL}/api/email/unsubscribe${query}`,
    }
}
