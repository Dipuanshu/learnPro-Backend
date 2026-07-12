/**
 * Seed script — fills the database with sample data so the app looks complete
 * on first run. Safe to run multiple times: it only adds items that don't
 * already exist (matched by name/title) and never deletes anything.
 *
 * Run with:  npm run seed
 */
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config();

const Category = require('./models/Category');
const Course = require('./models/Course');
const Test = require('./models/Test');

const DB_FILE = path.join(__dirname, 'notes-db.json');

function createId(prefix) {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
}

const SAMPLE_CATEGORIES = ['SSC', 'Banking', 'Railway', 'UPSC', 'State Exams'];

const SAMPLE_COURSES = [
  {
    title: 'SSC CGL Complete Batch',
    teacher: 'Ravi Sir',
    category: 'SSC',
    description: 'Complete preparation for SSC CGL — Maths, English, Reasoning and GK with chapter-wise PDF notes.',
    imageUrl: 'https://picsum.photos/seed/ssc/400/250',
    price: 'Free',
    duration: '6 months',
    modules: [
      {
        name: 'Quantitative Aptitude',
        chapters: [
          { title: 'Number System Basics', pages: 20 },
          { title: 'LCM and HCF', pages: 18 },
          { title: 'Percentages & Profit-Loss', pages: 15 },
        ],
      },
      {
        name: 'English Language',
        chapters: [
          { title: 'Grammar Fundamentals', pages: 24 },
          { title: 'Vocabulary Building', pages: 15 },
        ],
      },
    ],
  },
  {
    title: 'Banking Foundation Course',
    teacher: 'Priya Ma\'am',
    category: 'Banking',
    description: 'IBPS / SBI PO and Clerk foundation — quantitative aptitude, reasoning and banking awareness.',
    imageUrl: 'https://picsum.photos/seed/banking/400/250',
    price: '₹499',
    duration: '4 months',
    modules: [
      {
        name: 'Banking Awareness',
        chapters: [
          { title: 'RBI and Monetary Policy', pages: 12 },
          { title: 'Types of Bank Accounts', pages: 10 },
        ],
      },
      {
        name: 'Reasoning Ability',
        chapters: [
          { title: 'Seating Arrangement', pages: 16 },
          { title: 'Syllogisms', pages: 14 },
        ],
      },
    ],
  },
  {
    title: 'Railway NTPC Crash Course',
    teacher: 'Amit Sir',
    category: 'Railway',
    description: 'Fast-track RRB NTPC preparation with general science, maths and current affairs notes.',
    imageUrl: 'https://picsum.photos/seed/railway/400/250',
    price: '₹299',
    duration: '2 months',
    modules: [
      {
        name: 'General Science',
        chapters: [
          { title: 'Physics Quick Notes', pages: 22 },
          { title: 'Chemistry Quick Notes', pages: 19 },
        ],
      },
    ],
  },
  {
    title: 'UKSSSC Patwari Batch',
    teacher: 'Deepak Sir',
    category: 'State Exams',
    description: 'Uttarakhand Patwari / Lekhpal exam preparation with state GK and hill-area special notes.',
    imageUrl: 'https://picsum.photos/seed/uk/400/250',
    price: 'Free',
    duration: '3 months',
    modules: [
      {
        name: 'Uttarakhand GK',
        chapters: [
          { title: 'History of Uttarakhand', pages: 18 },
          { title: 'Geography & Rivers', pages: 16 },
        ],
      },
    ],
  },
];

