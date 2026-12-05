# Play Store release checklist

## Before building

- [ ] Choose and reserve a unique Android application ID. If changing `com.gymmanager.app`, update `namespace`, `applicationId`, and the Kotlin package together.
- [ ] Deploy the API to HTTPS, set its production `CORS_ORIGIN`, create PostgreSQL backups, and test owner/receptionist login from a real device.
- [ ] Build a Firebase Android app for the exact application ID; place its downloaded `google-services.json` in `mobile/android/app/` without committing it.
- [ ] Configure Firebase Admin credentials (`FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`) on the API host; verify one staff FCM notification.
- [ ] Create a Play upload keystore outside version control, then create `mobile/android/key.properties` with `storeFile`, `storePassword`, `keyAlias`, and `keyPassword`. The release build deliberately refuses to use the debug key.
- [ ] Change `API_BASE_URL` to the public HTTPS API endpoint and test a physical Android device.

## Build and test

```powershell
cd mobile
flutter pub get
flutter analyze --no-fatal-infos
flutter test
flutter build appbundle --release --dart-define=API_BASE_URL=https://api.example.com
```

Install an internal-test build and check sign-in, member add/archive, price snapshots, renewal, payment, orange/red expiry presentation, WhatsApp handoff, role restrictions, and FCM reminders.

## Play Console

- [ ] Prepare required app icon, screenshots, feature graphic, store listing, support email, and privacy policy URL.
- [ ] Complete Data safety accurately: the app stores employee account details and member contact/membership/payment information; it may use Firebase Cloud Messaging.
- [ ] Declare `POST_NOTIFICATIONS` as optional user permission and explain the reminder purpose in-app.
- [ ] Complete the content rating, target audience, ads declaration, and app access instructions.
- [ ] Upload the signed `.aab` to Internal testing first, resolve pre-launch report issues, then promote through closed/open/production testing as appropriate.
- [ ] Increment `version` in `mobile/pubspec.yaml` for every later upload.

Do not publish credentials, keystores, `google-services.json`, production `.env`, or database backups.
