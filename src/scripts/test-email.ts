/** Usage: npm run test:email -- [recipient]. Without a recipient the test goes to SMTP_USER itself. */
import { env } from '../config/env';
import { mailEnabled, sendMail, verifyMailer } from '../config/mailer';

const to = process.argv[2] ?? env.SMTP_USER;
if (!mailEnabled || !to) { console.error('SMTP_USER / SMTP_PASS are empty in backend/.env'); process.exit(1); }
(async () => {
try {
  await verifyMailer();
  console.log(`SMTP login OK (${env.SMTP_HOST}:${env.SMTP_PORT} as ${env.SMTP_USER})`);
  const r = await sendMail({
    to,
    subject: 'BrightMinds: test email',
    text: 'Salam! Bu BrightMinds platformasından test məktubudur. SMTP ayarları düzgün işləyir.',
    html: '<p>Salam!</p><p>Bu <b>BrightMinds</b> platformasından test məktubudur. SMTP ayarları düzgün işləyir.</p>',
  });
  console.log(`Sent to ${to}`, r);
} catch (e) {
  console.error('FAILED:', (e as Error).message);
  process.exit(1);
}
})();