const SAMPLE_TESTS = [
  {
    title: 'SSC CGL — General Knowledge',
    type: 'free',
    category: 'SSC',
    icon: '📚',
    durationMinutes: 15,
    difficulty: 'Easy',
    questions: [
      { question: 'What is the capital of India?', options: ['Delhi', 'Mumbai', 'Bangalore', 'Chennai'], correct: 0 },
      { question: 'Which is the largest planet in our solar system?', options: ['Earth', 'Mars', 'Jupiter', 'Saturn'], correct: 2 },
      { question: 'Who was the first President of India?', options: ['Jawaharlal Nehru', 'Rajendra Prasad', 'Lal Bahadur Shastri', 'Indira Gandhi'], correct: 1 },
      { question: 'What is the chemical symbol for Gold?', options: ['Go', 'Gd', 'Au', 'Ag'], correct: 2 },
      { question: 'Which country is known as the Land of the Rising Sun?', options: ['China', 'Japan', 'Thailand', 'South Korea'], correct: 1 },
    ],
  },
  {
    title: 'Banking Aptitude Test',
    type: 'free',
    category: 'Banking',
    icon: '🏦',
    durationMinutes: 20,
    difficulty: 'Medium',
    questions: [
      { question: 'What does RBI stand for?', options: ['Reserve Bank of India', 'Royal Bank of India', 'Regional Bank of India', 'Rural Bank of India'], correct: 0 },
      { question: 'Simple interest on ₹1000 at 10% per year for 2 years is:', options: ['₹100', '₹200', '₹210', '₹120'], correct: 1 },
      { question: 'Which of these is NOT a public sector bank?', options: ['SBI', 'PNB', 'HDFC Bank', 'Bank of Baroda'], correct: 2 },
      { question: 'ATM stands for:', options: ['Automated Teller Machine', 'Automatic Transaction Machine', 'Any Time Money', 'Auto Transfer Machine'], correct: 0 },
      { question: 'The current repo rate is decided by:', options: ['SEBI', 'RBI', 'Finance Ministry', 'NITI Aayog'], correct: 1 },
    ],
  },
  {
    title: 'Railway GK — Rapid Fire',
    type: 'free',
    category: 'Railway',
    icon: '🚂',
    durationMinutes: 10,
    difficulty: 'Easy',
    questions: [
      { question: 'The first railway line in India ran between:', options: ['Delhi–Agra', 'Mumbai–Thane', 'Kolkata–Howrah', 'Chennai–Arakkonam'], correct: 1 },
      { question: 'Indian Railways headquarters is in:', options: ['Mumbai', 'Kolkata', 'New Delhi', 'Chennai'], correct: 2 },
      { question: 'Speed of sound is fastest in:', options: ['Air', 'Water', 'Steel', 'Vacuum'], correct: 2 },
      { question: 'H2O is the chemical formula of:', options: ['Oxygen', 'Hydrogen', 'Water', 'Salt'], correct: 2 },
      { question: 'The national animal of India is:', options: ['Lion', 'Tiger', 'Elephant', 'Peacock'], correct: 1 },
    ],
  },
  {
    title: 'Weekly Test — Week 1 (Maths Basics)',
    type: 'weekly',
    category: 'SSC',
    icon: '🧮',
    durationMinutes: 30,
    difficulty: 'Medium',
    questions: [
      { question: 'LCM of 4 and 6 is:', options: ['24', '12', '6', '8'], correct: 1 },
      { question: 'HCF of 12 and 18 is:', options: ['3', '9', '6', '12'], correct: 2 },
      { question: '25% of 200 is:', options: ['25', '75', '100', '50'], correct: 3 },
      { question: 'If CP = ₹100 and SP = ₹120, profit % is:', options: ['10%', '20%', '25%', '15%'], correct: 1 },
      { question: 'The smallest prime number is:', options: ['0', '1', '2', '3'], correct: 2 },
    ],
  },
  {
    title: 'Weekly Test — Week 2 (English)',
    type: 'weekly',
    category: 'SSC',
    icon: '📖',
    durationMinutes: 30,
    difficulty: 'Medium',
    questions: [
      { question: 'Choose the correct spelling:', options: ['Recieve', 'Receive', 'Receeve', 'Riceive'], correct: 1 },
      { question: 'Synonym of "Happy" is:', options: ['Sad', 'Joyful', 'Angry', 'Tired'], correct: 1 },
      { question: 'Antonym of "Ancient" is:', options: ['Old', 'Historic', 'Modern', 'Aged'], correct: 2 },
      { question: '"She ___ to school every day." Fill in the blank:', options: ['go', 'goes', 'going', 'gone'], correct: 1 },
      { question: 'Plural of "Child" is:', options: ['Childs', 'Childes', 'Children', 'Childrens'], correct: 2 },
    ],
  },
];

