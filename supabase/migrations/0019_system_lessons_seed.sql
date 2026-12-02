-- 0019_system_lessons_seed.sql
-- Draft lesson content for the Systems Orientation (SRS v4.5 §13.2, Appendix B).
-- Requires 0018. Everything is inserted as DRAFT (hidden from drivers) until the owner approves it.
-- Motive and Whip Around contain summaries (in our own words) of the official vendor help pages,
-- checked 2026-12-03. Sections that no verified source covered say "Content pending".
-- Re-running never overwrites lessons that already exist (admin edits are kept).

-- 1. Motive Driver ---------------------------------------------------------------------------
INSERT INTO public.system_lessons (
  system_resource_id, audience, device_requirements, estimated_minutes, prerequisites, help_contact, privacy_notice,
  written_steps_markdown, troubleshooting_markdown, before_operate_markdown,
  source_label, source_title, source_url, source_publisher, source_checked_at, company_policy_overlay,
  change_summary, completion_evidence, passing_score, max_attempts, due_days, renewal_days, is_restricted, approval_state
)
SELECT r.id,
  'All 52 Logistics drivers assigned a Motive account.',
  'iPhone with iOS 16 or newer, or Android phone with Android 8 or newer, at least 2 GB of memory and a stable data connection. The vendor pages disagree on the Android minimum (8 vs 9): management to confirm the supported device list.',
  25,
  'A Motive account created by 52 Logistics, your login method (email/username or company single sign-on), and your assigned tractor.',
  'Contact 52 Logistics management first: office@52logisticsinc.com. Use Motive support only if management directs you to.',
  'Never type your Motive password, one-time codes, log data or inspection details into this portal. Enter them only in the Motive app.',
  $md$
## 1. Install the correct app
Download **Motive Driver** (not the separate Motive Fleet app) from the Apple App Store or Google Play using the buttons at the top of this page.

## 2. Sign in
1. Open the app, choose your region and tap **Log In**.
2. Sign in with your email or username and password, or with single sign-on using your company email, as 52 Logistics told you.
3. Forgot your password? Tap **Forgot your password?** and enter the email on your profile. Use the link in the email to set a new password (at least 8 characters with a letter and a number). If your profile has no usable email, management must reset it for you.

## 3. Connect to your vehicle
1. Pick the vehicle you were assigned inside the app.
2. Wait up to a minute for the vehicle device to appear, then connect (Bluetooth on iPhone and Android).
3. Check that the vehicle name on screen matches your tractor before you drive.

## 4. Duty status and hours of service
- The app switches you to **Driving** automatically when the vehicle moves at about 5 mph or faster. You cannot change status by hand while driving.
- After you stop, choose the correct duty status. If you do nothing for five minutes, the app records **On Duty**.
- Four clocks show your remaining break, drive, shift and cycle time. Learn where they are before your first trip.

## 5. Certify your logs
Open a log, tap **Sign**, confirm and draw your signature. Any edit to a log removes your signature, so sign again afterwards.

## 6. Roadside inspection (DOT) mode
From the menu you can switch on DOT inspection mode and set a 4-digit code. The app then locks so an officer can view your recent logs (the last seven days), and the code is needed to leave this mode. Choose the code yourself, tell no one except for the inspection, and never write it in this portal.

## Content pending (owner to supply)
52 Logistics procedure for log edit requests, unidentified driving and ELD malfunction escalation. No verified vendor source was used for these topics.
$md$,
  $md$
- Restart the phone, check your signal, and update the app from the store.
- Make sure you are in **Motive Driver**, not Motive Fleet, and that the username and password are typed correctly.
- "Logged into another device": choosing **Continue anyway** signs you out of the other device and unsaved data there can be lost.
- After repeated wrong passwords an account can lock for a short time (10 to 15 minutes), or management can reset it.
- Forgot your username? Ask management first.
- Still stuck: send a screenshot or short video of the error to 52 Logistics management.
$md$,
  $md$
