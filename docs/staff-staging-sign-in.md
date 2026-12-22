# Issue #216: staff sign-in, staging only

The staff sign-in page reuses a DairiQ Auth user and the native Supabase
authenticator-app flow. The browser does not confer staff permissions. The
server projects only the caller's own staff code, name and workspace role
after confirming an active staff record, a valid session bound to that
account, and AAL2 on both the token and the live Auth session. It checks the
daily Nairobi cut-off against the start of that exact session. Staff
deactivation is checked on every lookup. The page shows an empty workspace;
no staff data is cached for offline use.

The route and its main sign-in link are available only with the staging
Supabase project. There is no self-service staff registration. The staff
directory stays private. This slice does not invite or activate accounts,
grant farm subscription privileges, expose team data, enable passkeys, or
change the non-staff login and access flow. Administrator invitation,
role-scoped panels, passkey policy and signed-in staging QA are required
before activating real staff. Do not send real invitation emails during QA.

Rollback-only DB regression covers grant isolation, invitation-only access,
AAL2 and same-session binding, the cut-off, deactivation, and revoked Auth
sessions. Run the normal Supabase DB suite after a fresh local reset. The
next browser test needs an approved synthetic staff identity and
authenticator. Do not promote this PR to production.

## Hosted release check

A GitHub merge and an applied Supabase migration do not publish the Bolt
frontend. In the existing Bolt staging project, sync the current `staging`
branch and publish to the existing staging URL with the staging Supabase
public URL and anon key. Confirm that a fresh browser gets a 200 and sees the
work-email form at `/staff/login` and that `/signin` links to it. If the staff
route is 404, verify the branch and published revision; if it says staff
sign-in is not available, verify the build's staging Supabase URL. Do not
switch or publish the production site.

After publishing, use two tabs to verify switching from synthetic staff to a
different account clears both the workspace and any in-progress authenticator
setup. A token refresh for the same session should preserve setup. Include
the standard customer sign-in smoke test and do not enable commission rules.
