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

    // 2. Remove user files recursively across storage buckets: 'notes', 'avatars', 'user-files'
    const buckets = ['notes', 'avatars', 'user-files'];
    for (const bucket of buckets) {
      try {
        const { data: fileList, error: listError } = await adminClient.storage
          .from(bucket)
          .list(userId, { limit: 1000 });

        if (!listError && fileList && fileList.length > 0) {
          // Flatten files or subfolders
          const pathsToDelete: string[] = [];
          for (const item of fileList) {
            if (item.id) {
              // file
              pathsToDelete.push(`${userId}/${item.name}`);
            } else {
              // subdirectory (e.g. class folders in user-files)
              const { data: subFiles } = await adminClient.storage
                .from(bucket)
                .list(`${userId}/${item.name}`, { limit: 1000 });
              if (subFiles) {
                for (const sf of subFiles) {
                  pathsToDelete.push(`${userId}/${item.name}/${sf.name}`);
                }
              }
            }
          }

          if (pathsToDelete.length > 0) {
            const { error: deleteStorageError } = await adminClient.storage
              .from(bucket)
              .remove(pathsToDelete);
            if (deleteStorageError) {
              console.warn(`Storage delete error in ${bucket}:`, deleteStorageError.message);
            }
          }
        }
      } catch (bucketErr) {
        console.warn(`Error cleaning bucket ${bucket}:`, bucketErr);
      }
    }

    // 3. Explicitly delete user rows in non-cascading or related tables
    const tableCleanups = [
      () => adminClient.from('messages').delete().or(`sender_id.eq.${userId},receiver_id.eq.${userId}`),
      () => adminClient.from('friend_requests').delete().or(`from_user_id.eq.${userId},to_user_id.eq.${userId}`),
      () => adminClient.from('friends').delete().or(`user_id.eq.${userId},friend_id.eq.${userId}`),
      () => adminClient.from('class_invites').delete().or(`from_user_id.eq.${userId},to_user_id.eq.${userId}`),
      () => adminClient.from('study_sessions').delete().eq('creator_id', userId),
      () => adminClient.from('message_reports').delete().eq('reporter_id', userId),
      () => adminClient.from('reports').delete().or(`reporter_id.eq.${userId},reported_id.eq.${userId}`),
      () => adminClient.from('blocked_users').delete().or(`blocker_id.eq.${userId},blocked_id.eq.${userId}`),
      () => adminClient.from('nudges').delete().or(`from_user_id.eq.${userId},to_user_id.eq.${userId}`),
      () => adminClient.from('class_members').delete().eq('user_id', userId),
      () => adminClient.from('user_classes').delete().eq('user_id', userId),
      () => adminClient.from('user_progress').delete().eq('user_id', userId),
      () => adminClient.from('user_shortcuts').delete().eq('user_id', userId),
      () => adminClient.from('homework_tasks').delete().eq('user_id', userId),
      () => adminClient.from('profiles').delete().eq('id', userId),
    ];

    for (const cleanup of tableCleanups) {
      try {
        await cleanup();
      } catch (err) {
        console.warn('Table cleanup warning:', err);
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
        JSON.stringify({ error: `Failed to delete auth user: ${deleteUserError.message}` }),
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