- You are signed in to **your own** Motive account.
- The vehicle shown in the app is the tractor you are driving today.
- The vehicle device is connected and the app shows your current clocks.
- You have a data connection (or know how the app behaves without one).
- Your duty status is correct and any earlier log edits are signed again.
- You know how to start DOT inspection mode and who to call: 52 Logistics management.
$md$,
  'official_provider_instruction',
  'Sign Up and Login; Getting Started with Motive for Drivers; Unable to Login into Driver App',
  'https://helpcenter.gomotive.com/hc/en-us/articles/6160873196573',
  'Motive Technologies Help Center', DATE '2026-12-03',
  'Pending: 52 Logistics policy on assigned tractors, log edits, personal conveyance, yard moves and escalation.',
  'Initial draft from official Motive help pages. Not approved.',
  'quiz_and_practical', 80, 5, 7, 365, false, 'draft'
FROM public.system_resources r WHERE r.slug = 'motive-driver'
ON CONFLICT (system_resource_id) DO NOTHING;

-- 2. Whip Around ----------------------------------------------------------------------------
INSERT INTO public.system_lessons (
  system_resource_id, audience, device_requirements, estimated_minutes, prerequisites, help_contact, privacy_notice,
  written_steps_markdown, troubleshooting_markdown, before_operate_markdown,
  source_label, source_title, source_url, source_publisher, source_checked_at, company_policy_overlay,
  change_summary, completion_evidence, passing_score, max_attempts, due_days, renewal_days, is_restricted, approval_state
)
SELECT r.id,
  'All 52 Logistics drivers who complete pre-trip and post-trip inspections.',
  'iPhone or Android phone with the Whip Around app and a data connection.',
  20,
  'A Whip Around account created by 52 Logistics (invitation text or login details).',
  'Contact 52 Logistics management first: office@52logisticsinc.com.',
  'Never type your Whip Around password or inspection details into this portal. Use only the Whip Around app.',
  $md$
## 1. Get the app and your invitation
52 Logistics creates your account and usually texts you a login link. Keep that text so you can reuse the link. You can also install **Whip Around** from the Apple App Store or Google Play with the buttons at the top of this page.

## 2. Log in
The app offers several ways in. Use the one 52 Logistics set up for you:
- **Text link:** enter the mobile number on your profile and tap the link that is texted to you.
- **Face or fingerprint:** works after you turn it on in your phone settings.
- **Username and password:** your first manual login lets you set a personal password.
- **Single sign-on:** if the company uses it, company credentials are the only way in.

You stay signed in until you tap **Log Out**. If you share a phone, log out when you finish so nobody can complete inspections under your name.

## Content pending (owner to supply)
Selecting the correct truck or trailer and form, the physical walk-around, notes and photos, defect reporting, submit and sync, inspection history, and critical-defect escalation. The official video tour page has no readable text, so no unverified steps are included here. The owner must supply the company forms, assets and escalation rules.
$md$,
  $md$
- Lost the invitation text? Ask management to send a new one.
- Forgotten password: management can reset it without the old password.
- Single sign-on problems: check your company username and password, then contact the person who manages your company's IT or accounts.
- Other questions: contact the company's Whip Around administrator at 52 Logistics.
$md$,
  $md$
- You are logged in as yourself, not another driver.
- You selected the correct tractor and trailer and the correct form.
- You physically inspected the equipment before you answered each item.
- Defects are reported according to 52 Logistics rules, and critical defects are escalated before driving.
- The inspection shows as submitted and synced.
$md$,
  'official_provider_instruction',
  'Download & Log In to the Whip Around Mobile App (Drivers); Driver Mobile App Tour',
  'https://help.whiparound.com/en/articles/5250071-how-to-download-log-in-to-the-app-drivers',
  'Whip Around Help Center', DATE '2026-12-03',
  'Pending: 52 Logistics forms and assets, defect severity rules and critical-defect escalation contact.',
  'Initial draft from the official Whip Around login article (updated 2026-01-23). Inspection steps pending.',
  'quiz_and_practical', 80, 5, 7, 365, false, 'draft'
FROM public.system_resources r WHERE r.slug = 'whip-around'
ON CONFLICT (system_resource_id) DO NOTHING;

