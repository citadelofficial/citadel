export const DEFAULT_SUPPORT_EMAIL = 'my.citadel.official@gmail.com';

export interface LegalSection {
  title: string;
  body?: string;
  bullets?: string[];
  footer?: string;
}

export interface LegalDocument {
  title: string;
  lastUpdated: string;
  intro: string;
  sections: LegalSection[];
}

export function getPrivacyPolicy(supportEmail: string = DEFAULT_SUPPORT_EMAIL): LegalDocument {
  return {
    title: 'Privacy Policy',
    lastUpdated: 'Last updated November 29, 2026',
    intro:
      `Citadel helps students capture, combine, and study their class notes together. This policy covers the Citadel iOS app and mycitadel.us (together, "Citadel"). It explains what we collect, why, and the choices you have. Citadel is run by a small student team. You can reach us at ${supportEmail}.`,
    sections: [
      {
        title: 'What We Collect',
        bullets: [
          'Account info: your name, email, username, grade, and the school or schools you add. If you sign in with Apple or Google, we receive your name and email from them.',
          "Age check: when you sign up, we ask your birth year to confirm you're 13 or older. We don't store your birth year, only that you passed the check.",
          'Your content: notes you write, photos you scan, files you upload (like PDFs and slides), and study material Citadel creates for you, such as merged study guides, quizzes, and practice tests.',
          'Social features: your friends and friend requests, messages you send to friends, study sessions you create (title, class, time, and location you enter), homework tasks, and school banner photos you upload.',
          'Profile photo, if you add one.',
          'Safety records: reports you submit and users you block.',
          "Basic technical data our hosting provider records to keep the service running and secure, such as IP address and request logs. We don't use advertising trackers, and we don't track you across other apps or websites.",
        ],
      },
      {
        title: 'How We Use It',
        body:
          "We use your information to run Citadel: syncing your notes, sharing them with the classmates and friends you choose, powering search and AI features, keeping accounts secure, reviewing safety reports, answering support requests, and fixing problems. We send account emails such as sign-in codes. We never sell your personal information, and we don't use your notes for advertising.",
      },
      {
        title: 'Who can See What',
        body:
          "Your notes and scanned files are visible to you and to classmates who have joined the same class with its class code. Your name, username, grade, school, and profile photo are visible to signed-in students at your school and to your friends. Messages are visible only to you and the friend you're messaging. Nothing is visible to people who aren't signed in.",
      },
      {
        title: 'AI Features (Google Gemini)',
        body:
          "Citadel's AI features (scanning notes, merging notes, summaries, quizzes, AP-style practice, and auto-sorting) use Google Gemini. Before you use them for the first time, we ask your permission. If you agree, the photos and note text you choose are sent to Google Gemini only to create your result. You can say no, or turn AI features off any time in your Profile, and keep using the rest of Citadel. AI output can be wrong, so check it before you rely on it.",
      },
      {
        title: 'Who We Share With',
        body: 'We share data only with the service providers that run Citadel:',
        bullets: [
          'Supabase: hosting, database, file storage, and sign-in',
          'Google: Gemini AI features (only with your permission), and Google sign-in if you choose it',
          'Apple: Sign in with Apple, if you choose it',
          'Mailgun: sending sign-in codes and safety report alerts',
          'Expo: delivering app updates.',
        ],
        footer:
          "Each one may use your data only to provide its service to us. We may also disclose information if the law requires it or to protect someone's safety.",
      },
      {
        title: 'Students and Children',
        body:
          `Citadel is for students 13 and older, and we check age at sign-up. If you're under 18, use Citadel with a parent or guardian's permission. We don't knowingly collect data from children under 13. If we learn we have, we delete it. Parents can email ${supportEmail} at any time to review or delete their child's data.`,
      },
      {
        title: 'Safety',
        body:
          "You can report users, messages, notes, and photos, and you can block anyone. Blocked users can't message you, send you requests, or see your profile. We review reports within 24 hours.",
      },
      {
        title: 'Deleting Your Data',
        body:
          'You can delete any note or upload at any time. You can delete your whole account in the app under Profile > Delete Account. This permanently removes your account, profile, messages, notes, and files right away. Classes you created stay available to your classmates, with ownership passed to another member. We may keep limited records for a short time when the law requires it or to handle a safety report.',
      },
      {
        title: 'Your Rights',
        body:
          `You can access, correct, export, or delete your information, and you can withdraw any consent you've given, including AI consent. Depending on where you live, including California and the EU, you may have more rights under local law. Email ${supportEmail} and we'll respond within 30 days.`,
      },
      {
        title: 'Security',
        body:
          "Your data is encrypted in transit, access is limited by strict database rules, and private files are only shared through short-lived links. No system is perfectly secure. If a breach affects your personal data, we'll notify you as the law requires.",
      },
      {
        title: 'Where Data is Stored',
        body:
          'Citadel is based in the United States, and your data is processed there. If you use Citadel from outside the U.S., your data is transferred to the U.S. with the safeguards the law requires.',
      },
      {
        title: 'Changes',
        body:
          "If we make a significant change to this policy, we'll update the date at the top and let you know in the app or by email.",
      },
      {
        title: 'Contact',
        body: supportEmail,
      },
    ],
  };
}

