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
