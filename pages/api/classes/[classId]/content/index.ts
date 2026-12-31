

import type { NextApiRequest, NextApiResponse } from 'next'
import mongoConnection from '../../../../../utils/mongoConnection'

import AuditLog from '@/models/AuditLog'
import { withApiLogger } from '@/utils/apiLogger'
import { addKarma } from '@/utils/karma'
import { KARMA_CONTENT_UPLOAD } from '@/utils/karmaConstants'
import { getUserFromRequest } from '@/utils/authMiddleware'
import { deleteUploadedFiles } from '@/utils/uploadedFile'
import formidable from 'formidable'
import * as Minio from 'minio'
import mongoose from 'mongoose'
import { AuditLogType } from '@/types'
import path from 'path'
import { v4 as uuidv4 } from 'uuid'
import z from 'zod'
import Class from '../../../../../models/Class'
import ContentSubmission from '../../../../../models/ContentSubmission'
import User from '../../../../../models/User'

type Data = {
  success: boolean,
  data?: object,
  message?: string
}

const minioClient = new Minio.Client({
  endPoint: process.env.MINIO_ENDPOINT,
  region: process.env.MINIO_REGION,
  accessKey: process.env.MINIO_ACCESS_KEY_ID,
  secretKey: process.env.MINIO_SECRET_ACCESS_KEY,
})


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
        const uploads = ContentSubmission.find({ class: req.query.classId }).populate('class')
        const classes = await (user.trustLevel >= 2 ? uploads.populate('author') : uploads.select('-author')).lean()

        return res.status(200).json({ success: true, data: classes })
      } catch (error: unknown) {
        if (error instanceof Error) {
          return res.status(400).json({ success: false, message: error.toString() })
        }
      }
      return res.status(200).json({ success: true, data: {} })
    case 'POST':
      let uploads: formidable.Files = {}
      try {
        if (!user || user.trustLevel < 1) {
          return res.status(403).json({ success: false, message: 'You\'re not allowed to do that.' })
        }

        const classDoc = await Class.findById(req.query.classId).lean()
        if (!classDoc) {
          return res.status(404).json({ success: false, message: 'Class does not exist.' })
        }

        const form = formidable({ multiples: false })

        const parsed = await new Promise<{ fields: Record<string, any>; files: Record<string, any> }>((resolve, reject) => {
          form.parse(req, (err, fields, files) => {
            if (err) reject(err)
            else resolve({ fields, files })
          })
        })

        uploads = parsed.files
        const { contentTitle, type } = parsed.fields
        const file = parsed.files.file[0]

        if (!file || Array.isArray(file)) {
          return res.status(400).json({ success: false, message: 'No file uploaded.' })
        }

        // Validate fields
        const schema = z.object({
          contentTitle: z.string(),
          type: z.enum(['Syllabus', 'Grade Calculation Spreadsheet', 'Course Schedule', 'Textbook Reading Assignments', 'Miscellaneous'])
        })
        schema.parse({ contentTitle: contentTitle[0], type: type[0] })

        // Define object path
        const ext = path.extname(file.originalFilename || '') || '.dat'
        const fileName = `${uuidv4()}${ext}`
        const objectKey = `${classDoc.subjectNumber}/${classDoc.term}/${fileName}`

        // Upload file to storage
        await minioClient.fPutObject(
          process.env.MINIO_BUCKET_NAME!,
          objectKey,
          file.filepath,
          { 'Content-Type': file.mimetype || 'application/octet-stream' }
        )

        // Save metadata to MongoDB
        const newSubmission = await ContentSubmission.create({
          class: new mongoose.Types.ObjectId(req.query.classId as string),
          author: user._id,
          // contentURL: `https://${process.env.MINIO_ENDPOINT}/${process.env.MINIO_BUCKET_NAME}/${objectKey}`,
          bucketPath: objectKey,
          contentTitle: contentTitle[0],
          type: type[0]
        })

        await AuditLog.create({
          type: AuditLogType.SubmitContent,
          actor: user._id,
          description: `User ${user.kerb} (${user._id}) submitted ${type[0]} for class ${classDoc.subjectNumber} (${classDoc._id})`,
        })

        await addKarma(user._id, KARMA_CONTENT_UPLOAD, 'Uploaded syllabus/content')

        return res.status(200).json({
          success: true,
          data: {
            contentSubmissionId: newSubmission._id,
            fileKey: objectKey
          }
        })
      } catch (error: unknown) {
        console.error('Upload error:', error)
        if (error instanceof Error) {
          const s3Error = error as Minio.S3Error
          if (s3Error.code) {
            return res.status(400).json({
              success: false,
              message: `Storage Error: ${s3Error.code}${s3Error.message ? ` - ${s3Error.message}` : ''}`
            })
          }
          return res.status(400).json({ success: false, message: error.message || error.toString() })
        }
        return res.status(500).json({ success: false, message: 'An unexpected error occurred.' })
      } finally {
        deleteUploadedFiles(uploads)
      }
    case 'PUT':
      try {
        if (user && user?.trustLevel < 1) {
          return res.status(403).json({ success: false, message: 'You\'re not allowed to do that.' })
        }

        if (!(await Class.exists({ _id: req.query.classId }))) {
          return res.status(404).json({ success: false, message: 'Class does not exist.' })
        }

        return res.status(501).json({
          success: false,
          message: 'Not implemented yet.'
        })
      } catch (error: unknown) {
        if (error instanceof Error) {
          return res.status(400).json({ success: false, message: error.toString() })
        }
      }
      break
    default:
      res.status(400).json({ success: false })
      break
  }
}

export default withApiLogger(handler)

export const config = {
  api: {
    bodyParser: false,
  }
}
