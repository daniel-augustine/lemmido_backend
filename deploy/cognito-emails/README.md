# Cognito emails

`index.mjs` is a Cognito **Custom message** Lambda trigger. It replaces Cognito's plain
default emails with branded ones, each greeting the person by name:

| Email | When Cognito sends it | Subject |
|---|---|---|
| Sign-up code | Someone signs up on `/signup`, or asks for a new code | Confirm your email for Lemmido |
| Password reset code | "Forgot your password?" | Reset your Lemmido password |
| Helper invite | An admin adds a helper, or resends the invite | Welcome to Lemmido: set up your helper account |
| New email code | An email address is changed | Confirm your new email for Lemmido |

Anything else keeps Cognito's default text. If the Lambda ever fails, Cognito sends its
default message, so sign-up never breaks over styling.

## Preview

    node deploy/cognito-emails/preview.mjs

writes the four emails to `./cognito-email-previews/*.html` with sample codes.

## Set up (AWS console, once)

The app's AWS key can't change the user pool, so this is done by hand.

1. **Lambda → Create function**: "Author from scratch", name `lemmido-cognito-emails`,
   runtime **Node.js 22.x** (or newer), same region as the user pool (us-east-2).
2. **Code**: replace everything in the function's `index.mjs` with this folder's
   `index.mjs`, then **Deploy**. The handler stays `index.handler`.
3. **Configuration → Environment variables**:
   - `SITE_URL` = the website, e.g. `https://lemmido.com` (the invite's sign-in button links to `SITE_URL/helper/login`)
   - `TEMP_PASSWORD_DAYS` = the pool's temporary password validity (Cognito → the pool →
     Authentication methods → Password policy). 7 unless it was changed.
4. **Cognito → the user pool → Extensions → Add Lambda trigger**: trigger type
   **Messaging**, **Custom message**, choose `lemmido-cognito-emails`. The console gives
   Cognito permission to call it.
5. Test: sign up with a new email on the site, and add a test helper from the admin portal.

## Strongly recommended: send through SES

By default Cognito sends from `no-reply@verificationemail.com`, and only about 50 emails a
day, which often land in spam. In **Cognito → the pool → Messaging → Email**, switch to
**Send email with Amazon SES**, pick the verified SES identity the booking emails already
use (`SES_FROM`), and set the FROM address to e.g. `Lemmido <no-reply@yourdomain>`. SES must
be out of the sandbox to email people who haven't been verified in SES.

## Changing the emails

Edit `index.mjs`, run the preview, then paste it into the Lambda again and Deploy.
Keep `{####}` (the code or temporary password) in every message, and `{username}` in the
invite: Cognito refuses messages without them. The username is a random id, so the invite
keeps it hidden.
