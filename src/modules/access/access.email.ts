import type { UserProfile } from '@brightminds/shared';
import { appUrl } from '../../config/env';
import type { Mail } from '../../config/mailer';

type Locale = UserProfile['locale'];
const TEXT: Record<Locale, { subject: string; hello: (n: string) => string; body: string; button: string; ignore: string }> = {
  az: {
    subject: 'Bright Minds: hesabınız aktivdir',
    hello: (n) => `Salam, ${n}!`,
    body: 'Hesabınız administrator tərəfindən təsdiqləndi. Artıq platformaya daxil ola bilərsiniz.',
    button: 'Daxil ol',
    ignore: 'Bu qeydiyyatı siz etməmisinizsə, bu məktubu nəzərə almayın.',
  },
  en: {
    subject: 'Bright Minds: your account is active',
    hello: (n) => `Hello, ${n}!`,
    body: 'An administrator has approved your account. You can now sign in to the platform.',
    button: 'Sign in',
    ignore: "If you didn't create this account, you can ignore this email.",
  },
  ru: {
    subject: 'Bright Minds: ваш аккаунт активирован',
    hello: (n) => `Здравствуйте, ${n}!`,
    body: 'Администратор подтвердил ваш аккаунт. Теперь вы можете войти на платформу.',
    button: 'Войти',
    ignore: 'Если вы не регистрировались, просто проигнорируйте это письмо.',
  },
  tr: {
    subject: 'Bright Minds: hesabınız aktif',
    hello: (n) => `Merhaba, ${n}!`,
    body: 'Hesabınız yönetici tarafından onaylandı. Artık platforma giriş yapabilirsiniz.',
    button: 'Giriş yap',
    ignore: 'Bu kaydı siz yapmadıysanız bu e-postayı dikkate almayın.',
  },
};

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** "Your account is active, you can sign in" in the user's own language (plain text + simple HTML). */
export function accountApprovedMail(user: Pick<UserProfile, 'displayName' | 'locale'> & { email: string }): Mail {
  const t = TEXT[user.locale] ?? TEXT.az;
  const login = `${appUrl}/login`;
  const name = user.displayName; // the user typed it: escaped for HTML below
  return {
    to: user.email,
    subject: t.subject,
    text: `${t.hello(name)}\n\n${t.body}\n\n${t.button}: ${login}\n\n${t.ignore}\n\nBright Minds Academy`,
    html: `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#1e1b4b">
  <h2 style="margin:0 0 16px;color:#4f46e5">Bright Minds Academy</h2>
  <p style="font-size:16px;margin:0 0 12px">${escapeHtml(t.hello(name))}</p>
  <p style="font-size:16px;line-height:1.5;margin:0 0 24px">${t.body}</p>
  <p style="margin:0 0 24px"><a href="${login}" style="display:inline-block;background:#4f46e5;color:#fff;text-decoration:none;font-weight:bold;padding:12px 28px;border-radius:10px">${t.button}</a></p>
  <p style="font-size:13px;color:#6b7280;margin:0">${t.ignore}</p>
</div>`,
  };
}
