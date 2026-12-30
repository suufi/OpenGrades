import mongoose, { Model } from 'mongoose'
import { IAuditLog } from '../types'

const { Schema } = mongoose

const AuditLogSchema = new mongoose.Schema<IAuditLog>({
  actor: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  type: {
    enum: [
      'DeleteClass',
      'FetchDepartment',
      'SubmitContent',
      'ApproveContent',
      'RemoveContent',
      'ReportContent',
      'AddReview',
      'EditReview',
      'HideReview',
      'JoinPlatform',
      'VerifyPlatform',
      'DeanonymizeReview',
      'PreserveStudentProfile',
      'PreserveAlumni', // name used before PreserveStudentProfile; old entries still have it
      'PrivacySettingsUpdate',
      'ResolveTwinClasses'
    ],
    type: String
  },
  description: {
    type: String,
    required: true
  }
}, { timestamps: true })

export default (mongoose.models.AuditLog as Model<IAuditLog> || mongoose.model<IAuditLog>('AuditLog', AuditLogSchema))
