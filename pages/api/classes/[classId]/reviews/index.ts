
import mongoConnection from '@/utils/mongoConnection'
import type { NextApiRequest, NextApiResponse } from 'next'

import { z } from 'zod'

import { getUserFromRequest } from '@/utils/authMiddleware'
import { withApiLogger } from '@/utils/apiLogger'
import { isDemoAccountEmail } from '@/utils/demoAccount'
import { hasEnoughGrades } from '@/utils/gradeVisibility'
import { reportedGradesFilter } from '@/utils/reviewFilters'

import AuditLog from '@/models/AuditLog'
import Class from '@/models/Class'
import ClassReview from '@/models/ClassReview'
import ReviewVote from '@/models/ReviewVote'
import User from '@/models/User'
import { addKarma } from '@/utils/karma'
import { KARMA_REVIEW_FULL } from '@/utils/karmaConstants'

import mongoose, { Types, type QueryFilter } from 'mongoose'
import { AuditLogType, IClass, IClassReview } from '@/types'

type Data = {
  success: boolean,
  data?: object,
  message?: string
}

enum TimeRange {
  '0-2 hours' = '0-2 hours',
  '3-5 hours' = '3-5 hours',
  '6-8 hours' = '6-8 hours',
  '9-11 hours' = '9-11 hours',
  '12-14 hours' = '12-14 hours',
  '15-17 hours' = '15-17 hours',
  '18-20 hours' = '18-20 hours',
  '21-23 hours' = '21-23 hours',
  '24-26 hours' = '24-26 hours',
  '27-29 hours' = '27-29 hours',
  '30-32 hours' = '30-32 hours',
  '33-36 hours' = '33-36 hours',
  '37-40 hours' = '37-40 hours'
}

