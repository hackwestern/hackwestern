export interface SendEmailOptions {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  from?: string;
  replyTo?: string;
  headers?: Record<string, string>;
  attachments?: EmailFile[];
  inlineImages?: (EmailFile & { contentId: string })[];
}

export interface EmailFile {
  filename: string;
  contentType: string;
  base64: string;
}

export interface SendEmailResult {
  data: { delivered: string[]; queued: string[]; bounced: string[] } | null;
  /** `rejected`: Mailjet answered that it did not take the email. */
  error: { message: string; rejected?: boolean } | null;
}

/** Mailjet API key + secret for the sending (sub)account. */
export interface MailjetCreds {
  apiKey: string;
  secretKey: string;
}

/**
 * HTTP Basic header for the Mailjet API. Lives here, beside MailjetCreds, so
 * both Mailjet clients (this one for v3.1 Send, mailjet-contacts.ts for the v3
 * REST contact endpoints) share one definition and the dependency runs one way.
 */
export function authHeader(creds: MailjetCreds): string {
  return `Basic ${Buffer.from(`${creds.apiKey}:${creds.secretKey}`).toString(
    "base64",
  )}`;
}

/** Subset of the Mailjet Send API v3.1 response we care about. */
interface MailjetV31Response {
  Messages?: {
    Status?: string;
    To?: { Email?: string; MessageID?: string }[];
    Errors?: { ErrorMessage?: string; ErrorCode?: string }[];
  }[];
}

/**
 * Parse an RFC 5322 display-name address ("Name <email>") into Mailjet's
 * `{ Email, Name }` object, falling back to a bare `{ Email }`.
 */
export function parseAddress(input: string): { Email: string; Name?: string } {
  const match = /^\s*(.+?)\s*<([^>]+)>\s*$/.exec(input);
  if (match?.[1] && match[2]) {
    return { Email: match[2].trim(), Name: match[1].replace(/^"|"$/g, "") };
  }
  return { Email: input.trim() };
}

/**
 * fetch, retried when the request got no answer at all ("fetch failed": a
 * dropped connection or DNS blip). An HTTP error is an answer, so it isn't
 * retried. Three tries, 1s then 2s apart. The Nov 5 RSVP reminder lost 4 of
 * 143 sends to exactly this; a plain resend worked.
 */
async function fetchWithRetry(
  url: string,
  init: RequestInit,
): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetch(url, init);
    } catch (err) {
      if (attempt >= 3) throw err;
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
}

/**
 * Sends an outbound email via the Mailjet Send API v3.1.
 * POST https://api.mailjet.com/v3.1/send — Basic auth (apiKey:secretKey).
 *
 * NOTE vs Cloudflare: Mailjet does NOT report permanent bounces synchronously
 * in the send response — a hard bounce surfaces later via Mailjet's event API /
 * suppression list. So `bounced` here is always empty; the drip's
 * send-response bounce marking (scripts/send-campaign.ts classifyResult) goes
 * quiet on Mailjet and must be replaced by a suppression sync (see the
 * migration runbook). Mailjet still auto-suppresses known-bad addresses, so no
 * mail is sent to them.
 */
export async function sendViaMailjet(
  options: SendEmailOptions,
  creds: MailjetCreds,
): Promise<SendEmailResult> {
  const recipients = (
    Array.isArray(options.to) ? options.to : [options.to]
  ).map((email) => ({ Email: email }));
  const from = parseAddress(
    options.from ?? "Hack Western Team <hello@hackwestern.com>",
  );
  try {
    const response = await fetchWithRetry("https://api.mailjet.com/v3.1/send", {
      method: "POST",
      headers: {
        Authorization: authHeader(creds),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        Messages: [
          {
            From: from,
            To: recipients,
            Subject: options.subject,
            HTMLPart: options.html,
            TextPart: options.text ?? options.html.replace(/<[^>]*>?/gm, ""),
            ...(options.replyTo ? { ReplyTo: { Email: options.replyTo } } : {}),
            ...(options.headers ? { Headers: options.headers } : {}),
            ...(options.attachments
              ? {
                  Attachments: options.attachments.map((a) => ({
                    ContentType: a.contentType,
                    Filename: a.filename,
                    Base64Content: a.base64,
                  })),
                }
              : {}),
            ...(options.inlineImages
              ? {
                  InlinedAttachments: options.inlineImages.map((a) => ({
                    ContentType: a.contentType,
                    Filename: a.filename,
                    ContentID: a.contentId,
                    Base64Content: a.base64,
                  })),
                }
              : {}),
          },
        ],
      }),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      console.error("Mailjet API Error:", response.status, errorBody);
      return {
        data: null,
        error: {
          message: `Mailjet API error ${response.status}: ${errorBody}`,
          rejected: response.status < 500,
        },
      };
    }

    const resData = (await response.json()) as MailjetV31Response;
    const message = resData.Messages?.[0];

    // Per-message failure surfaces as Status:"error" (HTTP is still 200).
    if (!message || message.Status !== "success") {
      const reason =
        message?.Errors?.[0]?.ErrorMessage ?? "Mailjet send failed";
      console.error("Mailjet send rejected:", message?.Errors);
      return {
        data: null,
        error: { message: reason, rejected: message?.Status === "error" },
      };
    }

    const delivered = (message.To ?? [])
      .map((t) => t.Email ?? "")
      .filter(Boolean);
    return { data: { delivered, queued: [], bounced: [] }, error: null };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.error("Mailjet Fetch Error:", reason);
    return { data: null, error: { message: reason } };
  }
}
