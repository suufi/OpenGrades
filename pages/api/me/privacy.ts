import type { QueryFilter } from 'mongoose'
import { AuditLogType } from '@/types'
import mongoConnection from '@/utils/mongoConnection'
import { withApiLogger } from '@/utils/apiLogger'
import { NextApiRequest, NextApiResponse } from 'next'
import { getUserFromRequest } from '@/utils/authMiddleware'
import User from '@/models/User'
import AuditLog from '@/models/AuditLog'
import CourseEmbedding, { type ICourseEmbedding } from '@/models/CourseEmbedding'
import ClassReview from '@/models/ClassReview'
import { hasRecentGradeReport } from '@/utils/hasRecentGradeReport'

/**
 * Privacy settings endpoint
 * Allows users to update their privacy preferences
 */
async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (req.method !== 'PUT' && req.method !== 'POST') {
        return res.status(405).json({ success: false, message: 'Method not allowed' })
    }

    try {
        await mongoConnection()

        const requestUser = await getUserFromRequest(req, res)
        if (!requestUser?.email) {
            return res.status(401).json({ success: false, message: 'Unauthorized' })
        }

        const user = await User.findOne({ email: requestUser.email })
        if (!user) {
            return res.status(404).json({ success: false, message: 'User not found' })
        }

        const { aiEmbeddingOptOut, qaEmailOptOut, includeHarvardCourses } = req.body

        // Validate inputs
        if (
            typeof aiEmbeddingOptOut !== 'boolean' &&
            typeof qaEmailOptOut !== 'boolean' &&
            typeof includeHarvardCourses !== 'boolean'
        ) {
            return res.status(400).json({
                success: false,
                message: 'At least one privacy setting must be provided'
            })
        }

        if (typeof includeHarvardCourses === 'boolean' && includeHarvardCourses && !hasRecentGradeReport(user.lastGradeReportUpload)) {
            return res.status(403).json({
                success: false,
                message: 'Including Harvard courses in recommendations requires a grade report upload within the last 4 months'
            })
        }

        // Track changes for audit log
        const changes = []
        const oldValues = {
            aiEmbeddingOptOut: user.aiEmbeddingOptOut || false,
            qaEmailOptOut: user.qaEmailOptOut || false,
            includeHarvardCourses: user.includeHarvardCourses || false
        }

        // Update user
        if (typeof aiEmbeddingOptOut === 'boolean') {
            if (user.aiEmbeddingOptOut !== aiEmbeddingOptOut) {
                changes.push(`AI Embedding: ${user.aiEmbeddingOptOut ? 'opted-out' : 'opted-in'} → ${aiEmbeddingOptOut ? 'opted-out' : 'opted-in'}`)
            }
            user.aiEmbeddingOptOut = aiEmbeddingOptOut
        }

        if (typeof qaEmailOptOut === 'boolean') {
            if (user.qaEmailOptOut !== qaEmailOptOut) {
                changes.push(`Q&A Emails: ${user.qaEmailOptOut ? 'opted-out' : 'opted-in'} → ${qaEmailOptOut ? 'opted-out' : 'opted-in'}`)
            }
            user.qaEmailOptOut = qaEmailOptOut
        }

        if (typeof includeHarvardCourses === 'boolean') {
            if (user.includeHarvardCourses !== includeHarvardCourses) {
                changes.push(`Harvard recommendations: ${user.includeHarvardCourses ? 'on' : 'off'} → ${includeHarvardCourses ? 'on' : 'off'}`)
            }
            user.includeHarvardCourses = includeHarvardCourses
        }

        await user.save()

        // Create audit log
        if (changes.length > 0) {
            await AuditLog.create({
                actor: user._id,
                type: AuditLogType.PrivacySettingsUpdate,
                description: `Privacy settings updated: ${changes.join(', ')}`
            })

            // If user opted out of AI embeddings, trigger regeneration for affected classes
            if (typeof aiEmbeddingOptOut === 'boolean' && aiEmbeddingOptOut && !oldValues.aiEmbeddingOptOut) {
                // User just opted OUT - need to regenerate embeddings
                console.log(`User ${user.email} opted out - will regenerate affected embeddings`)

                // Find classes with reviews from this user
                const userReviews = await ClassReview.find({
                    author: user._id,
                    display: true
                }).distinct('class')

                if (userReviews.length > 0) {
                    // Mark these embeddings as needing regeneration by deleting them
                    // They'll be regenerated on next embedding generation run
                    const deleteResult = await CourseEmbedding.deleteMany({
                        class: { $in: userReviews },
                        embeddingType: 'reviews'
                    } as unknown as QueryFilter<ICourseEmbedding>)

                    console.log(`Deleted ${deleteResult.deletedCount} review embeddings for regeneration`)

                    return res.status(200).json({
                        success: true,
                        message: 'Privacy settings updated. Review embeddings will be regenerated without your data.',
                        embeddingsAffected: userReviews.length,
                        changes
                    })
                }
            }
        }

        return res.status(200).json({
            success: true,
            message: 'Privacy settings updated successfully',
            changes
        })

    } catch (error) {
        console.error('Privacy settings update error:', error)
        return res.status(500).json({
            success: false,
            message: 'Internal server error',
            error: error.message
        })
    }
}

export default withApiLogger(handler)
