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

const chapterSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true
  },
  pages: {
    type: Number,
    default: 0
  }
}, {
  timestamps: true,
  toJSON: jsonOptions
});

const moduleSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true
  },
  chapters: [chapterSchema]
}, {
  timestamps: true,
  toJSON: jsonOptions
});

const courseSchema = new mongoose.Schema({
  title: {
    type: String,
    required: true,
    trim: true
  },
  teacher: {
    type: String,
    required: true,
    trim: true
  },
  description: {
    type: String,
    default: '',
    trim: true
  },
  categoryId: {
    type: String,
    required: true
  },
  categoryName: {
    type: String,
    required: true
  },
  imageUrl: {
    type: String,
    default: 'https://picsum.photos/400/250'
  },
  // Cloudinary public_id (empty when the image is stored locally)
  imagePublicId: {
    type: String,
    default: ''
  },
  price: {
    type: String,
    default: 'Free'
  },
  duration: {
    type: String,
    default: 'Self paced'
  },
  modules: [moduleSchema]
}, {
  timestamps: true,
  toJSON: jsonOptions
});

module.exports = mongoose.model('Course', courseSchema);
