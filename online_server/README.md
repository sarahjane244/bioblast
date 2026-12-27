# BioBlast online pilot API

Separate directory for the existing Android student and teacher dashboard app. Does not replace the local prototype or change game visuals, content, or Flutter source.

This is a **fictional-data pilot**, not a production service for real student information. The default permitted registration names are Demo Student One, Demo Student Two, and Demo Student Three. The API requires PILOT_MODE=1 and rejects all other names unless explicitly added to PILOT_NAMES (fictional Demo names only). Real enrollment requires a verified roster/identity process, school approval, retention policy, backups, and a security review.

## Render setup

- Source: this repository, branch online-backend.
- Root directory: online_server
- Language: Node
- Build command: npm ci
- Start command: npm start
- Health check: /api/health
- Free instance for testing. Region Singapore if available.
- Environment (never commit any credentials):
  - DATABASE_URL: Neon pooled connection to bioblast database, with verified TLS (sslmode=verify-full).
  - PILOT_MODE: 1
  - TEACHER_EMAIL: chosen teacher email
  - TEACHER_PASSWORD: unique password, 12–128 characters
  - TOKEN_SECRET: stable random value of at least 32 characters
  - CORS_ORIGIN: optional exact browser origin or local for localhost development. Android needs no CORS configuration.
  - PILOT_NAMES: optional comma-separated approved fictional Demo names (default list above).

Apply schema.sql to the new isolated database using a direct admin connection before starting. The application refuses startup if the database or table is missing; no temporary JSON file fallback.

## Android APK

After the HTTPS service returns {"ok":true,"pilot":true} at /api/health, build from your latest local Flutter project (already containing full-name/password and delete-student updates):
flutter build apk --release --dart-define=BIOBLAST_API_URL=https://YOUR-SERVICE.onrender.com

Do not embed or expose DATABASE_URL, teacher password, or TOKEN_SECRET in Dart flags. The APK needs only the HTTPS API URL.

Test with two fictional accounts and two devices, including a second-device sign-in, offline progress retry, and teacher dashboard refresh. Free hosting can take around a minute to wake; wait and retry first registration if necessary. Do not distribute a production APK before validation and approved enrollment.
