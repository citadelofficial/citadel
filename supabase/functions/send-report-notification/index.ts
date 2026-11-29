const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const payload = await req.json().catch(() => ({}));
    console.log('Received report notification payload:', JSON.stringify(payload));

    // Support both Supabase Webhook payload format and direct function invoke format
    const record = payload.record || payload;
    const table = payload.table || (record.reported_user_id ? 'message_reports' : 'reports');

    const reporterId = record.reporter_id || 'Unknown';
    const reportedId = record.reported_id || record.reported_user_id || 'N/A';
    const reason = record.reason || record.report_reason || 'Unspecified';
    const contentType = record.content_type || (table === 'message_reports' ? 'message' : 'general');
    const contentText = record.content_text || record.message_text || 'N/A';
    const createdAt = record.created_at || new Date().toISOString();

    const mailgunApiKey = Deno.env.get('MAILGUN_API_KEY');
    const mailgunDomain = Deno.env.get('MAILGUN_DOMAIN') || 'mg.mycitadel.us';
    const recipientEmail = 'my.citadel.official@gmail.com';

    if (!mailgunApiKey) {
      console.warn('MAILGUN_API_KEY is not set in Supabase secrets. Email skipped.');
      return new Response(
        JSON.stringify({
          success: true,
          emailSent: false,
          message: 'Report logged, but email skipped because MAILGUN_API_KEY is not configured yet.',
        }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const emailSubject = `[Citadel Safety Alert] New ${contentType} report submitted`;
    const emailBody = `A new user report has been submitted on Citadel.

Report Details:
----------------------------------------
Table: ${table}
Content Type: ${contentType}
Reason: ${reason}
Reporter User ID: ${reporterId}
Reported User ID: ${reportedId}
Content Snippet / Text:
${contentText}
Timestamp: ${createdAt}

Please review this report within 24 hours in accordance with Citadel's zero-tolerance safety policy.
`;

    const form = new URLSearchParams();
    form.append('from', `Citadel Safety <safety@${mailgunDomain}>`);
    form.append('to', recipientEmail);
    form.append('subject', emailSubject);
    form.append('text', emailBody);

    const authHeader = 'Basic ' + btoa(`api:${mailgunApiKey}`);
    const mailgunResponse = await fetch(`https://api.mailgun.net/v3/${mailgunDomain}/messages`, {
      method: 'POST',
      headers: {
        'Authorization': authHeader,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    });

    if (!mailgunResponse.ok) {
      const errText = await mailgunResponse.text();
      console.error(`Mailgun error (${mailgunResponse.status}):`, errText);
      return new Response(
        JSON.stringify({ success: false, error: `Mailgun error: ${errText}` }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const mgResult = await mailgunResponse.json();
    console.log('Mailgun email sent successfully:', mgResult);

    return new Response(
      JSON.stringify({ success: true, emailSent: true, mailgun: mgResult }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    console.error('Unhandled error in send-report-notification:', err);
    return new Response(
      JSON.stringify({ error: err.message || 'Internal server error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
