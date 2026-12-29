import Class from '@/models/Class'
import ClassReview from '@/models/ClassReview'
import mongoConnection from '@/utils/mongoConnection'
import { getUserFromRequest } from '@/utils/authMiddleware'
import { withApiLogger } from '@/utils/apiLogger'
import { hasEnoughGrades } from '@/utils/gradeVisibility'
import { aggregateReviewsFilter } from '@/utils/reviewFilters'
import type { NextApiRequest, NextApiResponse } from 'next'
import { IClass, IClassReview } from '@/types'

type Data = {
    success: boolean,
    data?: object,
    message?: string
}

async function handler(
    req: NextApiRequest,
    res: NextApiResponse<Data>
) {
    await mongoConnection()
    const { method } = req

    const user = await getUserFromRequest(req, res)

    if (!user) return res.status(403).json({ success: false, message: 'Please sign in.' })
    if (user.trustLevel < 1) {
        return res.status(403).json({ success: false, message: 'Not authorized.' })
    }

    if (method !== 'GET') {
        return res.status(405).json({ success: false, message: 'Method not allowed' })
    }

    try {

        const subjectNumber = req.query.subjectNumber as string

        const classes = await Class.find({ $or: [{ subjectNumber }, { aliases: { $in: [subjectNumber] } }] }).lean()
        const classIds = classes.map(c => c._id)

        let reviews = await ClassReview.find(aggregateReviewsFilter(classIds)).select('-author').lean()

        const gradeCount = reviews.filter((r) => r.letterGrade).length
        if (!hasEnoughGrades(gradeCount, user.trustLevel)) {
            reviews = reviews.map((r) => ({ ...r, letterGrade: undefined, numericGrade: undefined }))
        }

        return res.status(200).json({ success: true, data: { classes, reviews } })

    } catch (error) {
        console.error('Error fetching class counts:', error)
        return res.status(500).json({ success: false, message: 'Internal Server Error' })
    }
}

export default withApiLogger(handler)
