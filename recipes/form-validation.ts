// Client-side validation. Shows: errors derived with computed, shown only after the first submit.
import { html, signal, computed } from '@hidemikimura/vanji';

export type Signup = { email: string; password: string };

export const SignupForm = (onSubmit: (values: Signup) => void) => {
  const email = signal('');
  const password = signal('');
  const submitted = signal(false);
  const emailError = computed(() => (/^\S+@\S+\.\S+$/.test(email()) ? '' : 'Enter a valid email'));
  const passwordError = computed(() => (password().length >= 8 ? '' : 'At least 8 characters'));
  const valid = computed(() => !emailError() && !passwordError());
  const value = (e: Event) => (e.target as HTMLInputElement).value;

  const submit = (e: Event) => {
    e.preventDefault();
    submitted.set(true);
    if (valid()) onSubmit({ email: email(), password: password() });
  };

  return html`<form @submit=${submit} novalidate>
    <label>Email <input type="email" .value=${email()} @input=${(e: Event) => email.set(value(e))} /></label>
    ${submitted() && emailError() ? html`<p role="alert">${emailError()}</p>` : null}
    <label>Password <input type="password" .value=${password()} @input=${(e: Event) => password.set(value(e))} /></label>
    ${submitted() && passwordError() ? html`<p role="alert">${passwordError()}</p>` : null}
    <button ?disabled=${submitted() && !valid()}>Sign up</button>
  </form>`;
};
