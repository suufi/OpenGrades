import { storeUrl } from './appStoreLinks.ts'

export type WelcomeMode = 'off' | 'test' | 'on'

const CLASSES_URL = 'https://opengrades.mit.edu/classes'
const PRIVACY_URL = 'https://opengrades.mit.edu/privacy'
const IOS_URL = storeUrl('ios', { utm_source: 'welcome_email' })
const ANDROID_URL = storeUrl('android', { utm_source: 'welcome_email' })

export function getWelcomeMode(value: string | undefined): WelcomeMode {
    return value === 'test' || value === 'on' ? value : 'off'
}

function escapeHtml(value: string): string {
    return value
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;')
        .replaceAll('>', '&gt;')
        .replaceAll('"', '&quot;')
}

function link(url: string, label: string): string {
    return `<a href="${escapeHtml(url)}">${label}</a>`
}

export function buildWelcomeEmail({ name, optedIn, unsubscribeUrl }: {
    name: string
    optedIn: boolean
    unsubscribeUrl: string
}): { subject: string; text: string; html: string } {
    const firstName = name.trim().split(/\s+/)[0]
    const greeting = firstName ? `Hi ${firstName},` : 'Hi,'
    const frequency = "You'll hear from us at most once every other month."
    const discover = 'Discover shows high-rated and trending classes. It opens once you have a recent grade report and full reviews for at least 20% of your classes'
    const privacy = "Other students can't see who wrote a review. Who's Taken What only shows how many people took each class."
    const oneTime = "This is a one-time welcome. You chose not to get other emails, so we won't send any."

    const text = `${greeting}

Your account is ready. Here's what you can do now:

- Look up classes: see grades and reviews from other students at
  ${CLASSES_URL}
- Write a few reviews: ${discover}
- Get the app:
  iPhone (App Store): ${IOS_URL}
  Android (Google Play): ${ANDROID_URL}
- Come back when grades post: upload your grade report again each term to keep full access

Your privacy: ${privacy}
Privacy policy: ${PRIVACY_URL}

Questions? Just reply to this email.

${optedIn ? `${frequency}\nUnsubscribe: ${unsubscribeUrl}` : oneTime}
`

    const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body style="margin: 0; padding: 24px; font-family: Helvetica, sans-serif; font-size: 16px; line-height: 1.5; color: #333333;">
<div style="max-width: 560px;">
<p>${escapeHtml(greeting)}</p>
<p>Your account is ready. Here's what you can do now:</p>
<ul style="padding-left: 20px;">
<li style="margin-bottom: 8px;"><strong>Look up classes:</strong> see grades and reviews from other students at ${link(CLASSES_URL, 'opengrades.mit.edu/classes')}</li>
<li style="margin-bottom: 8px;"><strong>Write a few reviews:</strong> ${discover}</li>
<li style="margin-bottom: 8px;"><strong>Get the app:</strong> ${link(IOS_URL, 'iPhone (App Store)')} · ${link(ANDROID_URL, 'Android (Google Play)')}</li>
<li style="margin-bottom: 8px;"><strong>Come back when grades post:</strong> upload your grade report again each term to keep full access</li>
</ul>
<p><strong>Your privacy:</strong> ${privacy} ${link(PRIVACY_URL, 'Privacy policy')}</p>
<p>Questions? Just reply to this email.</p>
<p style="font-size: 14px; color: #666666;">${optedIn ? `${frequency} ${link(unsubscribeUrl, 'Unsubscribe')}` : oneTime}</p>
</div>
</body>
</html>
`

    return { subject: 'Welcome to OpenGrades', text, html }
}
