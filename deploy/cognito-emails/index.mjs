// Cognito "Custom message" Lambda trigger: the emails Cognito sends itself, in
// Lemmido's style. One file, no dependencies, so it can be pasted into the Lambda
// console as is. Setup: README.md next to this file.
//
// Cognito puts the code (or temporary password) where `{####}` is, and the username
// where `{username}` is, after this returns. Both must stay in the message: Cognito
// rejects a message without its placeholders.
//
// Environment:
//   SITE_URL             the web app, e.g. https://lemmido.com (links to the login pages)
//   TEMP_PASSWORD_DAYS   how long an invite's temporary password works (the pool's
//                        setting, 7 by default)

const BRAND = "#872e7c";
const INK = "#2b2f44";
const BODY = "#555a66";
const MUTED = "#7b7f8a";
const SOFT = "#f3e4f1";

function escapeHtml(text) {
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function site() {
  return (process.env.SITE_URL || "https://lemmido.com").replace(/\/+$/, "");
}

// First name for the greeting, or nothing when the name is missing or looks like an id
function firstName(attributes) {
  const name = (attributes?.name || "").trim();
  if (!name || /^[0-9a-f-]{32,36}$/i.test(name)) return "";
  return name.split(/\s+/)[0];
}

function greeting(attributes) {
  const name = firstName(attributes);
  return name ? `Hi ${escapeHtml(name)},` : "Hello,";
}

// The code or password, big and easy to copy
function codeBox(code, label) {
  return `
<p style="margin:0 0 8px;color:${MUTED};font-size:13px;text-transform:uppercase;letter-spacing:.06em">${label}</p>
<div style="margin:0 0 24px;padding:16px 20px;border-radius:10px;background:${SOFT};color:${INK};font-family:'SFMono-Regular',Consolas,'Liberation Mono',monospace;font-size:28px;font-weight:700;letter-spacing:.12em;text-align:center">${code}</div>`;
}

function button(href, label) {
  return `
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px"><tr><td style="border-radius:8px;background:${BRAND}">
<a href="${escapeHtml(href)}" style="display:inline-block;padding:12px 24px;color:#ffffff;font-size:15px;font-weight:600;text-decoration:none">${label}</a>
</td></tr></table>`;
}

function paragraph(html) {
  return `<p style="margin:0 0 16px;color:${BODY};font-size:15px;line-height:1.6">${html}</p>`;
}

// The frame every email shares: wordmark, white card, footer. `preheader` is the line
// inboxes show next to the subject.
function layout({ preheader, title, content, footer }) {
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#f6f6f8">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f6f8"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;font-family:Inter,Arial,Helvetica,sans-serif">
<tr><td style="padding:0 4px 16px">
<span style="color:${BRAND};font-size:24px;font-weight:800;letter-spacing:-.02em">Lemmido</span>
<span style="color:${MUTED};font-size:13px">&nbsp;·&nbsp;Your friend in your hometown</span>
</td></tr>
<tr><td style="padding:32px;border-radius:14px;background:#ffffff;border-top:4px solid ${BRAND}">
<h1 style="margin:0 0 20px;color:${INK};font-size:22px;line-height:1.3">${escapeHtml(title)}</h1>
${content}
</td></tr>
<tr><td style="padding:20px 4px 0;color:${MUTED};font-size:12px;line-height:1.6">
${footer}<br>
Lemmido · Thiruvalla, Kerala · <a href="${escapeHtml(site())}" style="color:${MUTED}">${escapeHtml(site().replace(/^https?:\/\//, ""))}</a>
</td></tr>
</table>
</td></tr></table>
</body></html>`;
}

const NOT_YOU = "If you didn't ask for this, you can ignore this email. Nothing changes without the code.";

// Sign-up confirmation (and "send a new code")
function signUp(event) {
  const code = event.request.codeParameter;
  return {
    subject: "Confirm your email for Lemmido",
    html: layout({
      preheader: "Your Lemmido confirmation code is inside. It works for 24 hours.",
      title: "Confirm your email",
      content: [
        paragraph(greeting(event.request.userAttributes)),
        paragraph("Thanks for signing up with Lemmido. Enter this code on the sign-up page to finish creating your account."),
        codeBox(code, "Your confirmation code"),
        paragraph("The code works for 24 hours. Once you're in, you can book companions, drivers, hospital visits and more for your family in Thiruvalla."),
      ].join("\n"),
      footer: NOT_YOU,
    }),
  };
}

function forgotPassword(event) {
  const code = event.request.codeParameter;
  return {
    subject: "Reset your Lemmido password",
    html: layout({
      preheader: "Your password reset code is inside. It works for 1 hour.",
      title: "Reset your password",
      content: [
        paragraph(greeting(event.request.userAttributes)),
        paragraph("We got a request to reset the password for your Lemmido account. Enter this code where you asked for it, then choose a new password."),
        codeBox(code, "Your reset code"),
        paragraph("The code works for 1 hour."),
      ].join("\n"),
      footer: "If you didn't ask to reset your password, you can ignore this email. Your password stays the same.",
    }),
  };
}

// An admin added a helper (or resent their invite): their temporary password
function invite(event) {
  const attributes = event.request.userAttributes || {};
  const days = Number(process.env.TEMP_PASSWORD_DAYS) || 7;
  const login = `${site()}/helper/login`;
  const email = attributes.email ? escapeHtml(attributes.email) : "this email address";
  return {
    subject: "Welcome to Lemmido: set up your helper account",
    html: layout({
      preheader: "Your helper account is ready. Sign in with your email and this temporary password.",
      title: "Welcome to the Lemmido team",
      content: [
        paragraph(greeting(attributes)),
        paragraph("You've been added as a Lemmido helper. Sign in to the helper portal to see your jobs and update their progress as you go."),
        `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px;font-size:15px">
<tr><td style="padding:4px 16px 4px 0;color:${MUTED}">Email</td><td style="padding:4px 0;color:${INK};font-weight:600">${email}</td></tr>
</table>`,
        codeBox(event.request.codeParameter, "Temporary password"),
        button(login, "Sign in to the helper portal"),
        paragraph(`The first time you sign in, you'll choose your own password. This temporary password works for ${days} days; after that, ask your Lemmido admin to send a new invite.`),
        // Cognito requires the username in an invite. People sign in with their email,
        // and the username is a random id, so it's kept out of sight.
        `<span style="display:none">${event.request.usernameParameter}</span>`,
      ].join("\n"),
      footer: "You're getting this because a Lemmido admin added you as a helper. If that's a mistake, you can ignore this email.",
    }),
  };
}

