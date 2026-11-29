/**
 * One-time Migration Script: Move Study Notes from 'avatars' (public) to 'notes' (private)
 *
 * Usage:
 *   Dry-Run (Default, prints actions without modifying anything):
 *     SUPABASE_URL="https://your-project.supabase.co" SUPABASE_SERVICE_ROLE_KEY="your-secret-key" npx ts-node scripts/migrate-notes-to-private.ts
 *
 *   Live Execution (Copies files, updates database, and deletes old copies):
 *     SUPABASE_URL="https://your-project.supabase.co" SUPABASE_SERVICE_ROLE_KEY="your-secret-key" npx ts-node scripts/migrate-notes-to-private.ts --execute
 */

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

const isDryRun = !process.argv.includes('--execute');

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error('\n❌ Missing required environment variables.');
  console.error('Please run with:');
  console.error('  SUPABASE_URL="https://<project-ref>.supabase.co" \\');
  console.error('  SUPABASE_SERVICE_ROLE_KEY="<service-role-secret>" \\');
  console.error(`  npx ts-node scripts/migrate-notes-to-private.ts ${isDryRun ? '' : '--execute'}\n`);
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

interface NoteFileMigration {
  userId: string;
  fileName: string;
  oldPath: string; // e.g. "userId/scans/note_123.jpg"
  newPath: string; // e.g. "userId/note_123.jpg"
  legacyUrls: string[];
}

async function findLegacyNoteFiles(): Promise<NoteFileMigration[]> {
  const migrations: NoteFileMigration[] = [];

  // 1. List user folders in avatars bucket
  const { data: userFolders, error: listUsersError } = await supabase.storage
    .from('avatars')
    .list('', { limit: 1000 });

  if (listUsersError || !userFolders) {
    console.error('Error listing avatars bucket root:', listUsersError?.message);
    return migrations;
  }

  for (const userFolder of userFolders) {
    const userId = userFolder.name;
    // Check if scans subfolder exists for this user
    const { data: scanFiles, error: listScansError } = await supabase.storage
      .from('avatars')
      .list(`${userId}/scans`, { limit: 1000 });

    if (listScansError || !scanFiles) continue;

    for (const file of scanFiles) {
      if (!file.name || file.name.startsWith('.')) continue;

      const oldPath = `${userId}/scans/${file.name}`;
      const newPath = `${userId}/${file.name}`;

      const legacyPublicUrl = `${SUPABASE_URL}/storage/v1/object/public/avatars/${oldPath}`;

      migrations.push({
        userId,
        fileName: file.name,
        oldPath,
        newPath,
        legacyUrls: [legacyPublicUrl, oldPath],
      });
    }
  }

  return migrations;
}

function updateClassDataJson(classData: any, migrationMap: Map<string, string>): { updated: boolean; data: any } {
  if (!classData || typeof classData !== 'object') return { updated: false, data: classData };
  let hasChanges = false;
  const cloned = JSON.parse(JSON.stringify(classData));

  if (Array.isArray(cloned.files)) {
    for (const file of cloned.files) {
      if (file.thumbnail) {
        for (const [oldRef, newPath] of migrationMap.entries()) {
          if (file.thumbnail.includes(oldRef)) {
            file.thumbnail = newPath;
            hasChanges = true;
          }
        }
      }
      if (Array.isArray(file.pageImages)) {
        file.pageImages = file.pageImages.map((img: string) => {
          for (const [oldRef, newPath] of migrationMap.entries()) {
            if (typeof img === 'string' && img.includes(oldRef)) {
              hasChanges = true;
              return newPath;
            }
          }
          return img;
        });
      }
    }
  }

  return { updated: hasChanges, data: cloned };
}

async function migrateDatabaseReferences(migrations: NoteFileMigration[]): Promise<number> {
  const migrationMap = new Map<string, string>();
  for (const m of migrations) {
    migrationMap.set(m.oldPath, m.newPath);
    for (const url of m.legacyUrls) {
      migrationMap.set(url, m.newPath);
    }
  }

  let totalUpdated = 0;

  // 1. Update user_classes table
  const { data: userClasses } = await supabase.from('user_classes').select('id, user_id, class_data');
  if (userClasses) {
    for (const row of userClasses) {
      const { updated, data: updatedClassData } = updateClassDataJson(row.class_data, migrationMap);
      if (updated) {
        totalUpdated++;
        if (isDryRun) {
          console.log(`  [DRY-RUN] Would update user_classes row ${row.id} (user ${row.user_id})`);
        } else {
          await supabase.from('user_classes').update({ class_data: updatedClassData }).eq('id', row.id);
          console.log(`  [UPDATED] user_classes row ${row.id}`);
        }
      }
    }
  }

  // 2. Update class_code_registry table
  const { data: registryRows } = await supabase.from('class_code_registry').select('id, class_code, class_data');
  if (registryRows) {
    for (const row of registryRows) {
      const { updated, data: updatedClassData } = updateClassDataJson(row.class_data, migrationMap);
      if (updated) {
        totalUpdated++;
        if (isDryRun) {
          console.log(`  [DRY-RUN] Would update class_code_registry row for code ${row.class_code}`);
        } else {
          await supabase.from('class_code_registry').update({ class_data: updatedClassData }).eq('id', row.id);
          console.log(`  [UPDATED] class_code_registry row for code ${row.class_code}`);
        }
      }
    }
  }

  // 3. Update class_invites table
  const { data: inviteRows } = await supabase.from('class_invites').select('id, class_data');
  if (inviteRows) {
    for (const row of inviteRows) {
      const { updated, data: updatedClassData } = updateClassDataJson(row.class_data, migrationMap);
      if (updated) {
        totalUpdated++;
        if (isDryRun) {
          console.log(`  [DRY-RUN] Would update class_invites row ${row.id}`);
        } else {
          await supabase.from('class_invites').update({ class_data: updatedClassData }).eq('id', row.id);
          console.log(`  [UPDATED] class_invites row ${row.id}`);
        }
      }
    }
  }

  return totalUpdated;
}

