// Writes each email as an HTML file to look at in a browser, with sample values where
// Cognito would put the code, password and username.
//   node deploy/cognito-emails/preview.mjs [output folder]   (default: ./cognito-email-previews)
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { handler } from "./index.mjs";

const out = process.argv[2] || "cognito-email-previews";
mkdirSync(out, { recursive: true });

const samples = {
  "sign-up": "CustomMessage_SignUp",
  "forgot-password": "CustomMessage_ForgotPassword",
  "helper-invite": "CustomMessage_AdminCreateUser",
  "verify-email": "CustomMessage_UpdateUserAttribute",
};

for (const [name, triggerSource] of Object.entries(samples)) {
  const event = await handler({
    triggerSource,
    request: {
      userAttributes: { name: "Anu Thomas", email: "anu@example.com" },
      codeParameter: "{####}",
      usernameParameter: "{username}",
    },
    response: {},
  });
  const sample = triggerSource === "CustomMessage_AdminCreateUser" ? "Tq7#mK2p" : "482913";
  const html = event.response.emailMessage.replaceAll("{####}", sample).replaceAll("{username}", "5f3c…");
  const file = join(out, `${name}.html`);
  writeFileSync(file, html);
  console.log(`${file}  (subject: ${event.response.emailSubject}, ${html.length} chars)`);
}
