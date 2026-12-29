
import { NextApiRequest, NextApiResponse } from 'next'
import mongoConnection from '@/utils/mongoConnection'
import User from '@/models/User'
import ClassReview from '@/models/ClassReview'
import { getUserFromRequest } from '@/utils/authMiddleware'
import { hasRecentGradeReport } from '@/utils/hasRecentGradeReport'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (req.method !== 'GET') {
        return res.status(405).json({ success: false, message: 'Method not allowed' })
    }

    try {
        await mongoConnection()
        const user = await getUserFromRequest(req, res)

        if (!user) {
            return res.status(401).json({ success: false, message: 'Please sign in.' })
        }

        const userDoc = await User.findOne({ email: user.email.toLowerCase() }).lean() as any
        if (!userDoc) {
            return res.status(404).json({ success: false, message: 'User not found' })
        }

        if (user.trustLevel < 1) {
            return res.status(403).json({ success: false, message: 'Not authorized.' })
        }

        const hasAccess = hasRecentGradeReport(userDoc.lastGradeReportUpload, 4)

        if (!hasAccess) {
            return res.status(403).json({
                success: false,
                message: 'Please upload a recent grade report to view statistics.',
                code: 'GRADE_REPORT_REQUIRED'
            })
        }

        const people = await User.find(
            { courseAffiliation: { $ne: null } },
            { courseAffiliation: 1, year: 1, createdAt: 1, _id: 0 }
        ).populate('courseAffiliation', 'departmentCode courseOption').lean()

        const classReviews = await ClassReview.find(
            { demo: { $ne: true } },
            { class: 1, overallRating: 1, recommendationLevel: 1, createdAt: 1, _id: 0 }
        ).populate('class', 'department crossListedDepartments subjectNumber aliases').lean()

        return res.status(200).json({
            success: true,
            data: {
                people,
                classReviews
            }
        })

    } catch (error) {
        console.error('Error in statistics API:', error)
        return res.status(500).json({ success: false, message: 'Internal server error' })
    }
}
