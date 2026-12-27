# BioBlast supervised classroom enrollment

Existing Android APK can use the same HTTPS API URL. The separate /teacher browser page authorizes students, lists pending approvals, and previews registered student completion. The existing Android teacher dashboard retains its full features. This does not modify Flutter lessons, games, or app design.

## Deployment

Render Node web service: root online_server; npm ci; npm start; health /api/health. Apply schema.sql and enrollment.sql to the isolated Neon database before starting. DATABASE_URL must use verified TLS. Keep TEACHER_EMAIL, TEACHER_PASSWORD (12–128 characters), TOKEN_SECRET (32+ random characters), PILOT_MODE=1 and optional CORS_ORIGIN in Render's environment only. ENROLLMENT_MODE defaults to approved; do not set demo for actual students. Free hosting is intended for supervised testing and can sleep or time out. School approval, privacy controls, verified roster, backups and a production reliability/security review are required before a real classroom rollout.

## Enrollment

1. Teacher signs in at /teacher using their existing server teacher credentials.
2. Teacher confirms the student's identity and adds their exact first and last name. The server generates a unique initial password shown once. Give it privately to the intended student.
3. Student opens the existing Android registration form and uses the approved full name and initial password. No class code or extra field. The approval is consumed on successful registration.
4. Student can change their password at /teacher under "Student: change your password", then sign in on each device. Device credentials are revoked by a change; offline progress remains on the device and can sync after signing in.
5. For a forgotten unused initial password, revoke the pending approval and create it again. Same-name students need distinct agreed full-name identifiers; the design uses normalized names as unique IDs.

Teacher credentials changing invalidates older teacher tokens. After deployment, sign in again if necessary. Never publish passwords, tokens or database connection strings. Do not use real names before school authorization.