async function handler(
  req: NextApiRequest,
  res: NextApiResponse<Data>
) {
  await mongoConnection()
  const { method, body } = req
  const user = await getUserFromRequest(req, res)

  if (!user) return res.status(403).json({ success: false, message: 'Please sign in.' })

  switch (method) {
    case 'GET':
      try {
        const canSeeAuthors = user?.trustLevel >= 2

        let classId = req.query.classId as Types.ObjectId | string
        if (!mongoose.Types.ObjectId.isValid(classId)) {
          const cls = await Class.findOne({ subjectNumber: classId as string }).select('_id')
          if (!cls) {
            return res.status(404).json({ success: false, message: 'Class not found' })
          }
          classId = cls._id.toString()
        }

        const voterId = user?._id && mongoose.Types.ObjectId.isValid(user._id.toString())
          ? new mongoose.Types.ObjectId(user._id.toString())
          : null
        const reviewFilter = voterId
          ? { class: classId, $or: [{ display: true }, { author: voterId, demo: true }] }
          : { class: classId, display: true }

        // Fetch reviews with or without author population
        let reviews = canSeeAuthors
          ? await ClassReview.find(reviewFilter).populate(['class', 'author']).lean()
          : await ClassReview.find(reviewFilter).populate(['class']).lean()

        const reviewIds = reviews.map((r) => r._id)
        const voteAggregates = reviewIds.length > 0
          ? await ReviewVote.aggregate([
            { $match: { classReview: { $in: reviewIds } } },
            {
              $group: {
                _id: '$classReview',
                upvotes: { $sum: { $cond: [{ $eq: ['$vote', 1] }, 1, 0] } },
                downvotes: { $sum: { $cond: [{ $eq: ['$vote', -1] }, 1, 0] } },
                userVote: {
                  $max: {
                    $cond: [
                      voterId ? { $eq: ['$user', voterId] } : { $eq: [1, 0] },
                      '$vote',
                      null
                    ]
                  }
                }
              }
            }
          ])
          : []
        const votesByReview = new Map(voteAggregates.map((v) => [v._id.toString(), v]))
        reviews = reviews.map((r) => {
          const votes = votesByReview.get(r._id.toString())
          return {
            ...r,
            upvotes: votes?.upvotes ?? 0,
            downvotes: votes?.downvotes ?? 0,
            userVote: votes?.userVote && votes.userVote !== 0 ? votes.userVote : null
          }
        })

        // Fetch grades separately (for grade distribution chart)
        const gradedReviews = await ClassReview.find(reportedGradesFilter(classId, voterId)).select('letterGrade numericGrade').lean()
        const reportedGrades = gradedReviews
          .filter((r) => r.letterGrade)
          .map((r) => ({ letterGrade: r.letterGrade, numericGrade: r.numericGrade }))
        const gradeCount = reportedGrades.length
        const grades = hasEnoughGrades(gradeCount, user.trustLevel) ? reportedGrades : []

        // Shuffle grades
        for (let i = grades.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [grades[i], grades[j]] = [grades[j], grades[i]]
        }

        // Remove grade data from reviews if user is not trusted (to preserve anonymity)
        // Also add isOwnReview flag for each review
        if (!canSeeAuthors) {
          reviews = reviews.map((r) => ({
            ...r,
            author: undefined,
            letterGrade: undefined,
            numericGrade: undefined,
            isOwnReview: r.author && user?._id && r.author.toString() === user._id.toString()
          }))
        } else {
          reviews = reviews.map((r) => ({
            ...r,
            isOwnReview: r.author?._id && user?._id && r.author._id.toString() === user._id.toString()
          }))
        }

        // Shuffle reviews
        for (let i = reviews.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [reviews[i], reviews[j]] = [reviews[j], reviews[i]]
        }

        return res.status(200).json({ success: true, data: { reviews, grades, gradeCount } })
      } catch (error: unknown) {
        if (error instanceof Error) {
          return res.status(400).json({ success: false, message: error.toString() })
        }
      }
      return res.status(200).json({ success: true, data: { reviews: [], grades: [] } })
    case 'POST':
      try {
        const author = await User.findOne({ email: user?.email })
        if (!author) {
          return res.status(404).json({ success: false, message: 'User not found.' })
        }
        if (user?.trustLevel !== undefined && author.trustLevel < 1) {
          return res.status(403).json({ success: false, message: 'You\'re not allowed to do that.' })
        }

        const classIdParam = Array.isArray(req.query.classId) ? req.query.classId[0] : req.query.classId
        if (!classIdParam || typeof classIdParam !== 'string') {
          return res.status(400).json({ success: false, message: 'Invalid class ID' })
        }
        const classIdObj = new mongoose.Types.ObjectId(classIdParam)

        const reviewedClass = await Class.findOne({ _id: classIdObj } as unknown as QueryFilter<IClass>).lean()
        if (!reviewedClass) {
          return res.status(404).json({ success: false, message: 'Class does not exist.' })
        }

        const schema = z.object({
          overallRating: z.number().min(1).max(7),
          firstYear: z.boolean(),
          retaking: z.boolean(),
          droppedClass: z.boolean(),
          hoursPerWeek: z.nativeEnum(TimeRange),
          recommendationLevel: z.number().min(1).max(5),
          classComments: z.string(),
          backgroundComments: z.string(),
          numericGrade: z.number().min(0).max(100).nullable(),
          letterGrade: z.enum(['A', 'B', 'C', 'D', 'F', 'P', 'DR']),
          methodOfGradeCalculation: z.enum(['Canvas', 'MIT OpenGrades Spreadsheet', 'Self', 'Other']).nullable()
        })

        const data = schema.parse(body)

        if (!reviewedClass.units.includes('P/D/F') && data.letterGrade === 'P') {
          return res.status(400).json({ success: false, message: 'You cannot give a P grade to a class that is not P/D/F.' })
        }
        if (!author || await ClassReview.exists({ class: classIdObj, author: author._id })) {
          return res.status(409).json({ success: false, message: 'Class review already exists.' })
        }

        const classesTakenIds = author.classesTaken as Types.ObjectId[]
        if (!classesTakenIds.some((id: Types.ObjectId) => id.equals(classIdObj))) {
          await User.findByIdAndUpdate(author._id, {
            $push: {
              classesTaken: classIdObj
            }
          })
        }
        const isDemoAuthor = isDemoAccountEmail(author.email)

        await ClassReview.create({
          class: classIdObj,
          overallRating: data.overallRating,
          author: author._id,
          firstYear: data.firstYear,
          retaking: data.retaking,
          droppedClass: data.droppedClass,
          hoursPerWeek: data.hoursPerWeek,
          recommendationLevel: data.recommendationLevel,
          classComments: data.classComments,
          backgroundComments: data.backgroundComments,
          numericGrade: data.numericGrade,
          letterGrade: data.letterGrade,
          methodOfGradeCalculation: data.methodOfGradeCalculation,
          ...(isDemoAuthor ? { display: false, demo: true } : {})
        })

        await AuditLog.create({
          actor: author._id,
          type: AuditLogType.AddReview,
          description: `Posting a review for ${classIdParam}`
        })

        await addKarma(author._id, KARMA_REVIEW_FULL, 'Posted review (full)')

        return res.status(200).json({
          success: true
        })
      } catch (error: unknown) {
        if (error instanceof Error) {
          return res.status(400).json({ success: false, message: error.toString() })
        }
      }
      break
    case 'PUT':
      try {
        const author = await User.findOne({ email: user?.email })
        if (!author) {
          return res.status(404).json({ success: false, message: 'User not found.' })
        }
        if (user?.trustLevel !== undefined && author.trustLevel < 1) {
          return res.status(403).json({ success: false, message: 'You\'re not allowed to do that.' })
        }

        const reviewedClass = await Class.findOne({ _id: req.query.classId }).lean()
        if (!reviewedClass) {
          return res.status(404).json({ success: false, message: 'Class does not exist.' })
        }

        const schema = z.object({
          overallRating: z.number().min(1).max(7),
          firstYear: z.boolean(),
          retaking: z.boolean(),
          droppedClass: z.boolean(),
          hoursPerWeek: z.nativeEnum(TimeRange),
          recommendationLevel: z.number().min(1).max(5),
          classComments: z.string(),
          backgroundComments: z.string(),
          numericGrade: z.number().min(0).max(100).nullable(),
          letterGrade: z.enum(['A', 'B', 'C', 'D', 'F', 'P', 'DR']),
          methodOfGradeCalculation: z.enum(['Canvas', 'MIT OpenGrades Spreadsheet', 'Self', 'Other']).nullable()
        })

        const data = schema.parse(body)
        const existingReview = await ClassReview.findOne({ class: req.query.classId, author: author._id }).lean()
        if (!existingReview) {
          return res.status(404).json({ success: false, message: 'Class review does not exist.' })
        }

        if (!reviewedClass.units.includes('P/D/F') && data.letterGrade === 'P') {
          return res.status(400).json({ success: false, message: 'You cannot give a P grade to a class that is not P/D/F.' })
        }

        let changes: Partial<IClassReview> = {
          overallRating: data.overallRating,
          firstYear: data.firstYear,
          retaking: data.retaking,
          droppedClass: data.droppedClass,
          hoursPerWeek: data.hoursPerWeek,
          recommendationLevel: data.recommendationLevel,
          classComments: data.classComments,
          backgroundComments: data.backgroundComments,
          numericGrade: data.numericGrade,
          letterGrade: data.letterGrade,
          methodOfGradeCalculation: data.methodOfGradeCalculation,
          partial: false
        }

        if (existingReview.partial && !existingReview.display) {
          changes.display = true
        }

        await ClassReview.updateOne({ class: req.query.classId, author: author._id }, changes)
        await AuditLog.create({
          actor: author._id,
          type: AuditLogType.EditReview,
          description: existingReview.partial ? `Editing a partial review for ${req.query.classId}` : `Editing a review for ${req.query.classId}`
        })

        return res.status(200).json({
          success: true
        })
      } catch (error: unknown) {
        if (error instanceof Error) {
          return res.status(400).json({ success: false, message: error.toString() })
        }
      }
      break
    case 'DELETE':
      try {
        if (user && user?.trustLevel < 2) {
          return res.status(403).json({ success: false, message: 'You\'re not allowed to do that.' })
        }

        if (!(await Class.exists({ _id: req.query.classId }))) {
          return res.status(404).json({ success: false, message: 'Class does not exist.' })
        }




      } catch (error: unknown) {
        if (error instanceof Error) {
          return res.status(400).json({ success: false, message: error.toString() })
        }
      }
    default:
      res.status(400).json({ success: false })
      break
  }
}

export default withApiLogger(handler)
