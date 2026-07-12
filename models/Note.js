const mongoose = require('mongoose');

const jsonOptions = {
  virtuals: true,
  versionKey: false,
  transform: (_doc, ret) => {
    ret.id = String(ret._id);
    ret.uploadedAt = ret.uploadedAt || ret.createdAt;
    delete ret._id;
    return ret;
  },
};

const noteSchema = new mongoose.Schema({
  courseId: {
    type: String,
    required: true
  },
  courseTitle: {
    type: String,
    default: ''
  },
  moduleId: {
    type: String,
    required: true
  },
  chapterId: {
    type: String,
    required: true
  },
  chapter: {
    type: String,
    required: true,
    trim: true
  },
  title: {
    type: String,
    required: true,
    trim: true
  },
  pages: {
    type: Number,
    default: 0
  },
  fileSize: {
    type: Number,
    default: 0
  },
  pdfUrl: {
    type: String,
    required: true
  },
  // Cloudinary public_id (empty when the file is stored locally)
  pdfPublicId: {
    type: String,
    default: ''
  }
}, {
  timestamps: true,
  toJSON: jsonOptions
});

module.exports = mongoose.model('Note', noteSchema);
