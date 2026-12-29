import { createHash } from 'node:crypto'
import User from '@/models/User'
import { isDemoAccountEmail } from '@/utils/demoAccount'
import { queueEmail } from '@/utils/emailOutbox'
import { unsubscribeUrls } from '@/utils/unsubscribeToken'
import { buildWelcomeEmail, getWelcomeMode } from '@/utils/welcomeEmail'

const EXPIRES_AFTER_MS = 24 * 60 * 60 * 1000

interface NewUser {
    _id: string
    email: string
    name: string
    emailOptIn?: boolean | null
}

function welcomeMessage({ _id, email, name }: NewUser, optedIn: boolean) {
    const secret = process.env.NEXTAUTH_SECRET
    if (!secret) throw new Error('NEXTAUTH_SECRET is not set')

    const { page, oneClick } = unsubscribeUrls(_id, secret)
    return {
        to: email,
        ...buildWelcomeEmail({ name: name ?? '', optedIn, unsubscribeUrl: page }),
        ...(optedIn && {
            headers: {
                'List-Unsubscribe': `<${oneClick}>`,
                'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
            },
        }),
    }
}

export async function queueWelcomeEmail(user: NewUser): Promise<void> {
    if (getWelcomeMode(process.env.WELCOME_EMAIL) !== 'on' || isDemoAccountEmail(user.email)) return

    try {
        await queueEmail({
            key: `welcome:${user._id}`,
            expiresAt: new Date(Date.now() + EXPIRES_AFTER_MS),
            ...welcomeMessage(user, user.emailOptIn === true),
        })
    } catch (error) {
        console.error(`Could not queue the welcome email for user ${user._id}:`, error)
    }
}

export async function queueWelcomeTests(): Promise<void> {
    const owner = await User.findOne({ email: process.env.OWNER_EMAIL?.toLowerCase() }).select('email name').lean()
    if (!owner) {
        console.error('Welcome email tests not sent: OWNER_EMAIL is not the email of an account')
        return
    }

    const user = { _id: String(owner._id), email: owner.email, name: owner.name }
    for (const optedIn of [true, false]) {
        const message = welcomeMessage(user, optedIn)
        const wording = createHash('sha256').update(message.subject + message.text + message.html).digest('hex')
        await queueEmail({
            key: `welcome-test:${wording}`,
            ...message,
            subject: `${message.subject} (said ${optedIn ? 'yes' : 'no'})`,
        })
    }
}