-- 3. Placeholders for systems whose approved content has not been supplied (all hidden, draft) ----
INSERT INTO public.system_lessons (system_resource_id, written_steps_markdown, source_label, completion_evidence, is_restricted, change_summary, approval_state)
SELECT r.id,
  '## Content pending' || E'\n\n' || 'The approved procedure and source for this system have not been supplied. This lesson stays hidden from drivers and cannot be completed until the owner provides and approves the content.',
  CASE WHEN r.slug IN ('trip-buddy', 'fedex-avr', 'gate-access') THEN 'restricted_fedex_terminal' ELSE 'official_provider_instruction' END,
  CASE r.slug
    WHEN 'trip-buddy' THEN 'quiz_and_practical'
    WHEN 'fedex-avr' THEN 'quiz_and_practical'
    WHEN 'gate-access' THEN 'acknowledgement_and_practical'
    WHEN 'myfleetai-linehaul-central' THEN 'vendor_evidence'
    ELSE 'checklist_only'
  END,
  r.slug IN ('trip-buddy', 'fedex-avr', 'gate-access'),
  'Placeholder created. Content pending owner approval.',
  'draft'
FROM public.system_resources r
WHERE r.slug IN ('trip-buddy', 'fedex-avr', 'gate-access', 'myfleetai-linehaul-central', 'first-advantage', 'fmcsa-medical')
ON CONFLICT (system_resource_id) DO NOTHING;

-- 4. Knowledge checks (answers stay on the server) --------------------------------------------
INSERT INTO public.quizzes (system_lesson_id, title, passing_score, questions)
SELECT l.id, 'Motive Driver knowledge check', 80, $q$[
  {"id":"m1","prompt":"Which app do you use to log your hours?","options":["Motive Driver","Motive Fleet","Either one","Neither"],"correctIndex":0},
  {"id":"m2","prompt":"The app switches you to Driving automatically when the vehicle moves at about what speed?","options":["Any movement at all","About 5 mph or faster","About 25 mph","About 55 mph"],"correctIndex":1},
  {"id":"m3","prompt":"You have stopped and you do not choose a duty status for five minutes. What does the app record?","options":["Off Duty","On Duty","Sleeper Berth","Driving"],"correctIndex":1},
  {"id":"m4","prompt":"You edit a log you already signed. What do you need to do?","options":["Nothing, the signature stays","Sign the log again, because the edit removes your signature","Delete the log","Ask a coworker to sign"],"correctIndex":1},
  {"id":"m5","prompt":"You see 'Logged into another device' and choose Continue anyway. What happens?","options":["You are signed out of the other device and its unsaved data can be lost","Nothing changes","Both devices stay signed in","Your account is deleted"],"correctIndex":0},
  {"id":"m6","prompt":"Where do you type your Motive password or DOT inspection code?","options":["In this 52 Logistics portal","Only in the Motive app, never in the portal","In an email to the office","In a text message to a coworker"],"correctIndex":1},
  {"id":"m7","prompt":"When may you use your phone or this portal for training?","options":["While driving on the highway","Only while parked or at a safe stop","While driving if you use voice control","Any time"],"correctIndex":1}
]$q$::jsonb
FROM public.system_lessons l JOIN public.system_resources r ON r.id = l.system_resource_id
WHERE r.slug = 'motive-driver'
  AND NOT EXISTS (SELECT 1 FROM public.quizzes q WHERE q.system_lesson_id = l.id);

INSERT INTO public.quizzes (system_lesson_id, title, passing_score, questions)
SELECT l.id, 'Whip Around knowledge check', 80, $q$[
  {"id":"w1","prompt":"How does a manager usually give you your Whip Around login?","options":["A text message with a login link","A letter in the mail","You make your own account","A phone call with your password"],"correctIndex":0},
  {"id":"w2","prompt":"Your company uses single sign-on. How do you log in?","options":["Any method you like","With your company credentials, which is the only way in","With a friend's account","You cannot log in"],"correctIndex":1},
  {"id":"w3","prompt":"You share a phone with another driver. What should you do when you finish?","options":["Stay logged in","Log out so nobody can complete inspections under your name","Delete the app","Nothing"],"correctIndex":1},
  {"id":"w4","prompt":"You forgot your password. What is the right first step?","options":["Ask management to reset it","Use a coworker's account","Skip the inspection","Reinstall the phone"],"correctIndex":0},
  {"id":"w5","prompt":"When may you use the app or this portal for training?","options":["While driving on the highway","Only while parked or at a safe stop","While driving if hands-free","Any time"],"correctIndex":1}
]$q$::jsonb
FROM public.system_lessons l JOIN public.system_resources r ON r.id = l.system_resource_id
WHERE r.slug = 'whip-around'
  AND NOT EXISTS (SELECT 1 FROM public.quizzes q WHERE q.system_lesson_id = l.id);