async function seedMongo() {
  let added = { categories: 0, courses: 0, tests: 0 };

  const categoryIds = {};
  for (const name of SAMPLE_CATEGORIES) {
    let category = await Category.findOne({ name });
    if (!category) {
      category = await new Category({ name }).save();
      added.categories += 1;
    }
    categoryIds[name] = String(category._id);
  }

  for (const sample of SAMPLE_COURSES) {
    const exists = await Course.findOne({ title: sample.title });
    if (exists) continue;
    await new Course({
      title: sample.title,
      teacher: sample.teacher,
      description: sample.description,
      categoryId: categoryIds[sample.category],
      categoryName: sample.category,
      imageUrl: sample.imageUrl,
      price: sample.price,
      duration: sample.duration,
      modules: sample.modules,
    }).save();
    added.courses += 1;
  }

  for (const sample of SAMPLE_TESTS) {
    const exists = await Test.findOne({ title: sample.title });
    if (exists) continue;
    await new Test(sample).save();
    added.tests += 1;
  }

  return added;
}

function seedJsonFile() {
  let db = { categories: [], courses: [], notes: [], tests: [], users: [] };
  if (fs.existsSync(DB_FILE)) {
    const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf-8'));
    db = {
      categories: parsed.categories || [],
      courses: parsed.courses || [],
      notes: parsed.notes || [],
      tests: parsed.tests || [],
      users: parsed.users || [],
    };
  }

  const added = { categories: 0, courses: 0, tests: 0 };

  const categoryIds = {};
  for (const name of SAMPLE_CATEGORIES) {
    let category = db.categories.find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (!category) {
      category = { id: createId('cat'), name, createdAt: new Date().toISOString() };
      db.categories.push(category);
      added.categories += 1;
    }
    categoryIds[name] = category.id;
  }

  for (const sample of SAMPLE_COURSES) {
    if (db.courses.find((c) => c.title.toLowerCase() === sample.title.toLowerCase())) continue;
    db.courses.push({
      id: createId('course'),
      title: sample.title,
      teacher: sample.teacher,
      description: sample.description,
      categoryId: categoryIds[sample.category],
      categoryName: sample.category,
      imageUrl: sample.imageUrl,
      price: sample.price,
      duration: sample.duration,
      modules: sample.modules.map((m) => ({
        id: createId('module'),
        name: m.name,
        chapters: m.chapters.map((ch) => ({
          id: createId('chapter'),
          title: ch.title,
          pages: ch.pages,
          createdAt: new Date().toISOString(),
        })),
        createdAt: new Date().toISOString(),
      })),
      createdAt: new Date().toISOString(),
    });
    added.courses += 1;
  }

  for (const sample of SAMPLE_TESTS) {
    if (db.tests.find((t) => t.title.toLowerCase() === sample.title.toLowerCase())) continue;
    db.tests.push({
      id: createId('test'),
      ...sample,
      courseId: '',
      questions: sample.questions.map((q) => ({ id: createId('q'), ...q })),
      createdAt: new Date().toISOString(),
    });
    added.tests += 1;
  }

  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
  return added;
}

async function main() {
  let added;
  try {
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/learnpro_db', {
      serverSelectionTimeoutMS: 10000,
    });
    console.log('Seeding MongoDB...');
    added = await seedMongo();
    await mongoose.disconnect();
  } catch {
    console.log('MongoDB not available — seeding JSON file database (notes-db.json)...');
    added = seedJsonFile();
  }
  console.log(`✅ Seed complete. Added: ${added.categories} categories, ${added.courses} courses, ${added.tests} tests.`);
  console.log('   (Existing data was kept — nothing deleted.)');
  process.exit(0);
}

main();
