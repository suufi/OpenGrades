import CourseOption from '@/models/CourseOption'
import User from '@/models/User'
import mongoConnection from '@/utils/mongoConnection'
import type {
    GetServerSidePropsContext,
    NextApiRequest,
    NextApiResponse,
} from "next"
import { getServerSession, Profile } from "next-auth"
import AuditLog from '@/models/AuditLog'
import { AuditLogType } from '@/types'
import { isDemoAccountEmail } from '@/utils/demoAccount'
import type { NextAuthOptions } from "next-auth"

function getLatestGradYear(): number {
    const d = new Date()
    const year = d.getFullYear()
    const month = d.getMonth() // 0–11
    return month >= 7 ? year + 4 : year + 3 // August (7) or later means new academic year
}

export const config = {
    providers: [
        {
            id: 'mit-oidc',
            name: 'MIT',
            type: 'oauth' as const,
            wellKnown: process.env.MIT_OIDC_WELLKNOWN,
            clientId: process.env.MIT_OIDC_CLIENT_ID,
            clientSecret: process.env.MIT_OIDC_CLIENT_SECRET,
            authorization: { url: process.env.MIT_OIDC_AUTHORIZATION_ENDPOINT, params: { scope: 'openid email profile' } },
            issuer: process.env.MIT_OIDC_ISSUER,
            token: process.env.MIT_OIDC_TOKEN_ENDPOINT,
            profile: async (profile: Profile) => {
                await mongoConnection()

                if (!profile.email) {
                    throw new Error('No email found in profile')
                }

                console.log("profile", profile)

                const user = await User.findOne({ email: profile.email })

                return {
                    id: profile.email,
                    name: profile.name,
                    email: profile.email,
                    kerb: profile.email?.split('@')[0],
                    _id: user?._id,
                    verified: user?.verified,
                    classOf: user?.classOf,
                    affiliation: user?.affiliation,
                    trustLevel: user?.trustLevel || 0
                }
            },
            userinfo: {
                async request(context: { tokens: { access_token?: string }; client: { userinfo: (arg0: string) => any } }) {
                    if (context?.tokens?.access_token) {
                        return await context.client.userinfo(context.tokens.access_token)
                    } else {
                        throw new Error('No access token available')
                    }
                },
            },
            httpOptions: {
                timeout: 20000,
            }
        }
    ],
    callbacks: {
        async jwt({ token, user }) {
            user && (token.user = user)
            return token
        },
        async session({ session, token }) {
            // Send properties to the client, like an access_token from a provider.
            // session.accessToken = token.accessToken
            session.user = token.user as { _id: string; trustLevel: number; verified: boolean; kerb: string; name: string; classOf: number; affiliation: string } & { name?: string | null | undefined; email?: string | null | undefined; image?: string | null | undefined }
            return session
        },
        async redirect({ url, baseUrl }) {
            // Allow mobile app deep link callback
            if (url.startsWith('opengrades://')) return url
            // Same-origin relative paths (e.g. /api/mobile-callback)
            if (url.startsWith('/')) return `${baseUrl}${url}`
            if (url.startsWith(baseUrl)) return url
            return baseUrl
        }
    },
    // session: {
    //     strategy: 'jwt'
    // },
    events: {
        async signIn ({ profile }: { profile?: Profile }) {
            await mongoConnection()

            if (isDemoAccountEmail(profile?.email)) {
                const existing = await User.findOne({ email: profile?.email }).select('trustLevel').lean()
                await User.findOneAndUpdate(
                    { email: profile?.email },
                    {
                        $set: {
                            sub: profile?.email,
                            name: profile?.name,
                            email: profile?.email,
                            kerb: profile?.email?.split('@')[0],
                            affiliation: 'affiliate',
                            verified: true,
                            trustLevel: Math.max(1, existing?.trustLevel ?? 0),
                            lastGradeReportUpload: new Date()
                        }
                    },
                    { upsert: true }
                )
                return
            }

            if (!process.env.MIT_PEOPLE_API_CLIENT_ID || !process.env.MIT_PEOPLE_API_CLIENT_SECRET) {
                throw new Error('MIT People API credentials are not configured')
            }

            const requestHeaders = new Headers()
            requestHeaders.set('client_id', process.env.MIT_PEOPLE_API_CLIENT_ID)
            requestHeaders.set('client_secret', process.env.MIT_PEOPLE_API_CLIENT_SECRET)
            let apiFetch

            try {
                apiFetch = await fetch(`https://mit-people-v3.cloudhub.io/people/v3/people/${profile?.email?.split('@')[0]}`, {
                    headers: requestHeaders
                }).then(async (response) => {
                    const res = await response.json()

                    if (response.ok) {

                        const classYearAffiliations = res.item.affiliations.filter((affiliation: any) =>
                            Object.keys(affiliation).includes('classYear')
                        )

                        const courseOptions = classYearAffiliations.length > 0 ? classYearAffiliations[0].courses : []

                        // Safely get the first classYear affiliation or null if not present
                        const classYearAffiliation = classYearAffiliations.length > 0
                            ? classYearAffiliations[0]
                            : null

                        // Get courseOption objects for each course that the user is affiliated with
                        const courseOptionObjects = (await Promise.all(courseOptions.map(async (course: any) => {
                            const query = {
                                departmentCode: course.departmentCode,
                                courseOption: course.courseOption,
                            }

                            // For MEng (course-6) students, they can hold dual status as an undergrad and grad
                            if (course.departmentCode !== '6') {
                                query['courseLevel'] = classYearAffiliation?.classYear == 'G' ? 'G' : 'U'
                            }

                            const courseOption = await CourseOption.findOne(query).select('_id')

                            return courseOption
                        }))).filter((c): c is NonNullable<typeof c> => c !== null && c !== undefined)

                        const apiAffiliationType = res.item.affiliations[0]?.type || null
                        const existingUser = await User.findOne({ email: profile?.email }).lean()
                        const existingAffiliation = existingUser?.affiliation || null
                        const wasStudent = existingAffiliation === 'student'
                        const wasAlumni = existingAffiliation === 'alumni'
                        const shouldPreserveAffiliation = (wasStudent || wasAlumni) && apiAffiliationType === 'affiliate'

                        const verified = shouldPreserveAffiliation ? true : apiAffiliationType === 'student'
                        const affiliation = shouldPreserveAffiliation
                            ? (wasStudent ? 'alumni' : existingAffiliation)
                            : apiAffiliationType
                        const year = shouldPreserveAffiliation ? (existingUser?.year || 'A') : classYearAffiliation?.classYear || null

                        // Safely compute classOf, handling the absence of classYear
                        const classOf = (classYearAffiliation && classYearAffiliation.classYear !== 'G' && classYearAffiliation.classYear !== 'U')
                            ? (getLatestGradYear() + 1) - Number(classYearAffiliation.classYear)
                            : existingUser?.classOf || null

                        const courseAffiliation = shouldPreserveAffiliation
                            ? existingUser?.courseAffiliation || []
                            : courseOptionObjects

                        if (shouldPreserveAffiliation && apiAffiliationType === 'affiliate' && existingUser) {
                            await AuditLog.create({
                                actor: existingUser._id,
                                description: `Preserved ${existingAffiliation || 'prior'} status and course affiliations for ${existingUser.kerb} despite API reporting "affiliate"`,
                                type: AuditLogType.PreserveAlumni
                            })
                        }

                        await User.findOneAndUpdate(
                            {
                                email: profile?.email
                            },
                            {
                                $set: {
                                    sub: profile?.email,
                                    name: profile?.name,
                                    email: profile?.email,
                                    kerb: profile?.email?.split('@')[0],
                                    affiliation,
                                    verified,
                                    year,
                                    classOf,
                                    courseAffiliation
                                }
                            },
                            {
                                upsert: true
                            }
                        )

                        // // Log any new users created
                        // if (res.upserted) {
                        //     const user = await User.findOne({ email: profile?.email }).lean()
                        //     if (!user) {
                        //         throw new Error('User not found')
                        //     }
                        //     await AuditLog.create({
                        //         actor: mongoose.Types.ObjectId(user._id),
                        //         descriptimon: `User ${user.name} (${user.email}) signed up.`,
                        //         type: 'JoinPlatform'
                        //     })

                        // }

                        // await User.findOrCreate({
                        //   sub: profile?.id
                        // }, {
                        //   sub: profile?.id,
                        //   name: profile?.name,
                        //   kerb: profile?.kerb,
                        //   email: profile?.email,
                        //   affiliation: res.item.affiliations[0].type,
                        //   year: res.item.affiliations.filter((affiliation: any) => Object.keys(affiliation).includes('classYear'))[0].classYear,
                        //   classOf
                        // })
                    } else {
                        throw new Error(res.errorDescription)
                    }
                })
            } catch (error: unknown) {
                if (error instanceof Error) {
                    throw new Error(error.message)
                }
            }

            // await User.findOrCreate({
            //   sub: profile.id
            // }, {
            //   sub: profile.id,
            //   name: profile.name,
            //   kerb: profile.kerb,
            //   email: profile.email,
            //   year: 2
            // })
        }
    },
    theme: {
        colorScheme: 'light' as const,
        brandColor: '#008CFF'
    }
} satisfies NextAuthOptions

// Use it in server contexts
export function auth(
    ...args:
        | [GetServerSidePropsContext["req"], GetServerSidePropsContext["res"]]
        | [NextApiRequest, NextApiResponse]
        | []
) {
    return getServerSession(...args, config)
}