export function getTermsOfService(supportEmail: string = DEFAULT_SUPPORT_EMAIL): LegalDocument {
  return {
    title: 'Terms of Service',
    lastUpdated: 'Last updated November 29, 2026',
    intro:
      'These Terms cover your use of the Citadel iOS app and mycitadel.us (together, "Citadel"). By creating an account or using Citadel, you agree to them and to our Privacy Policy.',
    sections: [
      {
        title: 'Who Can Use Citadel',
        body:
          "You must be at least 13. If you're under 18, a parent or guardian must agree to these Terms for you. Keep your account details accurate and your login secure. You're responsible for activity on your account.",
      },
      {
        title: 'Your Content',
        body:
          'You own the notes and files you add. You give Citadel a limited license to store, process, and display that content only to run the service for you and the people you share it with, including syncing, search, sharing with classmates, and AI features you choose to use. Only upload material you have the right to share.',
      },
      {
        title: 'Zero Tolerance',
        body:
          'Citadel has zero tolerance for objectionable content or abusive users. We review reports within 24 hours and remove violating content and accounts. Don\'t use Citadel to:',
        bullets: [
          "Cheat or break your school's academic integrity rules",
          'Bully, harass, threaten, or impersonate anyone',
          'Post hateful, sexual, violent, or illegal content',
          "Share other people's personal information without their consent",
          'Spam, spread malware, or try to hack, disrupt, or reverse engineer Citadel',
        ],
      },
      {
        title: 'Reporting and Blocking',
        body:
          `You can report a user, message, note, or photo from inside the app, and block anyone at any time. You can also email reports to ${supportEmail}. We may remove content or suspend or delete accounts that break these rules. If we do, we'll tell you why, and you can ask us to review the decision.`,
      },
      {
        title: 'AI Features',
        body:
          'AI features are optional and use Google Gemini, only after you give permission. AI-generated study guides, quizzes, and practice tests can be inaccurate or incomplete. Check them before relying on them for coursework.',
      },
      {
        title: 'Trademarks',
        body:
          "AP and SAT are trademarks of the College Board, which is not affiliated with and does not endorse Citadel. Citadel's name, logo, and design belong to the Citadel team. We give you a personal, non-transferable, revocable license to use the app on your devices.",
      },
      {
        title: 'Third Party Services',
        body:
          'Citadel relies on services such as Supabase, Google, Apple, Mailgun, and Expo, which have their own terms. Data charges from your mobile carrier are your responsibility.',
      },
      {
        title: 'Changes and Availability',
        body:
          'Citadel is provided "as is." We may add, change, or remove features, and we can\'t promise the service will be uninterrupted or error-free. If we make a significant change to these Terms, we\'ll let you know, and continuing to use Citadel means you accept the change.',
      },
      {
        title: 'Ending Your Account',
        body:
          'You can delete your account at any time in the app under Profile > Delete Account. We may suspend or end access if you seriously or repeatedly break these Terms. Where we can, we\'ll warn you first.',
      },
      {
        title: 'Liability',
        body:
          "To the fullest extent the law allows, Citadel isn't liable for indirect or incidental damages, or for lost data beyond our reasonable control. Since Citadel is free, our total liability is limited to the minimum the law allows. Nothing here limits rights you have under consumer protection law.",
      },
      {
        title: 'Governing Law',
        body:
          'These Terms are governed by the laws of the Commonwealth of Virginia, USA, except where your local law gives you protections that can\'t be waived.',
      },
      {
        title: 'Apple',
        body:
          "If you downloaded Citadel from the App Store, these Terms are between you and Citadel, not Apple. Apple has no responsibility for the app or its support, and Apple's standard terms for apps also apply.",
      },
      {
        title: 'Contact',
        body: `Questions? Email ${supportEmail} and we'll be happy to help.`,
      },
    ],
  };
}
