import mongoose, { Model } from 'mongoose'

export interface IAutomationRun {
  /** Name of the job, such as term-automation */
  _id: string
  /** Day of the last successful run, in ET */
  finishedOn?: string
  lastAttemptAt?: Date
  /** Set while a run that must not overlap is working */
  runningSince?: Date | null
  lastSuccessAt?: Date
  lastError?: string | null
}

const AutomationRunSchema = new mongoose.Schema<IAutomationRun>({
  _id: {
    type: String,
    required: true
  },
  finishedOn: String,
  lastAttemptAt: Date,
  runningSince: Date,
  lastSuccessAt: Date,
  lastError: String
}, { timestamps: true })

export default (mongoose.models.AutomationRun as Model<IAutomationRun> || mongoose.model<IAutomationRun>('AutomationRun', AutomationRunSchema))
