#!/usr/bin/env node
/**
 * scripts/seed-review-demo.mjs
 *
 * Seeds App Store Review demo accounts on the live Supabase project:
 * - Reviewer: my.citadel.official+review@gmail.com (Alex Rivera, username: alexrivera, 11th Grade)
 * - Friend:   my.citadel.official+reviewfriend@gmail.com (Jordan Lee, username: jordanlee, 11th Grade)
 *
 * Safe to re-run: resets demo data idempotently without creating duplicates.
 * Service role key is read strictly from .env or environment.
 * Generated passwords are printed once to the console and NEVER saved to disk or git.
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

// 1. Load environment variables (.env / process.env)
function loadEnv() {
  const envPath = path.join(rootDir, '.env');
  const envVars = { ...process.env };
  if (fs.existsSync(envPath)) {
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) continue;
      const idx = trimmed.indexOf('=');
      const key = trimmed.slice(0, idx).trim();
      const val = trimmed.slice(idx + 1).trim().replace(/^['"]|['"]$/g, '');
      if (!envVars[key]) envVars[key] = val;
    }
  }
  return envVars;
}

const env = loadEnv();
const supabaseUrl = env.SUPABASE_URL || env.EXPO_PUBLIC_SUPABASE_URL;
const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceRoleKey) {
  console.error('\n❌ Missing required Supabase credentials.');
  console.error('Make sure SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set in .env or the environment.\n');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// Helper: Generate clean, easy-to-type, 18-char alphanumeric password
function generatePassword(length = 18) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(length);
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars[bytes[i] % chars.length];
  }
  return result;
}

// Demo account definitions
const REVIEWER_EMAIL = 'my.citadel.official+review@gmail.com';
const FRIEND_EMAIL = 'my.citadel.official+reviewfriend@gmail.com';
const SCHOOL_NAME = 'Citadel Demo High School';
const GRADE = '11th Grade (Junior)';

const BIO_CODE = 'BIO-742A';
const USH_CODE = 'USH-891K';
const BIO_CODE_NORM = BIO_CODE.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
const USH_CODE_NORM = USH_CODE.replace(/[^A-Za-z0-9]/g, '').toUpperCase();

async function findUserByEmail(email) {
  let page = 1;
  const perPage = 50;
  while (true) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    const found = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (found) return found;
    if (!data.users || data.users.length < perPage) break;
    page++;
  }
  return null;
}

async function getOrCreateUser(email, displayName, username, password) {
  const existing = await findUserByEmail(email);
  if (existing) {
    console.log(`  Updating existing user: ${email} (${existing.id})`);
    const { data: updated, error } = await supabase.auth.admin.updateUserById(existing.id, {
      password,
      email_confirm: true,
      user_metadata: {
        display_name: displayName,
        username,
        school: SCHOOL_NAME,
        age_verified_at: new Date().toISOString(),
      },
    });
    if (error) throw error;
    return updated.user;
  } else {
    console.log(`  Creating new user: ${email}`);
    const { data: created, error } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        display_name: displayName,
        username,
        school: SCHOOL_NAME,
        age_verified_at: new Date().toISOString(),
      },
    });
    if (error) throw error;
    return created.user;
  }
}

async function seed() {
  console.log('═══════════════════════════════════════════════════════════════');
  console.log(' Citadel App Store Review Demo Seed Script');
  console.log('═══════════════════════════════════════════════════════════════\n');

  // 1. Generate strong, easy-to-type passwords
  const reviewerPassword = generatePassword(18);
  const friendPassword = generatePassword(18);

  console.log('🔑 Provisioning Authentication Accounts...');
  const reviewerUser = await getOrCreateUser(REVIEWER_EMAIL, 'Alex Rivera', 'alexrivera', reviewerPassword);
  const friendUser = await getOrCreateUser(FRIEND_EMAIL, 'Jordan Lee', 'jordanlee', friendPassword);

  const reviewerId = reviewerUser.id;
  const friendId = friendUser.id;

  console.log(`  Reviewer User ID: ${reviewerId}`);
  console.log(`  Friend User ID:   ${friendId}\n`);

  // 2. Clean up previous demo data to ensure a pristine state
  console.log('🧹 Cleaning up any previous demo data for both users...');
  await supabase.from('homework_tasks').delete().in('user_id', [reviewerId, friendId]);
  await supabase.from('study_sessions').delete().in('user_id', [reviewerId, friendId]);
  await supabase.from('messages').delete().or(`sender_id.eq.${reviewerId},receiver_id.eq.${reviewerId},sender_id.eq.${friendId},receiver_id.eq.${friendId}`);
  await supabase.from('friends').delete().or(`user_id.eq.${reviewerId},friend_id.eq.${reviewerId},user_id.eq.${friendId},friend_id.eq.${friendId}`);
  await supabase.from('friend_requests').delete().or(`from_user_id.eq.${reviewerId},to_user_id.eq.${reviewerId},from_user_id.eq.${friendId},to_user_id.eq.${friendId}`);
  await supabase.from('class_notes').delete().in('user_id', [reviewerId, friendId]);
  await supabase.from('class_members').delete().in('user_id', [reviewerId, friendId]);
  await supabase.from('user_classes').delete().in('user_id', [reviewerId, friendId]);
  await supabase.from('class_code_registry').delete().in('class_code', [BIO_CODE, USH_CODE, BIO_CODE_NORM, USH_CODE_NORM]);

  // 3. Upsert School metadata
  console.log('🏫 Registering Citadel Demo High School...');
  await supabase.from('schools_meta').upsert({
    school_name: SCHOOL_NAME,
    verified: false,
    member_count: 2,
    aliases: ['Citadel Demo High', 'Citadel Demo'],
  }, { onConflict: 'school_name' });

  // 4. Create Profiles
  console.log('👤 Setting up Profiles...');
  const now = new Date().toISOString();
  await supabase.from('profiles').upsert([
    {
      id: reviewerId,
      username: 'alexrivera',
      display_name: 'Alex Rivera',
      grade: GRADE,
      school: SCHOOL_NAME,
      schools: [SCHOOL_NAME],
      age_verified_at: now,
      ai_consent_at: null, // Left null so Apple review sees the AI disclosure & consent prompt
    },
    {
      id: friendId,
      username: 'jordanlee',
      display_name: 'Jordan Lee',
      grade: GRADE,
      school: SCHOOL_NAME,
      schools: [SCHOOL_NAME],
      age_verified_at: now,
      ai_consent_at: now,
    },
  ], { onConflict: 'id' });

  // 5. Establish Accepted Friendship
  console.log('🤝 Establishing Friendship...');
  await supabase.from('friends').upsert([
    { user_id: reviewerId, friend_id: friendId },
    { user_id: friendId, friend_id: reviewerId },
  ], { onConflict: 'user_id,friend_id' });

  // 6. Friendly study messages
  console.log('💬 Seeding realistic study messages...');
  const t0 = Date.now();
  const minutesAgo = (mins) => new Date(t0 - mins * 60 * 1000).toISOString();

  await supabase.from('messages').insert([
    {
      sender_id: friendId,
      receiver_id: reviewerId,
      text: 'Hey Alex! Did you finish the bio notes for Friday?',
      created_at: minutesAgo(120),
    },
    {
      sender_id: reviewerId,
      receiver_id: friendId,
      text: 'Yeah! Just uploaded my notes on cell membrane transport and organelles to Unit 1.',
      created_at: minutesAgo(105),
    },
    {
      sender_id: friendId,
      receiver_id: reviewerId,
      text: 'Awesome, thanks! I added some notes on cellular respiration as well.',
      created_at: minutesAgo(90),
    },
    {
      sender_id: reviewerId,
      receiver_id: friendId,
      text: "Nice, that'll help with the review. Are you going to the library study session next week?",
      created_at: minutesAgo(60),
    },
    {
      sender_id: friendId,
      receiver_id: reviewerId,
      text: 'Definitely! I set up an AP Bio review session for Tuesday at 3:30 PM. See you there!',
      created_at: minutesAgo(45),
    },
  ]);

  // 7. Define Course Units and Notes
  const bioUnits = [
    {
      id: 1,
      title: 'Unit 1: Cell Structure & Function',
      pages: 3,
      collaborators: 2,
      examDate: 'Dec 12, 2026',
      daysLeft: 13,
      subUnits: [
        {
          id: 'sub-bio-1',
          title: 'Cell Compartmentalization & Organelles',
          notes: [
            {
              id: 101,
              title: 'Prokaryotic vs. Eukaryotic Organelles',
              author: 'Alex Rivera',
              date: 'Nov 28, 2026',
              pages: 1,
              content: [
                '# Prokaryotic vs. Eukaryotic Cells',
                '',
                '### Key Differences',
                '- **Prokaryotes**: Lack membrane-bound organelles and a true nucleus; DNA is concentrated in a nucleoid region with circular chromosomes.',
                '- **Eukaryotes**: Contain membrane-bound compartments (ER, Golgi, mitochondria, chloroplasts) allowing distinct metabolic reactions to occur simultaneously without cross-inhibition.',
                '',
                '### Organelle Functions',
                '- **Ribosomes**: Composed of rRNA and protein. Free ribosomes synthesize cytosolic proteins; bound ribosomes attached to rough ER produce secretory/membrane proteins.',
                '- **Endomembrane Traffic**: Nuclear envelope -> Rough ER -> Transport vesicles -> cis-Golgi -> trans-Golgi -> Secretion via exocytosis.',
              ].join('\n'),
            },
            {
              id: 102,
              title: 'Endosymbiotic Theory & Evidence',
              author: 'Jordan Lee',
              date: 'Nov 28, 2026',
              pages: 1,
              content: [
                '# Endosymbiotic Theory',
                '',
                '### Origins',
                '- Mitochondria and chloroplasts originated as free-living aerobic/photosynthetic prokaryotes engulfed by an ancestral anaerobic eukaryote.',
                '',
                '### Evidence (MAD-RIB)',
                '- **M**embranes: Double membrane structure (inner from original bacterium, outer from host vacuole).',
                '- **A**ntibiotics: Susceptible to bacterial antibiotics like chloramphenicol.',
                '- **D**ivision: Replicate independently via binary fission.',
                '- **D**NA: Contain their own circular naked DNA resembling bacterial genomes.',
                '- **R**ibosomes: Contain 70S ribosomes identical in size/sequence to prokaryotes.',
              ].join('\n'),
            },
          ],
        },
        {
          id: 'sub-bio-2',
          title: 'Membrane Transport Mechanisms',
          notes: [
            {
              id: 103,
              title: 'Passive Diffusion vs. Active Transport',
              author: 'Alex Rivera',
              date: 'Nov 29, 2026',
              pages: 1,
              content: [
                '# Membrane Transport',
                '',
                '### Fluid Mosaic Model',
                '- Phospholipid bilayer with embedded amphipathic proteins, glycoproteins, and cholesterol (modulates membrane fluidity across temperatures).',
                '',
                '### Transport Categories',
                '- **Passive Transport**: Down concentration gradient (no ATP required).',
                '  - Simple diffusion: Small nonpolar molecules (O2, CO2).',
                '  - Facilitated diffusion: Ions and polar molecules via aquaporins and channel/carrier proteins.',
                '- **Active Transport**: Moves solutes against gradient using ATP.',
                '  - Primary: Na+/K+ ATPase pumps 3 Na+ out and 2 K+ in, maintaining resting membrane potential and osmolarity.',
                '  - Secondary: Electrochemical proton gradients drive cotransport of glucose and sucrose.',
              ].join('\n'),
            },
          ],
        },
      ],
    },
    {
      id: 2,
      title: 'Unit 2: Cellular Energetics & Photosynthesis',
      pages: 3,
      collaborators: 2,
      examDate: 'Jan 15, 2027',
      daysLeft: 47,
      subUnits: [
        {
          id: 'sub-bio-3',
          title: 'Light Reactions & Photophosphorylation',
          notes: [
            {
              id: 104,
              title: 'Photosystems II & I Electron Transport Chain',
              author: 'Alex Rivera',
              date: 'Nov 29, 2026',
              pages: 1,
              content: [
                '# Light-Dependent Reactions',
                '',
                '### Overview',
                '- **Location**: Thylakoid membrane inside chloroplasts.',
                '- **Photosystem II (P680)**: Absorbs photons, excites electrons, splits water (2H2O -> O2 + 4H+ + 4e-) releasing oxygen.',
                '- **Proton Gradient**: Electrons pass through cytochrome b6f complex pumping H+ into thylakoid lumen.',
                '- **Photosystem I (P700)**: Re-excites electrons; ferredoxin reduces NADP+ to NADPH.',
                '- **ATP Synthase**: Chemiosmotic flow of H+ back to stroma generates ATP via photophosphorylation.',
              ].join('\n'),
            },
            {
              id: 105,
              title: 'Calvin Cycle & Carbon Fixation',
              author: 'Jordan Lee',
              date: 'Nov 29, 2026',
              pages: 1,
              content: [
                '# The Calvin Cycle',
                '',
                '### Location: Chloroplast Stroma',
                '- **Phase 1: Carbon Fixation**: RuBisCO catalyzes addition of CO2 to 5-carbon RuBP, yielding unstable 6C intermediate that splits into 3-PGA.',
                '- **Phase 2: Reduction**: 3-PGA is phosphorylated by ATP and reduced by NADPH to form G3P (glyceraldehyde-3-phosphate).',
                '- **Phase 3: Regeneration of RuBP**: 5 molecules of G3P rearranged using 3 ATP to regenerate 3 RuBP acceptors.',
                '- **Stoichiometry**: 3 turns of cycle fix 3 CO2 to net 1 G3P (consumes 9 ATP and 6 NADPH).',
              ].join('\n'),
            },
          ],
        },
        {
          id: 'sub-bio-4',
          title: 'Cellular Respiration & Glycolysis',
          notes: [
            {
              id: 106,
              title: 'Aerobic Respiration Pathways Overview',
              author: 'Alex Rivera',
              date: 'Nov 29, 2026',
              pages: 1,
              content: [
                '# Cellular Respiration',
                '',
                '### Stage Summary',
                '- **Glycolysis**: Cytoplasm; 1 Glucose -> 2 Pyruvate + 2 net ATP (substrate-level) + 2 NADH.',
                '- **Pyruvate Oxidation**: Mitochondrial matrix; Pyruvate converted to Acetyl-CoA + CO2 + 1 NADH per pyruvate.',
                '- **Krebs / Citric Acid Cycle**: Matrix; Acetyl-CoA combined with oxaloacetate -> releases 4 CO2, generates 6 NADH, 2 FADH2, and 2 ATP per glucose.',
                '- **Oxidative Phosphorylation**: Inner mitochondrial cristae; Complexes I-IV transfer electrons to terminal acceptor O2 (H2O formed), driving ATP synthase (~26-28 ATP).',
              ].join('\n'),
            },
          ],
        },
      ],
    },
  ];

  const ushUnits = [
    {
      id: 1,
      title: 'Unit 1: Colonial America (1607–1754)',
      pages: 3,
      collaborators: 2,
      examDate: 'Dec 16, 2026',
      daysLeft: 17,
      subUnits: [
        {
          id: 'sub-ush-1',
          title: 'Chesapeake & New England Colonization',
          notes: [
            {
              id: 201,
              title: 'Jamestown & Tobacco Culture',
              author: 'Alex Rivera',
              date: 'Nov 27, 2026',
              pages: 1,
              content: [
                '# Chesapeake Settlements',
                '',
                '### Jamestown (1607)',
                '- First permanent English settlement; joint-stock Virginia Company charter; saved economically by John Rolfe’s cultivation of cash-crop tobacco.',
                '- **Headright System**: Granted 50 acres per immigrant brought over, encouraging indentured servitude and concentrated plantation ownership along navigable rivers.',
                '- **Bacon’s Rebellion (1676)**: Former indentured servants rebelling against Governor Berkeley highlighted labor volatility, precipitating the transition toward racial chattel slavery.',
                '- **House of Burgesses (1619)**: First representative legislative assembly in British North America.',
              ].join('\n'),
            },
            {
              id: 202,
              title: 'Puritan Settlement & Community Structure',
              author: 'Jordan Lee',
              date: 'Nov 27, 2026',
              pages: 1,
              content: [
                '# New England Colonies',
                '',
                '### Plymouth & Massachusetts Bay',
                '- Settled by Pilgrims (Separatists) and non-separatist Puritans seeking religious reform from Anglican Church hierarchy.',
                '- **Mayflower Compact (1620)**: Early covenant establishing self-government based on majority consent among male church members.',
                '- **Social Structure**: Settled primarily by intact family units in compact agricultural towns centered around meetinghouses and public grammar schools.',
                '- **Dissenters**: Roger Williams (Rhode Island; religious freedom & Native treaty rights) and Anne Hutchinson (antinomianism) challenged strict theocratic governance.',
              ].join('\n'),
            },
          ],
        },
        {
          id: 'sub-ush-2',
          title: 'Transatlantic Economy & Salutary Neglect',
          notes: [
            {
              id: 203,
              title: 'Navigation Acts & Mercantilism',
              author: 'Alex Rivera',
              date: 'Nov 28, 2026',
              pages: 1,
              content: [
                '# Transatlantic Trade',
                '',
                '### Mercantilism',
                '- Imperial economic theory holding that colonies exist to enrich the mother country through raw material extraction and protected export markets.',
                '- **Navigation Acts (1651–1673)**: Mandated trade on English ships with enumerated goods (tobacco, sugar) passing through English customs.',
                '- **Salutary Neglect (1688–1763)**: Weak British enforcement of trade restrictions allowed colonial merchants to establish autonomous commercial networks and local self-rule.',
              ].join('\n'),
            },
          ],
        },
      ],
    },
    {
      id: 2,
      title: 'Unit 2: The American Revolution (1754–1800)',
      pages: 3,
      collaborators: 2,
      examDate: 'Jan 22, 2027',
      daysLeft: 54,
      subUnits: [
        {
          id: 'sub-ush-3',
          title: 'Imperial Crisis & Road to Independence',
          notes: [
            {
              id: 204,
              title: 'Stamp Act Crisis to Intolerable Acts',
              author: 'Alex Rivera',
              date: 'Nov 28, 2026',
              pages: 1,
              content: [
                '# Road to Revolution',
                '',
                '### Imperial Shift',
                '- **End of Salutary Neglect**: British victory in French and Indian War (1754–1763) doubled royal debt and prompted direct imperial taxation.',
                '- **Proclamation Line of 1763**: Banned settlement west of Appalachian Mountains to prevent Native conflicts, angering colonial land speculators.',
                '- **Stamp Act (1765)**: First direct tax on internal printed paper; provoked widespread resistance ("No taxation without representation"), Stamp Act Congress, and non-importation agreements.',
                '- **Coercive / Intolerable Acts (1774)**: Punitive closure of Boston Harbor following the Boston Tea Party, leading directly to the First Continental Congress.',
              ].join('\n'),
            },
            {
              id: 205,
              title: 'Ideology of Revolution: Common Sense & Declaration',
              author: 'Jordan Lee',
              date: 'Nov 28, 2026',
              pages: 1,
              content: [
                '# Revolutionary Ideology',
                '',
                '### Foundational Texts',
                '- **Thomas Paine’s Common Sense (Jan 1776)**: Articulated Enlightenment principles in accessible prose, arguing that an island cannot govern a continent and rejecting hereditary monarchy.',
                '- **Declaration of Independence (July 1776)**: Drafted by Thomas Jefferson; grounded in John Locke’s social contract theory, natural rights (life, liberty, pursuit of happiness), and popular sovereignty.',
                '- **Battle of Saratoga (1777)**: Decisive American victory that convinced France (Treaty of Alliance 1778) to supply naval support, troops, and financial backing under Benjamin Franklin’s diplomacy.',
              ].join('\n'),
            },
          ],
        },
        {
          id: 'sub-ush-4',
          title: 'Articles of Confederation & The Constitution',
          notes: [
            {
              id: 206,
              title: 'Constitutional Convention & Ratification',
              author: 'Alex Rivera',
              date: 'Nov 29, 2026',
              pages: 1,
              content: [
                '# Creating the Constitution',
                '',
                '### The Articles of Confederation',
                '- Weak unicameral legislature without executive or judiciary, no power to levy taxes or regulate interstate commerce, demonstrated by Shays’ Rebellion (1786).',
                '',
                '### Constitutional Compromises (1787)',
                '- **Great Compromise**: Bicameral legislature (House by population, Senate with equal representation).',
                '- **Three-Fifths Compromise**: Counted 3/5 enslaved persons for apportionment and taxation.',
                '- **Federalists vs. Anti-Federalists**: Federalist Papers (Hamilton, Madison, Jay) advocated strong national government with checks and balances; Anti-Federalists secured the Bill of Rights (1791).',
              ].join('\n'),
            },
          ],
        },
      ],
    },
  ];

  // Reviewer's full class objects
  const reviewerBioClass = {
    id: 'bio-demo-1',
    title: 'AP Biology',
    block: 'Block 2',
    classCode: BIO_CODE,
    image: 'ap-biology',
    classmates: 2,
    classmateNames: ['Alex Rivera', 'Jordan Lee'],
    documents: 6,
    color: '#059669',
    description: 'Advanced Placement Biology with Ms. Carter. Study of cellular structure, genetics, energy dynamics, and evolution.',
    school: SCHOOL_NAME,
    teacher: 'Ms. Carter',
    files: [],
    units: bioUnits,
  };

  const reviewerUshClass = {
    id: 'ush-demo-2',
    title: 'AP US History',
    block: 'Block 4',
    classCode: USH_CODE,
    image: 'ap-us-history',
    classmates: 2,
    classmateNames: ['Alex Rivera', 'Jordan Lee'],
    documents: 6,
    color: '#b45309',
    description: 'Advanced Placement United States History with Mr. Hayes. In-depth analysis of colonial settlements, the Revolution, and early republic.',
    school: SCHOOL_NAME,
    teacher: 'Mr. Hayes',
    files: [],
    units: ushUnits,
  };

  // Friend's class objects (holding their own notes)
  const friendBioClass = {
    ...reviewerBioClass,
    id: 'bio-demo-1-friend',
    units: [
      {
        id: 1,
        title: 'Unit 1: Cell Structure & Function',
        pages: 1,
        collaborators: 2,
        examDate: 'Dec 12, 2026',
        daysLeft: 13,
        subUnits: [
          {
            id: 'sub-bio-1',
            title: 'Cell Compartmentalization & Organelles',
            notes: [bioUnits[0].subUnits[0].notes[1]], // Jordan's note
          },
        ],
      },
      {
        id: 2,
        title: 'Unit 2: Cellular Energetics & Photosynthesis',
        pages: 1,
        collaborators: 2,
        examDate: 'Jan 15, 2027',
        daysLeft: 47,
        subUnits: [
          {
            id: 'sub-bio-3',
            title: 'Light Reactions & Photophosphorylation',
            notes: [bioUnits[1].subUnits[0].notes[1]], // Jordan's note
          },
        ],
      },
    ],
  };

  const friendUshClass = {
    ...reviewerUshClass,
    id: 'ush-demo-2-friend',
    units: [
      {
        id: 1,
        title: 'Unit 1: Colonial America (1607–1754)',
        pages: 1,
        collaborators: 2,
        examDate: 'Dec 16, 2026',
        daysLeft: 17,
        subUnits: [
          {
            id: 'sub-ush-1',
            title: 'Chesapeake & New England Colonization',
            notes: [ushUnits[0].subUnits[0].notes[1]], // Jordan's note
          },
        ],
      },
      {
        id: 2,
        title: 'Unit 2: The American Revolution (1754–1800)',
        pages: 1,
        collaborators: 2,
        examDate: 'Jan 22, 2027',
        daysLeft: 54,
        subUnits: [
          {
            id: 'sub-ush-3',
            title: 'Imperial Crisis & Road to Independence',
            notes: [ushUnits[1].subUnits[0].notes[1]], // Jordan's note
          },
        ],
      },
    ],
  };

  // 8. Register Classes in class_code_registry
  console.log('📚 Registering Classes in class_code_registry...');
  await supabase.from('class_code_registry').insert([
    {
      class_code: BIO_CODE_NORM,
      owner_id: reviewerId,
      class_data: {
        title: reviewerBioClass.title,
        block: reviewerBioClass.block,
        teacher: reviewerBioClass.teacher,
        school: reviewerBioClass.school,
        classCode: BIO_CODE,
        color: reviewerBioClass.color,
        description: reviewerBioClass.description,
      },
    },
    {
      class_code: USH_CODE_NORM,
      owner_id: reviewerId,
      class_data: {
        title: reviewerUshClass.title,
        block: reviewerUshClass.block,
        teacher: reviewerUshClass.teacher,
        school: reviewerUshClass.school,
        classCode: USH_CODE,
        color: reviewerUshClass.color,
        description: reviewerUshClass.description,
      },
    },
  ]);

  // 9. Add Class Members
  console.log('👥 Adding Members to class_members...');
  await supabase.from('class_members').upsert([
    { class_code: BIO_CODE_NORM, user_id: reviewerId },
    { class_code: BIO_CODE_NORM, user_id: friendId },
    { class_code: USH_CODE_NORM, user_id: reviewerId },
    { class_code: USH_CODE_NORM, user_id: friendId },
  ], { onConflict: 'class_code,user_id' });

  // 10. Sync to class_notes for cross-user sharing and Smart Merge
  console.log('📝 Seeding notes in class_notes...');
  await supabase.from('class_notes').upsert([
    { class_code: BIO_CODE_NORM, user_id: reviewerId, class_data: reviewerBioClass, updated_at: now },
    { class_code: BIO_CODE_NORM, user_id: friendId, class_data: friendBioClass, updated_at: now },
    { class_code: USH_CODE_NORM, user_id: reviewerId, class_data: reviewerUshClass, updated_at: now },
    { class_code: USH_CODE_NORM, user_id: friendId, class_data: friendUshClass, updated_at: now },
  ], { onConflict: 'class_code,user_id' });

  // 11. Add to user_classes
  console.log('🎒 Adding courses to user_classes...');
  await supabase.from('user_classes').insert([
    { user_id: reviewerId, class_data: reviewerBioClass },
    { user_id: reviewerId, class_data: reviewerUshClass },
    { user_id: friendId, class_data: friendBioClass },
    { user_id: friendId, class_data: friendUshClass },
  ]);

  // 12. Create Upcoming Study Session by Friend
  console.log('🗓️  Creating Upcoming Study Session by Friend...');
  await supabase.from('study_sessions').insert([
    {
      title: 'AP Bio Unit 1 & 2 Review Session',
      course: 'AP Biology',
      time: 'Tuesday, Dec 2 at 3:30 PM',
      location: 'School Library - 2nd Floor Study Room B',
      user_id: friendId,
      participants: ['Jordan Lee'],
      attendees: [friendId],
      attendee_names: ['Jordan Lee'],
    },
  ]);

  // 13. Create Homework Tasks for Reviewer
  console.log('📋 Creating Homework Tasks for Reviewer...');
  await supabase.from('homework_tasks').insert([
    {
      user_id: reviewerId,
      title: 'Read Campbell Biology Ch. 7 & Complete Problem Set #4',
      class_id: 'bio-demo-1',
      done: false,
      date_label: 'Dec 3',
      due_date: '2026-12-03T23:59:00.000Z',
    },
    {
      user_id: reviewerId,
      title: 'APUSH DBQ Practice: Analyze causes of the American Revolution',
      class_id: 'ush-demo-2',
      done: false,
      date_label: 'Dec 5',
      due_date: '2026-12-05T23:59:00.000Z',
    },
  ]);

  console.log('\n✅ Demo Data Successfully Seeded!\n');
  console.log('═══════════════════════════════════════════════════════════════');
  console.log(' DEMO ACCOUNT CREDENTIALS FOR APPLE APP REVIEW');
  console.log('═══════════════════════════════════════════════════════════════');
  console.log(`Reviewer Account:`);
  console.log(`  Email:       ${REVIEWER_EMAIL}`);
  console.log(`  Password:    ${reviewerPassword}`);
  console.log(`  Username:    alexrivera`);
  console.log(`  Name:        Alex Rivera`);
  console.log(`  School:      ${SCHOOL_NAME}\n`);
  console.log(`Friend Account:`);
  console.log(`  Email:       ${FRIEND_EMAIL}`);
  console.log(`  Password:    ${friendPassword}`);
  console.log(`  Username:    jordanlee`);
  console.log(`  Name:        Jordan Lee`);
  console.log(`  School:      ${SCHOOL_NAME}\n`);
  console.log(`Class Codes:`);
  console.log(`  AP Biology:    ${BIO_CODE}`);
  console.log(`  AP US History: ${USH_CODE}`);
  console.log('═══════════════════════════════════════════════════════════════\n');
}

seed().catch((err) => {
  console.error('\n❌ Seeding failed:', err);
  process.exit(1);
});
