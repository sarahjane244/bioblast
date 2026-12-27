# BioBlast supervised classroom self-registration

Existing Android APK can use the same HTTPS API URL. The separate /teacher browser page optionally reserves student names, lists pending reservations, and previews registered student completion. The existing Android teacher dashboard retains its full features. This does not modify Flutter lessons, games, or app design.

## Deployment

Render Node web service: root online_server; npm ci; npm start; health /api/health. Apply schema.sql and enrollment.sql to the isolated Neon database before starting. DATABASE_URL must use verified TLS. Keep TEACHER_EMAIL, TEACHER_PASSWORD (12–128 characters), TOKEN_SECRET (32+ random characters), PILOT_MODE=1 and optional CORS_ORIGIN in Render's environment only. ENROLLMENT_MODE defaults to self (direct registration). Set approved to require individual teacher authorization, or demo to limit registration to fictional names. Free hosting is intended for supervised testing and can sleep or time out. School approval, privacy controls, verified roster, backups and a production reliability/security review are required before a real classroom rollout.

## Enrollment

1. Student opens the existing Android registration form and enters their own full name and password (12–128 characters). No manual approval, initial password or class code is required for unreserved names.
2. The account appears in the teacher roster immediately, and later sync sends progress. New self-registered names are marked identity unverified in the web roster. Teacher should verify names with the school roster; self-registration is not proof of identity.
3. Existing approved accounts and reserved names are preserved. Reserved names still require their original initial password. Teacher can revoke an unused reservation to allow self-registration.
4. Duplicate normalized names are rejected and existing accounts require their password. Same-name students need distinct agreed full-name identifiers; students can change passwords in /teacher and sign in again on each device.
5. Teacher can delete incorrect records using the existing Android dashboard. Do not use real student data until the school authorizes collection and appropriate safeguards are reviewed.

Teacher credentials changing invalidates older teacher tokens. After deployment, sign in again if necessary. Never publish passwords, tokens or database connection strings. Do not use real names before school authorization.
