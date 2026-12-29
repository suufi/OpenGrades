import mongoose, { Model } from 'mongoose'

export interface IOutboundEmail {
  _id: string
  to: string
  subject: string
  text: string
  html?: string
  headers?: Record<string, string>
  status: 'pending' | 'sending' | 'sent' | 'dropped'
  attempts: number
  nextAttemptAt: Date
  expiresAt?: Date | null
  claimedAt?: Date | null
  sentAt?: Date | null
  lastError?: string | null
  createdAt: Date
  updatedAt: Date
}

const OutboundEmailSchema = new mongoose.Schema<IOutboundEmail>({
  _id: {
    type: String,
    required: true
  },
  to: {
    type: String,
    required: true
  },
  subject: {
    type: String,
    required: true
  },
  text: {
    type: String,
    required: true
  },
  html: String,
  headers: {
    type: mongoose.Schema.Types.Mixed,
    default: undefined
  },
  status: {
    type: String,
    enum: ['pending', 'sending', 'sent', 'dropped'],
    default: 'pending'
  },
  attempts: {
    type: Number,
    default: 0
  },
  nextAttemptAt: {
    type: Date,
    required: true
  },
  expiresAt: Date,
  claimedAt: Date,
  sentAt: Date,
  lastError: String
}, { timestamps: true })

OutboundEmailSchema.index({ status: 1, nextAttemptAt: 1 })

export default (mongoose.models.OutboundEmail as Model<IOutboundEmail> || mongoose.model<IOutboundEmail>('OutboundEmail', OutboundEmailSchema))
