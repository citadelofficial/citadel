import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from './supabase';

const REAUTH_MESSAGE = 'Please sign in again to delete your account.';

export interface DeleteAccountResult {
  success: boolean;
  step?: string;
  status?: number;
  requiresSignIn?: boolean;
  error?: string;
}

async function invokeDeleteAccountOnce(
  accessToken: string,
  attempt: number
): Promise<DeleteAccountResult> {
  const { data, error, response } = await supabase.functions.invoke('delete-account', {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (error) {
    let status: number | undefined = typeof response?.status === 'number' ? response.status : undefined;
    let parsedBody: any = null;
    let rawText = '';

    if (error instanceof FunctionsHttpError || (error as any)?.context) {
      const ctx = (error as any).context;
      if (status === undefined && typeof ctx?.status === 'number') {
        status = ctx.status;
      }
      try {
        if (ctx && typeof ctx.clone === 'function') {
          parsedBody = await ctx.clone().json();
        } else if (ctx && typeof ctx.json === 'function') {
          parsedBody = await ctx.json();
        }
      } catch {
        try {
          if (ctx && typeof ctx.text === 'function') {
            rawText = await ctx.text();
          }
        } catch {}
      }

      console.log('delete-account response:', {
        attempt,
        status,
        body: parsedBody ?? (rawText || error.message),
      });
    } else {
      console.log('delete-account response:', {
        attempt,
        status: status ?? null,
        body: error.message || error,
      });
    }

    return {
      success: false,
      status,
      step: typeof parsedBody?.step === 'string' ? parsedBody.step : undefined,
      error:
        (typeof parsedBody?.error === 'string' && parsedBody.error) ||
        rawText ||
        error.message ||
        'Account deletion failed',
    };
  }

  const status = typeof response?.status === 'number' ? response.status : 200;
  console.log('delete-account response:', {
    attempt,
    status,
    body: data,
  });

  if (!data?.success) {
    return {
      success: false,
      status,
      step: typeof data?.step === 'string' ? data.step : undefined,
      error:
        (typeof data?.error === 'string' && data.error) ||
        'Account deletion failed',
    };
  }

  return { success: true, status };
}

/**
 * Refreshes the user session, passes the Bearer token explicitly to delete-account,
 * logs status and body on every attempt, retries once on 401, and extracts
 * `{ success: false, step, error }` on failure.
 */
export async function invokeDeleteAccount(): Promise<DeleteAccountResult> {
  const { data: refreshData, error: refreshError } = await supabase.auth.refreshSession();
  const session = refreshData?.session;

  if (refreshError || !session || !session.user || !session.access_token) {
    console.log('delete-account preflight refreshSession missing session/user:', {
      error: refreshError?.message ?? 'no session',
    });
    return {
      success: false,
      step: 'auth',
      requiresSignIn: true,
      error: REAUTH_MESSAGE,
    };
  }

  const firstAttempt = await invokeDeleteAccountOnce(session.access_token, 1);
  if (firstAttempt.success || firstAttempt.status !== 401) {
    return firstAttempt;
  }

  console.log('delete-account returned 401, refreshing session and retrying once');
  const { data: retryData, error: retryRefreshError } = await supabase.auth.refreshSession();
  const retrySession = retryData?.session;

  if (retryRefreshError || !retrySession || !retrySession.user || !retrySession.access_token) {
    console.log('delete-account retry refreshSession missing session/user:', {
      error: retryRefreshError?.message ?? 'no session',
    });
    return {
      success: false,
      step: 'auth',
      status: 401,
      requiresSignIn: true,
      error: REAUTH_MESSAGE,
    };
  }

  return invokeDeleteAccountOnce(retrySession.access_token, 2);
}
