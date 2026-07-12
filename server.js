const express = require('express');
const cors = require('cors');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');
const cloudinary = require('cloudinary').v2;
require('dotenv').config();

// Cloudinary credentials come from the CLOUDINARY_URL env var
// (cloudinary://api_key:api_secret@cloud_name). Parsed explicitly because
// dotenv loads after the cloudinary module is required.
// When configured, PDFs/images are stored in the cloud (Vercel-friendly);
// otherwise files are saved to the local uploads/ folder.
const cloudinaryUrlMatch = String(process.env.CLOUDINARY_URL || '').match(
  /^cloudinary:\/\/([^:]+):([^@]+)@(.+)$/
);
if (cloudinaryUrlMatch) {
  cloudinary.config({
    api_key: cloudinaryUrlMatch[1],
    api_secret: cloudinaryUrlMatch[2],
    cloud_name: cloudinaryUrlMatch[3],
    secure: true,
  });
}
const isCloudinaryConfigured = () => Boolean(cloudinaryUrlMatch);

// Import Models (used only when MongoDB is connected)
const Category = require('./models/Category');
const Course = require('./models/Course');
const Note = require('./models/Note');
const Test = require('./models/Test');
const User = require('./models/User');

const app = express();
const PORT = process.env.PORT || 4000;
const UPLOAD_DIR = path.join(__dirname, 'uploads');

// MongoDB Connection (optional — falls back to JSON file database)
const mongoConnectPromise = mongoose
  .connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/learnpro_db')
  .then(() => {
    console.log('✅ MongoDB Connected Successfully!');
  })
  .catch(() => {
    console.log('ℹ️  MongoDB not available — using JSON file database (notes-db.json).');
  });

if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use('/uploads', express.static(UPLOAD_DIR));

// Wait for the MongoDB connection on early requests (max 8s). Important on
// Vercel: the filesystem there is read-only, so requests must not fall back
// to the JSON file database just because the connection is still opening.
app.use(async (_req, _res, next) => {
  if (!isMongoConnectedNow() && process.env.MONGODB_URI) {
    await Promise.race([
      mongoConnectPromise,
      new Promise((resolve) => setTimeout(resolve, 8000)),
    ]);
  }
  next();
});
function isMongoConnectedNow() {
  return mongoose.connection.readyState === 1;
}

// Files are received in memory, then sent to Cloudinary (or written to the
// local uploads/ folder when Cloudinary is not configured).
// Max upload size per file (PDFs / course images). Note: the Cloudinary free
// plan itself allows files up to ~10 MB.
const MAX_UPLOAD_MB = 50;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024 },
});

/**
 * Store an uploaded file. Returns { url, publicId }.
 * - Cloudinary configured → uploads to the cloud, url is a full https URL.
 * - Otherwise → writes to the local uploads/ folder, url is "/uploads/...".
 */
async function storeFile(file, { folder, resourceType }) {
  const safeName = `${Date.now()}-${file.originalname.replace(/\s+/g, '_')}`;

  if (isCloudinaryConfigured()) {
    const result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder,
          resource_type: resourceType,
          // raw files (PDFs) keep their extension in the public_id so the
          // delivery URL ends with .pdf
          public_id:
            resourceType === 'raw' ? safeName : safeName.replace(/\.[^.]+$/, ''),
          overwrite: false,
        },
        (error, uploaded) => (error ? reject(error) : resolve(uploaded))
      );
      stream.end(file.buffer);
    });
    return { url: result.secure_url, publicId: result.public_id };
  }

  fs.writeFileSync(path.join(UPLOAD_DIR, safeName), file.buffer);
  return { url: `/uploads/${safeName}`, publicId: '' };
}

/** Delete a stored file — from Cloudinary when publicId exists, else locally. */
function deleteStoredFile(url, publicId, resourceType) {
  if (publicId && isCloudinaryConfigured()) {
    cloudinary.uploader
      .destroy(publicId, { resource_type: resourceType || 'raw' })
      .catch(() => {});
    return;
  }
  deleteUploadedFile(url);
}

const isMongoConnected = () => mongoose.connection.readyState === 1;

// ---------------------------------------------------------------------------
// JSON file database (fallback when MongoDB is not running)
// ---------------------------------------------------------------------------
const DB_FILE = path.join(__dirname, 'notes-db.json');

function readDb() {
  if (!fs.existsSync(DB_FILE)) {
    return { categories: [], courses: [], notes: [], tests: [], users: [] };
  }
  const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf-8'));
  return {
    categories: parsed.categories || [],
    courses: parsed.courses || [],
    notes: parsed.notes || [],
    tests: parsed.tests || [],
    users: parsed.users || [],
  };
}

