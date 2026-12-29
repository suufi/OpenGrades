import mongoConnection from '@/utils/mongoConnection'
import type { NextApiRequest, NextApiResponse } from 'next'

import { getUserFromRequest } from '@/utils/authMiddleware'
import { withApiLogger } from '@/utils/apiLogger'
import { isDemoAccountEmail } from '@/utils/demoAccount'
import { isFirstSemesterFirstYear } from '@/utils/firstSemester'
import { planPartialReviews } from '@/utils/partialReviews'

import ClassReview from '@/models/ClassReview'
import User from '@/models/User'
import { addKarma } from '@/utils/karma'
import { KARMA_GRADE_REPORT } from '@/utils/karmaConstants'
import mongoose from 'mongoose'
import type { IClassReview } from '@/types'

async function handler(
    req: NextApiRequest,
    res: NextApiResponse
) {
    await mongoConnection()
    const { method, body } = req

    const requestUser = await getUserFromRequest(req, res)
    if (!requestUser?.email) return res.status(403).json({ success: false, message: 'Please sign in.' })
    const email = requestUser.email.toLowerCase()

    switch (method) {
        case 'GET':
            try {
                const user = await User.findOne({ email }).populate('classesTaken').lean()

                return res.status(200).json({ success: true, data: { classesTaken: user.classesTaken } })
            } catch (error: unknown) {
                if (error instanceof Error) {
                    return res.status(400).json({ success: false, message: error.toString() })
                }
            }
            break
        case 'POST':
            try {
                const user = await User.exists({ email })
                if (user) {

                    await User.findOneAndUpdate({ email }, {
                        $addToSet: {
                            classesTaken: {
                                $each: body.classesTaken
                            }
                        }
                    })

                    if (body.partialReviews) {
                        const isDemoAuthor = isDemoAccountEmail(email)
                        const existingReviews = await ClassReview.find({ author: new mongoose.Types.ObjectId(user._id) }).lean()
                        const plan = planPartialReviews(existingReviews as any[], body.partialReviews)

                        for (const { _id, set } of plan.update) {
                            await ClassReview.updateOne({ _id }, set)
                        }

                        const reviewsToMake = plan.create.map((review) => ({
                            ...review,
                            author: user._id,
                            display: false,
                            partial: true,
                            ...(isDemoAuthor ? { demo: true } : {})
                        }))
                        await ClassReview.create(reviewsToMake as unknown as Partial<IClassReview>[])

                        if (reviewsToMake.length > 0) {
                            await addKarma(user._id, KARMA_GRADE_REPORT, 'Uploaded grade report')
                        }

                        let countsAsUpload = body.partialReviews.length > 0
                        if (!countsAsUpload && body.classesTaken?.length > 0) {
                            const saved = await User.findOne({ email })
                                .select('year classesTaken')
                                .populate<{ classesTaken: { term: string }[] }>('classesTaken', 'term')
                                .lean()
                            countsAsUpload = isFirstSemesterFirstYear(
                                saved?.year,
                                (saved?.classesTaken ?? []).filter(Boolean).map((c) => c.term)
                            )
                        }
                        
                        if (!plan.onlyHidden || plan.addsGrade) {
                            await User.updateOne({ email }, { lastGradeReportUpload: countsAsUpload ? new Date() : null })
                        }
                    }

                    return res.status(200).json({ success: true, data: await User.findOne({ email }).populate('classesTaken').lean() })
                } else {
                    throw new Error('User does not exist.')
                }
            } catch (error: unknown) {
                if (error instanceof Error) {
                    return res.status(400).json({ success: false, message: error.toString() })
                }
            }
            break
        case 'DELETE':
            try {
                if (await User.exists({ email })) {

                    await User.findOneAndUpdate({ email }, {
                        $pull: {
                            classesTaken: body.classId
                        }
                    })

                    return res.status(200).json({ success: true, data: await User.findOne({ email }).populate('classesTaken').lean() })
                } else {
                    throw new Error('User does not exist.')
                }
            } catch (error: unknown) {
                if (error instanceof Error) {
                    return res.status(400).json({ success: false, message: error.toString() })
                }
            }
        default:
            return res.status(405).json({ success: false, message: 'Method not allowed.' })
    }
}

export default withApiLogger(handler)