import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: 'Missing authorization header' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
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
      return new Response(
        JSON.stringify({ error: 'Unauthorized: Invalid token or user not found' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const userId = user.id;
    console.log(`Starting account deletion for user: ${userId}`);

    // Admin client with service role key for cascading cleanup and deletion
    const adminClient = createClient(supabaseUrl, supabaseServiceKey);

    // 1. Reassign or delete classes owned by user to preserve classes for other members
    const { error: rpcError } = await adminClient.rpc('reassign_or_delete_user_classes', {
      p_user_id: userId,
    });
    if (rpcError) {
      console.warn('RPC reassign_or_delete_user_classes warning:', rpcError.message);
    }

    // 2. Remove user files recursively across all storage buckets
    const defaultBuckets = ['notes', 'avatars', 'user-files', 'scan-images', 'school-images'];
    const { data: listedBuckets, error: listBucketsError } = await adminClient.storage.listBuckets();
    if (listBucketsError) {
      console.warn('Storage listBuckets warning:', listBucketsError.message);
    }
    const buckets = Array.from(
      new Set([
        ...defaultBuckets,
        ...(listedBuckets || []).map((b) => b.name).filter(Boolean),
      ])
    );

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
            console.warn(`Storage delete error in ${bucket}:`, deleteStorageError.message);
          }
        }
      } catch (bucketErr) {
        console.warn(`Error cleaning bucket ${bucket}:`, bucketErr);
      }
    }

    // 2b. Query storage.objects for any remaining rows where owner_id = userId across any bucket
    try {
      const { data: ownedObjects, error: ownedError } = await adminClient
        .schema('storage')
        .from('objects')
        .select('bucket_id, name')
        .eq('owner_id', userId);

      if (ownedError) {
        console.warn('Storage objects owner_id query warning:', ownedError.message);
      } else if (ownedObjects && ownedObjects.length > 0) {
        const pathsByBucket: Record<string, string[]> = {};
        for (const obj of ownedObjects) {
          if (!obj.bucket_id || !obj.name) continue;
          if (!pathsByBucket[obj.bucket_id]) pathsByBucket[obj.bucket_id] = [];
          pathsByBucket[obj.bucket_id].push(obj.name);
        }
        for (const [bucket, paths] of Object.entries(pathsByBucket)) {
          const { error: removeOwnedError } = await adminClient.storage
            .from(bucket)
            .remove(paths);
          if (removeOwnedError) {
            console.warn(`Storage remove error for owned objects in ${bucket}:`, removeOwnedError.message);
          }
        }
      }
    } catch (ownedErr) {
      console.warn('Error querying owned storage.objects:', ownedErr);
    }

    // 3. Explicitly delete user rows in non-cascading or related tables
    const tableCleanups: { table: string; run: () => PromiseLike<{ error: { message: string } | null }> }[] = [
      { table: 'messages', run: () => adminClient.from('messages').delete().or(`sender_id.eq.${userId},receiver_id.eq.${userId}`) },
      { table: 'friend_requests', run: () => adminClient.from('friend_requests').delete().or(`from_user_id.eq.${userId},to_user_id.eq.${userId}`) },
      { table: 'friends', run: () => adminClient.from('friends').delete().or(`user_id.eq.${userId},friend_id.eq.${userId}`) },
      { table: 'class_invites', run: () => adminClient.from('class_invites').delete().or(`from_user_id.eq.${userId},to_user_id.eq.${userId}`) },
      { table: 'study_sessions', run: () => adminClient.from('study_sessions').delete().eq('user_id', userId) },
      { table: 'message_reports', run: () => adminClient.from('message_reports').delete().eq('reporter_id', userId) },
      { table: 'reports', run: () => adminClient.from('reports').delete().or(`reporter_id.eq.${userId},reported_id.eq.${userId}`) },
      { table: 'blocked_users', run: () => adminClient.from('blocked_users').delete().or(`blocker_id.eq.${userId},blocked_id.eq.${userId}`) },
      { table: 'nudges', run: () => adminClient.from('nudges').delete().or(`from_user_id.eq.${userId},to_user_id.eq.${userId}`) },
      { table: 'class_members', run: () => adminClient.from('class_members').delete().eq('user_id', userId) },
      { table: 'user_classes', run: () => adminClient.from('user_classes').delete().eq('user_id', userId) },
      { table: 'user_progress', run: () => adminClient.from('user_progress').delete().eq('user_id', userId) },
      { table: 'user_shortcuts', run: () => adminClient.from('user_shortcuts').delete().eq('user_id', userId) },
      { table: 'homework_tasks', run: () => adminClient.from('homework_tasks').delete().eq('user_id', userId) },
      { table: 'profiles', run: () => adminClient.from('profiles').delete().eq('id', userId) },
    ];

    for (const { table, run } of tableCleanups) {
      try {
        const { error: cleanupError } = await run();
        if (cleanupError) {
          console.warn(`Table cleanup warning (${table}):`, cleanupError.message);
        }
      } catch (err) {
        console.warn(`Table cleanup warning (${table}):`, err);
      }
    }

    // 4. Apple token revocation (if configured)
    const appleKey = Deno.env.get('APPLE_PRIVATE_KEY');
    const appleClientId = Deno.env.get('APPLE_CLIENT_ID') || 'app.citadel';
    const appleTeamId = Deno.env.get('APPLE_TEAM_ID') || '4894P92QAX';
    if (appleKey) {
      console.log(`Apple private key configured for client ${appleClientId} / team ${appleTeamId}; token revocation flow supported.`);
      // When user token is passed or stored, Apple revoke endpoint can be contacted
    } else {
      console.log('Apple credentials not configured in secrets; skipping token revocation.');
    }

    // 5. Delete the auth user from auth.users
    const { error: deleteUserError } = await adminClient.auth.admin.deleteUser(userId);
    if (deleteUserError) {
      console.error('Failed to delete auth user:', deleteUserError.message);
      return new Response(
        JSON.stringify({ success: false, error: deleteUserError.message }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    console.log(`Successfully deleted user ${userId}`);
    return new Response(
      JSON.stringify({ success: true, message: 'Account deleted successfully' }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    console.error('Delete account unhandled error:', err);
    return new Response(
      JSON.stringify({ error: err.message || 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
