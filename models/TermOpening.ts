import mongoose, { Model, Types } from 'mongoose'
import type { EmailKind, TermStatus } from '@/utils/termAutomation'

export interface ITermOpening {
  /** Term code, e.g. 2027SP */
  _id: string
  status: TermStatus
  startsOn?: string
  endsOn?: string
  lastEmail?: { kind: EmailKind; on: string }
  openedClassIds: Types.ObjectId[]
  pendingClassIds: Types.ObjectId[]
  seenOpenClassIds: Types.ObjectId[]
  openedAt?: Date
  openedBy?: string
  createdAt: Date
  updatedAt: Date
}

const TermOpeningSchema = new mongoose.Schema<ITermOpening>({
  _id: {
    type: String,
    required: true
  },
  status: {
    type: String,
    enum: ['waiting', 'open', 'held'],
    default: 'waiting'
  },
  startsOn: String,
  endsOn: String,
  lastEmail: {
    type: new mongoose.Schema({
      kind: { type: String, required: true },
      on: { type: String, required: true }
    }, { _id: false }),
    default: undefined
  },
  openedClassIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Class'
  }],
  pendingClassIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Class'
  }],
  seenOpenClassIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Class'
  }],
  openedAt: Date,
  openedBy: String
}, { timestamps: true })

export default (mongoose.models.TermOpening as Model<ITermOpening> || mongoose.model<ITermOpening>('TermOpening', TermOpeningSchema))