async function run() {
  console.log(`\n======================================================`);
  console.log(` Citadel Note Storage Migration`);
  console.log(` Mode: ${isDryRun ? 'DRY-RUN (Simulated)' : '🔴 LIVE EXECUTION'}`);
  console.log(` Target Bucket: 'notes' (private)`);
  console.log(` Source Bucket: 'avatars' (public)`);
  console.log(`======================================================\n`);

  console.log('🔍 Scanning avatars bucket for note files in {userId}/scans/ ...');
  const migrations = await findLegacyNoteFiles();

  console.log(`Found ${migrations.length} note file(s) across user folders.\n`);

  if (migrations.length === 0) {
    console.log('✅ No legacy note files found in avatars/scans. Everything is up to date.');
    return;
  }

  let copiedCount = 0;
  let deletedCount = 0;

  for (const item of migrations) {
    console.log(`📄 File: ${item.fileName}`);
    console.log(`   Source: avatars/${item.oldPath}`);
    console.log(`   Destination: notes/${item.newPath}`);

    if (isDryRun) {
      console.log(`   [DRY-RUN] Would copy to notes/${item.newPath}`);
      console.log(`   [DRY-RUN] Would delete old copy avatars/${item.oldPath} after verification\n`);
      copiedCount++;
      deletedCount++;
      continue;
    }

    try {
      // 1. Download from avatars
      const { data: fileData, error: downloadError } = await supabase.storage
        .from('avatars')
        .download(item.oldPath);

      if (downloadError || !fileData) {
        console.error(`   ❌ Failed to download ${item.oldPath}:`, downloadError?.message);
        continue;
      }

      // 2. Upload to notes
      const fileExt = item.fileName.split('.').pop()?.toLowerCase();
      const contentType = fileExt === 'png' ? 'image/png' : 'image/jpeg';
      const arrayBuffer = await fileData.arrayBuffer();

      const { error: uploadError } = await supabase.storage
        .from('notes')
        .upload(item.newPath, arrayBuffer, {
          contentType,
          upsert: true,
        });

      if (uploadError) {
        console.error(`   ❌ Failed to upload to notes/${item.newPath}:`, uploadError.message);
        continue;
      }

      // 3. Verify destination object exists before deleting source
      const { data: verifyList, error: verifyError } = await supabase.storage
        .from('notes')
        .list(item.userId, { search: item.fileName });

      const verified = verifyList && verifyList.some((f) => f.name === item.fileName);
      if (verifyError || !verified) {
        console.error(`   ❌ Verification failed: ${item.newPath} not found in destination bucket. Keeping source.`);
        continue;
      }

      copiedCount++;
      console.log(`   ✅ Copied and verified in notes/${item.newPath}`);

      // 4. Delete old copy only after verified copy
      const { error: deleteError } = await supabase.storage
        .from('avatars')
        .remove([item.oldPath]);

      if (deleteError) {
        console.warn(`   ⚠️ Could not delete old copy avatars/${item.oldPath}:`, deleteError.message);
      } else {
        deletedCount++;
        console.log(`   🗑️ Deleted old copy from avatars/${item.oldPath}\n`);
      }
    } catch (e: any) {
      console.error(`   ❌ Error processing ${item.oldPath}:`, e.message || e);
    }
  }

  console.log('🔄 Checking database rows for legacy public URL references...');
  const dbUpdatedCount = await migrateDatabaseReferences(migrations);

  console.log(`\n======================================================`);
  console.log(` Migration Summary:`);
  console.log(`   Mode: ${isDryRun ? 'DRY-RUN' : 'LIVE'}`);
  console.log(`   Files scanned: ${migrations.length}`);
  console.log(`   Files copied to 'notes': ${copiedCount}`);
  console.log(`   Old copies deleted from 'avatars': ${deletedCount}`);
  console.log(`   Database rows updated: ${dbUpdatedCount}`);
  if (isDryRun) {
    console.log(`\n💡 To execute this migration for real, add the --execute flag:`);
    console.log(`   SUPABASE_URL="..." SUPABASE_SERVICE_ROLE_KEY="..." npx ts-node scripts/migrate-notes-to-private.ts --execute`);
  } else {
    console.log(`\n🎉 Migration completed successfully!`);
  }
  console.log(`======================================================\n`);
}

run().catch((err) => {
  console.error('Fatal migration error:', err);
  process.exit(1);
});

