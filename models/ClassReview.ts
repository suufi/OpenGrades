import mongoose, { Model } from 'mongoose'
import type { IClassReview } from '../types'
import { HOURS_PER_WEEK } from '../utils/hoursPerWeek'

const { Schema } = mongoose

const ClassReviewSchema = new mongoose.Schema<IClassReview>({
  class: {
    type: Schema.Types.ObjectId,
    ref: 'Class',
    required: true
  },
  author: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    required: true
  },
  overallRating: {
    type: Number,
    min: 1,
    max: 7
  },
  firstYear: {
    type: Boolean,
  },
  retaking: {
    type: Boolean,
  },
  droppedClass: {
    type: Boolean,
  },
  hoursPerWeek: {
    type: String,
    enum: HOURS_PER_WEEK,
  },
  recommendationLevel: {
    type: Number,
    min: 1,
    max: 5
  },
  classComments: {
    type: String,
  },
  backgroundComments: {
    type: String
  },
  numericGrade: {
    type: Number,
    min: 0,
    max: 100
  },
  letterGrade: {
    type: String,
    enum: ['A', 'B', 'C', 'D', 'F', 'DR', 'P']
  },
  methodOfGradeCalculation: {
    type: String,
  },
  display: {
    type: Boolean,
    default: true
  },
  verified: {
    type: Boolean,
    default: false
  },
  partial: {
    type: Boolean,
    default: false
  },
  // Written by a mobile review demo account
  demo: {
    type: Boolean,
    default: false
  }
}, { timestamps: true })

export default ((mongoose.models?.ClassReview as Model<IClassReview> | undefined) ||
    mongoose.model<IClassReview>('ClassReview', ClassReviewSchema))
