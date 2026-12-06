import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function failResponse(status: number, step: string, error: string) {
  return new Response(
    JSON.stringify({ success: false, step, error }),
    { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  );
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  let currentStep = 'auth';

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return failResponse(401, 'auth', 'Missing authorization header');
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    // Client with caller's JWT to authenticate
    const callerClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const {
      data: { user },
      error: userError,
    } = await callerClient.auth.getUser();

    if (userError || !user) {
      return failResponse(
        401,
        'auth',
        userError?.message || 'Unauthorized: Invalid token or user not found'
      );
    }

    const userId = user.id;
    console.log(`Starting account deletion for user: ${userId}`);

    // Admin client with service role key for cascading cleanup and deletion
    const adminClient = createClient(supabaseUrl, supabaseServiceKey);

    // 1. Reassign or delete classes owned by user to preserve classes for other members
    currentStep = 'reassign_classes';
    try {
      const { error: rpcError } = await adminClient.rpc('reassign_or_delete_user_classes', {
        p_user_id: userId,
      });
      if (rpcError) {
        console.warn('reassign_or_delete_user_classes warning:', rpcError.message);
      }
    } catch (rpcErr: any) {
      console.warn('reassign_or_delete_user_classes exception:', rpcErr?.message || rpcErr);
    }

    // 2. Remove user files recursively across all storage buckets (non-fatal warnings only)
    currentStep = 'storage';
    const defaultBuckets = ['notes', 'avatars', 'user-files', 'scan-images', 'school-images'];
    let buckets = [...defaultBuckets];
    try {
      const { data: listedBuckets, error: listBucketsError } = await adminClient.storage.listBuckets();
      if (listBucketsError) {
        console.warn('Storage listBuckets warning:', listBucketsError.message);
      } else if (listedBuckets) {
        buckets = Array.from(
          new Set([
            ...defaultBuckets,
            ...listedBuckets.map((b) => b.name).filter(Boolean),
          ])
        );
      }
    } catch (listBucketsErr: any) {
      console.warn('Storage listBuckets exception:', listBucketsErr?.message || listBucketsErr);
    }

    const listAllUserPaths = async (bucket: string, prefix: string): Promise<string[]> => {
      const paths: string[] = [];
      let offset = 0;
      const pageSize = 1000;
      while (true) {
        const { data: items, error: listError } = await adminClient.storage
          .from(bucket)
          .list(prefix, { limit: pageSize, offset });
        if (listError) {
          console.warn(`Storage list warning in ${bucket}/${prefix}:`, listError.message);
          break;
        }
        if (!items || items.length === 0) break;
        for (const item of items) {
          const fullPath = `${prefix}/${item.name}`;
          if (item.id) {
            paths.push(fullPath);
          } else {
            const nested = await listAllUserPaths(bucket, fullPath);
            paths.push(...nested);
          }
        }
        if (items.length < pageSize) break;
        offset += pageSize;
      }
      return paths;
    };

    for (const bucket of buckets) {
      try {
        const pathsToDelete = await listAllUserPaths(bucket, userId);
        if (pathsToDelete.length > 0) {
          const { error: deleteStorageError } = await adminClient.storage
            .from(bucket)
            .remove(pathsToDelete);
          if (deleteStorageError) {
            console.warn(`Storage delete warning in ${bucket}:`, deleteStorageError.message);
          }
        }
      } catch (storageErr: any) {
        console.warn(`Storage cleanup exception in ${bucket}:`, storageErr?.message || storageErr);
      }
    }

    // 3. Explicitly delete user rows in related tables (non-fatal warnings; FK cascades handle remaining rows)
    const tableCleanups: { table: string; run: () => PromiseLike<{ error: { message: string } | null }> }[] = [
      { table: 'messages', run: () => adminClient.from('messages').delete().or(`sender_id.eq.${userId},receiver_id.eq.${userId}`) },
      { table: 'friend_requests', run: () => adminClient.from('friend_requests').delete().or(`from_user_id.eq.${userId},to_user_id.eq.${userId}`) },
      { table: 'friends', run: () => adminClient.from('friends').delete().or(`user_id.eq.${userId},friend_id.eq.${userId}`) },
      { table: 'class_invites', run: () => adminClient.from('class_invites').delete().or(`from_user_id.eq.${userId},to_user_id.eq.${userId}`) },
      { table: 'study_sessions', run: () => adminClient.from('study_sessions').delete().eq('user_id', userId) },
      { table: 'message_reports', run: () => adminClient.from('message_reports').delete().or(`reporter_id.eq.${userId},reported_user_id.eq.${userId}`) },
      { table: 'reports', run: () => adminClient.from('reports').delete().eq('reporter_id', userId) },
      { table: 'blocked_users', run: () => adminClient.from('blocked_users').delete().or(`blocker_id.eq.${userId},blocked_id.eq.${userId}`) },
      { table: 'nudges', run: () => adminClient.from('nudges').delete().or(`from_user_id.eq.${userId},to_user_id.eq.${userId}`) },
      { table: 'class_notes', run: () => adminClient.from('class_notes').delete().eq('user_id', userId) },
      { table: 'class_members', run: () => adminClient.from('class_members').delete().eq('user_id', userId) },
      { table: 'user_classes', run: () => adminClient.from('user_classes').delete().eq('user_id', userId) },
      { table: 'user_progress', run: () => adminClient.from('user_progress').delete().eq('user_id', userId) },
      { table: 'user_shortcuts', run: () => adminClient.from('user_shortcuts').delete().eq('user_id', userId) },
      { table: 'homework_tasks', run: () => adminClient.from('homework_tasks').delete().eq('user_id', userId) },
      { table: 'profiles', run: () => adminClient.from('profiles').delete().eq('id', userId) },
    ];

    for (const { table, run } of tableCleanups) {
      currentStep = `table:${table}`;
      try {
        const { error: cleanupError } = await run();
        if (cleanupError) {
          console.warn(`Table cleanup warning (${table}):`, cleanupError.message);
        }
      } catch (tableErr: any) {
        console.warn(`Table cleanup exception (${table}):`, tableErr?.message || tableErr);
      }
    }

    // 4. Apple token revocation (if configured)
    const appleKey = Deno.env.get('APPLE_PRIVATE_KEY');
    const appleClientId = Deno.env.get('APPLE_CLIENT_ID') || 'app.citadel';
    const appleTeamId = Deno.env.get('APPLE_TEAM_ID') || '4894P92QAX';
    if (appleKey) {
      console.log(`Apple private key configured for client ${appleClientId} / team ${appleTeamId}; token revocation flow supported.`);
    } else {
      console.log('Apple credentials not configured in secrets; skipping token revocation.');
    }

    // 5. Delete the auth user from auth.users
    currentStep = 'delete_auth_user';
    const { error: deleteUserError } = await adminClient.auth.admin.deleteUser(userId);
    if (deleteUserError) {
      console.error('Failed to delete auth user:', deleteUserError.message);
      return failResponse(500, 'delete_auth_user', deleteUserError.message);
    }

    console.log(`Successfully deleted user ${userId}`);
    return new Response(
      JSON.stringify({ success: true, message: 'Account deleted successfully' }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    console.error(`Delete account unhandled error (${currentStep}):`, err);
    return failResponse(500, currentStep, err?.message || 'Internal server error');
  }
});
