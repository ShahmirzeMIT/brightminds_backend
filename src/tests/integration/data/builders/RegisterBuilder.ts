import type { SignupRole } from '@brightminds/shared';

/** Body for POST auth/register-parent. Valid by default; change one field to test validation. */
export class RegisterBuilder {
  private body: Record<string, unknown> = {
    displayName: 'Test Parent',
    locale: 'az',
    signupAs: 'parent',
    acceptedTerms: true,
    acceptedPrivacy: true,
  };

  withName(displayName: string) { this.body.displayName = displayName; return this; }
  as(signupAs: SignupRole) { this.body.signupAs = signupAs; return this; }
  withAge(age: number) { this.body.age = age; return this; }
  without(field: string) { delete this.body[field]; return this; }
  with(field: string, value: unknown) { this.body[field] = value; return this; }

  build() { return { ...this.body }; }
}
