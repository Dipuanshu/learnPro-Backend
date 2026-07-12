# LearnPro Backend

Express + MongoDB backend for the LearnPro education app (`MyApp`).

## How to start (Terminal commands)

```bash
cd d:\RecatNative\backend
npm start
```

Server runs at **http://localhost:4000** — open it in a browser to see a
health check with live database counts.

Other commands:

| Command        | What it does                                              |
| -------------- | --------------------------------------------------------- |
| `npm start`    | Start the backend server                                   |
| `npm run dev`  | Start with auto-restart on file changes                    |
| `npm run seed` | Fill the database with sample categories/courses/tests (safe — never deletes) |

## Database

- Uses **local MongoDB** (`mongodb://localhost:27017/learnpro_db`) — set in `.env`.
- If MongoDB is not running, it automatically **falls back to `notes-db.json`**
  (a JSON file database) so the app always works.
- MongoDB Atlas is currently disabled — see the note in `.env` (the free
  cluster hit its 500-collection limit).

## Login accounts

- **Admin:** `admin@gmail.com` / `123456` → opens the Admin Panel in the app
- **Students:** sign up from the app's Sign Up screen (stored in the database)

## Content structure

```
Category (Home screen filter chips)
└── Course (Home screen grid + My Courses)
    └── Module (sections inside a course)
        └── Chapter (items inside a module)
            └── PDF Notes (uploaded from Admin Panel → Upload PDF)
Tests (type "free" → Free Tests screen, type "weekly" → Weekly Tests screen)
```

## Main API endpoints

| Method | Path | Purpose |
| ------ | ---- | ------- |
| POST | `/auth/signup`, `/auth/login` | Student signup / login (admin creds return `isAdmin: true`) |
| GET | `/categories`, `/courses`, `/courses/:id`, `/notes`, `/tests`, `/tests/:id` | Public data for the app |
| POST | `/admin/categories`, `/admin/courses`, `/admin/courses/:id/modules`, `.../chapters` | Create content |
| POST | `/notes/upload` | Upload a chapter PDF (multipart, field `pdf`) |
| POST | `/admin/tests`, `/admin/tests/:id/questions` | Create tests and questions |
| DELETE | `/admin/categories/:id`, `/admin/courses/:id`, `/admin/notes/:id`, `/admin/tests/:id`, module/chapter paths | Delete content (also removes uploaded files) |
| GET | `/admin/stats` | Counts for the Admin Panel dashboard |

Uploaded files are stored in `backend/uploads/` and served at `/uploads/...`.