function writeDb(data) {
  fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

function createId(prefix) {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
}

function findCourse(db, courseId) {
  return db.courses.find((course) => course.id === String(courseId));
}

function deleteUploadedFile(fileUrl) {
  if (!fileUrl || !fileUrl.startsWith('/uploads/')) return;
  const filePath = path.join(UPLOAD_DIR, decodeURIComponent(fileUrl.replace('/uploads/', '')));
  fs.unlink(filePath, () => {});
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  try {
    const [salt, hash] = String(stored).split(':');
    const candidate = crypto.scryptSync(String(password), salt, 64).toString('hex');
    return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(candidate, 'hex'));
  } catch {
    return false;
  }
}

const ADMIN_EMAIL = 'admin@gmail.com';
const ADMIN_PASSWORD = '123456';

// ---------------------------------------------------------------------------
// Health check — open http://localhost:4000 in a browser to verify the server
// ---------------------------------------------------------------------------
app.get('/', async (_req, res) => {
  let counts = { categories: 0, courses: 0, notes: 0, tests: 0, users: 0 };
  if (isMongoConnected()) {
    counts = {
      categories: await Category.countDocuments(),
      courses: await Course.countDocuments(),
      notes: await Note.countDocuments(),
      tests: await Test.countDocuments(),
      users: await User.countDocuments(),
    };
  } else {
    const db = readDb();
    counts = {
      categories: db.categories.length,
      courses: db.courses.length,
      notes: db.notes.length,
      tests: db.tests.length,
      users: db.users.length,
    };
  }
  res.json({
    status: 'ok',
    app: 'LearnPro Backend',
    database: isMongoConnected() ? 'MongoDB' : 'JSON file (notes-db.json)',
    fileStorage: isCloudinaryConfigured() ? 'Cloudinary (cloud)' : 'Local uploads folder',
    counts,
  });
});

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------
app.post('/auth/signup', async (req, res) => {
  try {
    const { name, email, password } = req.body || {};
    if (!name || !email || !password) {
      return res.status(400).json({ message: 'Name, email and password are required' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' });
    }
    const normalizedEmail = String(email).trim().toLowerCase();
    if (normalizedEmail === ADMIN_EMAIL) {
      return res.status(409).json({ message: 'This email is reserved' });
    }

    if (isMongoConnected()) {
      const existing = await User.findOne({ email: normalizedEmail });
      if (existing) {
        return res.status(409).json({ message: 'An account with this email already exists' });
      }
      const user = new User({
        name: String(name).trim(),
        email: normalizedEmail,
        passwordHash: hashPassword(password),
      });
      await user.save();
      return res.status(201).json({ user: user.toJSON(), isAdmin: false });
    }

    const db = readDb();
    if (db.users.find((u) => u.email === normalizedEmail)) {
      return res.status(409).json({ message: 'An account with this email already exists' });
    }
    const user = {
      id: createId('user'),
      name: String(name).trim(),
      email: normalizedEmail,
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
    };
    db.users.push(user);
    writeDb(db);
    const { passwordHash, ...publicUser } = user;
    return res.status(201).json({ user: publicUser, isAdmin: false });
  } catch (error) {
    console.error('Error in signup:', error);
    return res.status(500).json({ message: 'Signup failed' });
  }
});

app.post('/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body || {};
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const normalizedPassword = String(password || '');

    if (normalizedEmail === ADMIN_EMAIL && normalizedPassword === ADMIN_PASSWORD) {
      return res.json({
        user: { id: 'admin', name: 'Admin', email: ADMIN_EMAIL },
        isAdmin: true,
      });
    }

    if (!normalizedEmail || !normalizedPassword) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    if (isMongoConnected()) {
      const user = await User.findOne({ email: normalizedEmail });
      if (!user || !verifyPassword(normalizedPassword, user.passwordHash)) {
        return res.status(401).json({ message: 'Invalid email or password' });
      }
      return res.json({ user: user.toJSON(), isAdmin: false });
    }

    const db = readDb();
    const user = db.users.find((u) => u.email === normalizedEmail);
    if (!user || !verifyPassword(normalizedPassword, user.passwordHash)) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }
    const { passwordHash, ...publicUser } = user;
    return res.json({ user: publicUser, isAdmin: false });
  } catch (error) {
    console.error('Error in login:', error);
    return res.status(500).json({ message: 'Login failed' });
  }
});

// Kept for backwards compatibility with older app builds
app.post('/admin/login', (req, res) => {
  const { email, password } = req.body || {};
  if (
    String(email || '').toLowerCase() === ADMIN_EMAIL &&
    String(password || '') === ADMIN_PASSWORD
  ) {
    return res.json({ success: true });
  }
  return res.status(401).json({ success: false, message: 'Invalid admin credentials' });
});

// ---------------------------------------------------------------------------
// Categories — shown as filter chips on the Home screen
// ---------------------------------------------------------------------------
app.get('/categories', async (_req, res) => {
  try {
    if (isMongoConnected()) {
      const categories = await Category.find().sort({ createdAt: 1 });
      return res.json(categories);
    }
    const db = readDb();
    return res.json(db.categories);
  } catch (error) {
    console.error('Error fetching categories:', error);
    return res.status(500).json({ message: 'Failed to fetch categories' });
  }
});

