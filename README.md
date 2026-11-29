# Citadel

**Study smarter, together.**

Citadel is a collaborative study platform built for high school and college students to organize classes, share notes, and learn together. Instead of studying in silos with scattered binders and separate documents, Citadel connects classmates from the same school and courses so they can pool their knowledge, merge shared notes into comprehensive study guides, schedule group study sessions, and master their subjects through interactive quizzes and AP practice sets. Learn more at [mycitadel.us](https://mycitadel.us).

---

## Screenshots

| Class Dashboard | Smart Note Scanner | Collaborative Study & Friends | Quizzes & Practice Tests |
| :---: | :---: | :---: | :---: |
| ![Class Dashboard](docs/screenshots/dashboard.png) | ![Note Scanner](docs/screenshots/scanner.png) | ![Collaborative Study](docs/screenshots/study.png) | ![Quizzes & AP Tests](docs/screenshots/quizzes.png) |

---

## Features

- **School & Class Communities**: Join your school directory and organize your classes with custom covers, teachers, and block schedules. Share unique 6-character class invite codes so peers can collaborate in the same course.
- **Collaborative Study Sessions**: Schedule group study sessions with classmates for specific classes and topics, complete with date, time, location, and participant rosters.
- **Classmate Network & Direct Messaging**: Add classmates as friends, view mutual courses, send study nudges, and chat directly in real-time. Includes built-in reporting and user-blocking controls.
- **Smart Merge**: Select multiple sets of notes from different classmates or lectures and merge them into one unified, de-duplicated study guide with clean headings, markdown formatting, and an AI-suggested title.
- **Smart Note Scanning (OCR)**: Capture handwriting or lecture slides using your camera, photo library, or document upload (including multi-page documents). Scans are transformed into organized, readable academic notes preserving formulas, definitions, and diagrams.
- **Automatic Unit Classification (Auto-Sort)**: Automatically organizes scanned notes into corresponding course units and sections, generating new units as new topics are introduced.
- **Interactive Quizzes, Adaptive Hints & Explanations**: Generate multiple-choice quizzes directly from class notes. During quizzes, students can request teacher-style Socratic hints that nudge them toward the answer without giving it away, followed by step-by-step answer explanations and study advice.
- **AP Exam Practice Sets & Daily SAT Practice**: Generate comprehensive AP-style practice exams tailored to official College Board unit outlines across subjects like Calculus, Biology, US History, Physics, and Literature. Also includes daily SAT practice questions.
- **Course & Note Summaries**: Quickly review material with concise 3–5 bullet point key takeaway summaries for individual notes, plus high-level progress summaries for entire courses.
- **Homework & Task Tracker**: Track upcoming assignments, due dates, priorities, and completion status directly alongside your course notes.

---

## Tech Stack

Citadel is built with the following technologies and exact library versions:

- **Framework**: [Expo](https://expo.dev) (`^58.0.0`)
- **Runtime**: [React Native](https://reactnative.dev) (`0.88.0`), [React](https://react.dev) (`19.3.0`)
- **Language**: [TypeScript](https://www.typescriptlang.org) (`~6.0.3`)
- **Backend & Realtime Database**: [`@supabase/supabase-js`](https://supabase.com) (`^2.98.0`)
- **Authentication**:
  - Apple Sign-In: `expo-apple-authentication` (`~58.0.2`)
  - Google Sign-In: `@react-native-google-signin/google-signin` (`^17.0.0`)
  - Email / Password & OTP: Supabase GoTrue Auth
- **Persistence & Storage**: `@react-native-async-storage/async-storage` (`2.2.0`), `expo-file-system` (`~58.0.11`)
- **Hardware & Media APIs**: `expo-image-picker` (`~58.0.10`), `expo-document-picker` (`~58.0.4`), `expo-sharing` (`~58.0.20`)
- **UI & Typography**: `@expo-google-fonts/space-grotesk` (`^0.4.1`), `@expo/vector-icons` (`^15.0.2`), `react-native-safe-area-context` (`~5.10.1`)
- **AI Processing (Server-Side Proxy)**:
  - Powered by **Google Gemini** (`gemini-2.5-flash-lite`).
  - **No AI API key is bundled into or shipped with the mobile app.** All AI features route securely through a Supabase Edge Function (`supabase/functions/gemini-proxy`). The function authenticates incoming user session tokens, enforces server-side rate limits (10 requests/minute per user), and calls the Gemini API server-side using the secure `GEMINI_API_KEY` secret.

---

## Project Structure

```text
citadel/
├── assets/                 # App icon, splash screen, and illustration assets
├── docs/
│   └── screenshots/        # Application screenshots for documentation
├── scripts/                # One-time migration scripts (e.g. migrate-notes-to-private.ts)
├── src/
│   ├── components/         # Reusable UI widgets (BottomNav, buttons, tutorial cards, SAT practice)
│   ├── data/               # Course templates, AP course frameworks, and SAT question sets
│   ├── lib/                # Backend integrations (Supabase client, Gemini proxy, Google Auth, storage)
│   ├── screens/            # Core screens (Home, CourseDetail, Scan, Files, Friends, School, Profile)
│   ├── theme.ts            # Design tokens, color palette, and typography configurations
│   └── types.ts            # Core TypeScript interfaces and domain models
├── supabase/
│   ├── functions/          # Deno-based Supabase Edge Functions (gemini-proxy)
│   └── migrations/         # Schema definitions and storage RLS policies
├── App.tsx                 # Root component orchestrating global auth, state, and screen navigation
├── app.json                # Expo application configuration and native build plugins
├── eas.json                # EAS Build profiles for development, preview, and production
├── package.json            # Dependencies and npm scripts
└── tsconfig.json           # TypeScript configuration with Expo defaults
```

---

## Getting Started

### Prerequisites

- **Node.js**: v18.x or v20+ recommended for Expo SDK 58
- **Git**
- **Expo Go** app on your iOS or Android physical device, or an iOS Simulator / Android Emulator installed on your machine
- A free [Supabase](https://supabase.com) account

### Installation

1. **Clone the repository:**
   ```bash
   git clone https://github.com/citadelofficial/citadel.git
   cd citadel
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Set up environment variables:**
   Copy the example environment file to `.env`:
   ```bash
   cp .env.example .env
   ```

   Fill in the variables in `.env`:
   - `EXPO_PUBLIC_SUPABASE_URL`: Your Supabase Project URL (e.g., `https://your-project-id.supabase.co`).
   - `EXPO_PUBLIC_SUPABASE_KEY`: Your Supabase Project public anonymous (`anon`) key.
   - `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`: Google OAuth 2.0 Web Client ID from Google Cloud Console.
   - `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`: Google OAuth 2.0 iOS Client ID from Google Cloud Console.

4. **Start the development server:**
   ```bash
   npx expo start
   ```

   - Press `i` to open in the iOS Simulator.
   - Press `a` to open in the Android Emulator.
   - Scan the QR code with the Expo Go app on iOS or Android.

---

## Backend Setup

Citadel relies on Supabase for authentication, real-time database, storage, and serverless edge functions.

### 1. Create a Supabase Project
Head to [database.new](https://database.new) and create a new project.

### 2. Apply Database Schema
Run the SQL files in `supabase/migrations/` in filename order, either by pasting them into the Supabase Dashboard SQL Editor or by running `npx supabase db push` on a fresh project.

The Citadel app connects to the following PostgreSQL tables in your database:
- `profiles`: User information, display names, school affiliations, and avatar URLs.
- `user_classes`: Classes created or joined by students.
- `class_code_registry`: Registry mapping 6-character invite codes to classes.
- `schools_meta`: High school directory, metadata, and member statistics.
- `friend_requests`: Pending, accepted, and declined classmate friend connections.
- `study_sessions`: Group study session listings, dates, locations, and courses.
- `homework_tasks`: Student assignments, deadlines, priorities, and completion flags.
- `messages`: Real-time peer-to-peer chat messages between classmates.
- `nudges`: Peer study nudges and reminders.
- `blocked_users`: User blocklist for safety and privacy.
- `reports` & `message_reports`: User and message safety moderation reports.

### 3. Storage Buckets
Citadel uses two storage buckets:
- **`avatars`**: Public bucket for profile photos only. Create this bucket manually in the Supabase Dashboard under **Storage** (toggle Public Bucket to ON).
- **`notes`**: Private bucket for scanned notes and documents. Created automatically by the database migration with Row Level Security (RLS) enabled (`public = false`). Under its access policies, files can only be read by the note owner (whose user ID matches the first folder in the path) and classmates who share an active class with the owner (matching class code in `user_classes` or `class_code_registry`). The mobile app opens and previews note files using time-limited signed URLs (`createSignedUrl` / `createSignedUrls`).

### 4. Enable Row Level Security (RLS)
Turn on Row Level Security (RLS) for all tables under **Authentication → Policies** to ensure users can only read and write data they are authorized to access.

### 5. Set the Gemini Secret
Install and authenticate the Supabase CLI, link your project, and set the Gemini API key as a server secret:
```bash
npx supabase login
npx supabase link --project-ref your-project-ref
npx supabase secrets set GEMINI_API_KEY=your-gemini-api-key-here
```

### 6. Deploy Edge Functions
Deploy the `gemini-proxy` function:
```bash
npx supabase functions deploy gemini-proxy
```

### 7. Configure Authentication Providers
Configure the auth providers in **Authentication → Providers** in the Supabase Dashboard:
- **Email**: Enable the Email provider. Ensure email verification or 6-digit OTP confirmation is turned on.
- **Apple**: Enable Apple Sign-In. Provide your Services ID and Team ID from your Apple Developer account matching bundle identifier `app.citadel`.
- **Google**: Enable Google Sign-In. Add the Web Client ID and iOS Client ID from Google Cloud Console. Note that the iOS URL scheme in `app.json` (`iosUrlScheme`) must match your Google reversed client ID.

---

## Building for iOS

Citadel uses [EAS Build](https://docs.expo.dev/build/introduction/) with profiles defined in `eas.json`:

- **Development Build** (for running on iOS Simulators or internal devices with developer tools enabled):
  ```bash
  npx eas-cli build --platform ios --profile development
  ```

- **Preview Build** (internal distribution build for TestFlight or Ad-Hoc testing):
  ```bash
  npx eas-cli build --platform ios --profile preview
  ```

- **Production Build** (optimized App Store submission build with automatic version incrementing):
  ```bash
  npx eas-cli build --platform ios --profile production
  ```

---

## Security

- **Public vs. Secret Keys**: The Supabase `anon` key (`EXPO_PUBLIC_SUPABASE_KEY`) is public by design; all table data is secured using Row Level Security (RLS) policies.
- **Private Note Storage**: Scanned study notes and uploaded documents are stored in a private storage bucket (`notes`) protected by Row Level Security and are only reachable through authenticated, time-limited signed URLs.
- **No Client-Side AI Keys**: Private AI API keys (like `GEMINI_API_KEY`) live exclusively as encrypted secrets in Supabase and are never embedded into mobile bundles.
- **Session Security**: Authentication tokens are stored securely in device storage via `@react-native-async-storage/async-storage` and transmitted exclusively over HTTPS.
- **Reporting Vulnerabilities**: If you discover a security vulnerability, please report it privately to **my.citadel.official@gmail.com**.

---

## Contributing

We welcome contributions from students and open-source developers!

1. Fork the repository.
2. Create your feature branch (`git checkout -b feature/amazing-feature`).
3. Commit your changes (`git commit -m "Add amazing feature"`).
4. Push to your branch (`git push origin feature/amazing-feature`).
5. Open a Pull Request.

> **Important**: Never commit your `.env` or `.env.local` files containing actual credentials.

---

## Team

Built with ❤️ for students by:
- **Max**
- **Laasya**
- **Annika**
- **Anya**

---

## License

Distributed under the MIT License. (See `LICENSE` file for details).

<!-- TODO: Add MIT LICENSE file to repository root -->
