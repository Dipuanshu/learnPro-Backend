const mongoose = require('mongoose');

const jsonOptions = {
  virtuals: true,
  versionKey: false,
  transform: (_doc, ret) => {
    ret.id = String(ret._id);
    delete ret._id;
    return ret;
  },
};

const questionSchema = new mongoose.Schema({
  question: {
    type: String,
    required: true,
    trim: true
  },
  options: {
    type: [String],
    required: true
  },
  correct: {
    type: Number,
    required: true
  }
}, {
  toJSON: jsonOptions
});

const testSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true
  },
  // 'free' tests show on the Free Tests screen, 'weekly' on Weekly Tests
  type: {
    type: String,
    enum: ['free', 'weekly'],
    default: 'free'
  },
  category: {
    type: String,
    default: 'General'
  },
  icon: {
    type: String,
    default: '📝'
  },
  courseId: {
    type: String,
    default: ''
  },
  durationMinutes: {
    type: Number,
    default: 30
  },
  difficulty: {
    type: String,
    default: 'Medium'
  },
  questions: [questionSchema]
}, {
  timestamps: true,
  toJSON: jsonOptions
});

module.exports = mongoose.model('Test', testSchema);