app.post('/admin/categories', upload.none(), async (req, res) => {
  try {
    const { name } = req.body || {};
    if (!name || !String(name).trim()) {
      return res.status(400).json({ message: 'Category name is required' });
    }
    const normalized = String(name).trim();

    if (isMongoConnected()) {
      const existing = await Category.findOne({
        name: { $regex: new RegExp(`^${normalized.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
      });
      if (existing) {
        return res.status(409).json({ message: 'Category already exists' });
      }
      const category = new Category({ name: normalized });
      await category.save();
      return res.status(201).json(category);
    }

    const db = readDb();
    const exists = db.categories.find(
      (category) => category.name.toLowerCase() === normalized.toLowerCase()
    );
    if (exists) {
      return res.status(409).json({ message: 'Category already exists' });
    }
    const category = {
      id: createId('cat'),
      name: normalized,
      createdAt: new Date().toISOString(),
    };
    db.categories.push(category);
    writeDb(db);
    return res.status(201).json(category);
  } catch (error) {
    console.error('Error creating category:', error);
    return res.status(500).json({ message: 'Failed to create category' });
  }
});

app.delete('/admin/categories/:categoryId', async (req, res) => {
  try {
    const { categoryId } = req.params;
    if (isMongoConnected()) {
      const inUse = await Course.countDocuments({ categoryId: String(categoryId) });
      if (inUse > 0) {
        return res.status(409).json({ message: `Cannot delete: ${inUse} course(s) use this category` });
      }
      const deleted = await Category.findByIdAndDelete(categoryId);
      if (!deleted) {
        return res.status(404).json({ message: 'Category not found' });
      }
      return res.json({ success: true });
    }

    const db = readDb();
    const inUse = db.courses.filter((c) => c.categoryId === String(categoryId)).length;
    if (inUse > 0) {
      return res.status(409).json({ message: `Cannot delete: ${inUse} course(s) use this category` });
    }
    const before = db.categories.length;
    db.categories = db.categories.filter((c) => c.id !== String(categoryId));
    if (db.categories.length === before) {
      return res.status(404).json({ message: 'Category not found' });
    }
    writeDb(db);
    return res.json({ success: true });
  } catch (error) {
    console.error('Error deleting category:', error);
    return res.status(500).json({ message: 'Failed to delete category' });
  }
});

// ---------------------------------------------------------------------------
// Courses — shown as cards on the Home screen and in My Courses
// ---------------------------------------------------------------------------
app.get('/courses', async (req, res) => {
  try {
    const { categoryId } = req.query;
    if (isMongoConnected()) {
      const query = categoryId ? { categoryId: String(categoryId) } : {};
      const courses = await Course.find(query).sort({ createdAt: -1 });
      return res.json(courses);
    }
    const db = readDb();
    let courses = db.courses;
    if (categoryId) {
      courses = courses.filter((course) => course.categoryId === String(categoryId));
    }
    return res.json(courses);
  } catch (error) {
    console.error('Error fetching courses:', error);
    return res.status(500).json({ message: 'Failed to fetch courses' });
  }
});

app.get('/courses/:courseId', async (req, res) => {
  try {
    const { courseId } = req.params;
    if (isMongoConnected()) {
      const course = await Course.findById(courseId);
      if (!course) {
        return res.status(404).json({ message: 'Course not found' });
      }
      return res.json(course);
    }
    const db = readDb();
    const course = findCourse(db, courseId);
    if (!course) {
      return res.status(404).json({ message: 'Course not found' });
    }
    return res.json(course);
  } catch (error) {
    console.error('Error fetching course:', error);
    return res.status(500).json({ message: 'Failed to fetch course' });
  }
});

app.post('/admin/courses', upload.single('image'), async (req, res) => {
  try {
    const { title, teacher, categoryId, imageUrl, price, duration, description } = req.body || {};
    if (!title || !teacher || !categoryId) {
      return res.status(400).json({ message: 'title, teacher and categoryId are required' });
    }
    if (req.file && !String(req.file.mimetype || '').startsWith('image/')) {
      return res.status(400).json({ message: 'Only image files are allowed for course image' });
    }
    let storedImage = null;
    if (req.file) {
      storedImage = await storeFile(req.file, {
        folder: 'learnpro/courses',
        resourceType: 'image',
      });
    }
    const finalImage =
      storedImage?.url || String(imageUrl || '').trim() || 'https://picsum.photos/400/250';
    const imagePublicId = storedImage?.publicId || '';

    if (isMongoConnected()) {
      const category = await Category.findById(categoryId);
      if (!category) {
        return res.status(404).json({ message: 'Category not found' });
      }
      const course = new Course({
        title: String(title).trim(),
        teacher: String(teacher).trim(),
        description: String(description || '').trim(),
        categoryId: String(categoryId),
        categoryName: category.name,
        imageUrl: finalImage,
        imagePublicId,
        price: String(price || 'Free'),
        duration: String(duration || 'Self paced'),
        modules: [],
      });
      await course.save();
      return res.status(201).json(course);
    }

    const db = readDb();
    const category = db.categories.find((item) => item.id === String(categoryId));
    if (!category) {
      return res.status(404).json({ message: 'Category not found' });
    }
    const course = {
      id: createId('course'),
      title: String(title).trim(),
      teacher: String(teacher).trim(),
      description: String(description || '').trim(),
      categoryId: String(categoryId),
      categoryName: category.name,
      imageUrl: finalImage,
      imagePublicId,
      price: String(price || 'Free'),
      duration: String(duration || 'Self paced'),
      modules: [],
      createdAt: new Date().toISOString(),
    };
    db.courses.push(course);
    writeDb(db);
    return res.status(201).json(course);
  } catch (error) {
    console.error('Error creating course:', error);
    return res.status(500).json({ message: 'Failed to create course' });
  }
});

app.delete('/admin/courses/:courseId', async (req, res) => {
  try {
    const { courseId } = req.params;
    if (isMongoConnected()) {
      const course = await Course.findByIdAndDelete(courseId);
      if (!course) {
        return res.status(404).json({ message: 'Course not found' });
      }
      deleteStoredFile(course.imageUrl, course.imagePublicId, 'image');
      const notes = await Note.find({ courseId: String(courseId) });
      notes.forEach((note) => deleteStoredFile(note.pdfUrl, note.pdfPublicId, 'raw'));
      await Note.deleteMany({ courseId: String(courseId) });
      return res.json({ success: true });
    }

    const db = readDb();
    const course = findCourse(db, courseId);
    if (!course) {
      return res.status(404).json({ message: 'Course not found' });
    }
    deleteStoredFile(course.imageUrl, course.imagePublicId, 'image');
    db.notes
      .filter((note) => note.courseId === String(courseId))
      .forEach((note) => deleteStoredFile(note.pdfUrl, note.pdfPublicId, 'raw'));
    db.notes = db.notes.filter((note) => note.courseId !== String(courseId));
    db.courses = db.courses.filter((item) => item.id !== String(courseId));
    writeDb(db);
    return res.json({ success: true });
  } catch (error) {
    console.error('Error deleting course:', error);
    return res.status(500).json({ message: 'Failed to delete course' });
  }
});

// ---------------------------------------------------------------------------
// Modules — sections inside a course (Course Learning screen)
// ---------------------------------------------------------------------------
app.post('/admin/courses/:courseId/modules', async (req, res) => {
  try {
    const { name } = req.body || {};
    const { courseId } = req.params;
    if (!name || !String(name).trim()) {
      return res.status(400).json({ message: 'Module name is required' });
    }

    if (isMongoConnected()) {
      const course = await Course.findById(courseId);
      if (!course) {
        return res.status(404).json({ message: 'Course not found' });
      }
      course.modules.push({ name: String(name).trim(), chapters: [] });
      await course.save();
      return res.status(201).json(course.modules[course.modules.length - 1]);
    }

    const db = readDb();
    const course = findCourse(db, courseId);
    if (!course) {
      return res.status(404).json({ message: 'Course not found' });
    }
    const newModule = {
      id: createId('module'),
      name: String(name).trim(),
      chapters: [],
      createdAt: new Date().toISOString(),
    };
    course.modules.push(newModule);
    writeDb(db);
    return res.status(201).json(newModule);
  } catch (error) {
    console.error('Error creating module:', error);
    return res.status(500).json({ message: 'Failed to create module' });
  }
});

app.delete('/admin/courses/:courseId/modules/:moduleId', async (req, res) => {
  try {
    const { courseId, moduleId } = req.params;
    if (isMongoConnected()) {
      const course = await Course.findById(courseId);
      if (!course) {
        return res.status(404).json({ message: 'Course not found' });
      }
      const module = course.modules.id(moduleId);
      if (!module) {
        return res.status(404).json({ message: 'Module not found' });
      }
      module.deleteOne();
      await course.save();
      const notes = await Note.find({ moduleId: String(moduleId) });
      notes.forEach((note) => deleteStoredFile(note.pdfUrl, note.pdfPublicId, 'raw'));
      await Note.deleteMany({ moduleId: String(moduleId) });
      return res.json({ success: true });
    }

    const db = readDb();
    const course = findCourse(db, courseId);
    if (!course) {
      return res.status(404).json({ message: 'Course not found' });
    }
    const before = (course.modules || []).length;
    course.modules = (course.modules || []).filter((m) => m.id !== String(moduleId));
    if (course.modules.length === before) {
      return res.status(404).json({ message: 'Module not found' });
    }
    db.notes
      .filter((note) => note.moduleId === String(moduleId))
      .forEach((note) => deleteStoredFile(note.pdfUrl, note.pdfPublicId, 'raw'));
    db.notes = db.notes.filter((note) => note.moduleId !== String(moduleId));
    writeDb(db);
    return res.json({ success: true });
  } catch (error) {
    console.error('Error deleting module:', error);
    return res.status(500).json({ message: 'Failed to delete module' });
  }
});

// ---------------------------------------------------------------------------
// Chapters — list items inside a module; each chapter holds PDF notes
// ---------------------------------------------------------------------------
app.post('/admin/courses/:courseId/modules/:moduleId/chapters', async (req, res) => {
  try {
    const { title, pages } = req.body || {};
    const { courseId, moduleId } = req.params;
    if (!title || !String(title).trim()) {
      return res.status(400).json({ message: 'Chapter title is required' });
    }

    if (isMongoConnected()) {
      const course = await Course.findById(courseId);
      if (!course) {
        return res.status(404).json({ message: 'Course not found' });
      }
      const module = course.modules.id(moduleId);
      if (!module) {
        return res.status(404).json({ message: 'Module not found' });
      }
      module.chapters.push({
        title: String(title).trim(),
        pages: Number.isFinite(Number(pages)) ? Number(pages) : 0,
      });
      await course.save();
      return res.status(201).json(module.chapters[module.chapters.length - 1]);
    }

    const db = readDb();
    const course = findCourse(db, courseId);
    if (!course) {
      return res.status(404).json({ message: 'Course not found' });
    }
    const module = (course.modules || []).find((item) => item.id === String(moduleId));
    if (!module) {
      return res.status(404).json({ message: 'Module not found' });
    }
    const newChapter = {
      id: createId('chapter'),
      title: String(title).trim(),
      pages: Number.isFinite(Number(pages)) ? Number(pages) : 0,
      createdAt: new Date().toISOString(),
    };
    module.chapters.push(newChapter);
    writeDb(db);
    return res.status(201).json(newChapter);
  } catch (error) {
    console.error('Error creating chapter:', error);
    return res.status(500).json({ message: 'Failed to create chapter' });
  }
});

app.delete('/admin/courses/:courseId/modules/:moduleId/chapters/:chapterId', async (req, res) => {
  try {
    const { courseId, moduleId, chapterId } = req.params;
    if (isMongoConnected()) {
      const course = await Course.findById(courseId);
      if (!course) {
        return res.status(404).json({ message: 'Course not found' });
      }
      const module = course.modules.id(moduleId);
      if (!module) {
        return res.status(404).json({ message: 'Module not found' });
      }
      const chapter = module.chapters.id(chapterId);
      if (!chapter) {
        return res.status(404).json({ message: 'Chapter not found' });
      }
      chapter.deleteOne();
      await course.save();
      const notes = await Note.find({ chapterId: String(chapterId) });
      notes.forEach((note) => deleteStoredFile(note.pdfUrl, note.pdfPublicId, 'raw'));
      await Note.deleteMany({ chapterId: String(chapterId) });
      return res.json({ success: true });
    }

    const db = readDb();
    const course = findCourse(db, courseId);
    if (!course) {
      return res.status(404).json({ message: 'Course not found' });
    }
    const module = (course.modules || []).find((item) => item.id === String(moduleId));
    if (!module) {
      return res.status(404).json({ message: 'Module not found' });
    }
    const before = (module.chapters || []).length;
    module.chapters = (module.chapters || []).filter((c) => c.id !== String(chapterId));
    if (module.chapters.length === before) {
      return res.status(404).json({ message: 'Chapter not found' });
    }
    db.notes
      .filter((note) => note.chapterId === String(chapterId))
      .forEach((note) => deleteStoredFile(note.pdfUrl, note.pdfPublicId, 'raw'));
    db.notes = db.notes.filter((note) => note.chapterId !== String(chapterId));
    writeDb(db);
    return res.json({ success: true });
  } catch (error) {
    console.error('Error deleting chapter:', error);
    return res.status(500).json({ message: 'Failed to delete chapter' });
  }
});

// ---------------------------------------------------------------------------
// Notes (PDF uploads) — shown on Notes screen and Downloads/Study Material
// ---------------------------------------------------------------------------
app.get('/notes', async (req, res) => {
  try {
    const { courseId, chapter } = req.query;
    if (isMongoConnected()) {
      const query = {};
      if (courseId) query.courseId = String(courseId);
      if (chapter) query.chapter = { $regex: new RegExp(String(chapter).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') };
      const notes = await Note.find(query).sort({ createdAt: -1 });
      return res.json(notes);
    }
    const db = readDb();
    let notes = db.notes || [];
    if (courseId) {
      notes = notes.filter((note) => note.courseId === String(courseId));
    }
    if (chapter) {
      notes = notes.filter(
        (note) => note.chapter.toLowerCase() === String(chapter).toLowerCase()
      );
    }
    return res.json(notes);
  } catch (error) {
    console.error('Error fetching notes:', error);
    return res.status(500).json({ message: 'Failed to fetch notes' });
  }
});

app.post('/notes/upload', upload.single('pdf'), async (req, res) => {
  try {
    const { courseId, moduleId, chapterTitle, title, pages } = req.body || {};
    if (!req.file) {
      return res.status(400).json({ message: 'PDF file is required' });
    }
    if (!courseId || !moduleId || !chapterTitle) {
      return res.status(400).json({ message: 'courseId, moduleId and chapterTitle are required' });
    }

    const noteTitle = String(title || req.file.originalname.replace(/\.pdf$/i, ''));
    const notePages = Number.isFinite(Number(pages)) ? Number(pages) : 0;

    // Upload the PDF to Cloudinary (or the local uploads/ folder as fallback)
    const storedPdf = await storeFile(req.file, {
      folder: 'learnpro/notes',
      resourceType: 'raw',
    });

    if (isMongoConnected()) {
      const course = await Course.findById(courseId);
      if (!course) {
        return res.status(404).json({ message: 'Course not found' });
      }
      const module = course.modules.id(moduleId);
      if (!module) {
        return res.status(404).json({ message: 'Module not found' });
      }
      const chapter = module.chapters.find(
        (ch) => ch.title.toLowerCase() === String(chapterTitle).toLowerCase()
      );
      if (!chapter) {
        return res.status(404).json({ message: 'Chapter not found' });
      }
      const note = new Note({
        courseId: String(courseId),
        courseTitle: course.title,
        moduleId: String(moduleId),
        chapterId: String(chapter._id),
        chapter: String(chapterTitle),
        title: noteTitle,
        pages: notePages,
        fileSize: req.file.size || 0,
        pdfUrl: storedPdf.url,
        pdfPublicId: storedPdf.publicId,
      });
      await note.save();
      return res.status(201).json(note);
    }

    const db = readDb();
    const course = findCourse(db, courseId);
    if (!course) {
      return res.status(404).json({ message: 'Course not found' });
    }
    const module = (course.modules || []).find((item) => item.id === String(moduleId));
    if (!module) {
      return res.status(404).json({ message: 'Module not found' });
    }
    const chapter = (module.chapters || []).find(
      (item) => item.title.toLowerCase() === String(chapterTitle).toLowerCase()
    );
    if (!chapter) {
      return res.status(404).json({ message: 'Chapter not found' });
    }
    const note = {
      id: createId('note'),
      courseId: String(courseId),
      courseTitle: course.title,
      moduleId: String(moduleId),
      chapterId: chapter.id,
      chapter: String(chapterTitle),
      title: noteTitle,
      pages: notePages,
      fileSize: req.file.size || 0,
      pdfUrl: storedPdf.url,
      pdfPublicId: storedPdf.publicId,
      uploadedAt: new Date().toISOString(),
    };
    db.notes = db.notes || [];
    db.notes.push(note);
    writeDb(db);
    return res.status(201).json(note);
  } catch (error) {
    console.error('Error uploading note:', error);
    return res.status(500).json({ message: 'Upload failed', error: error.message });
  }
});

app.delete('/admin/notes/:noteId', async (req, res) => {
  try {
    const { noteId } = req.params;
    if (isMongoConnected()) {
      const note = await Note.findByIdAndDelete(noteId);
      if (!note) {
        return res.status(404).json({ message: 'Note not found' });
      }
      deleteStoredFile(note.pdfUrl, note.pdfPublicId, 'raw');
      return res.json({ success: true });
    }

    const db = readDb();
    const note = (db.notes || []).find((n) => n.id === String(noteId));
    if (!note) {
      return res.status(404).json({ message: 'Note not found' });
    }
    deleteStoredFile(note.pdfUrl, note.pdfPublicId, 'raw');
    db.notes = db.notes.filter((n) => n.id !== String(noteId));
    writeDb(db);
    return res.json({ success: true });
  } catch (error) {
    console.error('Error deleting note:', error);
    return res.status(500).json({ message: 'Failed to delete note' });
  }
});

// ---------------------------------------------------------------------------
// Tests — 'free' type shows on Free Tests screen, 'weekly' on Weekly Tests
// ---------------------------------------------------------------------------
function toTestSummary(test) {
  const plain = typeof test.toJSON === 'function' ? test.toJSON() : test;
  const { questions, ...rest } = plain;
  return { ...rest, questionCount: (questions || []).length };
}

app.get('/tests', async (req, res) => {
  try {
    const { type, courseId } = req.query;
    if (isMongoConnected()) {
      const query = {};
      if (type) query.type = String(type);
      if (courseId) query.courseId = String(courseId);
      const tests = await Test.find(query).sort({ createdAt: -1 });
      return res.json(tests.map(toTestSummary));
    }
    const db = readDb();
    let tests = db.tests || [];
    if (type) {
      tests = tests.filter((t) => t.type === String(type));
    }
    if (courseId) {
      tests = tests.filter((t) => t.courseId === String(courseId));
    }
    return res.json(tests.map(toTestSummary));
  } catch (error) {
    console.error('Error fetching tests:', error);
    return res.status(500).json({ message: 'Failed to fetch tests' });
  }
});

app.get('/tests/:testId', async (req, res) => {
  try {
    const { testId } = req.params;
    if (isMongoConnected()) {
      const test = await Test.findById(testId);
      if (!test) {
        return res.status(404).json({ message: 'Test not found' });
      }
      return res.json(test);
    }
    const db = readDb();
    const test = (db.tests || []).find((t) => t.id === String(testId));
    if (!test) {
      return res.status(404).json({ message: 'Test not found' });
    }
    return res.json(test);
  } catch (error) {
    console.error('Error fetching test:', error);
    return res.status(500).json({ message: 'Failed to fetch test' });
  }
});

app.post('/admin/tests', async (req, res) => {
  try {
    const { title, type, category, icon, courseId, durationMinutes, difficulty, questions } = req.body || {};
    if (!title || !String(title).trim()) {
      return res.status(400).json({ message: 'Test title is required' });
    }
    const testType = type === 'weekly' ? 'weekly' : 'free';
    const cleanQuestions = Array.isArray(questions)
      ? questions
          .filter((q) => q && q.question && Array.isArray(q.options) && q.options.length >= 2)
          .map((q) => ({
            question: String(q.question).trim(),
            options: q.options.map((o) => String(o)),
            correct: Number(q.correct) || 0,
          }))
      : [];

    if (isMongoConnected()) {
      const test = new Test({
        title: String(title).trim(),
        type: testType,
        category: String(category || 'General'),
        icon: String(icon || '📝'),
        courseId: String(courseId || ''),
        durationMinutes: Number(durationMinutes) || 30,
        difficulty: String(difficulty || 'Medium'),
        questions: cleanQuestions,
      });
      await test.save();
      return res.status(201).json(test);
    }

    const db = readDb();
    const test = {
      id: createId('test'),
      title: String(title).trim(),
      type: testType,
      category: String(category || 'General'),
      icon: String(icon || '📝'),
      courseId: String(courseId || ''),
      durationMinutes: Number(durationMinutes) || 30,
      difficulty: String(difficulty || 'Medium'),
      questions: cleanQuestions.map((q) => ({ id: createId('q'), ...q })),
      createdAt: new Date().toISOString(),
    };
    db.tests = db.tests || [];
    db.tests.push(test);
    writeDb(db);
    return res.status(201).json(test);
  } catch (error) {
    console.error('Error creating test:', error);
    return res.status(500).json({ message: 'Failed to create test' });
  }
});

app.post('/admin/tests/:testId/questions', async (req, res) => {
  try {
    const { testId } = req.params;
    const { question, options, correct } = req.body || {};
    if (!question || !Array.isArray(options) || options.length < 2) {
      return res.status(400).json({ message: 'Question text and at least 2 options are required' });
    }
    const correctIndex = Number(correct) || 0;
    if (correctIndex < 0 || correctIndex >= options.length) {
      return res.status(400).json({ message: 'Correct answer index is out of range' });
    }

    if (isMongoConnected()) {
      const test = await Test.findById(testId);
      if (!test) {
        return res.status(404).json({ message: 'Test not found' });
      }
      test.questions.push({
        question: String(question).trim(),
        options: options.map((o) => String(o)),
        correct: correctIndex,
      });
      await test.save();
      return res.status(201).json(test.questions[test.questions.length - 1]);
    }

    const db = readDb();
    const test = (db.tests || []).find((t) => t.id === String(testId));
    if (!test) {
      return res.status(404).json({ message: 'Test not found' });
    }
    const newQuestion = {
      id: createId('q'),
      question: String(question).trim(),
      options: options.map((o) => String(o)),
      correct: correctIndex,
    };
    test.questions = test.questions || [];
    test.questions.push(newQuestion);
    writeDb(db);
    return res.status(201).json(newQuestion);
  } catch (error) {
    console.error('Error adding question:', error);
    return res.status(500).json({ message: 'Failed to add question' });
  }
});

app.delete('/admin/tests/:testId', async (req, res) => {
  try {
    const { testId } = req.params;
    if (isMongoConnected()) {
      const deleted = await Test.findByIdAndDelete(testId);
      if (!deleted) {
        return res.status(404).json({ message: 'Test not found' });
      }
      return res.json({ success: true });
    }
    const db = readDb();
    const before = (db.tests || []).length;
    db.tests = (db.tests || []).filter((t) => t.id !== String(testId));
    if (db.tests.length === before) {
      return res.status(404).json({ message: 'Test not found' });
    }
    writeDb(db);
    return res.json({ success: true });
  } catch (error) {
    console.error('Error deleting test:', error);
    return res.status(500).json({ message: 'Failed to delete test' });
  }
});

// ---------------------------------------------------------------------------
// Notifications — auto-generated from real activity (new courses, PDFs,
// tests). Shown in the app's bell icon panel.
// ---------------------------------------------------------------------------
app.get('/notifications', async (_req, res) => {
  try {
    let courses = [];
    let notes = [];
    let tests = [];

    if (isMongoConnected()) {
      [courses, notes, tests] = await Promise.all([
        Course.find().sort({ createdAt: -1 }).limit(10),
        Note.find().sort({ createdAt: -1 }).limit(10),
        Test.find().sort({ createdAt: -1 }).limit(10),
      ]);
      courses = courses.map((c) => c.toJSON());
      notes = notes.map((n) => n.toJSON());
      tests = tests.map((t) => t.toJSON());
    } else {
      const db = readDb();
      courses = db.courses;
      notes = db.notes || [];
      tests = db.tests || [];
    }

    const items = [
      ...courses.map((course) => ({
        id: `course-${course.id}`,
        icon: '📚',
        title: 'New Course Available',
        message: `"${course.title}" by ${course.teacher} is now available in ${course.categoryName}.`,
        createdAt: course.createdAt,
      })),
      ...notes.map((note) => ({
        id: `note-${note.id}`,
        icon: '📝',
        title: 'New Study Material',
        message: `PDF "${note.title}" was added${note.courseTitle ? ` to ${note.courseTitle}` : ''} (chapter: ${note.chapter}).`,
        createdAt: note.createdAt || note.uploadedAt,
      })),
      ...tests.map((test) => ({
        id: `test-${test.id}`,
        icon: '🧪',
        title: test.type === 'weekly' ? 'New Weekly Test' : 'New Free Test',
        message: `"${test.title}" (${(test.questions || []).length} questions, ${test.durationMinutes} min) is live.`,
        createdAt: test.createdAt,
      })),
    ]
      .filter((item) => item.createdAt)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 20);

    return res.json(items);
  } catch (error) {
    console.error('Error fetching notifications:', error);
    return res.status(500).json({ message: 'Failed to fetch notifications' });
  }
});

// ---------------------------------------------------------------------------
// Admin stats — shown on the Admin Panel dashboard
// ---------------------------------------------------------------------------
app.get('/admin/stats', async (_req, res) => {
  try {
    if (isMongoConnected()) {
      const [categories, courses, notes, tests, users] = await Promise.all([
        Category.countDocuments(),
        Course.countDocuments(),
        Note.countDocuments(),
        Test.countDocuments(),
        User.countDocuments(),
      ]);
      const allCourses = await Course.find();
      const modules = allCourses.reduce((sum, c) => sum + c.modules.length, 0);
      const chapters = allCourses.reduce(
        (sum, c) => sum + c.modules.reduce((s, m) => s + m.chapters.length, 0),
        0
      );
      return res.json({ categories, courses, modules, chapters, notes, tests, users });
    }

    const db = readDb();
    const modules = db.courses.reduce((sum, c) => sum + (c.modules || []).length, 0);
    const chapters = db.courses.reduce(
      (sum, c) => sum + (c.modules || []).reduce((s, m) => s + (m.chapters || []).length, 0),
      0
    );
    return res.json({
      categories: db.categories.length,
      courses: db.courses.length,
      modules,
      chapters,
      notes: (db.notes || []).length,
      tests: (db.tests || []).length,
      users: (db.users || []).length,
    });
  } catch (error) {
    console.error('Error fetching stats:', error);
    return res.status(500).json({ message: 'Failed to fetch stats' });
  }
});

// Friendly error for oversized uploads (and other multer errors)
app.use((err, _req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res
        .status(413)
        .json({ message: `File is too large. Maximum allowed size is ${MAX_UPLOAD_MB} MB.` });
    }
    return res.status(400).json({ message: `Upload error: ${err.message}` });
  }
  return next(err);
});

app.listen(PORT, () => {
  console.log('');
  console.log('==============================================');
  console.log(`🚀 LearnPro Backend running on http://localhost:${PORT}`);
  console.log(`📊 Database: ${isMongoConnected() ? 'MongoDB' : 'JSON file (notes-db.json)'}`);
  console.log(`☁️  File storage: ${isCloudinaryConfigured() ? 'Cloudinary (cloud)' : 'Local uploads folder'}`);
  console.log(`🔑 Admin login: ${ADMIN_EMAIL} / ${ADMIN_PASSWORD}`);
  console.log('==============================================');
});