// A changed email address being confirmed
function verifyEmail(event) {
  const code = event.request.codeParameter;
  return {
    subject: "Confirm your new email for Lemmido",
    html: layout({
      preheader: "Your confirmation code is inside.",
      title: "Confirm your email address",
      content: [
        paragraph(greeting(event.request.userAttributes)),
        paragraph("Enter this code to confirm this email address for your Lemmido account."),
        codeBox(code, "Your confirmation code"),
      ].join("\n"),
      footer: NOT_YOU,
    }),
  };
}

const MESSAGES = {
  CustomMessage_SignUp: signUp,
  CustomMessage_ResendCode: signUp,
  CustomMessage_ForgotPassword: forgotPassword,
  CustomMessage_AdminCreateUser: invite,
  CustomMessage_UpdateUserAttribute: verifyEmail,
  CustomMessage_VerifyUserAttribute: verifyEmail,
};

export const handler = async (event) => {
  const make = MESSAGES[event.triggerSource];
  // Anything else (e.g. sign-in codes) keeps Cognito's own message
  if (!make) return event;
  try {
    const { subject, html } = make(event);
    event.response.emailSubject = subject;
    event.response.emailMessage = html;
  } catch (error) {
    // Never block a sign-up over styling: Cognito sends its default message instead
    console.error("custom message failed, using Cognito's default:", error);
  }
  return event;
};
