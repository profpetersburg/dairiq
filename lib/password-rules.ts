export type PasswordRule = {
  label: string;
  test: (pw: string) => boolean;
};

export const passwordRules: PasswordRule[] = [
  { label: 'At least 8 characters', test: (pw) => pw.length >= 8 },
  { label: 'One uppercase letter', test: (pw) => /[A-Z]/.test(pw) },
  { label: 'One lowercase letter', test: (pw) => /[a-z]/.test(pw) },
  { label: 'One number', test: (pw) => /\d/.test(pw) },
];

export function validatePassword(pw: string): string | null {
  for (const rule of passwordRules) {
    if (!rule.test(pw)) return rule.label;
  }
  return null;
}

export function passwordStrength(pw: string): { score: number; label: string; color: string } {
  let score = 0;
  for (const rule of passwordRules) {
    if (rule.test(pw)) score++;
  }
  if (pw.length >= 12) score++;
  const map = [
    { label: 'Too weak', color: 'bg-destructive' },
    { label: 'Weak', color: 'bg-destructive' },
    { label: 'Fair', color: 'bg-warning' },
    { label: 'Good', color: 'bg-primary' },
    { label: 'Strong', color: 'bg-success' },
    { label: 'Very strong', color: 'bg-success' },
  ];
  return { score, ...map[Math.min(score, 5)] };
}
